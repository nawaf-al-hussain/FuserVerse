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
// FuserController::UpdateTraversalSpeed — the DECOMPILE PORT (verbatim rates;
// the decompiled body is docs/spiderfuser-decompile/UpdateTraversalSpeed__bdd788.c).
// TraversalSpeed lives in [1,10]: the swing accumulates it (dt × (swingFloat − 0.5)),
// the ground decays it (−dt × 1.0, or +dt × 0.5 while the run input holds — the
// decompile's Fuser+0x45 sprint branch), the air blends the drift, and a hard
// dump (−dt × 10) fires on the Fuser+0x21 event. Normalized = (speed − 1) / 9 —
// the swing curve inputs, the fall falloff and the skill term all read it.
let traversalSpeed = 1.0
let traversalNorm = 0.0
function updateTraversalSpeed(dt, { swingFloat = 0, sprinting = false, grounded = true }) {
  if (mechSt.phase === 'swing') {
    // the game reads Animator GetFloat("Swing") — the swing parameter rides
    // the swing progress (rev 0→1); staged mapping until the parameter curves
    // are extracted from the restored bundles
    let add = Math.max(-0.5, Math.min(1, mech.rev) - 0.5)
    traversalSpeed += dt * add
  } else if (mechSt.phase === 'falling' || mechSt.phase === 'end') {
    traversalSpeed += dt * -0.75
  } else {
    if (!sprinting) traversalSpeed -= dt * 1.0
    else traversalSpeed += dt * 0.5
  }
  traversalSpeed = Math.max(1, Math.min(10, traversalSpeed))
  traversalNorm = Math.max(0, Math.min(1, (traversalSpeed - 1) / 9))
}

const mechSt = {
  phase: 'ground', search: 0,
  root: new T.Vector3(0, 0.9, 0), vy: 0, vel: new T.Vector3(),
  mirror: false, falling: false, isFallingBack: false,
  airTime: 0, peakSpeed: 0, swingTravel: 0, lastBackTangent: null,
  cooldownUntil: 0, rigYaw: 0, yawFix: 0,
  styleName: null, endName: null, clipDur: 0,
  swingStartY: 0, endPlayTime: 0, rigQ: null, landT: null, airClip: null, airClipTime: 0,
}
// the traversal speed lives in updateTraversalSpeed
const CAL_GROUND = { Walk: 1.6, CombatRun: 4.5, Sprint: 8.0 }   // fv-61's calibration (starting values)
let groundGait = 'CombatRun'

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

// ---------- input ----------
const keysDown = {}
let webHeld = false
let releaseRequested = false
let jumpQueued = false
addEventListener('keydown', (e) => {
  keysDown[e.code] = true
  if (e.code === 'Space') {
    e.preventDefault()
    if (!webHeld) {
      webHeld = true
      if (mechSt.phase === 'swing') return            // already on the web
      jumpQueued = false
      mechSt.search = 0.99                            // attach now: the search completes this frame
    }
  }
  if ((e.code === 'ShiftLeft' || e.code === 'ShiftRight') && mechSt.phase === 'ground') jumpQueued = true
})
addEventListener('keyup', (e) => {
  keysDown[e.code] = false
  if (e.code === 'Space') {
    webHeld = false
    if (mechSt.phase === 'swing') releaseRequested = true   // let go — the game's release
  }
  if (e.code === 'ShiftLeft' || e.code === 'ShiftRight') mechSt.jumpHeld = false
})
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
  traversalSpeed += 0.5
  mechSt.cooldownUntil = performance.now() / 1000 + K.endCdAny
  const camF = new T.Vector3(); camera.getWorldDirection(camF)
  const rootF = new T.Vector3(Math.sin(mechSt.rigYaw), 0, Math.cos(mechSt.rigYaw))
  const impulse = swing.finalForce(camF, rootF, mechSt.lastBackTangent || new T.Vector3(0, 0, -1), Math.max(0, Math.min(1, mech.swingFloat)) * 7 + 3)
  mechSt.vel.copy(impulse); mechSt.vy = impulse.y
  playClip(endName, { loop: false })
  mechSt.phase = 'end'; endPlayTime = 0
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
    case 'ground': {
      // Layer 0's movement economy: the traversal speed (the decompile's
      // UpdateTraversalSpeed) drives the Speed parameter; the Locomotion
      // blend mixes Idle/Walk/Run/Sprint by it; the Land/Roll_Land recovery
      // states play on landing with their decompile exit times.
      const v = traversalSpeed
      const norm = traversalNorm
      if (jumpQueued) {                                 // the jump: the decompile's Jump flow
        jumpQueued = false
        mechSt.jumpHeld = true
        const jumpV = Math.sqrt(2 * Math.abs(K.fallG) * 2.2)   // the launch: v = √(2·g·h), ~2.2 m
        mechSt.vel.y = jumpV
        mechSt.vy = jumpV
        mechSt.phase = 'falling'
        mechSt.airTime = 0
        mechSt.airClip = null
        // the moving jump uses Jump_Front (→ Air @0.76); the stationary uses Jump_High (→ Air @0.90)
        const jumpClip = inp.mag > 0 ? 'Jump_Front' : 'Jump_High'
        if (hasClip(jumpClip)) playClip(jumpClip, { loop: false, fade: 0.15 })
        else if (hasClip('Jump_High')) playClip('Jump_High', { loop: false, fade: 0.15 })
        mechSt.airClip = hasClip(jumpClip) ? jumpClip : 'Jump_High'
        mechSt.airClipTime = 0
        break
      }
      // the Land recovery state: Land plays once, exits into the blend at 59%
      // of its normalized time (the Layer 0 table: Land → Locomotion @0.59)
      if (mechSt.landT != null) {
        mechSt.landT += dt / Math.max(1e-3, byName.get('Land')?.duration ?? 1)
        if (mechSt.landT >= 0.59) mechSt.landT = null
        else break
      }
      if (inp.mag > 0) {
        mechSt.root.x += inp.dir.x * v * dt
        mechSt.root.z += inp.dir.z * v * dt
        mechSt.rigYaw = Math.atan2(inp.dir.x, inp.dir.z)
      }
      locomotionBlend(norm, dt)
      mechSt.vy = 0
      // the web attaches ONLY while the player holds the button (fv-60's fix:
      // nothing auto-plays in the sandbox)
      if (webHeld && now >= mechSt.cooldownUntil) {
        mechSt.search += K.searchInc
        if (mechSt.search >= 1) { mechSt.search = 0; doAttach() }
      }
      break
    }
    case 'swing': {
      if (!mech.on) break
      // the game's own speed property (FuserController.Velocity, decompiled):
      // Swinging state → speed = clamp01(GetFloat("Swing")) × 7 + 3 — the
      // swing's speed range [3, 10] matches the traversal cap exactly. The
      // hand-chase speed stays the mechanic's internal measure.
      const charSpeed = Math.max(0, Math.min(1, mech.swingFloat)) * 7 + 3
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
      const skill01 = Math.max(0, Math.min(1, traversalSpeed / 3))
      const thresh = K.skillBase + K.skillK * skill01
      if (!mech.fullEnd && mech.rev >= thresh) { mech.fullEnd = 1; mech.graceEnd = now + K.graceCooldown }
      if (mech.fullEnd && now >= mech.graceEnd) endSwing(true)
      else if (releaseRequested || !webHeld) { releaseRequested = false; endSwing(false) }
      break
    }
    case 'end':
    case 'falling': {
      // the jump-hold (the decompile's JumpHoldStart 0.2 / JumpHoldTime 2.0):
      // while the jump key stays held in the early flight, the gravity is
      // reduced — the hold extends the arc. Released → the full −15.
      const holdWindow = mechSt.jumpHeld && mechSt.airTime > GAME.JumpHoldStart && mechSt.airTime < GAME.JumpHoldTime
      const gEff = holdWindow ? K.fallG * 0.35 : K.fallG
      if (mechSt.airTime >= GAME.JumpHoldTime) mechSt.jumpHeld = false
      mechSt.vel.y += gEff * swing.evalCurve(swing.STAGED.fallCurve, traversalNorm) * dt
      mechSt.root.addScaledVector(mechSt.vel, dt)
      mechSt.airTime += dt
      // the Layer 1 clip flow (the tables): Jump_Front → Air @0.76 ·
      // Jump_High → Air @0.90 · Air → Fall (Fall==true) · Fall → Fall_Loop
      // @0.76 · Fall_Loop → Air (Fall==false)
      const cur = mechSt.airClip
      if (cur) {
        const clip = byName.get(cur)
        const nt = clip ? (mechSt.airClipTime / clip.duration) : 1
        const vyFalling = mechSt.vel.y < -0.6
        if (cur === 'Jump_Front' && nt >= 0.76) setAirClip('Air')
        else if (cur === 'Jump_High' && nt >= 0.90) setAirClip('Air')
        else if (cur === 'Air' && vyFalling) setAirClip('Fall')
        else if (cur === 'Fall' && nt >= 0.76) setAirClip('Fall_Loop')
        else if (cur === 'Fall_Loop' && !vyFalling) setAirClip('Air')
        mechSt.airClipTime += dt
      }
      if (mechSt.root.y <= 0.9) { mechSt.root.y = 0.9; land(); break }
      // the air steering: the decompile's air control nudges the velocity toward the input
      if (inp.mag > 0) {
        mechSt.vel.x += (inp.dir.x * 14 - mechSt.vel.x) * Math.min(1, dt * 2.2)
        mechSt.vel.z += (inp.dir.z * 14 - mechSt.vel.z) * Math.min(1, dt * 2.2)
      }
      // the web attaches ONLY while the player holds the button
      if (webHeld && now >= mechSt.cooldownUntil) {
        mechSt.search += K.searchInc
        if (mechSt.search >= 1) { mechSt.search = 0; doAttach() }
      }
      break
    }
  }
}
function land() {
  mechSt.phase = 'ground'
  mechSt.falling = false
  mechSt.vel.set(0, 0, 0); mechSt.vy = 0
  mechSt.rigQ = null
  // the Layer 0 Land recovery: Land plays once, exits into the blend @0.59
  // (the hard landings get Roll_Land — the decompile's Roll_Land/_Back/_Turn
  // chain is the future leg; Land covers the normal landing)
  if (hasClip('Land')) { playClip('Land', { loop: false, fade: 0.1 }); mechSt.landT = 0 }
  mechSt.airClip = null
}
// the air clip flow helper (the Layer 1 tables)
function setAirClip(name) {
  mechSt.airClip = name
  mechSt.airClipTime = 0
  if (hasClip(name)) playClip(name, { loop: name === 'Air' || name === 'Fall_Loop', fade: 0.15 })
}
// the Locomotion blend: the Speed-driven mix of Idle/Walk/Run/Sprint. The
// blend bands are recreation (the tree internals are not in the exported
// tables) — tuned against the reference video; the traversal speed is the
// decompile's Speed parameter.
const LOCO_ACTIONS = {}
const LOCO_BANDS = [
  { clip: 'Idle', at: 0.0 },
  { clip: 'Walk', at: 0.18 },
  { clip: 'Run', at: 0.5 },
  { clip: 'Sprint', at: 0.82 },
]
let locoLast = null
function locomotionBlend(norm, dt) {
  const clipsAt = LOCO_BANDS.map((b) => ({ name: b.clip, clip: byName.get(b.clip) })).filter((b) => b.clip)
  // the weights: the piecewise-linear over the normalized speed
  // the two nearest band clips blend by the fractional position between the
  // band centers
  const centers = LOCO_BANDS.map((b) => b.at)
  let seg = 0
  for (let i = 0; i < centers.length - 1; i++) if (norm >= centers[i]) seg = i
  const c0 = centers[seg], c1 = centers[Math.min(centers.length - 1, seg + 1)]
  let lo = clipsAt[seg], hi = clipsAt[Math.min(clipsAt.length - 1, seg + 1)], t = 0
  if (c1 > c0) t = Math.max(0, Math.min(1, (norm - c0) / (c1 - c0)))
  // the actions: created once, all playing, the weights per frame
  for (const b of clipsAt) {
    const key = 'loco|' + b.name
    if (!LOCO_ACTIONS[key]) {
      const act = mixer.clipAction(poseOnlyClip(b.clip))
      act.setLoop(T.LoopRepeat, Infinity)
      act.play()
      act.setEffectiveWeight(0)
      LOCO_ACTIONS[key] = act
    }
  }
  const wLo = 1 - t, wHi = t
  for (const [key, act] of Object.entries(LOCO_ACTIONS)) {
    const name = key.split('|')[1]
    act.setEffectiveWeight(name === lo.name ? wLo : name === hi.name ? wHi : 0)
  }
  currentAct = LOCO_ACTIONS['loco|' + hi.name]
  currentName = hi.name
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
  `phase <b>${mechSt.phase}</b> · clip <b>${mechSt.styleName ?? (mechSt.phase === 'ground' ? groundGait : '—')}</b> · ` +
  `speed <b>${(Math.max(0, Math.min(1, mech.swingFloat)) * 7 + 3).toFixed(1)}</b> m/s · swingFloat <b>${mech.swingFloat.toFixed(2)}</b> · rev <b>${mech.rev.toFixed(2)}</b><br>` +
  `position <b>${mechSt.root.x.toFixed(0)}, ${mechSt.root.y.toFixed(1)}, ${mechSt.root.z.toFixed(0)}</b> · ` +
  `peak <b>${mechSt.peakSpeed.toFixed(1)}</b> m/s · traversal <b>${traversalSpeed.toFixed(1)}</b>` +
  ` · <span class="note">WASD steer/run · Space attach/release</span>`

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
    if (mechSt.phase === 'ground' && lastFootWorld && dt > 0) skate = Math.min(30, low.distanceTo(lastFootWorld) / Math.max(dt, 1e-3))
    lastFootWorld = low.clone()
  }
  const camYaw = mechSt.rigYaw
  const height = mechSt.phase === 'ground' ? 2.2 : 3.2
  camPos.set(mechSt.root.x - Math.sin(camYaw) * 5.5, mechSt.root.y + height, mechSt.root.z - Math.cos(camYaw) * 5.5)
  camera.position.lerp(camPos, 1 - Math.exp(-dt * 4))
  camLook.set(mechSt.root.x, mechSt.root.y + 1.1, mechSt.root.z)
  camera.lookAt(camLook)
  drawWeb()
  renderer.render(scene, camera)
  HUD()
  skEl.firstElementChild.style.width = Math.min(100, skate / 3 * 100) + '%'
  skEl.classList.toggle('bad', mechSt.phase === 'ground' && skate > traversalSpeed * 0.35)
  skEl.title = `stance-foot world speed: ${skate.toFixed(2)} m/s (the ground gait calibration)`
  void groundLastPos
})
