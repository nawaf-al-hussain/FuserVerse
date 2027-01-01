// The Spider Fuser open-world swing lab (fv-60/62/63) — v4: THE PROVEN PLAYBACK.
//
// The owner's correction: the reverse engineering is done and PROVEN — the
// SpideyReverseEng viewer plays every animation correctly on the canonical
// rig. So the lab now runs THE VIEWER'S OWN PLAYBACK, not a reconstruction:
// the canonical library GLB (49 MB, block-served — the asset host's per-file
// cap cannot carry it whole; the lab fetches the parts and parses the
// concatenated buffer), the game's own Fuser rig with its mixamorig bones,
// and the full 344-clip library — every style, end and fail clip the
// mechanic names resolves, nothing mapped, nothing reconstructed.
//
// The two movement authorities, exactly as the viewer splits them:
//   - GROUNDED: the locomotion clips play (the muscle-hips in-place cycles —
//     the fv-27 finding) and the world travel is the CALIBRATED gait speed
//     (fv-61's instrument: the skate meter).
//   - SWING: the decompile-faithful FuserSwing mechanic (lab/swing-core.js —
//     the statement-for-statement port) owns the body path via the pose-only
//     clips (ALL position tracks stripped — the viewer's poseOnlyClip
//     convention), the parabola chase moves the root, the release is the
//     FinalForce impulse, the fall is the re-passed integrator.
// The anchor staging is simplified (the game picks webPoint from level
// geometry — 2,853 FuserZipPoints) and disclosed; everything else is the
// decompile or the proven playback.
import * as T from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { createSwingMechanic } from './swing-core.js'
import { createFuserMovement, createJumpState, STATE, clamp01 } from './movement-core.js'

const status = (t) => { document.getElementById('status').textContent = t }
const hudEl = document.getElementById('hud')

// ---------- the scene: Starfall-City-like towers over a street grid ----------
const stage = document.getElementById('stage')
const renderer = new T.WebGLRenderer({ antialias: true })
renderer.setSize(stage.clientWidth, stage.clientHeight)
renderer.setPixelRatio(Math.min(devicePixelRatio, 2))
stage.appendChild(renderer.domElement)
const scene = new T.Scene()
scene.background = new T.Color(0x0d1420)
scene.fog = new T.Fog(0x0d1420, 80, 460)
const camera = new T.PerspectiveCamera(50, stage.clientWidth / stage.clientHeight, 0.1, 700)
addEventListener('resize', () => {
  camera.aspect = stage.clientWidth / stage.clientHeight
  camera.updateProjectionMatrix()
  renderer.setSize(stage.clientWidth, stage.clientHeight)
})
const sun = new T.DirectionalLight(0xfff2e0, 2.2); sun.position.set(40, 90, 30)
scene.add(sun, new T.AmbientLight(0x8fa3c8, 0.85), new T.HemisphereLight(0x9ab4e0, 0x28221c, 0.85))
const street = new T.Mesh(new T.PlaneGeometry(700, 700), new T.MeshStandardMaterial({ color: 0x151c2a, roughness: 0.95 }))
street.rotation.x = -Math.PI / 2; scene.add(street)
const grid = new T.GridHelper(700, 140, 0x24344e, 0x18233a); grid.position.y = 0.01; scene.add(grid)
// fv-64: THE REAL CITY — the game's own Starfall City geometry
// (Combined_Mesh_(root_scene) 1-4, extracted with the RE repo's web kit)
status('loading Starfall City…')
const towers = []
try {
  for (let i = 0; i < 4; i++) {
    const cityGltf = await loader.loadAsync('/lab-assets/city/city-' + i + '.glb')
    const cityPart = cityGltf.scene
    cityPart.traverse((o) => { o.frustumCulled = false })
    scene.add(cityPart)
    cityPart.traverse((o) => {
      if (o.isMesh) {
        o.geometry.computeBoundingBox()
        const bb = o.geometry.boundingBox.clone().applyMatrix4(o.matrixWorld)
        const h = bb.max.y - bb.min.y
        if (h > 12 && bb.max.y > 12) towers.push({ x: (bb.min.x + bb.max.x) / 2, z: (bb.min.z + bb.max.z) / 2, w: bb.max.x - bb.min.x, d: bb.max.z - bb.min.z, h: bb.max.y, top: bb.max.y })
      }
    })
  }
  console.log('city towers registered:', towers.length)
} catch (e) {
  console.warn('the city GLBs failed, procedural fallback: ' + e.message)
  const towerMat = new T.MeshStandardMaterial({ color: 0x1e2a40, roughness: 0.85, metalness: 0.15 })
  for (let gx = -3; gx <= 3; gx++) for (let gz = -3; gz <= 3; gz++) {
    if (gx === 0 && gz === 0) continue
    const h = 26 + Math.random() * 46
    const x = gx * 54, z = gz * 54
    const tower = new T.Mesh(new T.BoxGeometry(14, h, 14), towerMat)
    tower.position.set(x, h / 2, z); scene.add(tower)
    towers.push({ x, z, w: 14, d: 14, h, top: h })
  }
}

// ---------- the canonical library, block-served ----------
status('loading the canonical library (49 MB, block-served)…')
const manifest = await (await fetch('/glb/manifest.json')).json()
const parts = []
for (const part of manifest.parts) {
  const res = await fetch(part.url)
  if (!res.ok) throw new Error('HTTP ' + res.status + ' for ' + part.url)
  parts.push(new Uint8Array(await res.arrayBuffer()))
}
const total = new Uint8Array(manifest.total)
let off = 0
for (const p of parts) { total.set(p, off); off += p.length }
if (off !== manifest.total) throw new Error('block reassembly length mismatch')
const loader = new GLTFLoader()
const gltf = await loader.parseAsync(total.buffer, '')
const rig = gltf.scene
const animations = gltf.animations
// the canonical GLB ships the suit AND the props: PizzaBag (the red box) and
// the WebWings glider (they belong to the pizza/glide mechanics — the wings
// return with the glide leg). The lab plays Spider-Man: hide the props.
rig.traverse((o) => {
  if ((o.isMesh || o.isSkinnedMesh) && o.name !== 'Spider Fuser' && /PizzaBag|WingGlide|WebWings/i.test(o.name)) o.visible = false
})
rig.traverse((o) => { o.frustumCulled = false })
status(`the canonical rig + ${animations.length} authentic clips loaded`)
window.__labRig = rig  // the mesh-probe hook
const byName = new Map(animations.map((a) => [a.name, a]))

// ---------- the viewer's bone mapping (findBone suffix convention) ----------
function findBone(suffix) {
  let hit = null
  rig.traverse((o) => { if (hit || !o.name) return; if (o.name.endsWith(suffix) && o.isBone) hit = o })
  return hit
}
const bones = {
  hips: findBone('Hips'),
  handL: findBone('LeftHand'), handR: findBone('RightHand'),
  armL: findBone('LeftArm'), armR: findBone('RightArm'),
  foreL: findBone('LeftForeArm'), foreR: findBone('RightForeArm'),
  shoulderL: findBone('LeftShoulder'), shoulderR: findBone('RightShoulder'),
  spine: findBone('Spine'), spine1: findBone('Spine1'),
}
if (!bones.hips || !bones.handL) throw new Error('the canonical rig is missing its bones')
// the viewer's display normalization, ported exactly (the fv-16/framing
// contract): the bones-trust bbox (the bind offset makes the geometry
// bounds useless — viewer/swing.html bboxSmart), scale to the 1.7-unit
// showcase box, re-center with the feet on the carrier floor. The whole
// model transforms uniformly, so the skinned bind stays consistent and the
// mechanic's world math lands in metres.
rig.updateMatrixWorld(true)
{
  const geom = new T.Box3().setFromObject(rig)
  const bb = new T.Box3()
  rig.traverse((o) => { if (o.isBone) bb.expandByPoint(o.getWorldPosition(new T.Vector3())) })
  bb.min.y -= (bb.max.y - bb.min.y) * 0.03
  const size = bb.getSize(new T.Vector3())
  const center = bb.getCenter(new T.Vector3())
  const psc = 1.7 / Math.max(size.x, size.y, size.z, 1e-9)
  rig.scale.multiplyScalar(psc)
  rig.position.set(-center.x * psc, -bb.min.y * psc, -center.z * psc)
}
rig.updateMatrixWorld(true)
const carrier = new T.Group()
carrier.add(rig)
scene.add(carrier)

// ---------- the pose-only convention (the viewer's proven playback) ----------
const poseCache = new Map()
function poseOnlyClip(clip) {
  if (poseCache.has(clip.name)) return poseCache.get(clip.name)
  const c = clip.clone()
  c.tracks = c.tracks.filter((tr) => !tr.name.endsWith('.position'))
  c.duration = clip.duration
  poseCache.set(clip.name, c)
  return c
}

// ---------- the mechanic ----------
const hasClip = (n) => byName.has(n)
const swing = createSwingMechanic({ hasClip })
const K = swing.K
const mech = swing.mech

// ---------- the web visuals ----------
const tetherLine = new T.Line(new T.BufferGeometry().setFromPoints([new T.Vector3(), new T.Vector3()]),
  new T.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.95 }))
scene.add(tetherLine)
const anchorMarker = new T.Mesh(new T.OctahedronGeometry(0.28), new T.MeshBasicMaterial({ color: 0xe6b422 }))
scene.add(anchorMarker)
const dropLine = new T.Line(new T.BufferGeometry().setFromPoints([new T.Vector3(), new T.Vector3()]),
  new T.LineDashedMaterial({ color: 0xe6b422, transparent: true, opacity: 0.3, dashSize: 0.3, gapSize: 0.3 }))
scene.add(dropLine)

// ---------- the state machine (mechSt — the viewer's phase machine, open world) ----------
// fv-67: THE REAL MOVEMENT MODEL. The ground and the air are ONE integrator
// now — FuserMovement::UpdateMovement (lab/movement-core.js, the verbatim port
// of the decompile). The body moves along its facing at Jog/Sprint/Swim speed
// times the Animator "Speed" parameter; the input turns the facing; _gravity is
// the vertical velocity; the jump is charge-on-hold / launch-on-release; the
// landing clip comes from the decompile's own selection. The traversal speed
// (FuserController::UpdateTraversalSpeed, also ported verbatim) now feeds the
// gravity falloff curve instead of the ground speed.
const GROUND_Y = 0.9                       // the carrier's root height standing on the street
const fuser = {
  State: STATE.Normal, isGrounded: true, isJumpHold: false, isJumping: false, isRolling: false,
  isQuickZip: false, isFalling: false, isFallingBack: false, isZapTop: false, isWallCrash: false,
  isPointLaunch: false, isFighting: false, isDodging: false, isHurting: false, isDiving: false,
  forceRoll: false, isSwingEnd: false, dontMove: false, interiorMode: false, cutsceneMode: false,
  isInWater: false, TraversalSpeed: 1.0, TraversalSpeedNormalized: 0.0, fallTimer: 0,
}
const animParams = { Speed: 0, Lean: 0, Hold: 0, AirTime: 0, Swing: 0, FallBack: 0 }
const mechSt = {
  phase: 'move', search: 0,
  root: new T.Vector3(0, GROUND_Y, 0), vy: 0, vel: new T.Vector3(),
  mirror: false, falling: false, isFallingBack: false,
  airTime: 0, peakSpeed: 0, swingTravel: 0, lastBackTangent: null,
  cooldownUntil: 0, rigYaw: 0, yawFix: 0,
  styleName: null, endName: null, clipDur: 0,
  swingStartY: 0, endPlayTime: 0, rigQ: null, landT: null, landName: null, airClip: null, airClipTime: 0,
  impactShake: 0, jumped: false,
}
const jumpState = createJumpState()
const mv = createFuserMovement({
  fuser,
  anim: {
    getFloat: (n) => animParams[n] ?? 0,
    setFloat: (n, v) => { animParams[n] = v },
    play: (name) => { const r = resolveClip(name); if (!r) return false; playClip(r, { loop: false, fade: 0 }); if (AIR_CLIPS.has(name)) { mechSt.airClip = name; mechSt.airClipTime = 0 } if (LAND_CLIPS.has(name)) { mechSt.landT = 0; mechSt.landName = name; mechSt.airClip = null } return true },
    crossFade: (name, t) => { const r = name === 'Null_Air' ? null : resolveClip(name); if (r) playClip(r, { loop: false, fade: t }) },
    isTagPlayingAbs: () => false,
    setLayerWeight: () => {},
    getBool: (n) => !!animParams[n], setBool: (n, v) => { animParams[n] = v },
    stateNormalizedTime: () => (mechSt.landT ?? mechSt.airClipTime / Math.max(1e-3, byName.get(resolveClip(mechSt.airClip))?.duration ?? 1)),
  },
  body: {
    get forward() { return { x: Math.sin(mechSt.rigYaw), z: Math.cos(mechSt.rigYaw) } },
    rotateTowards(targetYaw, maxRad) {
      let d = targetYaw - mechSt.rigYaw
      d = Math.atan2(Math.sin(d), Math.cos(d))
      mechSt.rigYaw += Math.max(-maxRad, Math.min(maxRad, d))
    },
    move(dx, dy, dz) {
      mechSt.root.x += dx; mechSt.root.y += dy; mechSt.root.z += dz
      if (mechSt.root.y <= GROUND_Y) { mechSt.root.y = GROUND_Y; if (mv._gravity < 0) mv._gravity = 0 }
    },
    inverseTransformDirection(v) {
      const c = Math.cos(-mechSt.rigYaw), s = Math.sin(-mechSt.rigYaw)
      return { x: v.x * c + v.z * s, y: v.y, z: -v.x * s + v.z * c }
    },
  },
  ground: { get height() { return Math.max(0, GROUND_Y - mechSt.root.y) } },
  skills: { jumpMultiplier: 1.0, jumpHoldLevel: 1, powerJumpLevel: 0 },
})
// The decompile names clips this build of the library does not carry. Each
// fallback is the same-role clip that IS in the library (data.json catalog);
// nothing is re-timed or re-targeted.
const CLIP_FALLBACK = {
  'Jump_Front': 'Jump_High', 'Jump_Hold': 'Jump_Charge', 'Land_Impact': 'Land',
  'Roll_Land': 'Land', 'Fall_Loop': 'Fall', 'Point Launch': 'PointLaunch', 'Run': 'CombatRun',
}
const resolveClip = (name) => hasClip(name) ? name : (CLIP_FALLBACK[name] && hasClip(CLIP_FALLBACK[name]) ? CLIP_FALLBACK[name] : null)
const AIR_CLIPS = new Set(['Jump_Front', 'Jump_High', 'Jump_Charge', 'Jump_Hold', 'Air', 'Fall', 'Fall_Loop', 'Point Launch'])
const LAND_CLIPS = new Set(['Land', 'LandAdd', 'Roll_Land', 'Roll_Land_Back', 'Land_Impact'])
const updateTraversalSpeed = (dt) => mv.updateTraversalSpeed(dt)

// ---------- the mixer + the clip serving ----------
const mixer = new T.AnimationMixer(rig)
let currentAct = null, currentName = null, endPlayTime = 0
function playClip(name, { loop = true, fade = 0.2 } = {}) {
  const clip = byName.get(name)
  if (!clip) return null
  const act = mixer.clipAction(poseOnlyClip(clip))
  act.setLoop(loop ? T.LoopRepeat : T.LoopOnce, loop ? Infinity : 1)
  act.clampWhenFinished = !loop
  act.reset().fadeIn(fade).play()
  if (currentAct && currentAct !== act) currentAct.fadeOut(fade)
  currentAct = act; currentName = name
  if (!loop) endPlayTime = 0
  return act
}

// ---------- input (the game's own semantics: InputManager.Run / Jump_State) ----------
// WASD / arrows move (the left stick) · Shift = Run (a held button, as in the
// game) · Space = Jump — press starts the charge, hold extends it, release
// launches (Jump_State 1 / 2 / 3) · E or the right mouse button = the web
// (hold to swing, release to let go)
const keysDown = {}
let webHeld = false
let releaseRequested = false
addEventListener('keydown', (e) => {
  if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code)) e.preventDefault()
  if (e.repeat) return
  keysDown[e.code] = true
  if ((e.code === 'KeyE') && mechSt.phase !== 'swing') { webHeld = true; jumpQueuedWeb() }
})
addEventListener('keyup', (e) => {
  keysDown[e.code] = false
  if (e.code === 'KeyE') { webHeld = false; if (mechSt.phase === 'swing') releaseRequested = true }
})
stage.addEventListener('pointerdown', (e) => { if (e.button === 2 && mechSt.phase !== 'swing') { webHeld = true; jumpQueuedWeb() } })
addEventListener('pointerup', (e) => { if (e.button === 2) { webHeld = false; if (mechSt.phase === 'swing') releaseRequested = true } })
stage.addEventListener('contextmenu', (e) => e.preventDefault())
function jumpQueuedWeb() { mechSt.search = 0.99; mechSt.cooldownUntil = Math.min(mechSt.cooldownUntil, performance.now() / 1000) }
const isRun = () => !!(keysDown['ShiftLeft'] || keysDown['ShiftRight'])
const isJumpDown = () => !!keysDown['Space']
function readInput() {
  const f = (keysDown['KeyW'] || keysDown['ArrowUp'] ? 1 : 0) - (keysDown['KeyS'] || keysDown['ArrowDown'] ? 1 : 0)
  const s = (keysDown['KeyD'] || keysDown['ArrowRight'] ? 1 : 0) - (keysDown['KeyA'] || keysDown['ArrowLeft'] ? 1 : 0)
  if (!f && !s) return { dir: new T.Vector3(0, 0, 1), mag: 0 }
  const camF = new T.Vector3(); camera.getWorldDirection(camF); camF.y = 0; camF.normalize()
  const camR = new T.Vector3(1, 0, 0).applyQuaternion(camera.quaternion); camR.y = 0; camR.normalize()
  const dir = camF.multiplyScalar(f).addScaledVector(camR, s).normalize()
  return { dir, mag: 1 }
}

// ---------- the anchor staging (simplified — disclosed) ----------
function stageAnchor() {
  const fwd = new T.Vector3(Math.sin(mechSt.rigYaw), 0, Math.cos(mechSt.rigYaw))
  let best = null, bestD = Infinity
  for (const t of towers) {
    const top = new T.Vector3(t.x, t.h, t.z)
    const to = top.clone().sub(mechSt.root)
    const d = to.length()
    if (d > 6 && d < 48 && to.clone().setY(0).normalize().dot(fwd) > 0.45 && top.y > mechSt.root.y + 3) {
      if (d < bestD) { bestD = d; best = top }
    }
  }
  const anchor = best ? best.clone().add(new T.Vector3(0, 2, 0))
    : mechSt.root.clone().addScaledVector(fwd, 9).setY(mechSt.root.y + K.groundOffset + K.ctor.tetherLength + 2)
  anchor.y = Math.max(anchor.y, mechSt.root.y + 4)
  return anchor
}

// ---------- attach / release (the viewer's flow, open world) ----------
const V3 = (x=0,y=0,z=0)=>new T.Vector3(x,y,z)
function doAttach() {
  const pick = swing.pickRandomStyle(mechSt.falling, mechSt.isFallingBack, mechSt.styleName)
  const swingClip = byName.get(pick.name)
  if (!swingClip) return
  mechSt.styleName = swingClip.name
  // the anchor: staged ahead at the decompile heights (the ground floor
  // hitY+2+5 plus one ctor tether — the viewer's own staged-anchor recipe)
  const fwd = new T.Vector3(Math.sin(mechSt.rigYaw), 0, Math.cos(mechSt.rigYaw))
  const anchor = mechSt.root.clone().addScaledVector(fwd, 7)
  anchor.y = Math.max(mechSt.root.y + K.groundOffset + K.groundMargin + K.ctor.tetherLength + 1, anchor.y)
  const hand = (bones.handR || bones.hips).getWorldPosition(new T.Vector3())
  const lateral = new T.Vector3().subVectors(anchor, hand).dot(new T.Vector3(Math.cos(mechSt.rigYaw), 0, -Math.sin(mechSt.rigYaw)))
  mechSt.mirror = lateral > 0
  mech.assist = 0
  const hipsW = bones.hips.getWorldPosition(new T.Vector3())
  swing.startSwingMechanism(hipsW, anchor, mechSt.mirror)
  swing.calibrateSpeedCurve(pick.entry, mech.phase, swingClip.duration)
  mechSt.swingStartY = mechSt.root.y
  mechSt.swingTravel = 0; mechSt.peakSpeed = 0
  playClip(swingClip.name, { loop: true })
  mechSt.phase = 'swing'
  fuser.State = STATE.Swinging
  mechSt.landT = null; mechSt.landName = null; mechSt.airClip = null
  webFade = 1
}
let webFade = 1
function endSwing(fullEnd) {
  mech.on = false
  let endName = null
  if (fullEnd) {
    const entry = swing.STYLE_DATA.find((e) => e.clip === mechSt.styleName) || swing.STYLE_DATA[0]
    const avail = entry.ends.filter((e) => hasClip(e[0]))
    const chosen = avail.length ? avail[Math.floor(Math.random() * avail.length)] : null
    endName = chosen ? chosen[0] : (hasClip('SwingFailMid') ? 'SwingFailMid' : 'Fall_Loop')
  } else {
    const camF = new T.Vector3(); camera.getWorldDirection(camF)
    const rootF = new T.Vector3(Math.sin(mechSt.rigYaw), 0, Math.cos(mechSt.rigYaw))
    endName = swing.swingEndNatural(camF, rootF, mechSt.mirror)
    if (!hasClip(endName)) endName = 'SwingFailMid'
    mechSt.isFallingBack = false
  }
  mechSt.endName = endName
  fuser.TraversalSpeed = Math.min(10, fuser.TraversalSpeed + 0.5)
  mechSt.cooldownUntil = performance.now() / 1000 + K.endCdAny
  const camF = new T.Vector3(); camera.getWorldDirection(camF)
  const rootF = new T.Vector3(Math.sin(mechSt.rigYaw), 0, Math.cos(mechSt.rigYaw))
  const impulse = swing.finalForce(camF, rootF, mechSt.lastBackTangent || new T.Vector3(0, 0, -1), Math.max(0, Math.min(1, mech.swingFloat)) * 7 + 3)
  // the release hands its impulse to the movement model exactly as the game
  // does (FuserSwing writes movement.force and movement._gravity)
  mv.force.x = impulse.x; mv.force.y = 0; mv.force.z = impulse.z
  mv._gravity = impulse.y
  mechSt.vel.copy(impulse); mechSt.vy = impulse.y
  playClip(endName, { loop: false })
  mechSt.phase = 'end'; endPlayTime = 0
  fuser.State = STATE.SwingEnd
  mv.forceFall()
  mechSt.clipDur = byName.get(endName)?.duration ?? 0
}

// ---------- the grip hands (world positions for the mechanic) ----------
function gripHandWorld(g) {
  const b = g === 'left' ? bones.handL : bones.handR
  return b.getWorldPosition(new T.Vector3())
}

// ---------- the frame loop: the phase machine (the viewer's, open world) ----------
let skate = 0, lastFootWorld = null
const clock = new T.Clock()
const camPos = new T.Vector3(), camLook = new T.Vector3()
const footProbes = ['LeftFoot', 'RightFoot', 'LeftToeBase', 'RightToeBase'].map(findBone).filter(Boolean)

function mechFrame(dt) {
  const now = performance.now() / 1000
  const inp = readInput()
  switch (mechSt.phase) {
    case 'move': {
      // FuserController::Update — UpdateMovement, then UpdateOverall, then the
      // traversal speed, every frame, grounded or not
      fuser.isGrounded = mechSt.root.y <= GROUND_Y + 1e-3
      if (fuser.isGrounded && fuser.State === STATE.Air) fuser.State = STATE.Normal
      if (!fuser.isGrounded && fuser.State === STATE.Normal) fuser.State = STATE.Air
      const stick = { x: inp.dir.x * inp.mag, y: inp.dir.z * inp.mag }
      // the Jump press while grounded starts the hold. The game's setter for
      // Fuser.isJumpHold lives in a class outside the exported set (the
      // controller hands InputManager.Jump() to the wall-crawl and zip
      // systems); the rule here is read off the hold state machine itself
      // (Jump / JumpReset / JumpHoldReset all treat a grounded press as the
      // hold's start)
      const js = jumpState.update(isJumpDown())
      if (js === 1 && fuser.isGrounded && fuser.State === STATE.Normal && !fuser.isJumpHold && !fuser.isHurting) fuser.isJumpHold = true
      const before = mv._gravity
      const wasLaunched = mv.launched
      mv.launched = null; mv.landed = null
      mv.updateMovement(inp.mag > 0 ? inp.dir : { x: 0, y: 0, z: 0 }, stick, isRun(), js, false, dt)
      mv.updateOverall(dt)
      mv.updateTraversalSpeed(dt)
      fuser.isSwingEnd = false
      if (mv.launched) { mechSt.jumped = true; mechSt.airTime = 0; fuser.isFalling = false; mechSt.landT = null; mechSt.landName = null }
      if (mv.landed) {
        mechSt.jumped = false
        if (mv.impact) { mechSt.impactShake = 0.35; mv.impact = false }
      }
      // the Layer 1 clip flow (the tables): Jump_* → Air · Air → Fall when the
      // vertical velocity is clearly down · Fall → Fall_Loop @0.76 ·
      // Fall_Loop → Air when rising — the game drives "Fall" from an animator
      // bool that is not in the exported tables; the velocity rule is a
      // recreation that matches the visible behaviour
      const vy = mv._gravity
      const cur = mechSt.airClip
      if (cur && !mechSt.landT) {
        const clip = byName.get(resolveClip(cur))
        const nt = clip ? (mechSt.airClipTime / clip.duration) : 1
        const falling = vy < -0.6
        if (cur === 'Jump_Front' && nt >= 0.76) setAirClip('Air')
        else if (cur === 'Jump_High' && nt >= 0.90) setAirClip('Air')
        else if (cur === 'Jump_Charge' && nt >= 0.76) setAirClip('Air')
        else if (cur === 'Air' && falling) setAirClip('Fall')
        else if (cur === 'Fall' && nt >= 0.76) setAirClip('Fall_Loop')
        else if (cur === 'Fall_Loop' && !falling) setAirClip('Air')
        mechSt.airClipTime += dt
      }
      // the landing clip plays once, then the blend returns (Layer 0: Land →
      // Locomotion @0.59; the other landing clips exit at their end)
      if (mechSt.landT != null) {
        const exit = mechSt.landName === 'Land' ? 0.59 : 1.0
        mechSt.landT += dt / Math.max(1e-3, byName.get(resolveClip(mechSt.landName))?.duration ?? 1)
        if (mechSt.landT >= exit) { mechSt.landT = null; mechSt.landName = null }
      } else if (!mechSt.airClip && mechSt.phase === 'move' && !fuser.isJumpHold) locomotionBlend(mv, dt)
      // during a jump hold the hold pose owns the body (the game plays it on
      // the air layer over an Idle-weighted base); the lab's single mixer
      // simply skips the blend while the hold is active
      if (fuser.isJumpHold) {
        for (const act of Object.values(LOCO_ACTIONS)) act.setEffectiveWeight(0)
      } else if (!mechSt.airClip && mechSt.landT == null && mechSt.phase === 'move') {
        for (const [key, act] of Object.entries(LOCO_ACTIONS)) if (!act.isRunning()) act.setEffectiveWeight(0)
      }
      // the web attaches ONLY while the player holds the web button
      if (webHeld && now >= mechSt.cooldownUntil) {
        mechSt.search += K.searchInc
        if (mechSt.search >= 1) { mechSt.search = 0; doAttach() }
      }
      void before; void wasLaunched
      break
    }
    case 'swing': {
      if (!mech.on) break
      // the game's own speed property (FuserController.Velocity, decompiled):
      // Swinging state → speed = clamp01(GetFloat("Swing")) × 7 + 3 — the
      // swing's speed range [3, 10] matches the traversal cap exactly. The
      // hand-chase speed stays the mechanic's internal measure.
      animParams.Swing = Math.max(0, Math.min(1, mech.swingFloat))
      const charSpeed = animParams.Swing * 7 + 3
      const hand = gripHandWorld(mech.grip)
      mech.speed = mech.prevHand.distanceTo(hand) / Math.max(dt, 1e-4)
      mechSt.peakSpeed = Math.max(mechSt.peakSpeed, mech.speed)
      const out = swing.swingMechanism(hand, mechSt.vy, dt, inp.dir, inp.mag)
      mech.prevHand.copy(hand)
      mechSt.root.add(new T.Vector3(out.dx, out.dy, out.dz))
      mechSt.vy = out.dy / dt
      mechSt.swingTravel += Math.hypot(out.dx, out.dz)
      mechSt.lastBackTangent = out.back ? out.back.clone() : mechSt.lastBackTangent
      // the facing: the decompile's Slerp(root, rot, swingLerp*7*dt), the
      // viewer's yawFix folded in
      mechSt.rigQ ??= new T.Quaternion()
      mechSt.rigQ.slerp(mech.rot, Math.max(0, Math.min(1, mech.swingLerp * 7 * dt)))
      const reul = new T.Euler().setFromQuaternion(mechSt.rigQ, 'YXZ')
      mechSt.rigYaw = reul.y + (mechSt.yawFix || 0)
      if (mechSt.root.y < 0.45) { mechSt.root.y = 0.45; if (mechSt.vy < 0) mechSt.vy = 0 }
      const skill01 = Math.max(0, Math.min(1, fuser.TraversalSpeed / 3))
      const thresh = K.skillBase + K.skillK * skill01
      if (!mech.fullEnd && mech.rev >= thresh) { mech.fullEnd = 1; mech.graceEnd = now + K.graceCooldown }
      if (mech.fullEnd && now >= mech.graceEnd) endSwing(true)
      else if (releaseRequested || !webHeld) { releaseRequested = false; endSwing(false) }
      break
    }
    case 'end': {
      // SwingEnd (State 0x80): UpdateMovement returns early in the game, so the
      // end clip plays while UpdateOverall carries the release impulse (the
      // force vector dumps at 1.5/s falling / 0.75/s otherwise). The game's
      // swing code integrates the vertical velocity through this state; the
      // lab integrates _gravity with the same -15 × falloff the movement uses.
      fuser.State = STATE.SwingEnd
      fuser.isGrounded = mechSt.root.y <= GROUND_Y + 1e-3
      mv.updateForce(dt)
      if (!fuser.isGrounded) mv._gravity += dt * -15.0 * mv.fallOff(fuser.TraversalSpeedNormalized)
      mechSt.root.y += mv._gravity * dt
      if (mechSt.root.y <= GROUND_Y) { mechSt.root.y = GROUND_Y; landFromAir(); break }
      if (mv._gravity < -0.6) fuser.isFalling = true
      mv.updateTraversalSpeed(dt)
      endPlayTime += dt
      const exit = mechSt.endName && /^(SwingFail|SwingCut)/.test(mechSt.endName) ? 0.85 : 1.0
      if (endPlayTime >= mechSt.clipDur * exit || mv._gravity < -12) {
        // the end state is over: the air/ground integrator takes over with the
        // impulse it already holds
        mechSt.phase = 'move'
        fuser.State = fuser.isGrounded ? STATE.Normal : STATE.Air
        fuser.isSwingEnd = true
        mechSt.rigQ = null
        mechSt.airClip = mv._gravity < -0.6 ? 'Fall' : 'Air'; mechSt.airClipTime = 0
        if (resolveClip(mechSt.airClip)) playClip(resolveClip(mechSt.airClip), { loop: mechSt.airClip === 'Air', fade: 0.15 })
      }
      break
    }
  }
}
// the landing from the air states (swing end / fall): the decompile's landing
// block runs inside UpdateMovement on the next grounded frame; the lab hands
// it the flags it needs
function landFromAir() {
  if (!mv.landTrigger) mv.landTrigger = true
  mechSt.phase = 'move'
  fuser.State = STATE.Normal
  mechSt.rigQ = null
  mechSt.airClip = null
  fuser.isFalling = false
}
// the air clip flow helper (the Layer 1 tables)
function setAirClip(name) {
  mechSt.airClip = name
  mechSt.airClipTime = 0
  const r = resolveClip(name); if (r) playClip(r, { loop: name === 'Air' || name === 'Fall_Loop', fade: 0.15 })
}
// the Locomotion blend: the Speed-driven mix of Idle/Walk/Run/Sprint. The
// blend bands are recreation (the tree internals are not in the exported
// tables) — tuned against the reference video; the traversal speed is the
// decompile's Speed parameter.
const LOCO_ACTIONS = {}
// The Locomotion blend (Layer 0's Speed-driven tree). The game feeds the
// Animator "Speed" parameter (0..2: the stick magnitude, doubled while Run is
// held) into a blend tree whose thresholds are not in the exported tables.
// RECREATION, speed-matched instead of guessed: the clips are mixed so the
// feet travel at the body's real ground speed (JogSpeed 2.0 → mostly Walk,
// SprintSpeed 9.0 → Sprint). The band centres are the clips' measured natural
// gait speeds (fv-61: Walk 1.6, CombatRun 4.5, Sprint 8.0 m/s).
const LOCO_BANDS = [
  { clip: 'Idle', at: 0.0 },
  { clip: 'Walk', at: 1.6 },
  { clip: 'CombatRun', at: 4.5 },
  { clip: 'Sprint', at: 8.0 },
]
function locomotionBlend(mv, dt) {
  const speed = (fuser.isGrounded ? (isRun() ? mv.SprintSpeed : mv.JogSpeed) : mv.SprintSpeed) * clamp01(animParams.Speed)
  const bands = LOCO_BANDS.filter((b) => hasClip(b.clip))
  let seg = 0
  for (let i = 0; i < bands.length - 1; i++) if (speed >= bands[i].at) seg = i
  const c0 = bands[seg].at, c1 = bands[Math.min(bands.length - 1, seg + 1)].at
  const t = c1 > c0 ? Math.max(0, Math.min(1, (speed - c0) / (c1 - c0))) : 0
  for (const b of bands) {
    const key = 'loco|' + b.clip
    if (!LOCO_ACTIONS[key]) {
      const act = mixer.clipAction(poseOnlyClip(byName.get(b.clip)))
      act.setLoop(T.LoopRepeat, Infinity)
      act.play()
      act.setEffectiveWeight(0)
      LOCO_ACTIONS[key] = act
    }
  }
  for (const [key, act] of Object.entries(LOCO_ACTIONS)) {
    const name = key.split('|')[1]
    const w = name === bands[seg].clip ? 1 - t : name === bands[Math.min(bands.length - 1, seg + 1)].clip ? t : 0
    act.setEffectiveWeight(w)
    if (w > 0) { currentAct = act; currentName = name }
  }
  // the clip rate follows the ground speed so the feet do not skate
  const gait = bands[seg].at + (c1 - c0) * t
  for (const [key, act] of Object.entries(LOCO_ACTIONS)) act.timeScale = gait > 0.05 ? Math.max(0.6, Math.min(1.6, speed / gait)) : 1
}

// ---------- the web visuals + the camera + the HUD ----------
function drawWeb() {
  const targetFade = (mechSt.phase === 'swing' && mech.on) ? 1 : 0
  webFade += (targetFade - webFade) * 0.18
  const show = mech.on && webFade > 0.02
  tetherLine.visible = dropLine.visible = anchorMarker.visible = show
  if (show) {
    const hand = gripHandWorld(mech.grip)
    tetherLine.geometry.setFromPoints([hand, mech.tetherPos])
    anchorMarker.position.copy(mech.tetherPos)
    dropLine.geometry.setFromPoints([mech.tetherPos.clone(), new T.Vector3(mech.tetherPos.x, 0, mech.tetherPos.z)])
    dropLine.computeLineDistances()
  }
}

const skEl = document.getElementById('skate')
const HUD = () => hudEl.innerHTML =
  `phase <b>${mechSt.phase}</b>${mechSt.phase === 'swing' ? ` · clip <b>${mechSt.styleName ?? '—'}</b> · swingFloat <b>${mech.swingFloat.toFixed(2)}</b>` : ` · <b>${fuser.isGrounded ? 'grounded' : 'air'}</b> · Speed param <b>${animParams.Speed.toFixed(2)}</b> · clip <b>${mechSt.landName ?? mechSt.airClip ?? currentName ?? '—'}</b>`} · ` +
  `vy <b>${mv._gravity.toFixed(1)}</b> m/s · traversal <b>${fuser.TraversalSpeed.toFixed(1)}</b>` +
  ` · position <b>${mechSt.root.x.toFixed(0)}, ${mechSt.root.y.toFixed(1)}, ${mechSt.root.z.toFixed(0)}</b>` +
  `<br><span class="note">WASD move · Shift run · Space jump (hold to charge, release to launch) · E / right-click web (hold)</span>` +
  (fuser.isJumpHold ? ` · <b>charging ${(Math.max(0, Math.min(1, (mv._jumpCooldown - mv.JumpHoldStart) / mv.JumpHoldTime)) * 100).toFixed(0)}%</b>` : '')

let groundLastPos = new T.Vector3()
renderer.setAnimationLoop(() => {
  const dt = Math.min(clock.getDelta(), 0.05)
  mechFrame(dt)
  mixer.update(dt)
  carrier.position.copy(mechSt.root)
  carrier.rotation.y = mechSt.rigYaw
  // the skate meter: the ground gait's calibration instrument (the feet ride
  // the legs; the lowest of the four is the planted one)
  const feetWorld = footProbes.map((b) => b.getWorldPosition(new T.Vector3()))
  if (feetWorld.length) {
    const low = feetWorld.reduce((a, b) => a.y < b.y ? a : b)
    if (mechSt.phase === 'move' && fuser.isGrounded && lastFootWorld && dt > 0) skate = Math.min(30, low.distanceTo(lastFootWorld) / Math.max(dt, 1e-3))
    lastFootWorld = low.clone()
  }
  const camYaw = mechSt.rigYaw
  const height = mechSt.phase === 'move' && fuser.isGrounded ? 2.2 : 3.2
  camPos.set(mechSt.root.x - Math.sin(camYaw) * 5.5, mechSt.root.y + height, mechSt.root.z - Math.cos(camYaw) * 5.5)
  camera.position.lerp(camPos, 1 - Math.exp(-dt * 4))
  if (mechSt.impactShake > 0) {
    mechSt.impactShake -= dt
    const a = Math.max(0, mechSt.impactShake) * 0.25
    camera.position.x += (Math.random() - 0.5) * a; camera.position.y += (Math.random() - 0.5) * a
  }
  camLook.set(mechSt.root.x, mechSt.root.y + 1.1, mechSt.root.z)
  camera.lookAt(camLook)
  drawWeb()
  renderer.render(scene, camera)
  HUD()
  skEl.firstElementChild.style.width = Math.min(100, skate / 3 * 100) + '%'
  skEl.classList.toggle('bad', mechSt.phase === 'move' && fuser.isGrounded && skate > (isRun() ? mv.SprintSpeed : mv.JogSpeed) * 0.35)
  skEl.title = `stance-foot world speed: ${skate.toFixed(2)} m/s (the ground gait calibration)`
  void groundLastPos
})
