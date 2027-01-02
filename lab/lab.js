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
import { createZipToPoint, ZIP_STATE } from './zip-point-core.js'
import { createSwingMechanic } from './swing-core.js'
import { createFuserMovement, createJumpState, STATE, clamp01, moveTowards, MOVEMENT_DEFAULTS } from './movement-core.js'
import { createAnimator } from './animator-core.js'
import { createCamControl } from './camera-core.js'
import { createSpeedLines, createSfx, createWaterFX } from './fx-core.js'
import { shadeCity } from './city-materials.js'

const status = (t) => { document.getElementById('status').textContent = t }
const hudEl = document.getElementById('hud')

// ---------- the scene: Starfall City — the game's own geometry, materials and sky ----------
const stage = document.getElementById('stage')
const renderer = new T.WebGLRenderer({ antialias: true })
renderer.setSize(stage.clientWidth, stage.clientHeight)
renderer.setPixelRatio(Math.min(devicePixelRatio, 2))
stage.appendChild(renderer.domElement)
const scene = new T.Scene()
const camera = new T.PerspectiveCamera(50, stage.clientWidth / stage.clientHeight, 0.1, 2500)
addEventListener('resize', () => {
  camera.aspect = stage.clientWidth / stage.clientHeight
  camera.updateProjectionMatrix()
  renderer.setSize(stage.clientWidth, stage.clientHeight)
})
// fv-64: THE REAL CITY — the game's own Starfall City geometry
// (Combined_Mesh_(root_scene) 1-4); fv-68: its real material slots, sky and light
status('loading Starfall City…')
const loader = new GLTFLoader()
const towers = []           // only filled by the procedural fallback
const cityMeshes = []
const cityParts = []
let cityLook = null
try {
  for (const n of ['city', 'city-2', 'city-3', 'city-4']) {
    const cityGltf = await loader.loadAsync('/lab-assets/city/' + n + '.glb')
    const part = cityGltf.scene
    part.name = n
    part.traverse((o) => { o.frustumCulled = false })
    scene.add(part)
    cityParts.push(part)
    part.traverse((o) => { if (o.isMesh) cityMeshes.push(o) })
  }
  cityLook = await shadeCity(scene, cityParts)
  console.log('Starfall City loaded:', cityMeshes.length, 'meshes, materials', JSON.stringify(cityLook.materials))
} catch (e) {
  console.warn('the city GLBs failed, procedural fallback: ' + e.message)
  scene.background = new T.Color(0x0d1420)
  scene.fog = new T.Fog(0x0d1420, 80, 460)
  scene.add(new T.HemisphereLight(0x9ab4e0, 0x28221c, 0.85))
  const sun = new T.DirectionalLight(0xfff2e0, 2.2); sun.position.set(40, 90, 30); scene.add(sun)
  const towerMat = new T.MeshStandardMaterial({ color: 0x1e2a40, roughness: 0.85, metalness: 0.15 })
  for (let gx = -3; gx <= 3; gx++) for (let gz = -3; gz <= 3; gz++) {
    if (gx === 0 && gz === 0) continue
    const h = 26 + Math.random() * 46
    const x = 297.8 + gx * 54, z = -773 + gz * 54
    const tower = new T.Mesh(new T.BoxGeometry(14, h, 14), towerMat)
    tower.position.set(x, 38.8 + h / 2, z); scene.add(tower)
    towers.push({ x, z, w: 14, d: 14, h, top: 38.8 + h })
  }
}

// ---------- the city's ground: a heightfield rasterized from its triangles ----------
// Every cell (1 m) holds the highest surface above it, so the movement model
// can stand on streets and rooftops, be blocked by walls and fall off edges.
const CITY = { x0: 150, z0: -1050, w: 560, d: 480, cell: 1, h: null, streetY: 38.8 }
function buildCityHeight() {
  const n = CITY.w * CITY.d
  CITY.h = new Float32Array(n)
  const v = new T.Vector3(), a = new T.Vector3(), b = new T.Vector3(), c = new T.Vector3()
  for (const o of cityMeshes) {
    o.updateMatrixWorld(true)
    const g = o.geometry, pos = g.attributes.position, idx = g.index
    const tri = (i0, i1, i2) => {
      a.fromBufferAttribute(pos, i0).applyMatrix4(o.matrixWorld)
      b.fromBufferAttribute(pos, i1).applyMatrix4(o.matrixWorld)
      c.fromBufferAttribute(pos, i2).applyMatrix4(o.matrixWorld)
      const top = Math.max(a.y, b.y, c.y)
      const minX = Math.min(a.x, b.x, c.x), maxX = Math.max(a.x, b.x, c.x)
      const minZ = Math.min(a.z, b.z, c.z), maxZ = Math.max(a.z, b.z, c.z)
      const cx0 = Math.max(0, Math.floor(minX - CITY.x0)), cx1 = Math.min(CITY.w - 1, Math.ceil(maxX - CITY.x0))
      const cz0 = Math.max(0, Math.floor(minZ - CITY.z0)), cz1 = Math.min(CITY.d - 1, Math.ceil(maxZ - CITY.z0))
      // a near-vertical triangle (a wall) has a sliver footprint: keep its top
      // edge along the footprint so walls read as full-height obstacles
      const area2 = Math.abs((b.x - a.x) * (c.z - a.z) - (c.x - a.x) * (b.z - a.z))
      for (let cz = cz0; cz <= cz1; cz++) for (let cx = cx0; cx <= cx1; cx++) {
        const px = CITY.x0 + cx + 0.5, pz = CITY.z0 + cz + 0.5
        let inside = false
        if (area2 < 1e-4) inside = Math.abs(px - a.x) < 0.7 && Math.abs(pz - a.z) < 0.7 && px >= minX - 0.7 && px <= maxX + 0.7 && pz >= minZ - 0.7 && pz <= maxZ + 0.7
        else {
          const d1 = (px - b.x) * (a.z - b.z) - (a.x - b.x) * (pz - b.z)
          const d2 = (px - c.x) * (b.z - c.z) - (b.x - c.x) * (pz - c.z)
          const d3 = (px - a.x) * (c.z - a.z) - (c.x - a.x) * (pz - a.z)
          const neg = d1 < 0 || d2 < 0 || d3 < 0, posn = d1 > 0 || d2 > 0 || d3 > 0
          inside = !(neg && posn)
        }
        if (inside) { const k = cz * CITY.w + cx; if (top > CITY.h[k]) CITY.h[k] = top }
      }
    }
    if (idx) for (let i = 0; i < idx.count; i += 3) tri(idx.getX(i), idx.getX(i + 1), idx.getX(i + 2))
    else for (let i = 0; i < pos.count; i += 3) tri(i, i + 1, i + 2)
  }
  void v
  let cells = 0; for (let i = 0; i < n; i++) if (CITY.h[i] > 0.5) cells++
  console.log('city heightfield: ', cells, 'raised cells of', n)
}
if (cityMeshes.length) buildCityHeight()
// RECREATION — a water basin to test the game's water code against: the loaded
// city block (level1) has no water surface. A 50 × 50 m basin west of the spawn
// (x 380–430, z −820…−770) is carved 0.9 m below its water level, so the character
// stands grounded on the surface as the game's water holds him, with the street
// as the quay and 4 m sloped shores.
const WATER = { x0: 380, x1: 430, z0: -820, z1: -770, y: 38.3 }
if (CITY.h) {
  // the shores slope from the street (38.8) down to the bottom over 4 m, so a surf
  // runs onto land and the game's grounded check ends it
  for (let cz = Math.floor(WATER.z0 - CITY.z0); cz < Math.floor(WATER.z1 - CITY.z0); cz++)
    for (let cx = Math.floor(WATER.x0 - CITY.x0); cx < Math.floor(WATER.x1 - CITY.x0); cx++) {
      const d = Math.min(cx - (WATER.x0 - CITY.x0), (WATER.x1 - CITY.x0) - 1 - cx, cz - (WATER.z0 - CITY.z0), (WATER.z1 - CITY.z0) - 1 - cz)
      const bottom = WATER.y - 0.9
      CITY.h[cz * CITY.w + cx] = d >= 4 ? bottom : CITY.streetY + (bottom - CITY.streetY) * (d + 1) / 4
    }
}
const waterMesh = new T.Mesh(new T.PlaneGeometry(WATER.x1 - WATER.x0, WATER.z1 - WATER.z0), new T.MeshStandardMaterial({ color: 0x3b86c6, emissive: 0x163a5e, transparent: true, opacity: 0.85, roughness: 0.2, metalness: 0.0 }))
waterMesh.rotation.x = -Math.PI / 2; waterMesh.position.set((WATER.x0 + WATER.x1) / 2, WATER.y, (WATER.z0 + WATER.z1) / 2)
scene.add(waterMesh)
const inWater = () => mechSt.root.x >= WATER.x0 && mechSt.root.x <= WATER.x1 && mechSt.root.z >= WATER.z0 && mechSt.root.z <= WATER.z1 && mechSt.root.y <= WATER.y + 0.9 + 0.05
// the ground height under a point: the highest surface in its cell; the city's
// streets sit on a plateau at 38.8 m (the lowest geometry in the combined meshes),
// and everything outside the loaded chunk is the street level
function groundYAt(x, z) {
  if (!CITY.h) return CITY.streetY
  const cx = Math.floor(x - CITY.x0), cz = Math.floor(z - CITY.z0)
  if (cx < 0 || cz < 0 || cx >= CITY.w || cz >= CITY.d) return CITY.streetY
  return CITY.h[cz * CITY.w + cx] || CITY.streetY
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
// the serialized swing data (curves, values, style table) — see lab/swing-core.js
const swingData = await (await fetch('/lab-assets/swing.json')).json()
const swing = createSwingMechanic({ hasClip, data: swingData })
const K = swing.K
const mech = swing.mech

// ---------- the web visuals ----------
const tetherLine = new T.Line(new T.BufferGeometry().setFromPoints([new T.Vector3(), new T.Vector3()]),
  new T.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.95 }))
scene.add(tetherLine)
const anchorMarker = new T.Mesh(new T.OctahedronGeometry(0.28), new T.MeshBasicMaterial({ color: 0xe6b422 }))
// FuserZipToPoint: Minimap.SetPointCrosshair marks the aimed zip point
const zipMarker = new T.Mesh(new T.RingGeometry(0.5, 0.75, 24), new T.MeshBasicMaterial({ color: 0x7ab3ff, side: T.DoubleSide, transparent: true, opacity: 0.85, depthTest: false }))
zipMarker.visible = false; zipMarker.renderOrder = 5
const zipPoint = createZipToPoint({ data: { radius: 1, maxDistance: 70, pointJumpForce: 40, cornerIdleCooldown: 5, layerMask: 2113 } })   // FuserController/37858.json
scene.add(anchorMarker)
scene.add(zipMarker)
const dropLine = new T.Line(new T.BufferGeometry().setFromPoints([new T.Vector3(), new T.Vector3()]),
  new T.LineDashedMaterial({ color: 0xe6b422, transparent: true, opacity: 0.3, dashSize: 0.3, gapSize: 0.3 }))
scene.add(dropLine)

// ---------- the state machine ----------
// fv-67: the ground and the air are ONE integrator — FuserMovement::UpdateMovement
// (lab/movement-core.js, the verbatim port of the decompile). The body moves
// along its facing at Jog/Sprint/Swim speed times the Animator "Speed"
// parameter; the input turns the facing; _gravity is the vertical velocity; the
// jump is charge-on-hold / launch-on-release; the landing clip comes from the
// decompile's own selection.
// fv-68: the animation is the game's OWN state machine (lab/animator-core.js,
// running lab-assets/controller.json — the exported FuserController
// AnimatorController: 11 layers, 218 states, the authored blend trees and
// every transition). The lab no longer picks clips by hand: the decompiled
// code's Animator calls (Play / CrossFadeInFixedTime / SetFloat / SetBool /
// SetLayerWeight) drive the same machines the game runs.
const GROUND_Y = 0.9                       // the carrier's root height above whatever surface it stands on
const SPAWN = { x: 429.8, z: -793.3 }       // on the Asphalt, centre of the block
const fuser = {
  State: STATE.Normal, isGrounded: true, isJumpHold: false, isJumping: false, isRolling: false,
  isQuickZip: false, isFalling: false, isFallingBack: false, isZapTop: false, isWallCrash: false,
  isPointLaunch: false, isFighting: false, isDodging: false, isHurting: false, isDiving: false,
  forceRoll: false, isSwingEnd: false, dontMove: false, interiorMode: false, cutsceneMode: false,
  isInWater: false, TraversalSpeed: 1.0, TraversalSpeedNormalized: 0.0, fallTimer: 0,
  isJumpingAnim: false,
}
const mechSt = {
  phase: 'move', search: 0,
  // the spawn: a street crossing in the middle of the loaded city block, under
  // 76 m towers (chosen from the Asphalt triangles; the rig's own bind position
  // 297.8, 40.5, -773 lies at the block's western edge)
  root: new T.Vector3(SPAWN.x, 0, SPAWN.z), vy: 0, vel: new T.Vector3(),
  mirror: false, falling: false, isFallingBack: false,
  airTime: 0, peakSpeed: 0, swingTravel: 0, lastBackTangent: null,
  cooldownUntil: 0, rigYaw: 0, yawFix: 0,
  styleName: null, endName: null,
  swingStartY: 0, rigQ: null, impactShake: 0,
}
mechSt.root.y = groundYAt(mechSt.root.x, mechSt.root.z) + GROUND_Y
const jumpState = createJumpState()

// ---------- the mixer + the game's animator ----------
const mixer = new T.AnimationMixer(rig)
status('loading the animator controller…')
const controller = await (await fetch('/lab-assets/controller.json')).json()
const animator = createAnimator({ mixer, clipOf: (n) => byName.get(n), poseOnly: poseOnlyClip, controller })
const animParams = animator.params
window.__animator = animator  // the probe hook
// ---------- the camera: CamControl on the game's own view profiles ----------
const cameraData = await (await fetch('/lab-assets/camera.json')).json()
cameraData.sprintSpeed = MOVEMENT_DEFAULTS.SprintSpeed   // FuserController::Velocity's cap (movement+0x14)
// the camera's physics queries: the city meshes stand in for the game's colliders
// (AdvCamCollision casts on a layer mask; the lab has one set of geometry)
const cityRaycast = (origin, dir, far) => {
  if (!cityMeshes.length) return null
  raycaster.set(origin, dir); raycaster.far = far
  const hit = raycaster.intersectObjects(cityMeshes, false)[0]
  return hit ? { distance: hit.distance, point: hit.point, normal: hit.face ? hit.face.normal.clone().transformDirection(hit.object.matrixWorld) : dir.clone().negate() } : null
}
const camCtl = createCamControl({ camera, data: cameraData, raycast: cityRaycast })
status(`the canonical rig + ${animations.length} authentic clips loaded · the game's animator controller (${controller.layers.length} layers) · camera`)
window.__cam = camCtl  // the probe hook
// SpeedLines (FuserController's effect) and WaterParticle (WaterManager's prefab)
// the game's particle systems (WaterParticle's foam / jet / splash, SpeedLines' streaks and
// vignette) — lab-assets/particles.json + textures, exported from the game bundle
const particleData = await (await fetch('/lab-assets/particles.json')).json()
const texLoader = new T.TextureLoader()
const loadTex = async (url) => { try { const t = await texLoader.loadAsync(url); t.colorSpace = T.SRGBColorSpace; return t } catch (e) { console.warn('texture failed', url, e); return null } }
const particleTex = { foam: await loadTex('/lab-assets/particles/water-foam-Liquid02.png'), jet: await loadTex('/lab-assets/particles/water-jet-Liquid01_tiled.png'), splash: await loadTex('/lab-assets/particles/water-splash-LDR_LLL1_25.png') }
const speedLines = createSpeedLines({ camera, scene, stage, vignetteUrl: '/lab-assets/particles/speedlines-vignette.png', data: particleData })
// the audio context needs a user gesture first; the clips are the game's
// (SpideyReverseEng assets/audio, encoded to mp3 for the web)
let sfx = null
const ensureSfx = () => {
  if (sfx) return
  sfx = createSfx({ Waterlapping: '/lab-assets/audio/Waterlapping.mp3', WaterSpray: '/lab-assets/audio/WaterSpray.mp3', WaterDive: '/lab-assets/audio/WaterDive.mp3' })
    .then((x) => { sfx = x; if (sfx.ctx.state === 'suspended') sfx.ctx.resume() }).catch((e) => console.warn('audio unavailable', e))
}
window.addEventListener('keydown', ensureSfx, { once: true }); window.addEventListener('pointerdown', ensureSfx, { once: true })
const ready = () => !!sfx && !(sfx instanceof Promise)   // the audio handle exists only after the first user gesture
const waterFX = createWaterFX({ scene, data: particleData, textures: particleTex, sfx: { loop: (...a) => (ready() ? sfx.loop(...a) : null), oneshot: (...a) => { if (ready()) sfx.oneshot(...a) } } })
// the clips load on the first user gesture; until then there is no audio handle
const _feet = new T.Vector3()
// CamControl's DynamicFOV pulses (ValuePulseModifier.AddInOutEvent(value, in,
// name, out)): the two the zip code raises
const camPulse = (name) => {
  if (name === 'Zip To Crouch') camCtl.pulseFov(-10, 1.5, 0.3)
  else if (name === 'Point Launch' || name === 'Point Jump') camCtl.pulseFov(20.5, 1.2, 0.15)
  else if (name === 'Zip Point') camCtl.pulseFov(-10, 1.5, 0.3)   // RECREATION: the zip start's event is read from the arrival branch
}
window.__fx = { speedLines, waterFX }
// the look input: drag with the left button (the right button is the web)
let lookDrag = null
stage.addEventListener('pointerdown', (e) => { if (e.button === 0) { lookDrag = { x: e.clientX, y: e.clientY }; stage.setPointerCapture(e.pointerId) } })
stage.addEventListener('pointermove', (e) => { if (!lookDrag) return; camCtl.look(e.clientX - lookDrag.x, e.clientY - lookDrag.y); lookDrag = { x: e.clientX, y: e.clientY } })
const endLook = () => { lookDrag = null; camCtl.lookReleased() }
stage.addEventListener('pointerup', endLook); stage.addEventListener('pointercancel', endLook)
// Time.time: the game's clock. Advanced by mechFrame, so a hand-stepped probe
// (window.__dbg.step) sees cooldowns expire exactly as the live game does.
let gameTime = 0
// FuserSkills (serialized on the controller): the traversal skill levels the
// game's movement, zip and swing code read. Level 0 = locked.
const skills = { jumpMultiplier: 1.0, jumpHoldLevel: 1, powerJumpLevel: 2, zipLevel: 2, waterSurf: 1 }
const mv = createFuserMovement({
  fuser,
  anim: {
    getFloat: (n) => animator.get(n),
    setFloat: (n, v) => animator.set(n, v),
    getBool: (n) => animator.getBool(n),
    setBool: (n, v) => animator.setBool(n, v),
    play: (name) => animator.play(name),
    crossFade: (name, t) => animator.crossFade(name, t),
    isTagPlayingAbs: (tag) => animator.isTagPlaying(tag),
    checkCrashFall: () => animator.checkCrashFall(),
    setLayerWeight: (li, w) => animator.setLayerWeight(li, w),
    stateNormalizedTime: (layer = 0) => animator.normalizedTime(layer),
  },
  body: {
    get forward() { return { x: Math.sin(mechSt.rigYaw), z: Math.cos(mechSt.rigYaw) } },
    rotateTowards(targetYaw, maxRad) {
      let d = targetYaw - mechSt.rigYaw
      d = Math.atan2(Math.sin(d), Math.cos(d))
      mechSt.rigYaw += Math.max(-maxRad, Math.min(maxRad, d))
    },
    move(dx, dy, dz) {
      // CharacterController.Move against the city heightfield: a step of at
      // most 0.5 m is climbed, a taller rise is a wall (the horizontal part of
      // the move is refused), and the ground catches a fall
      const px = mechSt.root.x, pz = mechSt.root.z
      mechSt.root.x += dx; mechSt.root.z += dz; mechSt.root.y += dy
      const g = groundYAt(mechSt.root.x, mechSt.root.z) + 0.9
      if (mechSt.root.y < g) {
        if (g - mechSt.root.y <= 0.5) mechSt.root.y = g
        else { mechSt.root.x = px; mechSt.root.z = pz; const g2 = groundYAt(px, pz) + 0.9; if (mechSt.root.y < g2) mechSt.root.y = g2 }
        if (mv._gravity < 0) mv._gravity = 0
      }
    },
    inverseTransformDirection(v) {
      const c = Math.cos(-mechSt.rigYaw), s = Math.sin(-mechSt.rigYaw)
      return { x: v.x * c + v.z * s, y: v.y, z: -v.x * s + v.z * c }
    },
  },
  // GroundCheck.height: how far below the character the ground is (0 when standing on it)
  ground: { get height() { return Math.max(0, mechSt.root.y - (groundYAt(mechSt.root.x, mechSt.root.z) + 0.9)) } },
  skills,
})
function syncFlagsFromAnimator() {
  // FuserController::AnimLayerControl — every Fuser flag here is a mirror of the
  // animator's tags and state names (verbatim):
  fuser.isRolling = animator.isTagPlayingAbs('Roll', 0) && !animator.stateInfo(0, 'tag', 'Locomotion').next
  fuser.isAir = animator.isTag('Air', 1) && !fuser.isGrounded
  fuser.isCrawlOff = animator.isTagPlayingAbs('Crawl', 1) && !animator.stateInfo(1, 'tag', 'Air').next
  // isFalling: airborne while a "Fall"-tagged state plays (current or incoming) —
  // Fall_Loop and WallCrashFalling carry the tag; the "Fall" start state is Air-tagged
  fuser.isFalling = !fuser.isGrounded && animator.isTagPlayingAbs('Fall', 1)
  fuser.isQuickZip = animator.isTagPlayingAbs('AirZip', 1) && !animator.stateInfo(1, 'tag', 'Air').next
  fuser.isWallCrash = animator.isNamePlayingAbs('WallCrash', 1)
  fuser.isJumpingAnim = animator.isTagPlayingAbs('Jump', 1)
  fuser.isPointLaunch = animator.isTagPlayingAbs('PointJump', 1)
  // isSwingEnd: a SwingEnd-tagged state plays and the incoming state is neither
  // Air- nor Fall-tagged (once the end hands off to the air loop the flag clears)
  const se = animator.stateInfo(1, 'tag', 'SwingEnd')
  fuser.isSwingEnd = (se.cur || se.next) && !animator.stateInfo(1, 'tag', 'Air').next && !animator.stateInfo(1, 'tag', 'Fall').next
  fuser.isWallZap = animator.isTag('WallZip', 5)
  fuser.isZapTop = animator.isTagPlayingAbs('WallZapEnd', 1) && !animator.stateInfo(1, 'tag', 'Air').next
  // the ZipSpin state carries no tag, so the game's check reads the state's NAME on
  // layer 1 (current or incoming — the coroutine starts it with a crossfade)
  fuser.isZipSpin = animator.isNamePlayingAbs('ZipSpin', 1)
  // the Mode parameter mirrors the player state (Normal 0, Swinging 1, SwingEnd 2,
  // wall crawl 3, Air 4, Combat 5, anything else -1)
  const S = fuser.State
  animator.set('Mode', S === STATE.Normal ? 0 : S === STATE.Air ? 4 : S === 4 ? 3 : S === 0x20 ? 5 : S === STATE.Swinging ? 1 : S === STATE.Gliding ? 2 : -1)
}
// FuserController::AnimLayerControl's layer weights (verbatim). The air layer (1):
// weight 1 while its current state is not Air-tagged (jump, swing end, zip, crash,
// perch), 1 while airborne or falling, and toward 0 when grounded in an Air-tagged
// state (the game eases toward a static float there; 0 is the only value that lets
// the ground pose show — LAB ASSUMPTION until the static is read from the binary).
// Swing layer 4 follows the Swinging state (6/s), the crawl layer 5 the crawl
// state (8/s), the water layer 6 grounded-in-water (5/s), and the wind layer 8
// follows the WindAdd value (5/s).
let windAdd = 0
function syncLayerWeights(dt) {
  const airTagged = animator.isTag('Air', 1)
  const airTarget = !airTagged ? 1 : (!fuser.isGrounded || fuser.isFalling) ? 1 : 0
  animator.setLayerWeight(1, moveTowards(animator.getLayerWeight(1), airTarget, dt * 5))
  animator.setLayerWeight(4, moveTowards(animator.getLayerWeight(4), fuser.State === STATE.Swinging ? 1 : 0, dt * 6))
  animator.setLayerWeight(5, moveTowards(animator.getLayerWeight(5), fuser.State === 4 ? 1 : 0, dt * 8))
  // WindAdd: 1 in a swing end; in Air / crawl it eases toward |vertical speed| / 30 at
  // 6/s (and AirTime advances by the game's per-frame 0.1); 0 otherwise
  if (fuser.State === STATE.Gliding) windAdd = 1
  else if (fuser.State === STATE.Air || fuser.State === 4) {
    windAdd = moveTowards(windAdd, Math.abs(mv._gravity) / 30, dt * 6)
    animator.set('AirTime', animator.get('AirTime') + 0.1)
  } else windAdd = 0
  animator.set('WindAdd', windAdd)
  animator.setLayerWeight(8, moveTowards(animator.getLayerWeight(8), windAdd, dt * 5))
  animator.setLayerWeight(6, moveTowards(animator.getLayerWeight(6), fuser.isGrounded && fuser.isInWater ? 1 : 0, dt * 5))
  // SpeedLines: while falling, the amount is |vertical speed| × a serialized factor,
  // clamped to 1 (the factor 0.03 is the static the code multiplies by, read from the binary)
  mv.speedLines = fuser.isFalling ? Math.min(1, Math.abs(mv._gravity) * 0.03) : 0
}
const lerp = (a, b, t) => a + (b - a) * Math.max(0, Math.min(1, t))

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
function jumpQueuedWeb() { mechSt.search = 0.99; mechSt.cooldownUntil = Math.min(mechSt.cooldownUntil, gameTime) }
const isRun = () => !!(keysDown['ShiftLeft'] || keysDown['ShiftRight'])
const isJumpDown = () => !!keysDown['Space']
const lastInput = { fwd: 0 }
function readInput() {
  const f = (keysDown['KeyW'] || keysDown['ArrowUp'] ? 1 : 0) - (keysDown['KeyS'] || keysDown['ArrowDown'] ? 1 : 0)
  lastInput.fwd = f
  const s = (keysDown['KeyD'] || keysDown['ArrowRight'] ? 1 : 0) - (keysDown['KeyA'] || keysDown['ArrowLeft'] ? 1 : 0)
  if (!f && !s) return { dir: new T.Vector3(0, 0, 1), mag: 0 }
  // camera-relative through the camera's yaw (the game's controller does the
  // same with the camera's euler y)
  const yaw = camCtl.cam.yaw
  const camF = new T.Vector3(Math.sin(yaw), 0, Math.cos(yaw))
  const camR = new T.Vector3(Math.cos(yaw), 0, -Math.sin(yaw))
  const dir = camF.multiplyScalar(f).addScaledVector(camR, s).normalize()
  return { dir, mag: 1 }
}

// ---------- the web-attach search (ray casts against the real city) ----------
const raycaster = new T.Raycaster()
const DEG = Math.PI / 180
function findWebAnchor(fwd) {
  findWebAnchor.lastHit = false
  if (!cityMeshes.length) return null
  const origin = mechSt.root.clone().add(new T.Vector3(0, 2, 0))     // position + up × 2
  const up = new T.Vector3(0, 1, 0)
  // FuserGrapplePoint::WebAttachPoint casts a fan of webSearchCount (10) rays whose
  // reach grows with the search progress (0.2 per call) up to 55 m and takes the
  // nearest hit at least minSearchLength (10 m) away; its base frame is Euler(-90°,
  // yaw + 180°) — the web goes up. The fan's exact angles are read off the export
  // only partially, so the lab sweeps pitch 70° / 55° / 40° at yaw 0 / ±20° / ±40°
  // (RECREATION) and takes the first hit as the reach grows, nearest first.
  const yaw0 = Math.atan2(fwd.x, fwd.z)
  const dirs = []
  for (const reach of [11, 22, 33, 44, 55]) {
    for (const pitch of [70, 55, 40]) {
      for (const yaw of [0, 20, -20, 40, -40]) {
        const d = new T.Vector3(0, Math.sin(pitch * DEG), Math.cos(pitch * DEG)).applyAxisAngle(up, yaw * DEG + yaw0).normalize()
        if (!dirs.includes(d)) {
          raycaster.set(origin, d); raycaster.far = reach
          const hit = raycaster.intersectObjects(cityMeshes, false)[0]
          if (hit && hit.point.y > mechSt.root.y + 8 && hit.distance >= swingData.grappleSearch.minSearchLength) { findWebAnchor.lastHit = true; return hit.point.clone() }
        }
      }
    }
  }
  return null
}

// ---------- attach / release (the viewer's flow, open world) ----------
const V3 = (x=0,y=0,z=0)=>new T.Vector3(x,y,z)
function doAttach() {
  const pick = swing.pickRandomStyle(mechSt.falling, mechSt.isFallingBack, mechSt.styleName)
  mech.swingIk = pick.entry && pick.entry.handIK && pick.entry.handIK.length ? pick.entry.handIK : null   // FuserIK.swingIk = style.HandIK
  const swingClip = byName.get(pick.name)
  if (!swingClip) return
  mechSt.styleName = swingClip.name
  // the web point: the game searches the level geometry ahead and above
  // (FuserSwing's web-attach search); the lab ray-casts the real city in a fan
  // around the facing and takes the first hit. Without a hit (open street) it
  // falls back to the staged anchor — the viewer's own recipe, disclosed.
  const fwd = new T.Vector3(Math.sin(mechSt.rigYaw), 0, Math.cos(mechSt.rigYaw))
  let anchor = findWebAnchor(fwd)
  if (!anchor) {
    anchor = mechSt.root.clone().addScaledVector(fwd, 9)
    anchor.y = Math.max(mechSt.root.y + K.groundOffset + K.groundMargin + swing.ctor.tetherLength + 1, anchor.y)
  }
  mechSt.anchorReal = !!findWebAnchor.lastHit
  const hand = (bones.handR || bones.hips).getWorldPosition(new T.Vector3())
  const lateral = new T.Vector3().subVectors(anchor, hand).dot(new T.Vector3(Math.cos(mechSt.rigYaw), 0, -Math.sin(mechSt.rigYaw)))
  mechSt.mirror = lateral > 0
  mech.assist = swing.ctor.swingAssist
  const hipsW = bones.hips.getWorldPosition(new T.Vector3())
  // StartSwingMechanism(player, anchor): the camera's yaw frames the swing plane and the distance to the ground shortens the tether
  swing.startSwingMechanism(hipsW, anchor, mechSt.mirror, camCtl.cam.yaw / DEG, Math.max(0, mechSt.root.y - (groundYAt(mechSt.root.x, mechSt.root.z) + GROUND_Y)))
  mechSt.swingStartY = mechSt.root.y
  mechSt.swingTravel = 0; mechSt.peakSpeed = 0
  // the swing clip is a state of the game's own swing layer (layer 4); the
  // air layer empties under it (Null_Air)
  animator.play(swingClip.name, { layer: 4 })
  animator.crossFade('Null_Air', 0.2)
  mechSt.phase = 'swing'
  fuser.State = STATE.Swinging
  webFade = 1
}
let webFade = 1
function endSwing(fullEnd) {
  mech.on = false
  let endName = null
  if (fullEnd) {
    // SwingEnd(fullEnd): the style's own SwingEnds table; a fall-back end mirrors the swing and sets isFallingBack
    const chosen = swing.pickSwingEnd(mechSt.styleName)
    endName = hasClip(chosen.name) ? chosen.name : (hasClip('SwingFailMid') ? 'SwingFailMid' : 'Fall_Loop')
    if (chosen.fallBack) { mechSt.mirror = !mechSt.mirror; fuser.isFallingBack = true }
    fuser.TraversalSpeed = Math.min(10, fuser.TraversalSpeed + 0.5)
  } else {
    const camF = new T.Vector3(); camera.getWorldDirection(camF)
    const rootF = new T.Vector3(Math.sin(mechSt.rigYaw), 0, Math.cos(mechSt.rigYaw))
    const camUp = new T.Vector3(0, 1, 0).applyQuaternion(camera.quaternion)
    endName = swing.swingEndNatural(camF, rootF, mechSt.mirror, camUp, camF)
    if (!hasClip(endName)) endName = 'SwingFailMid'
    fuser.isFallingBack = false
  }
  mechSt.endName = endName
  fuser.TraversalSpeed = Math.min(10, fuser.TraversalSpeed + 0.5)
  mechSt.cooldownUntil = gameTime + K.endCdAny
  const camF = new T.Vector3(); camera.getWorldDirection(camF)
  const rootF = new T.Vector3(Math.sin(mechSt.rigYaw), 0, Math.cos(mechSt.rigYaw))
  const impulse = swing.finalForce(camF, rootF, mechSt.lastBackTangent || new T.Vector3(0, 0, -1), Math.max(0, Math.min(1, mech.swingFloat)) * 7 + 3)
  // the release hands its impulse to the movement model exactly as the game
  // does (FuserSwing writes movement.force and movement._gravity)
  mv.force.x = impulse.x; mv.force.y = 0; mv.force.z = impulse.z
  mv._gravity = impulse.y
  mechSt.vel.copy(impulse); mechSt.vy = impulse.y
  // the end state is a Layer 1 state with its own speed, exit time and fade;
  // it hands off to Air or Fall_Loop by itself
  animator.play(endName, { layer: 1 })
  mechSt.phase = 'end'
  fuser.State = STATE.Air   // FuserSwing::UpdateSwing at the release: State = Air, animator.Play(SwingEnd) — the SwingEnd clip sets isSwingEnd
  mv.forceFall()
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

// FuserSwing::UpdateWallCrash / UpdateAirZip — run every frame, in the game's order (before the swing)
let lastJumpPress = -9, zipHeld = false
const traversalCtx = {
  fuser, mv, animator, STATE, skills,
  now: () => gameTime,
  cooldownUntil: () => mechSt.cooldownUntil,
  setCooldown: (s) => { mechSt.cooldownUntil = gameTime + s },
  root: mechSt.root,
  forward: () => new T.Vector3(Math.sin(mechSt.rigYaw), 0, Math.cos(mechSt.rigYaw)),
  raycast: (origin, dir, far) => {
    raycaster.set(origin, dir); raycaster.far = far
    const h = raycaster.intersectObjects(cityMeshes, false)[0]
    if (h) return { point: h.point, normal: h.face ? h.face.normal.clone().transformDirection(h.object.matrixWorld) : dir.clone().negate(), distance: h.distance }
    // LAB ADAPTATION: the character collides with the 1 m heightfield, which refuses a
    // move at its cell edge — up to ~2 m short of the facade mesh the game's capsule
    // stops against (0.5 m). The wall-crash ray (1 m) therefore also reads the
    // heightfield: the first sample along the ray whose ground rises above the ray
    // is the wall, with the heightfield's outward slope as its normal.
    for (let d = 0.25; d <= far + 1e-6; d += 0.25) {
      const x = origin.x + dir.x * d, z = origin.z + dir.z * d
      if (groundYAt(x, z) + GROUND_Y > origin.y) {
        const gx = groundYAt(x + 0.5, z) - groundYAt(x - 0.5, z), gz = groundYAt(x, z + 0.5) - groundYAt(x, z - 0.5)
        const l = Math.hypot(gx, gz) || 1
        return { point: new T.Vector3(x, origin.y, z), normal: new T.Vector3(l > 1e-6 ? -gx / l : -dir.x, 0, l > 1e-6 ? -gz / l : -dir.z), distance: d, heightfield: true }
      }
    }
    return null
  },
  faceAwayFrom: (n) => { mechSt.rigYaw = Math.atan2(n.x, n.z) },
  impact: () => { mechSt.impactShake = 0.35 },
  groundHeight: () => Math.max(0, mechSt.root.y - (groundYAt(mechSt.root.x, mechSt.root.z) + GROUND_Y)),
  webAttachPoint: () => findWebAnchor(new T.Vector3(Math.sin(mechSt.rigYaw), 0, Math.cos(mechSt.rigYaw))),
  localX: (p) => { const r = mechSt.root; const rx = Math.cos(mechSt.rigYaw), rz = -Math.sin(mechSt.rigYaw); return (p.x - r.x) * rx + (p.z - r.z) * rz },
  stopGlide: () => {},
  // WebLine.StartGrapple / StopAndCreateFake for the zip: the line from the right
  // hand to the tether point (the swing's own line is drawn from mech.grip)
  startGrapple: (p) => { zipWeb.point.copy(p); zipWeb.on = true },
  stopWeb: () => { zipWeb.on = false },
  speedLines: (v) => speedLines.setWeight(v),
  zipVelocity: () => 1.5,          // ZipVelocity's decompile truncates at a Math call; 1.5 is its visible literal
  pulse: camPulse,
}
let zipPointJumpPressed = false, zipQHeld = false
function zipPressedEdge() { const q = !!keysDown['KeyQ']; const e = q && !zipQHeld; zipQHeld = q; return e }
// FuserZipToPoint's view of the lab
const camFwdV = new T.Vector3()
const zipCtx = {
  fuser, STATE, animator,
  root: mechSt.root, yaw: () => mechSt.rigYaw,
  rotateTowards: (targetYaw, maxRad) => { let d = targetYaw - mechSt.rigYaw; d = Math.atan2(Math.sin(d), Math.cos(d)); mechSt.rigYaw += Math.max(-maxRad, Math.min(maxRad, d)) },
  setPosition: (x, y, z) => mechSt.root.set(x, y, z),
  forward: () => new T.Vector3(Math.sin(mechSt.rigYaw), 0, Math.cos(mechSt.rigYaw)),
  now: () => gameTime,
  camera: () => ({ pos: camera.position, fwd: camera.getWorldDirection(camFwdV) }),
  // HitCapsule.ForceCheck: nothing between the camera and the point
  lineOfSight: (from, to) => { const d = new T.Vector3().subVectors(to, from); const l = d.length(); if (l < 1) return true; raycaster.set(from, d.normalize()); raycaster.far = l - 1.0; return raycaster.intersectObjects(cityMeshes, false).length === 0 },
  setCrosshair: (p) => { zipMarker.visible = !!p; if (p) zipMarker.position.copy(p); zipMarker.quaternion.copy(camera.quaternion) },
  stopGlide: () => {}, resetZipTries: swing.resetZipTries,
  localX: (p) => traversalCtx.localX(p), startGrapple: (p, hand) => { traversalCtx.startGrapple(p); zipWeb.hand = hand || 'right' }, stopWeb: () => traversalCtx.stopWeb(),
  speedLines: (v) => speedLines.setWeight(v), zeroForce: () => Object.assign(mv.force, { x: 0, y: 0, z: 0 }), pulse: camPulse,
  setGravity: (g) => { mv._gravity = g }, setForce: (x, y, z) => Object.assign(mv.force, { x, y, z }),
  forceLandRoll: () => mv.forceLandRoll(), camYaw: () => camCtl.cam.yaw / DEG, camControl: camCtl,
  // the ZipSpin coroutine's view of the rig (the carrier is the game's hips)
  hasClip: (n) => byName.has(n),
  hipsQuaternion: () => carrier.quaternion.clone(),
  yawQuaternion: (yaw) => new T.Quaternion().setFromEuler(new T.Euler(0, yaw, 0)),
  hipsForward: () => new T.Vector3(0, 0, 1).applyQuaternion(carrier.quaternion),
  slerpHips: (ra, rb, t) => { mechSt.rigQ = ra.clone().slerp(rb, t); mechSt.rigYaw = new T.Euler().setFromQuaternion(mechSt.rigQ, 'YXZ').y - (mechSt.yawFix || 0) },
  beginZipSpin: () => { fuser.isZipSpin = true },
  endZipSpin: () => { fuser.isZipSpin = false; mechSt.rigQ = null },
  setIgnoreColliders: (v) => camCtl.setIgnoreColliders(v), clearFovPulses: () => camCtl.clearFovPulses(),
}
window.__zipCtx = zipCtx  // the probe hook
function mechFrame(dt) {
  gameTime += dt
  // InputManager.Zip(): the jump button double-tapped within 0.5 s
  let zipPressed = false
  const jd = isJumpDown()
  zipPointJumpPressed = jd && !zipHeld
  if (zipPointJumpPressed) { const now = gameTime; zipPressed = now - lastJumpPress < 0.5; lastJumpPress = now }
  zipHeld = jd
  swing.updateWallCrash(webHeld, traversalCtx)
  swing.updateZipForce(traversalCtx, dt)
  if (swing.updateAirZip(traversalCtx, zipPressed)) mechSt.phase = 'move'
  const now = gameTime
  const inp = readInput()
  // FuserZipToPoint::UpdateZipPoint(input) → UpdateMechanism(dirX, dirZ, stickMag, jump).
  // The ZipPoint button is Q on the keyboard (the lab's mapping; the owner has
  // not confirmed the desktop bindings)
  if (zipPoint.st.points.length === 0 && CITY.h) zipPoint.setPoints(zipPoint.derivePoints(groundYAt, CITY, CITY.streetY), groundYAt)
  zipPoint.updateZipPoint(zipCtx, zipPressedEdge())
  zipPoint.updateZipHand(zipCtx, dt)
  zipPoint.updateMechanism(zipCtx, inp.dir.x, inp.dir.z, inp.mag, zipPointJumpPressed, dt)
  zipPoint.updateZipSpin(zipCtx, dt)   // <ZipSpin>d__26 runs while it is active
  switch (mechSt.phase) {
    case 'move': {
      // FuserController::Update — UpdateMovement, then UpdateOverall, then the
      // traversal speed, every frame, grounded or not
      if (fuser.State === ZIP_STATE.ZipPoint || fuser.State === ZIP_STATE.CornerIdle) { mv.launched = null; mv.landed = null; break }
      fuser.isGrounded = mechSt.root.y <= groundYAt(mechSt.root.x, mechSt.root.z) + 0.9 + 1e-3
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
      mv.launched = null; mv.landed = null
      const water = inWater()
      fuser.isInWater = water
      mv.updateMovement(inp.mag > 0 ? inp.dir : { x: 0, y: 0, z: 0 }, stick, isRun(), js, water, dt)
      mv.waterSurf(water, dt)
      mv.updateOverall(dt)
      mv.updateTraversalSpeed(dt)
      if (mv.landed && mv.impact) { mechSt.impactShake = 0.35; mv.impact = false }
      if (mv.landed) swing.resetZipTries()
      // the web attaches ONLY while the player holds the web button
      if (webHeld && now >= mechSt.cooldownUntil) {
        mechSt.search += K.searchInc
        if (mechSt.search >= 1) { mechSt.search = 0; doAttach() }
      }
      break
    }
    case 'swing': {
      if (!mech.on) break
      fuser.isGrounded = mechSt.root.y <= groundYAt(mechSt.root.x, mechSt.root.z) + 0.9 + 1e-3
      // the game's own speed property (FuserController.Velocity, decompiled):
      // Swinging state → speed = clamp01(GetFloat("Swing")) × 7 + 3. The
      // hand-chase speed stays the mechanic's internal measure.
      animParams.Swing = Math.max(0, Math.min(1, mech.swingFloat))
      const hand = gripHandWorld(mech.grip)
      mech.speed = mech.prevHand.distanceTo(hand) / Math.max(dt, 1e-4)
      mechSt.peakSpeed = Math.max(mechSt.peakSpeed, mech.speed)
      // UpdateSwing: Move(x = p.x × L, y = gravity×dt + (p.y − gravity×dt) × L, z = p.z × L)
      // with movement._gravity — the movement's vertical velocity, which stays as it
      // was at the attach (UpdateMovement leaves it alone while swinging)
      const out = swing.swingMechanism(hand, mv._gravity, dt, inp.dir, inp.mag, groundYAt(mechSt.root.x, mechSt.root.z))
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
      // SwingEnd (State 0x80): UpdateMovement returns early in the game, so
      // the end state plays while UpdateOverall carries the release impulse
      // (the force vector dumps at 1.5/s falling / 0.75/s otherwise). The
      // game's swing code integrates the vertical velocity through this
      // state; the lab integrates _gravity with the same -15 × falloff.
      fuser.State = STATE.Air   // the release: State = Air while the SwingEnd clip plays
      fuser.isGrounded = mechSt.root.y <= groundYAt(mechSt.root.x, mechSt.root.z) + 0.9 + 1e-3
      mv.updateFallTimer(dt)
      mv.updateForce(dt)
      if (!fuser.isGrounded) mv._gravity += dt * -15.0 * mv.fallOff(fuser.TraversalSpeedNormalized)
      mechSt.root.y += mv._gravity * dt
      if (mechSt.root.y <= groundYAt(mechSt.root.x, mechSt.root.z) + 0.9) { mechSt.root.y = groundYAt(mechSt.root.x, mechSt.root.z) + 0.9; landFromAir(); break }
      mv.updateTraversalSpeed(dt)
      // the end state hands off by itself (Layer 1: the SwingEnd / SwingCut /
      // SwingFail states exit to Air or Fall_Loop on their own exit times)
      if (!animator.isTagPlaying('SwingEnd', 1)) {
        mechSt.phase = 'move'
        fuser.State = fuser.isGrounded ? STATE.Normal : STATE.Air
        mechSt.rigQ = null
      }
      break
    }
  }
  syncFlagsFromAnimator()
  syncLayerWeights(dt)
  animator.update(dt)
  if (cityLook) cityLook.update(dt)
}
// the landing from the air states (swing end / fall): the decompile's landing
// block runs inside UpdateMovement on the next grounded frame; the lab hands
// it the trigger it needs
function landFromAir() {
  if (!mv.landTrigger) mv.landTrigger = true
  mechSt.phase = 'move'
  fuser.State = STATE.Normal
  mechSt.rigQ = null
}

// ---------- the web visuals + the camera + the HUD ----------
const zipWeb = { on: false, point: new T.Vector3(), hand: 'right' }
function drawWeb() {
  const targetFade = (mechSt.phase === 'swing' && mech.on) ? 1 : 0
  webFade += (targetFade - webFade) * 0.18
  const show = (mech.on && webFade > 0.02) || zipWeb.on
  tetherLine.visible = dropLine.visible = anchorMarker.visible = show
  if (show) {
    if (zipWeb.on && !mech.on) {
      const hand = gripHandWorld(zipWeb.hand)
      tetherLine.geometry.setFromPoints([hand, zipWeb.point])
      anchorMarker.position.copy(zipWeb.point)
      dropLine.geometry.setFromPoints([zipWeb.point.clone(), new T.Vector3(zipWeb.point.x, 0, zipWeb.point.z)])
      dropLine.computeLineDistances()
      return
    }
    const hand = gripHandWorld(mech.grip)
    tetherLine.geometry.setFromPoints([hand, mech.tetherPos])
    anchorMarker.position.copy(mech.tetherPos)
    dropLine.geometry.setFromPoints([mech.tetherPos.clone(), new T.Vector3(mech.tetherPos.x, 0, mech.tetherPos.z)])
    dropLine.computeLineDistances()
  }
}

const skEl = document.getElementById('skate')
const HUD = () => hudEl.innerHTML =
  `phase <b>${mechSt.phase}</b> · <b>${fuser.isGrounded ? 'grounded' : 'air'}</b> · vy <b>${mv._gravity.toFixed(1)}</b> m/s · Speed <b>${animParams.Speed.toFixed(2)}</b>` +
  (fuser.isJumpHold ? ` · <b>charging ${(Math.max(0, Math.min(1, (mv._jumpCooldown - mv.JumpHoldStart) / mv.JumpHoldTime)) * 100).toFixed(0)}%</b>` : '') +
  ` · traversal <b>${fuser.TraversalSpeed.toFixed(1)}</b> · position <b>${mechSt.root.x.toFixed(0)}, ${mechSt.root.y.toFixed(1)}, ${mechSt.root.z.toFixed(0)}</b>` +
  `<br><span class="note">${animator.debug()}</span>` +
  `<br><span class="note">WASD move (relative to the camera) · Shift run · Space jump (hold to charge, release to launch) · E / right-click web (hold) · drag the mouse to look · double-tap Space in the air = zip (web zip) · <b>Q</b> = zip to the aimed point (blue ring) · the basin west of the spawn is water (recreation)</span>`

let groundLastPos = new T.Vector3()
// the character's travel (world units per second) and its heading, smoothed —
// the camera's air/swing auto-center and FOV read these
let camSpeed = 0, camVelYaw = 0, lastRoot = new T.Vector3()
const vel = new T.Vector3()   // the character's velocity (world units per second), for FuserController.Velocity
function velocityHeadingYaw(dt) {
  if (dt <= 0) return camVelYaw
  const dx = mechSt.root.x - lastRoot.x, dz = mechSt.root.z - lastRoot.z, dy = mechSt.root.y - lastRoot.y
  vel.set(dx / dt, dy / dt, dz / dt)
  camSpeed += (Math.hypot(dx, dz) / dt - camSpeed) * Math.min(1, dt * 6)
  if (dx * dx + dz * dz > 1e-6) camVelYaw += Math.atan2(Math.sin(Math.atan2(dx, dz) - camVelYaw), Math.cos(Math.atan2(dx, dz) - camVelYaw)) * Math.min(1, dt * 6)
  lastRoot.copy(mechSt.root)
  return camVelYaw
}
// one presented frame: simulation, camera, web line, HUD, render (also the hand-stepped
// probe entry point through window.__dbg.frame)
// FuserIK::UpdateIK — while swinging, the hand on the web side (the SwingMirror bool)
// is pulled toward a point 3 m from the character's position along the tether, with
// the weight FuserIK.swingIk gives for FuserSwing.swingIKLerp; both hand weights ease
// toward their goals (the serialized `smooth` is the rate — the factor line is cut in
// the export, LAB ASSUMPTION). Unity's two-bone IK is solved analytically here with
// the elbow pointing outward.
const ikHands = { r: { w: 0, goal: 0, target: new T.Vector3() }, l: { w: 0, goal: 0, target: new T.Vector3() } }
const _v1 = new T.Vector3(), _v2 = new T.Vector3(), _v3 = new T.Vector3(), _q1 = new T.Quaternion(), _q2 = new T.Quaternion(), _q3 = new T.Quaternion()
function applySwingIK(dt) {
  const on = fuser.State === STATE.Swinging && mech.on
  if (on) {
    _v1.subVectors(mech.tetherPos, mechSt.root)
    if (_v1.lengthSq() < 1e-8) _v1.set(0, 1, 0); else _v1.normalize()
    _v2.copy(mechSt.root).addScaledVector(_v1, 3.0)
    // FuserIK.swingIk is the style's HandIK curve (assigned at attach); Unity clamps an IK weight to [0, 1]
    const w = swing.ikWeight(mech, mech.ikLerp)
    const m = animator.getBool('SwingMirror')
    ikHands.l.goal = m ? w : 0; ikHands.r.goal = m ? 0 : w
    ;(m ? ikHands.l : ikHands.r).target.copy(_v2)
  } else { ikHands.r.goal = 0; ikHands.l.goal = 0 }
  const k = Math.min(1, dt * swing.ik.smooth)
  ikHands.r.w += (ikHands.r.goal - ikHands.r.w) * k
  ikHands.l.w += (ikHands.l.goal - ikHands.l.w) * k
  if (ikHands.r.w > 0.002) twoBoneIK(bones.armR, bones.foreR, bones.handR, ikHands.r.target, ikHands.r.w, -1)
  if (ikHands.l.w > 0.002) twoBoneIK(bones.armL, bones.foreL, bones.handL, ikHands.l.target, ikHands.l.w, 1)
}
function twoBoneIK(upper, fore, hand, target, w, side) {
  upper.updateMatrixWorld(true)
  const S = upper.getWorldPosition(_v1).clone(), E = fore.getWorldPosition(_v2).clone(), H = hand.getWorldPosition(_v3).clone()
  const a = S.distanceTo(E), b = E.distanceTo(H)
  const toTarget = target.clone().sub(S)
  let d = toTarget.length()
  d = Math.max(Math.abs(a - b) + 1e-3, Math.min(a + b - 1e-3, d))
  const dir = toTarget.normalize()
  const cosA = Math.max(-1, Math.min(1, (a * a + d * d - b * b) / (2 * a * d))), sinA = Math.sqrt(1 - cosA * cosA)
  // the elbow bends toward the character's side (slightly back)
  const fx = Math.sin(mechSt.rigYaw), fz = Math.cos(mechSt.rigYaw)
  _v1.set(fz * side - fx * 0.3, 0, -fx * side - fz * 0.3)
  _v1.addScaledVector(dir, -_v1.dot(dir))
  if (_v1.lengthSq() < 1e-6) _v1.set(dir.y, -dir.x, 0)
  _v1.normalize()
  const E2 = S.clone().addScaledVector(dir, a * cosA).addScaledVector(_v1, a * sinA)
  const H2 = S.clone().addScaledVector(dir, d)
  // rotate the upper arm so the elbow lands on E2, then the forearm so the hand lands on H2,
  // each rotation slerped from identity by the IK weight (world space, applied in parent space)
  const turn = (bone, from, to) => {
    _q1.setFromUnitVectors(from.normalize(), to.normalize())
    _q2.identity().slerp(_q1, w)
    bone.parent.getWorldQuaternion(_q3)
    bone.quaternion.premultiply(_q3.clone().invert().multiply(_q2).multiply(_q3))
  }
  turn(upper, E.sub(S), E2.sub(S))
  upper.updateMatrixWorld(true)
  const E3 = fore.getWorldPosition(new T.Vector3()), H3 = hand.getWorldPosition(new T.Vector3())
  turn(fore, H3.sub(E3), H2.sub(E3))
  fore.updateMatrixWorld(true)
}
function frame(dt) {
mechFrame(dt)
mixer.update(dt)
animator.postUpdate()
carrier.position.copy(mechSt.root)
// the root rotation: FuserSwing slerps the whole root quaternion (pitch and
// roll included — the lab used to keep only its yaw); yawFix folds in the
// viewer's rig offset
if (mechSt.rigQ) { _q3.setFromEuler(new T.Euler(0, mechSt.yawFix || 0, 0)); carrier.quaternion.copy(_q3).multiply(mechSt.rigQ) }
else carrier.rotation.set(0, mechSt.rigYaw, 0)
carrier.updateMatrixWorld(true)
applySwingIK(dt)
// the skate meter: the ground gait's calibration instrument (the feet ride
// the legs; the lowest of the four is the planted one)
const feetWorld = footProbes.map((b) => b.getWorldPosition(new T.Vector3()))
if (feetWorld.length) {
  const low = feetWorld.reduce((a, b) => a.y < b.y ? a : b)
  if (mechSt.phase === 'move' && fuser.isGrounded && lastFootWorld && dt > 0) skate = Math.min(30, low.distanceTo(lastFootWorld) / Math.max(dt, 1e-3))
  lastFootWorld = low.clone()
}
// CamControl::LateUpdate — the view profile follows the player's state
const velYaw = velocityHeadingYaw(dt)
const camState = mechSt.phase === 'swing' ? 'Swing'
  : fuser.isGrounded ? 'Movement'
  : fuser.isFalling ? 'Fall' : 'Air'
window.__dbg = { frame, zipWeb, swing, zipPoint, CITY, zipMarker, ikDebug: () => ({ r: +ikHands.r.w.toFixed(2), rg: +ikHands.r.goal.toFixed(2), l: +ikHands.l.w.toFixed(2), lg: +ikHands.l.goal.toFixed(2) }), scene, camera, mechSt, towers, carrier, cityMeshes, renderer, clip: (n) => byName.get(n), mv, fuser, jumpState, groundYAt, raycast: traversalCtx.raycast, cityRaycast, animator, ctx: traversalCtx, feet: () => footProbes.map((b) => b.getWorldPosition(new T.Vector3())), step: (dt) => { mechFrame(dt); mixer.update(dt); animator.postUpdate(); carrier.position.copy(mechSt.root); carrier.rotation.y = mechSt.rigYaw; carrier.updateMatrixWorld(true); applySwingIK(dt) }, footBones: () => footProbes }
if (!window.__freeCam) {
  // the character's world orientation (UpdateSwingAngle reads eulerAngles.x, the
  // swing branch its z, the zip branch its y)
  _q3.copy(carrier.quaternion)
  const rigE = new T.Euler().setFromQuaternion(_q3, 'YXZ')
  camCtl.update(dt, Object.assign({
    root: mechSt.root, state: fuser.State, speed: vel.length(),
    swing: animParams.Swing, isJumpHold: fuser.isJumpHold, hold: animParams.Hold,
    isFalling: fuser.isFalling, isSwingEnd: fuser.isSwingEnd, inWater: fuser.isInWater, surf: !!mv.surf,
    isZapTop: fuser.isZapTop, isCrawlTop: animator.isNamePlayingAbs('Crawl_Top', 1),
    // the remaining branches' inputs: the crawl (Speed / Lean floats, crawlOnce), combat (no
    // enemies in the lab), the glider (layer-2 state names, FuserGlide.X_OFFSET), the slingshot hold
    speedParam: animParams.Speed, lean: animParams.Lean ?? 0, crawlOnce: false,   // no FuserWallCrawl component in the lab maxSearchLength: swingData.grappleSearch.maxSearchLength,
    isFinisher: false, isFighting: false, combatTarget: null,
    glideStarting: animator.isTag('Glide_Start', 2) && !animator.isNamePlayingAbs('Glide', 2), glideX: 0,
    isSlingHold: false, speedLines: (v) => speedLines.setWeight(v),
    rootYaw: rigE.y / DEG, rigYaw: rigE.y, rigPitch: rigE.x / DEG, rigRoll: rigE.z / DEG,
    rootForward: new T.Vector3(0, 0, 1).applyQuaternion(_q3),
  }, window.__camOverride || {}))   // the probe hook: force a branch's inputs
}
// the effects: SpeedLines (gameplay pushes Weight; the falling hook is a floor)
speedLines.floorWeight(mv.speedLines || 0)
speedLines.update(dt)
// WaterParticle: SetParticle on entering / leaving water, SetJetParticle on
// the surf flag; the effect sits at the feet (WaterManager.particleOffset 0.15)
waterFX.setParticle(!!fuser.isInWater)
waterFX.setJetParticle(!!(mv.surf && fuser.isInWater))
_feet.set(mechSt.root.x, WATER.y + 0.15, mechSt.root.z)
waterFX.updatePosition(_feet, vel)
waterFX.fixedUpdate(dt)
waterFX.update(dt, camSpeed)
if (mechSt.impactShake > 0) {
  mechSt.impactShake -= dt
  const a = Math.max(0, mechSt.impactShake) * 0.25
  camera.position.x += (Math.random() - 0.5) * a; camera.position.y += (Math.random() - 0.5) * a
}
drawWeb()
renderer.render(scene, camera)
HUD()
skEl.firstElementChild.style.width = Math.min(100, skate / 3 * 100) + '%'
skEl.classList.toggle('bad', mechSt.phase === 'move' && fuser.isGrounded && skate > (isRun() ? mv.SprintSpeed : mv.JogSpeed) * 0.35)
skEl.title = `stance-foot world speed: ${skate.toFixed(2)} m/s (the ground gait calibration)`
void groundLastPos
}
renderer.setAnimationLoop(() => frame(Math.min(clock.getDelta(), 0.05)))
