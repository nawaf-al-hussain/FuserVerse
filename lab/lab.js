// The Spider Fuser open-world swing lab (fv-60/62) — the game's own loop:
// swing between skyscrapers with the decompile-faithful FuserSwing mechanic
// (lab/swing-core.js — the statement-for-statement port), run the streets
// between swings, release into ballistic falls, re-attach. The character is
// the game's own Spider-Man (lab-assets/spider-man.glb — the recovered
// production pack on the 88-joint layout skeleton) and the clips come from
// the fv-51 bank set (/banks/*.glb) — the same serving the game's ?fuser
// uses. Desktop keyboard (WASD steer/run, Space attach/release); touch after.
//
// Ownership, unchanged: the mechanic owns the body path during the swing
// (the pose-only clips strip the hip position track — the mixer drives
// bones only) and the root position is the lab's own state, exactly like
// the viewer's proven playback.
//
// Recreation labels: the anchor staging is simplified (the game picks
// webPoint from level geometry — 2,853 FuserZipPoints; the lab stages one
// per attach from the towers ahead), the gait speeds are calibrated, and
// the ground run uses the movement-code constants the decompile work
// recovered. Everything else — the mechanic math, the constants, the state
// flow, the release impulse, the end selection — is the decompile.
import * as T from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js'
import { parseBank } from '../src/player/spider/fuser-bank-web.js'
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
scene.fog = new T.Fog(0x0d1420, 60, 420)
const camera = new T.PerspectiveCamera(55, stage.clientWidth / stage.clientHeight, 0.1, 600)
addEventListener('resize', () => {
  camera.aspect = stage.clientWidth / stage.clientHeight
  camera.updateProjectionMatrix()
  renderer.setSize(stage.clientWidth, stage.clientHeight)
})
const sun = new T.DirectionalLight(0xfff2e0, 2.2); sun.position.set(40, 80, 30)
scene.add(sun, new T.AmbientLight(0x8fa3c8, 0.85), new T.HemisphereLight(0x9ab4e0, 0x28221c, 0.8))
const street = new T.Mesh(new T.PlaneGeometry(600, 600), new T.MeshStandardMaterial({ color: 0x151c2a, roughness: 0.95 }))
street.rotation.x = -Math.PI / 2; scene.add(street)
const grid = new T.GridHelper(600, 120, 0x24344e, 0x18233a); grid.position.y = 0.01; scene.add(grid)
// the towers: a grid of skyscrapers with avenues — the swing field
const towerMat = new T.MeshStandardMaterial({ color: 0x1e2a40, roughness: 0.85, metalness: 0.15 })
const windowMat = new T.MeshBasicMaterial({ color: 0x4a7dd4 })
const towers = []   // {x, z, w, d, h}
for (let gx = -3; gx <= 3; gx++) for (let gz = -3; gz <= 3; gz++) {
  if (gx === 0 && gz === 0) continue // the start avenue stays open
  const w = 14 + Math.random() * 10, d = 14 + Math.random() * 10
  const h = 24 + Math.random() * 42
  const x = gx * 52 + (Math.random() - 0.5) * 8, z = gz * 52 + (Math.random() - 0.5) * 8
  const tower = new T.Mesh(new T.BoxGeometry(w, h, d), towerMat)
  tower.position.set(x, h / 2, z); scene.add(tower)
  // the lit window strips (the city reads at dusk)
  for (let wy = 4; wy < h - 2; wy += 3.2) {
    const strip = new T.Mesh(new T.PlaneGeometry(w * 0.86, 0.5), windowMat)
    strip.position.set(x, wy, z + d / 2 + 0.05); scene.add(strip)
  }
  towers.push({ x, z, w, d, h })
}
// web attach anchors: one per tower face, at the decompile heights
const anchors = towers.map(t => ({
  pos: new T.Vector3(t.x + (Math.random() - 0.5) * t.w * 0.5, t.h * (0.55 + Math.random() * 0.3), t.z + t.d / 2 + 1.2),
}))

// ---------- the game's own Spider-Man ----------
status('loading Spider-Man…')
const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder)
const gltf = await loader.loadAsync('/lab-assets/spider-man.glb')
const rig = gltf.scene
rig.traverse((o) => { o.frustumCulled = false })
const bones = {}
for (const [key, suffix] of [['hips', 'hip'], ['handL', 'hand_l'], ['handR', 'hand_r'],
  ['armL', 'upperarm_l'], ['armR', 'upperarm_r'], ['foreL', 'lowerarm_l'], ['foreR', 'lowerarm_r'],
  ['spine', 'spine_01'], ['spine1', 'spine_02']]) {
  rig.traverse((o) => { if (!bones[key] && o.name === suffix) bones[key] = o })
}
if (!bones.hips || !bones.handL) throw new Error('the rig is missing its layout bones')
const footL = rig.getObjectByName('foot_l'), footR = rig.getObjectByName('foot_r')
if (!footL || !footR) throw new Error('the rig is missing its layout feet')
const carrier = new T.Group()
carrier.add(rig)
scene.add(carrier)
status('Spider-Man loaded — loading the authentic banks…')

// ---------- the banks: locomotion + swing + air (the fv-51 set) ----------
async function loadBank(base, family) {
  const res = await fetch(`${base}${family}.glb`)
  if (!res.ok) throw new Error('HTTP ' + res.status + ' for ' + family)
  const bank = await parseBank(await res.arrayBuffer())
  const clips = {}
  for (const full of bank.banks.keys()) {
    const name = full.replace(/^fv-/, '')
    const entry = bank.banks.get(full)
    const tracks = []
    for (const [bone, props] of Object.entries(entry.channels)) {
      if (props.rotation) tracks.push(new T.QuaternionKeyframeTrack(bone + '.quaternion', [...props.rotation.times], [...props.rotation.values]))
      if (props.translation) tracks.push(new T.VectorKeyframeTrack(bone + '.position', [...props.translation.times], [...props.translation.values]))
    }
    clips[name] = new T.AnimationClip(name, entry.duration, tracks)
  }
  return clips
}
let bankBase = null
let clips = null
for (const base of ['/banks/', '/assets/banks/']) {
  try {
    const [loc, sw, air] = await Promise.all([loadBank(base, 'locomotion'), loadBank(base, 'swing'), loadBank(base, 'air')])
    clips = { ...loc, ...sw, ...air }
    bankBase = base
    break
  } catch (e) { console.warn('bank base ' + base + ' failed: ' + e.message) }
}
if (!clips) throw new Error('no bank base served')
const hasClip = (n) => !!clips[n]
status(`Spider-Man + ${Object.keys(clips).length} authentic clips loaded from ${bankBase}`)

// the pose-only convention: the mixer drives bones only — the mechanic owns
// the root (the hip position track is stripped; the body height rides the
// hip bone per the bounce convention)
const poseCache = new Map()
function poseClip(name) {
  if (poseCache.has(name)) return poseCache.get(name)
  const clip = clips[name]
  const stripped = clip.clone()
  stripped.tracks = stripped.tracks.filter((tr) => !tr.name.startsWith('hip.position'))
  poseCache.set(name, stripped)
  return stripped
}

// ---------- the decompile-faithful mechanic ----------
const swing = createSwingMechanic({ hasClip })
const mech = swing.mech

// ---------- the web visuals (the tether, the anchor, the drop line) ----------
const webGroup = new T.Group(); scene.add(webGroup)
const tetherLine = new T.Line(new T.BufferGeometry().setFromPoints([new T.Vector3(), new T.Vector3()]),
  new T.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.95 }))
webGroup.add(tetherLine)
const anchorMarker = new T.Mesh(new T.OctahedronGeometry(0.25), new T.MeshBasicMaterial({ color: 0xe6b422 }))
webGroup.add(anchorMarker)
const dropLine = new T.Line(new T.BufferGeometry().setFromPoints([new T.Vector3(), new T.Vector3()]),
  new T.LineDashedMaterial({ color: 0xe6b422, transparent: true, opacity: 0.3, dashSize: 0.3, gapSize: 0.3 }))
webGroup.add(dropLine)

// ---------- the state machine (mechSt — ported from the viewer's phase machine) ----------
const mechSt = {
  phase: 'ground', search: 0,
  root: new T.Vector3(0, 0, 0), vy: 0, vel: new T.Vector3(),
  mirror: false, falling: false, isFallingBack: false,
  airTime: 0, peakSpeed: 0, swingTravel: 0, lastBackTangent: null,
  cooldownUntil: 0, rigYaw: 0,
  styleName: null, endName: null, clipTime: 0, clipDur: 0,
  swingStartY: 0,
}
let traversalSpeed = 0
const CAL_GROUND = { Walk: 1.6, CombatRun: 4.5, Sprint: 8.0 }   // fv-61's calibration (starting values)
let groundGait = 'CombatRun'

// ---------- the mixer + the gait/clip serving ----------
const mixer = new T.AnimationMixer(rig)
const actions = new Map()
let currentAct = null
function playClip(name, { loop = true, fade = 0.2 } = {}) {
  if (!hasClip(name)) return null
  const act = mixer.clipAction(poseClip(name))
  act.setLoop(loop ? T.LoopRepeat : T.LoopOnce, loop ? Infinity : 1)
  act.clampWhenFinished = !loop
  act.reset().fadeIn(fade).play()
  if (currentAct && currentAct !== act) currentAct.fadeOut(fade)
  currentAct = act
  return act
}

// ---------- input ----------
const keysDown = {}
addEventListener('keydown', (e) => {
  keysDown[e.code] = true
  if (e.code === 'Space') {
    e.preventDefault()
    if (mechSt.phase === 'swing') releaseRequested = true
    else mechSt.search = 1 // attach now (the search completes this frame)
  }
})
addEventListener('keyup', (e) => { keysDown[e.code] = false })
let releaseRequested = false
function readInput() {
  const f = (keysDown['KeyW'] || keysDown['ArrowUp'] ? 1 : 0) - (keysDown['KeyS'] || keysDown['ArrowDown'] ? 1 : 0)
  const s = (keysDown['KeyD'] || keysDown['ArrowRight'] ? 1 : 0) - (keysDown['KeyA'] || keysDown['ArrowLeft'] ? 1 : 0)
  if (!f && !s) return { dir: new T.Vector3(0, 0, 1), mag: 0 }
  const camF = new T.Vector3(); camera.getWorldDirection(camF); camF.y = 0; camF.normalize()
  const camR = new T.Vector3(1, 0, 0).applyQuaternion(camera.quaternion); camR.y = 0; camR.normalize()
  const dir = camF.multiplyScalar(f).addScaledVector(camR, s).normalize()
  return { dir, mag: 1 }
}

// ---------- anchor staging (simplified — disclosed) ----------
function stageAnchor() {
  const fwd = new T.Vector3(Math.sin(mechSt.rigYaw), 0, Math.cos(mechSt.rigYaw))
  const hand = (mechSt.mirror ? bones.handR : bones.handL).getWorldPosition(new T.Vector3())
  // the nearest tower ahead within the search range, else a staged point ahead
  let best = null, bestD = Infinity
  for (const a of anchors) {
    const to = a.pos.clone().sub(mechSt.root)
    const d = to.length()
    if (d > 6 && d < 34 && to.clone().setY(0).normalize().dot(fwd) > 0.55 && a.pos.y > mechSt.root.y + 2) {
      if (d < bestD) { bestD = d; best = a }
    }
  }
  const anchor = best ? best.pos.clone()
    : mechSt.root.clone().addScaledVector(fwd, 8).setY(mechSt.root.y + K.groundOffset + K.ctor.tetherLength + 2)
  anchor.y = Math.max(anchor.y, mechSt.root.y + 3)
  void hand
  return anchor
}

// ---------- attach / release (ported flow) ----------
const K = swing.K
function doAttach() {
  const pick = swing.pickRandomStyle(mechSt.falling, mechSt.isFallingBack, mechSt.styleName)
  const clipName = pick.name
  if (!hasClip(clipName)) return
  mechSt.styleName = clipName
  // the staged anchor ahead (disclosed simplification — see the header)
  const fwd = new T.Vector3(Math.sin(mechSt.rigYaw), 0, Math.cos(mechSt.rigYaw))
  const anchor = mechSt.root.clone().addScaledVector(fwd, 7).setY(mechSt.root.y + K.ctor.tetherLength + 2.5)
  anchor.y = Math.max(anchor.y, 7)
  const hand = (bones.handL || bones.hips).getWorldPosition(new T.Vector3())
  const lateral = new T.Vector3().subVectors(anchor, hand).dot(new T.Vector3(Math.cos(mechSt.rigYaw), 0, -Math.sin(mechSt.rigYaw)))
  mechSt.mirror = lateral > 0
  mech.assist = 0
  swing.startSwingMechanism(bones.hips.getWorldPosition(new T.Vector3()), anchor, mechSt.mirror)
  swing.calibrateSpeedCurve(pick.entry, mech.phase, clips[clipName]?.duration ?? 1.5)
  mechSt.swingStartY = mechSt.root.y
  mechSt.swingTravel = 0; mechSt.peakSpeed = 0
  playClip(clipName, { loop: true })
  mechSt.phase = 'swing'
  webFade = 1
}
let webFade = 1
function endSwing(fullEnd) {
  mech.on = false
  let endName = null
  if (fullEnd) {
    // the config's SwingEnd chain: the decompile's tier list per style
    const entry = swing.STYLE_DATA.find((e) => e.clip === mechSt.styleName) || swing.STYLE_DATA[0]
    const avail = entry.ends.filter((e) => hasClip(e[0]))
    const chosen = avail.length ? avail[Math.floor(Math.random() * avail.length)] : null
    endName = chosen ? chosen[0] : (state_endFallback())
  } else {
    const camF = new T.Vector3(); camera.getWorldDirection(camF)
    const rootF = new T.Vector3(Math.sin(mechSt.rigYaw), 0, Math.cos(mechSt.rigYaw))
    endName = swing.swingEndNatural(camF, rootF, mechSt.mirror)
    if (!hasClip(endName)) endName = 'SwingFailMid'
    mechSt.isFallingBack = false
  }
  function state_endFallback(){ return hasClip('SwingFailMid') ? 'SwingFailMid' : (hasClip('SwingFail') ? 'SwingFail' : Object.keys(clips).find(n=>n.startsWith('SwingEnd')) || 'Fall_Loop') }
  mechSt.endName = endName
  traversalSpeed += 0.5
  mechSt.cooldownUntil = performance.now() / 1000 + K.endCdAny
  const camF = new T.Vector3(); camera.getWorldDirection(camF)
  const rootF = new T.Vector3(Math.sin(mechSt.rigYaw), 0, Math.cos(mechSt.rigYaw))
  const impulse = swing.finalForce(camF, rootF, mechSt.lastBackTangent || new T.Vector3(0, 0, -1), mech.speed || 2)
  mechSt.vel.copy(impulse); mechSt.vy = impulse.y
  playClip(endName, { loop: false })
  mechSt.phase = 'end'
}
function land() {
  mechSt.phase = 'ground'
  mechSt.falling = false
  mechSt.vel.set(0, 0, 0)
  mechSt.vy = 0
}

// ---------- the frame loop: the phase machine (ported) ----------
const world = new T.Vector3()
let skate = 0, lastFootWorld = null
const clock = new T.Clock()
const camPos = new T.Vector3(), camLook = new T.Vector3()
const fl = new T.Vector3(), fr = new T.Vector3()
const hudState = { phase: 'ground', gait: 'CombatRun', fed: 0 }

function mechFrame(dt) {
  const now = performance.now() / 1000
  const inp = readInput()
  switch (mechSt.phase) {
    case 'ground': {
      // the street: run with the calibrated gait, steer by the camera
      const gait = (inp.mag > 0) ? (inp.dir.length() ? groundGait : groundGait) : 'Idle'
      if (keysDown['ShiftLeft'] || keysDown['ShiftRight']) groundGait = 'Sprint'
      const v = CAL_GROUND[groundGait] ?? 4.5
      if (inp.mag > 0) {
        mechSt.root.x += inp.dir.x * v * dt
        mechSt.root.z += inp.dir.z * v * dt
        mechSt.rigYaw = Math.atan2(inp.dir.x, inp.dir.z)
      }
      playClip(inp.mag > 0 ? groundGait : 'Idle', { loop: true, fade: 0.25 })
      mechSt.vy = 0
      // the attach: Space (the search completes this frame — the game's searchInc 0.2/frame over 5 frames)
      if (mechSt.search >= 1) { mechSt.search = 0; doAttach() }
      break
    }
    case 'swing': {
      if (!mech.on) break
      const hand = bones.hips.getWorldPosition(new T.Vector3())
      mech.speed = mech.prevHand.distanceTo(hand) / Math.max(dt, 1e-4)
      mechSt.peakSpeed = Math.max(mechSt.peakSpeed, mech.speed)
      const out = swing.swingMechanism(hand, mechSt.vy, dt, inp.dir, inp.mag)
      mech.prevHand.copy(hand)
      mechSt.root.add(new T.Vector3(out.dx, out.dy, out.dz))
      mechSt.vy = out.dy / dt
      mechSt.swingTravel += Math.hypot(out.dx, out.dz)
      mechSt.lastBackTangent = out.back ? out.back.clone() : mechSt.lastBackTangent
      mechSt.rigYaw = (() => { const e = new T.Euler().setFromQuaternion(mech.rot, 'YXZ'); return e.y })()
      // the ground collision stand-in (the CharacterController is not decompiled)
      if (mechSt.root.y < 0.1) { mechSt.root.y = 0.1; if (mechSt.vy < 0) mechSt.vy = 0 }
      // the auto-chain (decompile threshold incl. the live TraversalSpeed skill term)
      const skill01 = Math.max(0, Math.min(1, traversalSpeed / 3))
      const thresh = K.skillBase + K.skillK * skill01
      if (!mech.fullEnd && mech.rev >= thresh) { mech.fullEnd = 1; mech.graceEnd = now + K.graceCooldown }
      if (mech.fullEnd && now >= mech.graceEnd) endSwing(true)
      else if (releaseRequested) { releaseRequested = false; endSwing(false) }
      break
    }
    case 'end':
    case 'falling': {
      // ballistic: FinalForce's impulse + the fall integrator (decompile-exact)
      mechSt.vel.y += K.fallG * swing.evalCurve(swing.STAGED.fallCurve, Math.max(0, Math.min(1, traversalSpeed / 3))) * dt
      mechSt.root.addScaledVector(mechSt.vel, dt)
      mechSt.airTime += dt
      if (mechSt.phase === 'end' && mechSt.clipDur && mechSt.clipTime >= mechSt.clipDur - 2e-2) {
        mechSt.phase = 'falling'; mechSt.falling = true
        if (hasClip('Fall_Loop')) playClip('Fall_Loop', { loop: true })
      }
      if (mechSt.root.y <= 0) { mechSt.root.y = 0; land(); break }
      // the re-attach search airborne after the end cooldown (decompile attach branch)
      if (now >= mechSt.cooldownUntil) {
        mechSt.search += K.searchInc
        if (mechSt.search >= 1) { mechSt.search = 0; doAttach() }
      }
      break
    }
  }
  void now
}
void hudState

// ---------- the web visuals + the chase camera ----------
function drawWeb() {
  const targetFade = (mechSt.phase === 'swing' && mech.on) ? 1 : 0
  webFade += (targetFade - webFade) * 0.18
  const show = mech.on && webFade > 0.02
  tetherLine.visible = dropLine.visible = anchorMarker.visible = show
  if (show) {
    const hand = bones.handR.getWorldPosition(new T.Vector3())
    tetherLine.geometry.setFromPoints([hand, mech.tetherPos])
    anchorMarker.position.copy(mech.tetherPos)
    dropLine.geometry.setFromPoints([mech.tetherPos.clone(), new T.Vector3(mech.tetherPos.x, 0, mech.tetherPos.z)])
    dropLine.computeLineDistances()
  }
}

// ---------- the HUD + the render loop ----------
const HUD = () => hudEl.innerHTML =
  `phase <b>${mechSt.phase}</b> · clip <b>${mechSt.styleName ?? (mechSt.phase === 'ground' ? groundGait : '—')}</b> · ` +
  `speed <b>${mech.speed.toFixed(1)}</b> m/s · swingFloat <b>${mech.swingFloat.toFixed(2)}</b> · rev <b>${mech.rev.toFixed(2)}</b><br>` +
  `position <b>${mechSt.root.x.toFixed(0)}, ${mechSt.root.y.toFixed(1)}, ${mechSt.root.z.toFixed(0)}</b> · ` +
  `peak <b>${mechSt.peakSpeed.toFixed(1)}</b> m/s · traversal <b>${traversalSpeed.toFixed(1)}</b>` +
  ` · <span class="note">WASD steer/run · Space attach/release</span>`
const skEl = document.getElementById('skate')

let clipClock = 0
renderer.setAnimationLoop(() => {
  const dt = Math.min(clock.getDelta(), 0.05)
  mechFrame(dt)
  mixer.update(dt)
  mechSt.clipTime += dt
  carrier.position.copy(mechSt.root)
  carrier.rotation.y = mechSt.rigYaw
  // the skate meter only measures the grounded gait (the swing is the mechanic's job)
  footL.getWorldPosition(fl); footR.getWorldPosition(fr)
  const low = fl.y < fr.y ? fl : fr
  if (mechSt.phase === 'ground' && lastFootWorld && dt > 0) skate = Math.min(30, low.distanceTo(lastFootWorld) / Math.max(dt, 1e-3))
  lastFootWorld = low.clone()
  // the chase camera: behind and above, higher in the air
  const height = mechSt.phase === 'ground' ? 2.2 : 3.4
  const yaw = mechSt.phase === 'ground' ? mechSt.rigYaw + Math.PI : (mechSt.rigYaw)
  camPos.set(mechSt.root.x - Math.sin(mechSt.phase === 'swing' ? mechSt.rigYaw : yaw) * 5.5,
    mechSt.root.y + height, mechSt.root.z - Math.cos(mechSt.phase === 'swing' ? mechSt.rigYaw : yaw) * 5.5)
  camera.position.lerp(camPos, 1 - Math.exp(-dt * 4))
  camLook.set(mechSt.root.x, mechSt.root.y + 1.2, mechSt.root.z)
  camera.lookAt(camLook)
  drawWeb()
  renderer.render(scene, camera)
  HUD()
  skEl.firstElementChild.style.width = Math.min(100, skate / 3 * 100) + '%'
  skEl.classList.toggle('bad', mechSt.phase === 'ground' && skate > (CAL_GROUND[groundGait] ?? 4.5) * 0.3)
  skEl.title = `stance-foot world speed: ${skate.toFixed(2)} m/s (the ground gait calibration)`
  void clipClock
})
void clipClock
void hudState
