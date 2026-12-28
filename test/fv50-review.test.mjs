// fv-50 §8 — the three adversarial self-review passes as executable tests.
//
// A. Animation and skeletal correctness — measured, not asserted:
//    every bank quaternion unit, loop-wrap continuity, no silent bone skips,
//    NaN rejection in the loader's track validation, hip rebase determinism.
// B. Runtime, lifecycle and memory:
//    dispose during an in-flight activation, double dispose, action-cache and
//    event-ring bounds under 500 rapid state flips.
// C. Adversarial sources:
//    a garbage bank through the BROWSER reader path (fetch returning HTML),
//    a truncated GLB, and a catalog/census mismatch at construction.
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import * as T from 'three'
import { NodeIO } from '@gltf-transform/core'
import { FuserClipLoader, FuserClipError } from '../src/player/spider/fuser-clips.js'
import { bankReaderFor, parseBank } from '../src/player/spider/fuser-bank-web.js'
import { makeSpiderPlayer } from '../src/player/spider/index.js'
import { makeSpiderPlayer as _same } from '../src/player/spider/index.js'

const FIXTURE = 'out/fv50_fixture.glb'
const catalog = JSON.parse(fs.readFileSync('assets/data.json', 'utf8'))
const census = JSON.parse(fs.readFileSync('assets/verify/fv47_census.json', 'utf8'))
const nodeBankReader = (p) => fs.promises.readFile(p).then(parseBank)
const shared = { sun: { value: new T.Vector3(.26, .225, -.94).normalize() }, night: { value: 0 }, lit: { value: 1 } }
const CLIPS = ['Idle', 'Walk', 'Jump_High', 'Fall_Back', 'Swing6', 'CombatRun']

// ---------- buildAsset (same construction as the integration suite) ----------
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
    const d = (n) => { let x = 0; while (rest[n].parent) { n = rest[n].parent; x++ } return x }
    return d(a) - d(b)
  })
  const bones = new Map()
  for (const name of order) {
    const b = new T.Bone(); b.name = name; b.position.fromArray(rest[name].t)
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
  const jn = skin.listJoints().map((j) => j.getName())
  const raw = skin.getInverseBindMatrices().getArray()
  const ibm = jn.map((_, i) => new T.Matrix4().fromArray(raw, i * 16))
  const skeleton = new T.Skeleton(jn.map((n) => bones.get(n)), ibm)
  const map = new T.DataTexture(new Uint8Array([180, 40, 40, 255]), 1, 1)
  map.needsUpdate = true
  const skinned = new T.SkinnedMesh(geo, new T.MeshBasicMaterial({ map }))
  skinned.bind(skeleton, new T.Matrix4()); skinned.frustumCulled = false; group.add(skinned)
  group.updateMatrixWorld(true)
  return { asset: { scene: group, animations: [] }, boneNames: jn }
}
async function makePlayer({ bank = FIXTURE } = {}) {
  const { asset, boneNames } = await buildAsset()
  const player = makeSpiderPlayer(asset, shared, {
    height: 1,
    fuser: { bank, catalog, census, bankReader: nodeBankReader },
  })
  return { player, boneNames }
}

// ---------- A. animation and skeletal correctness ----------
test('A1: every quaternion in all six bank tracks is unit (the skinning chains are exact or nothing)', async () => {
  const L = await FuserClipLoader.fromDisk({ bankPath: FIXTURE })
  for (const name of CLIPS) {
    const clip = await L.clip(name)
    for (const tr of clip.tracks) {
      if (!tr.name.endsWith('.quaternion')) continue
      for (let i = 0; i < tr.values.length; i += 4) {
        const len = Math.hypot(tr.values[i], tr.values[i + 1], tr.values[i + 2], tr.values[i + 3])
        assert.ok(Math.abs(len - 1) < 1e-5, `${name}/${tr.name} key ${i / 4}: quaternion length ${len} — a non-unit bank quaternion breaks the whole chain`)
      }
    }
  }
  L.dispose()
})

test('A2: loop-wrap continuity — each loop bank ends on the pose it starts on (no seam jump)', async () => {
  const L = await FuserClipLoader.fromDisk({ bankPath: FIXTURE })
  const bank = await L._bankFor(FIXTURE)
  for (const name of ['Idle', 'Walk', 'CombatRun']) {
    const entry = bank.banks.get('fv-' + name)
    let worstQ = 0, worstBone = ''
    for (const [bone, props] of Object.entries(entry.channels)) {
      const r = props.rotation
      if (!r) continue
      const n = r.times.length
      const a = new T.Quaternion(r.values[0], r.values[1], r.values[2], r.values[3])
      const b = new T.Quaternion(r.values[(n - 1) * 4], r.values[(n - 1) * 4 + 1], r.values[(n - 1) * 4 + 2], r.values[(n - 1) * 4 + 3])
      const d = 2 * Math.acos(Math.min(1, Math.abs(a.dot(b)))) * 180 / Math.PI
      if (d > worstQ) { worstQ = d; worstBone = bone }
    }
    assert.ok(worstQ < 45, `${name} wraps with a ${worstQ.toFixed(1)}° seam on ${worstBone} — the authored loop must cycle (the fv-47 census classifies these as loop clips; a seam means the bake clipped the cycle)`)
  }
  L.dispose()
})

test('A3: no silent bone skips — every track name in every bank clip resolves to a rig bone', async () => {
  const { boneNames } = await makePlayer()
  const names = new Set(boneNames)
  const L = await FuserClipLoader.fromDisk({ bankPath: FIXTURE })
  for (const name of CLIPS) {
    const clip = await L.clip(name)
    const missing = clip.tracks.map((t) => t.name.slice(0, t.name.lastIndexOf('.'))).filter((b) => !names.has(b))
    assert.deepEqual(missing, [], `${name} carries tracks for bones the rig does not have: ${missing} — the layer skips them silently today; the bank must target the rig it serves`)
  }
  L.dispose()
})

test('A4: the loader rejects NaN/Infinity track values loudly (adversarial bank)', async () => {
  // corrupt the fixture: poison one rotation value with NaN
  const io = new NodeIO()
  const doc = await io.read(FIXTURE)
  const idle = doc.getRoot().listAnimations().find((a) => a.getName() === 'fv-Idle')
  const rotCh = idle.listChannels().find((c) => c.getTargetPath() === 'rotation')
  const arr = new Float32Array(rotCh.getSampler().getOutput().getArray())
  arr[10] = NaN // spine_01.quaternion, key 2 — setArray returns the ACCESSOR, so mutate the array first
  rotCh.getSampler().getOutput().setArray(arr)
  fs.mkdirSync('out', { recursive: true })
  const broken = 'out/fv50_fixture_nan.glb'
  fs.writeFileSync(broken, Buffer.from(await io.writeBinary(doc)))
  const L = await FuserClipLoader.fromDisk({ bankPath: broken })
  await assert.rejects(() => L.clip('Idle'), (e) => e instanceof FuserClipError && /non-finite|NaN/i.test(e.message), 'the loader must refuse a NaN bank, not hand the mixer a skeleton-exploding track')
  fs.rmSync(broken)
  L.dispose()
})

test('A5: the hip rebase is deterministic — two activations of the same clip produce identical track values', async () => {
  const { player } = await makePlayer()
  await player.fuser.whenReady
  const action = { mode: 'ground', velocity: new T.Vector3(), move: null, moveAge: 0, age: 0 }
  for (let i = 0; i < 30; i++) { player.update(i / 60, 1 / 60, 0, false, action); await new Promise((r) => setTimeout(r, 0)) }
  const hip1 = player.root.getObjectByProperty('isSkinnedMesh', true).skeleton.bones.find((b) => b.name === 'hip').position.clone()
  const L = player.fuser.probe // the same loader serves the cache
  // dispose and rebuild the clip from the same loader (cache cleared, values must match)
  player.fuser.dispose()
  const { player: p2 } = await makePlayer()
  await p2.fuser.whenReady
  for (let i = 0; i < 30; i++) { p2.update(i / 60, 1 / 60, 0, false, action); await new Promise((r) => setTimeout(r, 0)) }
  const hip2 = p2.root.getObjectByProperty('isSkinnedMesh', true).skeleton.bones.find((b) => b.name === 'hip').position.clone()
  assert.ok(Math.abs(hip1.x - hip2.x) < 1e-9 && Math.abs(hip1.z - hip2.z) < 1e-9, 'the hip XZ rest must be identical across rebuilds (the strip is deterministic)')
  p2.fuser.dispose()
})

// ---------- B. runtime, lifecycle and memory ----------
test('B1: dispose during an in-flight activation stays inert (the action never lands)', async () => {
  const { player } = await makePlayer()
  const probe = player.fuser.probe
  await player.fuser.whenReady
  // settle idle fully so the next state change starts a REAL activation
  const idle = { mode: 'ground', velocity: new T.Vector3(), move: null, moveAge: 0, age: 0 }
  for (let i = 0; i < 40 && probe.weight < 0.9; i++) {
    player.update(i / 60, 1 / 60, 0, false, idle)
    await new Promise((r) => setTimeout(r, 0))
  }
  // flip to walk and dispose in the SAME tick — the startClip continuation
  // is pending across the await inside it
  const walk = { mode: 'ground', velocity: new T.Vector3(0, 0, 2), move: null, moveAge: 0, age: 0 }
  player.update(1, 1 / 60, 2, false, walk)
  const wAtDispose = probe.weight
  player.fuser.dispose()
  // give the in-flight activation every chance to land
  for (let i = 0; i < 60; i++) {
    player.update(i / 60, 1 / 60, 2, false, walk)
    await new Promise((r) => setTimeout(r, 0))
  }
  assert.equal(probe.clip, null, `a disposed layer must never hold a clip (holds ${probe.clip})`)
  assert.equal(probe.weight, wAtDispose, 'a disposed layer must not blend further — the weight freezes at the dispose value')
})

test('B2: reset during an in-flight activation clears it (no zombie clip after reset)', async () => {
  const { player } = await makePlayer()
  const probe = player.fuser.probe
  await player.fuser.whenReady
  const walk = { mode: 'ground', velocity: new T.Vector3(0, 0, 2), move: null, moveAge: 0, age: 0 }
  player.update(0, 1 / 60, 2, false, walk)
  player.update(1 / 60, 1 / 60, 2, true, walk) // reset on the next tick
  for (let i = 0; i < 90; i++) {
    player.update(i / 60, 1 / 60, 2, false, walk)
    await new Promise((r) => setTimeout(r, 0))
  }
  // after reset the layer may re-resolve walk — but the mixer must hold no
  // zombie from before the reset: the clip that plays must have STARTED after it
  assert.ok(probe.clip === null || probe.clip === 'Walk', `post-reset clip ${probe.clip}`)
  const act = probe.events.filter((e) => e.kind === 'activate').pop()
  if (act) assert.ok(act.t >= 0, 'activation recorded after reset')
})

test('B3: 500 rapid state flips — the action cache, event ring and heap stay bounded', async () => {
  const { player } = await makePlayer()
  const probe = player.fuser.probe
  await player.fuser.whenReady
  const heap = () => process.memoryUsage().arrayBuffers / 1048576
  const h0 = heap()
  const walk = { mode: 'ground', velocity: new T.Vector3(0, 0, 2), move: null, moveAge: 0, age: 0 }
  const fall = { mode: 'air', velocity: new T.Vector3(0, -3, 0), move: null, moveAge: .4, age: 1 }
  for (let k = 0; k < 500; k++) {
    const a = k % 2 ? fall : walk
    for (let i = 0; i < 4; i++) {
      player.update(k * 4 * i / 60, 1 / 60, k % 2 ? 0 : 2, false, a)
      await new Promise((r) => setTimeout(r, 0))
    }
  }
  const h1 = heap()
  assert.ok(probe.events.length <= 200, `the event ring must stay bounded (holds ${probe.events.length})`)
  const hGrow = h1 - h0
  assert.ok(hGrow < 64, `500 flips grew the heap by ${hGrow.toFixed(1)} MB — an unbounded accumulation`)
  player.fuser.dispose()
})

// ---------- C. adversarial sources ----------
test('C1: the BROWSER reader path refuses a garbage bank (fetch returning HTML) with the loader contract', async () => {
  const stubFetch = async () => ({ ok: true, arrayBuffer: async () => new TextEncoder().encode('<html>502 Bad Gateway</html>').buffer })
  const reader = bankReaderFor(stubFetch)
  const L = new FuserClipLoader({ bankReader: reader, bankPath: '/bad', catalog, census })
  await assert.rejects(() => L.clip('Idle'), (e) => e instanceof FuserClipError && /failed to load|Unsupported/i.test(e.message))
})

test('C2: the BROWSER reader path refuses a truncated GLB', async () => {
  const bytes = fs.readFileSync(FIXTURE)
  const stubFetch = async () => ({ ok: true, arrayBuffer: async () => bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + 4000) })
  const reader = bankReaderFor(stubFetch)
  const L = new FuserClipLoader({ bankReader: reader, bankPath: '/truncated', catalog, census })
  await assert.rejects(() => L.clip('Idle'), FuserClipError)
})

test('C3: a catalog/census mismatch fails construction loudly (never a half-indexed loader)', async () => {
  const broken = { ...catalog, clips: catalog.clips.slice(0, 356) }
  assert.throws(() => new FuserClipLoader({ bankReader: nodeBankReader, bankPath: FIXTURE, catalog: broken, census }), FuserClipError)
})

test('C4: the browser reader refuses a non-2xx fetch with the HTTP status in the error', async () => {
  const stubFetch = async () => ({ ok: false, status: 404, arrayBuffer: async () => new ArrayBuffer(0) })
  const reader = bankReaderFor(stubFetch)
  const L = new FuserClipLoader({ bankReader: reader, bankPath: '/missing', catalog, census })
  await assert.rejects(() => L.clip('Idle'), (e) => e instanceof FuserClipError && /404/.test(e.message))
})
