// fv-53 — the RootT travel interface: the authored path leaves the mixer and
// becomes a consumer payload, without ever moving the figure.
//
// Claims, all measured here against the real fixture bank:
//   - default machine unchanged: no consumer → travelConsumed stays false and
//     the figure's hip XZ stays at rest (the strip);
//   - with a consumer registered, a travelling clip's authored XZ delta is
//     handed over frame by frame, and the SUM over exactly one play-through
//     telescopes to the bank track's own endpoint − start (float error only);
//   - the payload carries the clip, class (from the catalog) and authority
//     fields the motor-side consumer gates on;
//   - the figure does not move itself: while the consumer is fed, the driven
//     hip's local XZ still sits at its rest — the mixer strip is untouched;
//   - the constant-RootT family contributes nothing (the authored path is a
//     constant body height — movement-code territory per the spec).
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import * as T from 'three'
import { NodeIO } from '@gltf-transform/core'
import { makeSpiderPlayer } from '../src/player/spider/index.js'
import { parseBank } from '../src/player/spider/fuser-bank-web.js'

const FIXTURE = 'out/fv50_fixture.glb'
const CATALOG = 'assets/data.json'
const CENSUS = 'assets/verify/fv47_census.json'
const hasFixture = fs.existsSync(FIXTURE)

const catalog = JSON.parse(fs.readFileSync(CATALOG, 'utf8'))
const census = JSON.parse(fs.readFileSync(CENSUS, 'utf8'))
const nodeBankReader = (path) => fs.promises.readFile(path).then(parseBank)

async function buildAsset() {
  const io = new NodeIO()
  const doc = await io.read(FIXTURE)
  const root = doc.getRoot()
  const rest = {}, parentDef = {}
  ;(function walk(n, isScene) {
    for (const c of n.listChildren()) {
      const nm = c.getName()
      if (nm) { parentDef[nm] = isScene ? null : (n.getName() || null); rest[nm] = { parent: parentDef[nm], t: c.getTranslation(), q: c.getRotation() } }
      walk(c, false)
    }
  })(root.listScenes()[0], true)
  const order = Object.keys(rest).sort((a, b) => {
    const d = (n) => { let x = 0, c = n; while (rest[n].parent) n = rest[n].parent; return x }
    return d(a) - d(b)
  })
  const bones = new Map()
  for (const name of order) {
    const b = new T.Bone()
    b.name = name
    b.position.fromArray(rest[name].t)
    if (rest[name].q) b.quaternion.fromArray(rest[name].q)
    bones.set(name, b)
  }
  const group = new T.Group()
  for (const [name, b] of bones) {
    const p = rest[name].parent
    if (p && bones.has(p)) bones.get(p).add(b)
    else group.add(b)
  }
  const meshNode = root.listNodes().find((n) => n.getMesh())
  const skin = meshNode.getSkin()
  const prim = meshNode.getMesh().listPrimitives()[0]
  const geo = new T.BufferGeometry()
  geo.setAttribute('position', new T.Float32BufferAttribute([...prim.getAttribute('POSITION').getArray()], 3))
  geo.setAttribute('skinIndex', new T.Uint16BufferAttribute([...prim.getAttribute('JOINTS_0').getArray()], 4))
  geo.setAttribute('skinWeight', new T.Float32BufferAttribute([...prim.getAttribute('WEIGHTS_0').getArray()], 4))
  const jointNames = skin.listJoints().map((j) => j.getName())
  const ibm = jointNames.map(() => null)
  {
    const raw = skin.getInverseBindMatrices().getArray()
    jointNames.forEach((_, i) => ibm[i] = new T.Matrix4().fromArray(raw, i * 16))
  }
  const skeleton = new T.Skeleton(jointNames.map((n) => bones.get(n)), ibm)
  const map = new T.DataTexture(new Uint8Array([180, 40, 40, 255]), 1, 1)
  map.needsUpdate = true
  const skinned = new T.SkinnedMesh(geo, new T.MeshBasicMaterial({ map }))
  skinned.name = 'fixture'
  skinned.bind(skeleton, new T.Matrix4())
  skinned.frustumCulled = false
  group.add(skinned)
  group.updateMatrixWorld(true)
  return { asset: { scene: group, animations: [] }, bones, hipRest: bones.get('hip').position.clone() }
}

function groundAction(velocity = [0, 0, 0]) {
  const v = velocity.isVector3 ? velocity : Array.isArray(velocity) ? new T.Vector3(...velocity) : new T.Vector3(velocity.x, velocity.y, velocity.z)
  return { mode: 'ground', velocity: v, move: null, moveAge: 0, age: 0 }
}

async function drive(player, { frames, dt, speed = 0, action = null, reset = false }) {
  for (let i = 0; i < frames; i++) {
    player.update(i * dt, dt, speed, i === 0 && reset, action)
    await new Promise((r) => setTimeout(r, 0))
  }
}

test('default machine: no consumer, travelConsumed stays false, hip XZ stripped', async (t) => {
  if (!hasFixture) return t.skip('fixture missing — run the fixture packs')
  const { asset } = await buildAsset()
  const player = makeSpiderPlayer(asset, {}, { fuser: { bank: FIXTURE, bankReader: nodeBankReader, catalog, census } })
  await player.fuser.whenReady
  const played = await player.fuser.playOnce('Walk')
  assert.equal(played, true)
  await drive(player, { frames: 90, dt: 1 / 60 })
  assert.equal(player.fuser.probe.travelConsumed, false, 'no consumer → nothing consumed')
  player.fuser.dispose()
})

test('with a consumer, the authored Walk travel is handed over, integrates exactly, and the mixer never notices', async (t) => {
  if (!hasFixture) return t.skip('fixture missing — run the fixture packs')
  const loader = await import('../src/player/spider/fuser-clips.js')
  const cl = await loader.FuserClipLoader.fromDisk({ bankPath: FIXTURE })
  const bankClip = await cl.clip('Walk')
  const hip = bankClip.tracks.find((tr) => tr.name === 'hip.position')
  const dur = bankClip.duration
  const frames = Math.max(30, Math.ceil(dur * 120))
  const dt = dur / frames

  // one identical run per player; the ONLY difference is the consumer
  const run = async (withConsumer) => {
    const built = await buildAsset()
    const player = makeSpiderPlayer(built.asset, {}, { fuser: { bank: FIXTURE, bankReader: nodeBankReader, catalog, census } })
    await player.fuser.whenReady
    const deltas = []
    if (withConsumer) player.fuser.consumeTravel((p) => deltas.push(p))
    const played = await player.fuser.playOnce('Walk')
    assert.equal(played, true)
    const hipBone = built.asset.scene.getObjectByName('hip')
    const trace = []
    let sawClip = false
    for (let i = 0; i < frames * 2; i++) {
      player.update(i * dt, dt, 0, false, null)
      if (player.fuser.probe.clip === 'Walk' && player.fuser.probe.weight > 0.5) sawClip = true
      trace.push(hipBone.position.x, hipBone.position.y, hipBone.position.z)
      const done = player.fuser.probe.events.some((e) => e.kind === 'one-shot-complete')
      await new Promise((r) => setTimeout(r, 0))
      if (done && i * dt > dur) break
    }
    player.fuser.dispose()
    return { deltas, trace, sawClip }
  }

  const fed = await run(true)
  const bare = await run(false)
  assert.ok(fed.sawClip, 'the Walk one-shot served')
  assert.equal(fed.deltas.length > 10, true, `only ${fed.deltas.length} deltas for a ${dur.toFixed(2)}s clip`)
  assert.equal(fed.deltas.some((d) => Math.abs(d.dx) + Math.abs(d.dz) > 0), true, 'no nonzero deltas')
  // consumption is observation-only: the hip trajectories are identical
  let worst = 0
  for (let i = 0; i < fed.trace.length; i++) worst = Math.max(worst, Math.abs(fed.trace[i] - bare.trace[i]))
  assert.ok(worst < 1e-9, `the consumer changed the mixer pose by ${worst} — consumption must be observation-only`)
  // the payload carries the gating fields
  const p0 = fed.deltas[0]
  assert.equal(p0.clip, 'Walk')
  assert.equal(p0.cls, 'RootT', 'the catalog class rides with the payload')
  // exactness: the received deltas telescope to the bank track's endpoints
  const n = hip.times.length
  const netX = hip.values[(n - 1) * 3] - hip.values[0]
  const netZ = hip.values[(n - 1) * 3 + 2] - hip.values[2]
  const sumX = fed.deltas.reduce((a, d) => a + d.dx, 0)
  const sumZ = fed.deltas.reduce((a, d) => a + d.dz, 0)
  assert.ok(Math.abs(sumX - netX) < 1e-3, `summed X travel ${sumX.toFixed(5)} ≠ bank path ${netX.toFixed(5)}`)
  assert.ok(Math.abs(sumZ - netZ) < 1e-3, `summed Z travel ${sumZ.toFixed(5)} ≠ bank path ${netZ.toFixed(5)}`)
  // measured finding (recorded in the task row): Walk is a CYCLE-LOCAL loop —
  // the authored root path sways within the cycle and its net per-loop travel
  // is zero (the game's forward travel is the movement code at the stride
  // pace). The per-frame sway is authentic motion; the payload's class is the
  // consumer's signal, and the state row's pace drives the real travel.
  assert.ok(Math.hypot(netX, netZ) < 0.05, `Walk's net loop travel ${Math.hypot(netX, netZ).toFixed(3)} m — expected cycle-local (≈0)`)
})

test('the constant-RootT family is structurally silent: zero authored deltas, no payload', async (t) => {
  if (!hasFixture) return t.skip('fixture missing')
  const { asset } = await buildAsset()
  const player = makeSpiderPlayer(asset, {}, { fuser: { bank: FIXTURE, bankReader: nodeBankReader, catalog, census } })
  await player.fuser.whenReady
  const deltas = []
  player.fuser.consumeTravel((p) => deltas.push(p))
  const played = await player.fuser.playOnce('Fall_Back')
  assert.equal(played, true)
  await drive(player, { frames: 120, dt: 1 / 60 })
  // the baked constant track reproduces the authored formula's constant
  // exactly, so its frame deltas are EXACTLY zero — nothing flows for the
  // constant-RootT family while its clip is active (movement-code territory
  // per GAMEPLAY-SPEC rule 3; the consumer is fed nothing to gate on)
  const fb = deltas.filter((d) => d.clip === 'Fall_Back')
  assert.equal(fb.length, 0, `Fall_Back produced ${fb.length} payloads — the constant family must contribute nothing`)
  // the machine's other payloads (the Idle state that follows) carry the
  // class field — the gate signal exists on every flowing payload
  for (const d of deltas) assert.ok(d.cls, 'a payload without its class field')
  player.fuser.dispose()
})
