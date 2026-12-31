// The Spider Fuser mechanics lab (fv-60) — mechanics first, Swingverse second.
//
// What runs here, plainly: the game's own Spider-Man (the recovered
// production pack, extracted to lab-assets/spider-man.glb — 88 layout
// joints, the real suit, meshopt) playing the game's own clips from the
// fv-51 bank set (/banks/<family>.glb — the same serving the game's ?fuser
// uses), with movement driven by the CALIBRATED gait speeds and NOTHING
// procedural underneath. The clips are in-place (the game's movement code
// owned the travel — see CONTEXT §12), so the lab's world translation is
// the calibration instrument: the skate meter (the planted foot's world
// speed) reads the mismatch, the side-by-side reference video is the truth,
// and the calibrated values get recorded as the game's movement constants.
//
// Desktop keyboard first (W/S steps through the gait ladder), touch after.
// The blend points between gaits are recreation — tuned against the video.
import * as T from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js'
import { parseBank } from '../src/player/spider/fuser-bank-web.js'

// ---------- the calibration state (recorded per gait as it is tuned) ----------
// m/s per gait — the STARTING points for the tuning session, not final
// constants. The tuned values get recorded in docs/fuserverse/LAB-LOG.md.
const CALIBRATION = { Idle: 0, Crouch_Idle: 0, Walk: 1.6, CombatRun: 4.5, Sprint: 8.0 }
const GAITS = ['Idle', 'Crouch_Idle', 'Walk', 'CombatRun', 'Sprint']
const BANK_BASE_CANDIDATES = ['/banks/', '/assets/banks/'] // deployed | local repo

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
scene.fog = new T.Fog(0x0d1420, 30, 160)
const camera = new T.PerspectiveCamera(55, stage.clientWidth / stage.clientHeight, 0.1, 400)
addEventListener('resize', () => {
  camera.aspect = stage.clientWidth / stage.clientHeight
  camera.updateProjectionMatrix()
  renderer.setSize(stage.clientWidth, stage.clientHeight)
})
const sun = new T.DirectionalLight(0xfff2e0, 2.4); sun.position.set(6, 10, 4)
scene.add(sun, new T.AmbientLight(0x8fa3c8, 0.9), new T.HemisphereLight(0x9ab4e0, 0x30281e, 0.7))
const ground = new T.Mesh(new T.PlaneGeometry(40, 400), new T.MeshStandardMaterial({ color: 0x1a2233, roughness: 0.95 }))
ground.rotation.x = -Math.PI / 2; ground.position.z = 190
scene.add(ground)
const grid = new T.GridHelper(400, 400, 0x2e4a6b, 0x1c2a40); grid.position.y = 0.002; grid.position.z = 190
scene.add(grid)
const postMat = new T.MeshBasicMaterial({ color: 0x3a5a8c })
for (let z = 0; z <= 380; z += 10) for (const x of [-6, 6]) {
  const post = new T.Mesh(new T.BoxGeometry(0.12, 1.6, 0.12), postMat)
  post.position.set(x, 0.8, z); scene.add(post)
}

// ---------- load the game's own Spider-Man ----------
status('loading Spider-Man (the recovered production pack)…')
const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder)
const gltf = await loader.loadAsync('/lab-assets/spider-man.glb')
const rig = gltf.scene
rig.traverse((o) => { o.frustumCulled = false })
const carrier = new T.Group()
carrier.add(rig)
scene.add(carrier)
const footL = rig.getObjectByName('foot_l'), footR = rig.getObjectByName('foot_r')
if (!footL || !footR) throw new Error('the rig is missing its layout feet')
status('Spider-Man loaded — loading the authentic clip bank…')

// ---------- load the bank's locomotion clips (the dual base: deployed | local repo) ----------
async function loadBank(base) {
  const catalog = await (await fetch('/data.json')).json()
  const census = await (await fetch('/fv47-census.json')).json()
  const res = await fetch(base + 'locomotion.glb')
  if (!res.ok) throw new Error('HTTP ' + res.status + ' for ' + base + 'locomotion.glb')
  const bank = await parseBank(await res.arrayBuffer())
  const names = [...bank.banks.keys()].map((n) => n.replace(/^fv-/, ''))
  return { names, clipFor: async (name) => {
    const entry = bank.banks.get('fv-' + name)
    if (!entry) throw new Error('the bank has no clip ' + name)
    const tracks = []
    for (const [bone, props] of Object.entries(entry.channels)) {
      if (props.rotation) tracks.push(new T.QuaternionKeyframeTrack(bone + '.quaternion', [...props.rotation.times], [...props.rotation.values]))
      if (props.translation) tracks.push(new T.VectorKeyframeTrack(bone + '.position', [...props.translation.times], [...props.translation.values]))
    }
    return new T.AnimationClip(name, entry.duration, tracks)
  } }
}
let bank = null, bankBase = null
for (const base of BANK_BASE_CANDIDATES) {
  try { bank = await loadBank(base); bankBase = base; break } catch (e) { console.warn('bank base ' + base + ' failed: ' + e.message) }
}
if (!bank) throw new Error('no bank base served')
status(`Spider-Man + ${bank.names.length} locomotion clips loaded from ${bankBase}`)

// the gait ladder: the gaits the bank serves, in calibration order
const ladder = GAITS.filter((g) => bank.names.includes(g))

// ---------- playback ----------
const mixer = new T.AnimationMixer(rig)
let current = null            // {name, action|null} — the action lands async
const actions = new Map()     // gait name → built action
let building = new Set()
function serve(name, fade = 0.25) {
  if (!ladder.includes(name)) return
  if (actions.has(name)) {
    const action = actions.get(name)
    if (current?.name === name) return
    if (current?.action) current.action.fadeOut(fade)
    action.reset().fadeIn(fade).play()
    current = { name, action }
    markRow(name)
    return
  }
  if (building.has(name)) return
  building.add(name)
  bank.clipFor(name).then((clip) => {
    // the mixer never touches the hip's position track: the body height rides
    // the bones (the bounce convention), the root stays the calibration's
    const stripped = clip.clone()
    stripped.tracks = stripped.tracks.filter((tr) => !tr.name.startsWith('hip.position'))
    const action = mixer.clipAction(stripped)
    action.setLoop(T.LoopRepeat, Infinity)
    actions.set(name, action)
    building.delete(name)
    if (current?.name === name) { // the gait was chosen while the clip built
      if (current.action) current.action.fadeOut(fade)
      action.reset().fadeIn(fade).play()
      current = { name, action }
      markRow(name)
    }
  }).catch((e) => { building.delete(name); console.error('clip ' + name + ' failed: ' + e.message) })
}

// ---------- the calibration HUD ----------
const table = document.getElementById('ladder')
table.innerHTML = `<tr><th>gait</th><th class="num">speed m/s</th><th>state</th></tr>`
for (const g of ladder) {
  const tr = document.createElement('tr'); tr.dataset.gait = g
  tr.innerHTML = `<td>${g}</td><td class="num" data-speed>${(CALIBRATION[g] ?? 0).toFixed(2)}</td><td class="note">${CALIBRATION[g] ? 'start value' : 'tune me'}</td>`
  table.appendChild(tr)
}
const markRow = (g) => { for (const tr of table.querySelectorAll('tr')) tr.classList.toggle('live', tr.dataset.gait === g) }
markRow('Idle')

// ---------- keyboard: W/S step through the gait ladder ----------
let targetGait = 'Idle'
function setGait(g) { if (ladder.includes(g)) { targetGait = g; markRow(g); serve(g) } }
addEventListener('keydown', (e) => {
  if (e.repeat) return
  const i = ladder.indexOf(targetGait)
  if (e.code === 'KeyW' || e.code === 'ArrowUp') setGait(ladder[Math.min(ladder.length - 1, i + 1)])
  if (e.code === 'KeyS' || e.code === 'ArrowDown') setGait(ladder[Math.max(0, i - 1)])
})

// ---------- the frame loop: playback + calibrated travel + skate ----------
const world = new T.Vector3()
let skate = 0, lastFootWorld = null
const clock = new T.Clock()
const camPos = new T.Vector3(), camLook = new T.Vector3()
const fl = new T.Vector3(), fr = new T.Vector3()
const travelHeading = 0 // the run direction: +Z (turning arrives with the input milestone)

renderer.setAnimationLoop(() => {
  const dt = Math.min(clock.getDelta(), 0.05)
  serve(targetGait)
  mixer.update(dt)
  // the calibrated travel: the world moves at the gait's calibrated speed
  const v = CALIBRATION[targetGait] ?? 0
  world.x += Math.sin(travelHeading) * v * dt
  world.z += Math.cos(travelHeading) * v * dt
  carrier.position.set(world.x, 0, world.z)
  carrier.rotation.y = travelHeading
  // the skate meter: the world speed of the lower foot (the plant heuristic —
  // refined when stance detection lands)
  footL.getWorldPosition(fl); footR.getWorldPosition(fr)
  const low = fl.y < fr.y ? fl : fr
  if (lastFootWorld && dt > 0) skate = Math.min(30, low.distanceTo(lastFootWorld) / Math.max(dt, 1e-3))
  lastFootWorld = low.clone()
  // the chase camera
  camPos.set(world.x - Math.sin(travelHeading) * 4.2, 2.1, world.z - Math.cos(travelHeading) * 4.2)
  camera.position.lerp(camPos, 1 - Math.exp(-dt * 4))
  camLook.set(world.x, 1.0, world.z)
  camera.lookAt(camLook)
  renderer.render(scene, camera)
  hud(`gait <b>${targetGait}</b> · clip <b>${current?.name ?? '…'}</b> · calibrated <b>${v.toFixed(2)} m/s</b> · distance <b>${world.z.toFixed(1)} m</b> · skate <b>${skate.toFixed(2)}</b>`)
  const sk = document.getElementById('skate')
  sk.firstElementChild.style.width = Math.min(100, skate / 8 * 100) + '%'
  sk.classList.toggle('bad', skate > Math.max(0.6, (CALIBRATION[targetGait] ?? 0) * 0.3))
  sk.title = `stance-foot world speed: ${skate.toFixed(2)} m/s — tune the gait's calibrated value until this reads near zero`
})
