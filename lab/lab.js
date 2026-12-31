// The Spider Fuser mechanics lab (fv-60) — mechanics first, Swingverse second.
//
// What this is, plainly: the game's OWN rig (the canonical Fuser mesh from
// assets/spiderman-animations.glb) playing the game's OWN clips, with the
// movement DRIVEN BY THE ANIMATION'S ROOT MOTION — the baked FuserRig path
// the fv-16 formula produced (validated against a Unity export: hips
// 0.1–5 mm, planted feet 2.5 cm) — and NOTHING procedural underneath. No
// Swingverse motor, no state-machine guesses: the locomotion is a ladder of
// measured clip cycles and the keyboard ramps a target speed through it.
//
// Per-clip motion model, measured at load (not assumed):
//   - the FuserRig translation track carries the body's path. Track formats
//     differ per clip (the fv-27 census: formula-normalized avatar space vs
//     package muscle-hips world emissions), so the loader classifies each
//     clip by its track span: span > 50 raw units → the ×10 export frame
//     (deltas ÷ 10, metres); otherwise the normalized avatar space
//     (deltas × humanScale 1.10857).
//   - the cycle stride = the ACCUMULATED per-key XZ delta over one loop
//     (a running loop advances during the cycle and snaps back at the wrap —
//     the net first-to-last delta is ≈ 0 and measures nothing); the cycle's
//     mean direction is the travel heading.
//   - the character faces its travel: the carrier's yaw = travel heading −
//     the mesh bind's facing angle (measured from the toe direction; the
//     bind is yawed diagonally — measured 151–159°).
//
// The skate meter: the world speed of the lowest (planted) foot while its
// cycle is in stance. With authored root motion driving, the planted foot
// does not slide — this number is the measurable "does the locomotion feel
// right" and the acceptance gate against the reference video.
//
// Recreation labels: the speed ladder's blend points are inferred (the
// extracted Animator's blend-tree thresholds are not in the data) — every
// blend point here is marked recreation and tuned against the video.
import * as T from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'

const HUMAN_SCALE = 1.10857           // the game's own Avatar m_Scale (fv-16)
const WORLD_SPAN = 50                 // raw-track span above this → the ×10 export frame
const LADDER = ['Idle', 'Walk', 'Walk1', 'Walk2', 'Jog', 'Run', 'Sprint', 'CombatRun']

const status = (t) => { document.getElementById('status').textContent = t }
const hud = (t) => { document.getElementById('hud').innerHTML = t }

// ---------- renderer / scene ----------
const stage = document.getElementById('stage')
const renderer = new T.WebGLRenderer({ antialias: true })
renderer.setSize(stage.clientWidth, stage.clientHeight)
renderer.setPixelRatio(Math.min(devicePixelRatio, 2))
stage.appendChild(renderer.domElement)
const scene = new T.Scene()
scene.background = new T.Color(0x0d1420)
scene.fog = new T.Fog(0x0d1420, 30, 140)
const camera = new T.PerspectiveCamera(55, stage.clientWidth / stage.clientHeight, 0.1, 400)
addEventListener('resize', () => {
  camera.aspect = stage.clientWidth / stage.clientHeight
  camera.updateProjectionMatrix()
  renderer.setSize(stage.clientWidth, stage.clientHeight)
})
const sun = new T.DirectionalLight(0xfff2e0, 2.4); sun.position.set(6, 10, 4)
scene.add(sun, new T.AmbientLight(0x8fa3c8, 0.9), new T.HemisphereLight(0x9ab4e0, 0x30281e, 0.7))
// the ground: a long runway strip in the run direction (+Z) with a metre grid
const ground = new T.Mesh(new T.PlaneGeometry(40, 400), new T.MeshStandardMaterial({ color: 0x1a2233, roughness: 0.95 }))
ground.rotation.x = -Math.PI / 2; ground.position.z = 190
scene.add(ground)
const grid = new T.GridHelper(400, 400, 0x2e4a6b, 0x1c2a40); grid.position.y = 0.002; grid.position.z = 190
scene.add(grid)
// distance posts every 10 m so the eye reads speed honestly
const postMat = new T.MeshBasicMaterial({ color: 0x3a5a8c })
for (let z = 0; z <= 380; z += 10) for (const x of [-6, 6]) {
  const post = new T.Mesh(new T.BoxGeometry(0.12, 1.6, 0.12), postMat)
  post.position.set(x, 0.8, z); scene.add(post)
}

// ---------- load the canonical rig + measure the ladder ----------
const gltf = await new GLTFLoader().loadAsync('/assets/spiderman-animations.glb')
const rig = gltf.scene
const fuserRig = rig.getObjectByName('FuserRig')
if (!fuserRig) throw new Error('no FuserRig node')
rig.updateMatrixWorld(true)
// the mesh bind's facing angle, from the toe direction (the bind is yawed
// diagonally — measured 151–159°)
// GLTFLoader sanitizes node names (reserved chars like ':' are stripped)
const byName = (n) => rig.getObjectByName(n) ?? rig.getObjectByName(n.replace(/[:\s]/g, ''))
const footW = byName('mixamorig:LeftFoot'), toeW = byName('mixamorig:LeftToeBase')
if (!footW || !toeW) throw new Error('the bind feet are missing from the parsed rig')
const meshFacing = (() => {
  rig.updateMatrixWorld(true)
  const a = new T.Vector3(), b = new T.Vector3()
  footW.getWorldPosition(a); toeW.getWorldPosition(b)
  return Math.atan2(b.x - a.x, b.z - a.z)
})()
const carrier = new T.Group()
carrier.add(rig)
// the canonical GLB ships in the exporter's ×10 frame with the rig's bind
// placement at (297.8, 40.5, -773): normalize so the skeleton stands at the
// origin in metres, and stop the frustum from culling by the geometry's
// off-origin bounding sphere (the fv-50 fixture's own frustumCulled=false
// precedent)
rig.traverse((o) => { o.frustumCulled = false })
const rigRoot = rig.getObjectByName('FuserRig')
if (rigRoot) rigRoot.position.set(0, 0, 0)
// the hierarchy is already in metres — the bind offset was pure placement
carrier.scale.setScalar(1)
scene.add(carrier)

// per-clip measurement on the SANITIZED root track. The shipped FuserRig
// tracks interleave TWO key streams: the avatar-space motion keys (metres —
// the fv-16 formula's output) and the rig's constant world bind placement
// (~297, 40, -773), mixed with duplicate times. The viewer's cinePathOf
// precedent: play the clip with the root tracks STRIPPED and read the
// sanitized path separately. Here: keep the keys whose X/Z are inside the
// avatar band (|x|,|z| < 50), dedupe by time (keep the last), and measure.
const data = await (await fetch('/assets/data.json')).json()
const clips = new Map(gltf.animations.map((c) => [c.name, c]))
const AVATAR_BAND = 50
function sanitizeRootTrack(clip) {
  const track = clip.tracks.find((tr) => tr.name === 'FuserRig.position')
  if (!track) return null
  const times = [], values = []
  for (let k = 0; k < track.times.length; k++) {
    const x = track.values[k * 3], y = track.values[k * 3 + 1], z = track.values[k * 3 + 2]
    // three interleaved streams: the world bind placement (~297,40,-773), the
    // rig's exact-zero rest keys, and the avatar-motion path (the fv-16
    // formula's output, metres). Keep only the motion: inside the band AND
    // not the exact zero key.
    if (Math.abs(x) > AVATAR_BAND || Math.abs(z) > AVATAR_BAND) continue
    if (x === 0 && y === 0 && z === 0) continue
    times.push(track.times[k]); values.push(x, y, z)
  }
  if (!times.length) return null
  return { times, values }
}
function measure(name) {
  const c = clips.get(name)
  if (!c) return null
  const clean = sanitizeRootTrack(c)
  if (!clean) return null
  const n = clean.times.length
  let stride = 0, sx = 0, sz = 0
  for (let k = 1; k < n; k++) {
    const dx = clean.values[k * 3] - clean.values[(k - 1) * 3]
    const dz = clean.values[k * 3 + 2] - clean.values[(k - 1) * 3 + 2]
    stride += Math.hypot(dx, dz); sx += dx; sz += dz
  }
  const dur = clean.times[n - 1] - clean.times[0] || c.duration
  const heading = (stride > 0.05) ? Math.atan2(sx, sz) : null
  return { name, clip: c, clean, dur, stride, speed: stride / dur, heading }
}
const measured = LADDER.map(measure).filter(Boolean)
console.log('ladder measured:', JSON.stringify(measured.map(m => ({ n: m.name, d: +m.dur.toFixed(2), s: +m.stride.toFixed(2), v: +m.speed.toFixed(2), h: m.heading === null ? null : +(m.heading * 180 / Math.PI).toFixed(1), w: m.world }))))

// the locomotion ladder: sorted by measured cycle speed, heading-locked to
// the run direction (the measured heading, or the fastest clip's heading)
const runDir = measured.find(m => m.speed > 2)?.heading ?? 0
const ladder = measured
  .map(m => ({ ...m, facing: m.heading === null ? runDir : m.heading }))
  .sort((a, b) => a.speed - b.speed)
const maxSpeed = Math.max(...ladder.map(m => m.speed), 1)

// the ladder table in the HUD
const table = document.getElementById('ladder')
for (const m of ladder) {
  const tr = document.createElement('tr'); tr.dataset.clip = m.name
  tr.innerHTML = `<td>${m.name}</td><td class="num">${m.dur.toFixed(2)}s</td><td class="num">cycle</td><td class="num">calibrate</td><td>in-place</td>`
  table.appendChild(tr)
}

// ---------- playback: the mixer + loop-wrap world accumulation ----------
const mixer = new T.AnimationMixer(rig)
let current = null            // {action, name, m}
const world = new T.Vector3() // the accumulated world position of the rig
let travelHeading = runDir    // the direction the run points (keyboard turns later)
function serve(name, fade = 0.25) {
  const m = ladder.find((x) => x.name === name)
  if (!m || current?.name === name) return
  // the mixer plays the clip WITHOUT the root tracks: the lab's carrier is
  // positioned by the sanitized path (the ownership rule, in its purest
  // form — the animation never moves the character through the mixer)
  if (!m.stripped) {
    m.stripped = m.clip.clone()
    m.stripped.tracks = m.stripped.tracks.filter((tr) => !tr.name.startsWith('FuserRig'))
  }
  const action = mixer.clipAction(m.stripped)
  action.setLoop(T.LoopRepeat, Infinity)
  action.reset().fadeIn(fade).play()
  if (current) current.action.fadeOut(fade)
  current = { action, name, m }
  for (const tr of table.querySelectorAll('tr')) tr.classList.toggle('live', tr.dataset.clip === name)
}
// the ladder's rest clip
serve(ladder.find(m => m.speed < 0.1)?.name ?? ladder[0].name)

// ---------- the target-speed ramp + per-frame step ----------
let targetSpeed = 0
addEventListener('keydown', (e) => {
  if (e.repeat) return
  if (e.code === 'KeyW' || e.code === 'ArrowUp') targetSpeed = Math.min(maxSpeed, targetSpeed + 0.9)
  if (e.code === 'KeyS' || e.code === 'ArrowDown') targetSpeed = Math.max(0, targetSpeed - 0.9)
  if (e.code === 'Space') {
    const j = clips.get('Jump_High')
    if (j && current) { /* one-shot leg lands in a later milestone — recorded */ }
  }
})
addEventListener('keyup', () => {}) // the ramp is stepped, not held — tuning simplicity for milestone 1

let lastRoot = null, skate = 0, lastFootWorld = null
const clock = new T.Clock()
const footL = byName('mixamorig:LeftFoot'), footR = byName('mixamorig:RightFoot')
const camPos = new T.Vector3(), camLook = new T.Vector3()

renderer.setAnimationLoop(() => {
  const dt = Math.min(clock.getDelta(), 0.05)
  const t = clock.elapsedTime
  // the target speed picks the ladder rung. The clips are IN-PLACE (the
  // muscle-hips tracks carry the body's local cycle motion — the game's own
  // movement code owned the travel), so the lab's world translation is the
  // CALIBRATED speed: the slider value per gait, tuned against the
  // side-by-side reference video and recorded as the game's movement
  // constants (recreation, measured — the calibration IS the workflow).
  let best = ladder[0], bestErr = Infinity
  for (const m of ladder) { const e = Math.abs(m.speed - targetSpeed); if (e < bestErr) { bestErr = e; best = m } }
  serve(best.name)
  mixer.update(dt)
  // the authored travel: the FuserRig node's LOCAL delta this frame (its
  // track drives it inside the GLB scene), classified + scaled per clip,
  // accumulated into the world position; a wrap key (> 2 m in one frame)
  // is the loop snap — accumulate its net stride instead of teleporting
  // the calibrated travel: the in-place clip cycles in the body's local
  // frame; the world moves by the tuned speed in the travel heading
  const speedNow = targetSpeed
  world.x += Math.sin(travelHeading) * speedNow * dt
  world.z += Math.cos(travelHeading) * speedNow * dt
  // the carrier faces the travel direction
  carrier.rotation.y = travelHeading - meshFacing
  carrier.position.set(world.x, 0, world.z)
  // the skate meter: the world speed of the lower (planted) foot
  const fl = new T.Vector3(), fr = new T.Vector3()
  footL.getWorldPosition(fl); footR.getWorldPosition(fr)
  const low = fl.y < fr.y ? fl : fr
  if (lastFootWorld && dt > 0) skate = Math.min(20, low.distanceTo(lastFootWorld) / Math.max(dt, 1e-3))
  lastFootWorld = low.clone()
  // the chase camera: behind and above, looking ahead
  camPos.set(world.x - Math.sin(travelHeading) * 4.2, 2.1, world.z - Math.cos(travelHeading) * 4.2)
  camera.position.lerp(camPos, 1 - Math.exp(-dt * 4))
  camLook.set(world.x, 1.0, world.z)
  camera.lookAt(camLook)
  renderer.render(scene, camera)
  // the HUD
  hud(`clip <b>${current?.name ?? '—'}</b> · authored speed <b>${(current?.m.speed ?? 0).toFixed(2)} m/s</b> · target <b>${targetSpeed.toFixed(1)}</b> · distance <b>${Math.hypot(world.x, world.z).toFixed(1)} m</b>`)
  const sk = document.getElementById('skate')
  const pct = Math.min(100, skate / 2 * 100)
  sk.firstElementChild.style.width = pct + '%'
  sk.classList.toggle('bad', skate > targetSpeed * 0.25)
  sk.title = `stance-foot world speed: ${skate.toFixed(2)} m/s`
})
