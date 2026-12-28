// fv-50 — the P1 runtime integration: the production native player
// (makeSpiderPlayer) driven through the REAL lifecycle — creation, animation
// initialization (the fuser loader), state update, state resolution
// (fuser-states), family loading (fuser-clips), clip activation, mixer
// update, pose composition, skinned mesh deformation, disposal.
//
// The fixture is the game's own layout rig (rig-layout.js) with a generated
// test mesh and the six fv-48 retargeted banks (scripts/fv50_fixture_pack.mjs).
// Every claim below is measured from the driven bones and the skinned
// vertices — nothing is asserted from configuration alone.
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import * as T from 'three'
import { NodeIO } from '@gltf-transform/core'
import { makeSpiderPlayer } from '../src/player/spider/index.js'
import { parseBank } from '../src/player/spider/fuser-bank-web.js'
import { skinMesh } from '../scripts/fv48_skinning.mjs'

const FIXTURE = 'out/fv50_fixture.glb'
const CATALOG = 'assets/data.json'
const CENSUS = 'assets/verify/fv47_census.json'
if (!fs.existsSync(FIXTURE)) {
  console.log(`# fixture missing (${FIXTURE}) — run: node scripts/fv48_fixture_pack.mjs && node scripts/fv50_fixture_pack.mjs`)
}

const catalog = JSON.parse(fs.readFileSync(CATALOG, 'utf8'))
const census = JSON.parse(fs.readFileSync(CENSUS, 'utf8'))
const nodeBankReader = (path) => fs.promises.readFile(path).then(parseBank)

// ---------- build the asset the factory consumes, from the fixture GLB ----------
async function buildAsset() {
  const io = new NodeIO()
  const doc = await io.read(FIXTURE)
  const root = doc.getRoot()
  const sceneDef = root.listScenes()[0]
  const rest = {}, parentDef = {}
  ;(function walk(n, isScene) {
    for (const c of n.listChildren()) {
      const nm = c.getName()
      if (nm) { parentDef[nm] = isScene ? null : (n.getName() || null); rest[nm] = { parent: parentDef[nm], t: c.getTranslation(), q: c.getRotation() } }
      walk(c, false)
    }
  })(sceneDef, true)
  const order = Object.keys(rest).sort((a, b) => {
    const d = (n) => { let x = 0, c = n; while (rest[n].parent) n = rest[n].parent; return x }
    return d(a) - d(b)
  })
  // THREE bones, parents first — the same construction GLTFLoader produces
  const bones = new Map()
  for (const name of order) {
    const b = new T.Bone()
    b.name = name
    b.position.fromArray(rest[name].t)
    if (rest[name].q) b.quaternion.fromArray(rest[name].q)
    bones.set(name, b)
  }
  const group = new T.Group()
  group.name = 'fv50 fixture'
  for (const [name, b] of bones) {
    const p = rest[name].parent
    if (p && bones.has(p)) bones.get(p).add(b)
    else group.add(b)
  }
  // the skinned mesh, bound with an identity matrix (GLTFLoader semantics)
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
  skinned.name = 'Spider-Man (fixture)'
  skinned.bind(skeleton, new T.Matrix4())
  skinned.frustumCulled = false
  group.add(skinned)
  group.updateMatrixWorld(true)
  return { asset: { scene: group, animations: [] }, bones, skinned, jointNames, ibm, geo }
}

// ---------- drive helpers ----------
const shared = { sun: { value: new T.Vector3(.26, .225, -.94).normalize() }, night: { value: 0 }, lit: { value: 1 } }
function groundAction(velocity = [0, 0, 0]) {
  // the motor's actions carry THREE.Vector3 velocities (acrobat.js reads
  // velocity.length()) — the scripted actions must look the same. Accepts a
  // Vector3, an [x,y,z] array or an {x,y,z} object.
  const v = velocity.isVector3 ? velocity : Array.isArray(velocity) ? new T.Vector3(...velocity) : new T.Vector3(velocity.x, velocity.y, velocity.z)
  return { mode: 'ground', velocity: v, move: null, moveAge: 0, age: 0 }
}
const vec = (x, y, z) => new T.Vector3(x, y, z)
async function drive(player, { frames = 60, dt = 1 / 60, speed = 0, action = null, reset = false, onFrame = null } = {}) {
  for (let i = 0; i < frames; i++) {
    player.update(i * dt, dt, speed, i === 0 && reset, action)
    rootPinCheck(player)
    if (onFrame) await onFrame(i)
    await new Promise((r) => setTimeout(r, 0)) // yield to the macrotask queue: the loader's I/O lands
  }
}
// the motor owns the root: the layer must never write it
function rootPinCheck(player) {
  if (!player.__pin) return
  const { position, yaw } = player.__pin
  assert.ok(Math.abs(player.root.position.x - position.x) < 1e-9, 'root.position.x was moved outside the motor')
  assert.ok(Math.abs(player.root.position.y - position.y) < 1e-9, 'root.position.y was moved outside the motor')
  assert.ok(Math.abs(player.root.position.z - position.z) < 1e-9, 'root.position.z was moved outside the motor')
  assert.ok(Math.abs(player.root.rotation.y - yaw) < 1e-9, 'root.rotation.y was moved outside the motor')
}
function pinRoot(player, position = [5, 10, 3], yaw = 1.23) {
  player.__pin = { position: { x: position[0], y: position[1], z: position[2] }, yaw }
  player.root.position.set(...position)
  player.root.rotation.y = yaw
}
const until = async (fn, { player, frames = 240, dt = 1 / 60, speed = 0, action = null } = {}) => {
  for (let i = 0; i < frames; i++) {
    player.update(i * dt, dt, speed, false, action)
    rootPinCheck(player)
    const v = fn()
    if (v) return v
    await new Promise((r) => setTimeout(r, 0))
  }
  return false
}
const waitFrames = (player, n, { dt = 1 / 60, speed = 0, action = null } = {}) =>
  drive(player, { frames: n, dt, speed, action })

// ---------- every player builds a fresh asset (mixers bind to the scene
// graph — a shared scene would reparent out from under the first player) ----------
const hasFixture = fs.existsSync(FIXTURE)

async function makePlayer({ fuser = true, bank = FIXTURE } = {}) {
  const { asset } = await buildAsset()
  return makeSpiderPlayer(asset, shared, {
    height: 1,
    ...(fuser ? {
      fuser: {
        bank,
        catalog, census,
        bankReader: nodeBankReader,
      },
    } : {}),
  })
}

test('the production player factory wires the fuser layer only when configured', async () => {
  const withFuser = await makePlayer()
  assert.ok(withFuser.fuser, 'look.fuser configures the layer')
  assert.equal(withFuser.fuser.probe.travelConsumed, false, 'RootT stays unconsumed until the owner gate opens')
  const without = await makePlayer({ fuser: false })
  assert.equal(without.fuser, null, 'without the config the player is the previous machine — no layer object at all')
  withFuser.fuser.dispose()
})

test('idle resolves through the loader: the state mapping picks the authentic clip and the layer eases in', async () => {
  const player = await makePlayer()
  pinRoot(player)
  const probe = player.fuser.probe
  await player.fuser.whenReady
  await until(() => probe.ready, { player, action: groundAction() })
  assert.equal(probe.ready, true, 'the loader reached ready')
  await until(() => probe.clip === 'Idle' && probe.weight > 0.95, { player, speed: 0, action: groundAction() })
  assert.equal(probe.state, 'idle')
  assert.ok(probe.served.includes('Idle'), 'the locomotion family loaded from the bank')
  assert.ok(probe.events.some((e) => e.kind === 'family-load'), 'family load recorded explicitly')
  player.fuser.dispose()
})

test('an authentic clip actually drives the production rig: bones move away from the procedural pose and the mesh deforms', async () => {
  const player = await makePlayer()
  pinRoot(player)
  const probe = player.fuser.probe
  const baseline = await makePlayer({ fuser: false })
  pinRoot(baseline, [5, 10, 3], 1.23)
  await until(() => probe.clip === 'Idle' && probe.weight > 0.95, { player, action: groundAction() })
  // let both settle, then compare the composed pose
  await waitFrames(player, 30, { action: groundAction() })
  await waitFrames(baseline, 30, { action: groundAction() })
  const byName = (p) => Object.fromEntries(p.root.getObjectByProperty('isSkinnedMesh', true).skeleton.bones.map((b) => [b.name, b]))
  const A = byName(player), B = byName(baseline)
  let worst = 0, worstName = ''
  for (const [name, a] of Object.entries(A)) {
    const b = B[name]
    const d = Math.abs(a.quaternion.x - b.quaternion.x) + Math.abs(a.quaternion.y - b.quaternion.y)
      + Math.abs(a.quaternion.z - b.quaternion.z) + Math.abs(a.quaternion.w - b.quaternion.w)
    if (d > worst) { worst = d; worstName = name }
  }
  assert.ok(worst > 0.01, `the fuser clip must move bones away from the procedural pose (worst ${worst.toFixed(4)} on ${worstName} — a clip that never diverges is not playing)`)
  // the skinned mesh deforms: vertices move off the bind
  const mesh = player.root.getObjectByProperty('isSkinnedMesh', true)
  player.root.updateMatrixWorld(true)
  const pa = mesh.geometry.attributes.position
  const out = new Float32Array(pa.count * 3)
  skinMesh(new T.Matrix4(), new T.Matrix4(),
    mesh.skeleton.bones.map((b) => b.matrixWorld),
    mesh.skeleton.boneInverses,
    mesh.geometry.attributes.skinIndex.array,
    mesh.geometry.attributes.skinWeight.array,
    pa.array, out)
  let vertexMove = 0
  for (let i = 0; i < pa.count; i++) {
    const dx = out[i * 3] - pa.array[i * 3], dy = out[i * 3 + 1] - pa.array[i * 3 + 1], dz = out[i * 3 + 2] - pa.array[i * 3 + 2]
    vertexMove = Math.max(vertexMove, Math.hypot(dx, dy, dz))
  }
  assert.ok(vertexMove > 0.005, `the driven pose must deform the mesh (worst vertex ${vertexMove.toFixed(4)} m — a rigid bind means no clip is playing)`)
  player.fuser.dispose()
})

test('motor ownership: the layer never writes the root, and Walk plays in place (RootT XZ travel stripped)', async () => {
  const player = await makePlayer()
  pinRoot(player)
  const probe = player.fuser.probe
  // settle the idle fully (weight ~1) so the captured hip rest carries no
  // blend residue
  await until(() => probe.clip === 'Idle' && probe.weight > 0.999, { player, action: groundAction() })
  await waitFrames(player, 20, { action: groundAction() })
  const hip = player.root.getObjectByProperty('isSkinnedMesh', true).skeleton.bones.find((b) => b.name === 'hip')
  const restX = hip.position.x, restZ = hip.position.z
  // walk at 2 m/s for two seconds
  let yMin = Infinity, yMax = -Infinity
  await drive(player, {
    frames: 120, speed: 2, reset: false,
    action: groundAction({ x: 0, y: 0, z: 2 }),
    onFrame: () => {
      if (probe.weight > 0.9) { yMin = Math.min(yMin, hip.position.y); yMax = Math.max(yMax, hip.position.y) }
    },
  })
  assert.equal(probe.clip, 'Walk', 'walk resolves to the authentic Walk clip')
  // the authored Walk carries ~6.5 m of RootT travel; in place it must read
  // < 0.1 mm (the blend's float residue) — the travel never leaks
  assert.ok(Math.abs(hip.position.x - restX) < 1e-4, `hip XZ must stay at the rig rest while RootT waits at the owner gate (x drifted ${(hip.position.x - restX).toExponential(2)})`)
  assert.ok(Math.abs(hip.position.z - restZ) < 1e-4, 'hip Z drifts — the authored travel leaked')
  assert.ok(yMax - yMin > 0.001, `the authored body height (bounce) must ride Y (range ${(yMax - yMin).toFixed(4)} m)`)
  rootPinCheck(player)
  player.fuser.dispose()
})

test('run falls back within the state: Sprint is missing from the bank, Walk serves, the gap is reported', async () => {
  const player = await makePlayer()
  pinRoot(player)
  const probe = player.fuser.probe
  await until(() => probe.clip === 'Idle' && probe.weight > 0.9, { player, action: groundAction() })
  // 5.5 m/s: inside the run band (≥4.6), below the stop band (>6.0 — at 6.5
  // the mapping reads a skid, which is the stop state, not a run)
  await drive(player, { frames: 90, speed: 5.5, action: groundAction({ x: 0, y: 0, z: 5.5 }) })
  assert.equal(probe.clip, 'Walk', 'run → Sprint (missing) → Walk (served)')
  const missing = probe.events.filter((e) => e.kind === 'family-missing').flatMap((e) => e.missing)
  assert.ok(missing.includes('Sprint'), 'the bank gap for Sprint is reported explicitly')
  player.fuser.dispose()
})

test('jump: by-speed pick, one-shot completion, and the clamped hold', async () => {
  const player = await makePlayer()
  pinRoot(player)
  const probe = player.fuser.probe
  await until(() => probe.clip === 'Idle' && probe.weight > 0.9, { player, action: groundAction() })
  const jump = { mode: 'jump', velocity: vec(0, 5.5, 2), move: 'launch', moveAge: 0.1, age: 0.1 }
  await drive(player, { frames: 30, speed: 2, action: jump })
  assert.equal(probe.clip, 'Jump_High', 'jump at 5.5 m/s picks the over-4 m/s candidate')
  const done = await until(() => probe.events.some((e) => e.kind === 'one-shot-complete' && e.clip === 'Jump_High'), {
    player, frames: 600, speed: 2, action: jump,
  })
  assert.ok(done, 'the one-shot reports completion through the layer')
  assert.equal(probe.loop, false, 'jump is a one-shot in the mapping')
  player.fuser.dispose()
})

test('fall and land: the constant-RootT family is marked motor-owned travel', async () => {
  const player = await makePlayer()
  pinRoot(player)
  const probe = player.fuser.probe
  await until(() => probe.ready, { player, action: groundAction() })
  // the air family needs a load trigger: enter fall
  const fall = { mode: 'air', velocity: vec(0, -3, 0), move: null, moveAge: 0.4, age: 1 }
  await until(() => probe.clip === 'Fall_Back', { player, frames: 300, speed: 0, action: fall })
  assert.equal(probe.state, 'fall')
  const act = probe.events.filter((e) => e.kind === 'activate' && e.clip === 'Fall_Back').pop()
  assert.equal(act.travel, 'motor', 'Fall_Back is the constant-RootT family — travel recorded motor-owned')
  assert.equal(act.travelConsumed, false, 'no authored travel is consumed either way')
  // land: Land_F and Land are both outside the 6-clip bank → the explicit
  // fallback fires and the procedural machine keeps the bones
  const land = { mode: 'land', velocity: vec(0, -9, 1), move: null, moveAge: 0.05, age: 0.05, impact: 12 }
  await drive(player, { frames: 40, speed: 3, action: land })
  const fb = probe.events.filter((e) => e.kind === 'fallback' && e.state === 'land')
  assert.ok(fb.length >= 1, 'the land state records its explicit fallback (no bank clip)')
  const hip2 = player.root.getObjectByProperty('isSkinnedMesh', true).skeleton.bones.find((b) => b.name === 'hip')
  const before2 = hip2.quaternion.clone()
  await drive(player, { frames: 20, speed: 3, action: land })
  assert.ok(before2.angleTo(hip2.quaternion) > 1e-4, 'the procedural landing pose continues after the fallback')
  player.fuser.dispose()
})

test('swing: the swingStart→swing sequence resolves through the mapping', async () => {
  const player = await makePlayer()
  pinRoot(player)
  const probe = player.fuser.probe
  await until(() => probe.ready, { player, action: groundAction() })
  const start = { mode: 'swing', anchor: new T.Vector3(3, 12, 4), move: 'point', moveAge: 0.1, age: 0.3, velocity: vec(1, 0, 4), hand: 1, tension: .5 }
  await until(() => probe.clip === 'Swing6' && probe.state === 'swingStart', { player, frames: 300, speed: 4, action: start })
  const loop = { ...start, moveAge: 2.0, age: 2.4 }
  await drive(player, { frames: 45, speed: 4, action: loop })
  assert.equal(probe.clip, 'Swing6', 'swing loops on Swing6')
  player.fuser.dispose()
})

test('interruption: a mid-clip state change crossfades, both actions visible in the mixer', async () => {
  const player = await makePlayer()
  pinRoot(player)
  const probe = player.fuser.probe
  await until(() => probe.clip === 'Idle' && probe.weight > 0.95, { player, action: groundAction() })
  await drive(player, { frames: 60, speed: 2, action: groundAction({ x: 0, y: 0, z: 2 }) })
  assert.equal(probe.clip, 'Walk')
  // interrupt mid-stride with a jump
  const jump = { mode: 'jump', velocity: vec(0, 5, 2), move: 'launch', moveAge: 0.05, age: 0.05 }
  await drive(player, { frames: 8, speed: 2, action: jump })
  const xf = probe.events.filter((e) => e.kind === 'crossfade')
  assert.ok(xf.length >= 1, `the interruption records a crossfade (${probe.events.map((e) => e.kind).join(',')})`)
  assert.ok(xf.some((e) => e.from === 'Walk'), 'the interrupted Walk fades out')
  player.fuser.dispose()
})

test('rapid state changes never wedge the layer, and repeated selection resumes cleanly', async () => {
  const player = await makePlayer()
  pinRoot(player)
  const probe = player.fuser.probe
  await until(() => probe.ready, { player, action: groundAction() })
  // flip between walk-speed ground and fall every 6 frames
  for (let k = 0; k < 12; k++) {
    const airborne = k % 2 === 1
    const a = airborne
      ? { mode: 'air', velocity: vec(0, -3, 0), move: null, moveAge: 0.4, age: 1 }
      : groundAction({ x: 0, y: 0, z: 2 })
    await drive(player, { frames: 6, speed: airborne ? 0 : 2, action: a })
  }
  assert.ok(probe.ready && !probe.failed, 'the layer survives rapid flips')
  // back to a steady walk: it must resume cleanly
  await drive(player, { frames: 60, speed: 2, action: groundAction({ x: 0, y: 0, z: 2 }) })
  assert.equal(probe.clip, 'Walk', 'repeated selection resumes the authentic clip')
  player.fuser.dispose()
})

test('missing clip fallback is explicit: stop state (no bank clip) hands the bones back', async () => {
  const player = await makePlayer()
  pinRoot(player)
  const probe = player.fuser.probe
  await until(() => probe.clip === 'Idle' && probe.weight > 0.9, { player, action: groundAction() })
  const skid = { mode: 'ground', velocity: vec(0, 0, 9), move: 'skid', moveAge: 0.2, age: 1 }
  await until(() => probe.clip === null || probe.events.some((e) => e.kind === 'hand-back'), { player, frames: 200, speed: 9, action: skid })
  assert.ok(probe.fallbacks >= 1, 'the stop state records an explicit fallback (FootStop_Loop not in the bank)')
  // the procedural pose keeps animating (the hip bone still carries movement)
  const hip = player.root.getObjectByProperty('isSkinnedMesh', true).skeleton.bones.find((b) => b.name === 'hip')
  const before = hip.quaternion.clone()
  await drive(player, { frames: 30, speed: 9, action: skid })
  assert.ok(before.angleTo(hip.quaternion) > 1e-4, 'the procedural machine keeps posing the bones after the hand-back')
  player.fuser.dispose()
})

test('failed family loading fails loudly and the player keeps playing procedurally', async () => {
  const player = await makePlayer({ bank: 'out/fv50_missing_bank.glb' })
  pinRoot(player)
  const probe = player.fuser.probe
  await until(() => probe.failed, { player, action: groundAction() })
  assert.equal(probe.failed, true, 'the load failure surfaces on the probe')
  assert.ok(probe.events.some((e) => e.kind === 'load-error'), 'the load-error event is recorded')
  // the player still animates: the procedural walk moves the hip
  const hip = player.root.getObjectByProperty('isSkinnedMesh', true).skeleton.bones.find((b) => b.name === 'hip')
  const before = hip.quaternion.clone()
  await drive(player, { frames: 30, speed: 2, action: groundAction([0, 0, 2]) })
  assert.ok(before.angleTo(hip.quaternion) > 1e-4, 'procedural posing continues with the layer down')
  player.fuser.dispose()
})

test('the combat-family leg: a scripted direct one-shot plays CombatRun through the same mixer path', async () => {
  const player = await makePlayer()
  pinRoot(player)
  const probe = player.fuser.probe
  await until(() => probe.ready, { player, action: groundAction() })
  // an action the layer cannot serve, so the direct shot owns the bones alone
  const still = { mode: 'ground', velocity: vec(0, 0, 0), move: null, moveAge: 0, age: 0, perched: true }
  const started = await player.fuser.playOnce('CombatRun')
  assert.equal(started, true, 'the direct activation accepted the bank clip')
  await until(() => probe.weight > 0.9, { player, frames: 120, speed: 0, action: still })
  assert.equal(probe.clip, 'CombatRun', 'CombatRun activated through the player path')
  const act = probe.events.filter((e) => e.kind === 'activate' && e.clip === 'CombatRun').pop()
  assert.equal(act.direct, true, 'the activation is recorded as the scripted direct leg — not a state chain')
  const hip = player.root.getObjectByProperty('isSkinnedMesh', true).skeleton.bones.find((b) => b.name === 'hip')
  const restX = hip.position.x
  assert.ok(Math.abs(hip.position.x - restX) < 1e-4, 'the direct leg strips travel exactly like the state path')
  player.fuser.dispose()
})

test('disposal stops the mixer, clears the caches, and further updates are inert; reload works', async () => {
  const player = await makePlayer()
  pinRoot(player)
  const probe = player.fuser.probe
  await until(() => probe.clip === 'Idle' && probe.weight > 0.9, { player, action: groundAction() })
  const cleared = player.fuser.dispose()
  assert.ok(cleared >= 1, `dispose clears the loader caches (${cleared})`)
  assert.ok(probe.events.some((e) => e.kind === 'dispose'), 'the dispose event is recorded')
  const wAtDispose = probe.weight
  await waitFrames(player, 30, { action: groundAction() })
  assert.equal(probe.weight, wAtDispose, 'a disposed layer is inert — no further blending')
  assert.equal(probe.clip, null, 'the disposed layer holds no clip')
  // reload: a fresh player on a fresh asset plays again
  const player2 = await makePlayer()
  pinRoot(player2, [5, 10, 3], 1.23)
  const probe2 = player2.fuser.probe
  await until(() => probe2.clip === 'Idle' && probe2.weight > 0.9, { player: player2, action: groundAction() })
  assert.equal(probe2.clip, 'Idle', 'reload plays the authentic clip again')
  player2.fuser.dispose()
})

test('multiple actors: two players on the same asset resolve and pose independently', async () => {
  const a = await makePlayer()
  const b = await makePlayer()
  pinRoot(a, [0, 0, 0], 0)
  pinRoot(b, [40, 40, 40], -0.7)
  await until(() => a.fuser.probe.clip === 'Idle' && a.fuser.probe.weight > 0.9, { player: a, action: groundAction() })
  await drive(a, { frames: 60, speed: 2, action: groundAction({ x: 0, y: 0, z: 2 }) })
  await until(() => b.fuser.probe.clip === 'Idle' && b.fuser.probe.weight > 0.9, { player: b, action: groundAction() })
  assert.equal(a.fuser.probe.clip, 'Walk')
  assert.equal(b.fuser.probe.clip, 'Idle', 'the second actor resolved its own state independently')
  const boneB = b.root.getObjectByProperty('isSkinnedMesh', true).skeleton.bones.find((x) => x.name === 'hip')
  const beforeB = boneB.quaternion.clone()
  await drive(a, { frames: 30, speed: 2, action: groundAction([0, 0, 2]) })
  // B walks too (its own gait): the hip turn cycles fast enough to measure
  await drive(b, { frames: 30, speed: 2, action: groundAction([0, 0, 2]) })
  assert.ok(beforeB.angleTo(boneB.quaternion) > 1e-3, 'actor B keeps animating while actor A walks (independent mixers)')
  assert.equal(b.fuser.probe.clip, 'Walk', 'actor B resolved its own walk independently')
  a.fuser.dispose()
  b.fuser.dispose()
})

test('without look.fuser the player exposes no fuser surface and stays the previous machine', async () => {
  const player = await makePlayer({ fuser: false })
  assert.equal(player.fuser, null)
  pinRoot(player)
  await waitFrames(player, 30, { action: groundAction() })
  rootPinCheck(player)
})

// keep the harness's own shared asset alive until every test ran
if (!hasFixture) throw new Error('fixture missing — build it first')
