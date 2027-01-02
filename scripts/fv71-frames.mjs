// fv-71: the two frames the branches probe measures but does not show — the camera pushed
// against a facade (toward-wall state) and a close-up of the water particles with the
// game's textures. Run after scripts/fv71-camera-branches.mjs.
import { chromium } from 'playwright-core'
import { mkdirSync } from 'node:fs'
mkdirSync('out/fv71', { recursive: true })
const cache = process.env.HOME + '/.cache/ms-playwright'
const dirs = (await (await import('node:fs')).promises.readdir(cache)).filter((d) => d.startsWith('chromium-')).sort().reverse()
const browser = await chromium.launch({ executablePath: cache + '/' + dirs[0] + '/chrome-linux64/chrome', args: ['--no-sandbox', '--use-gl=swiftshader'] })
const page = await browser.newPage({ viewport: { width: 1100, height: 760 } })
const errors = []
page.on('pageerror', (e) => errors.push('pageerror: ' + e.message))
page.on('response', (r) => { if (r.status() >= 400) errors.push('http ' + r.status() + ' ' + r.url()) })
await page.goto(process.argv[2] || 'http://127.0.0.1:4179/lab/lab.html', { waitUntil: 'domcontentloaded', timeout: 60000 })
await page.waitForFunction('window.__dbg && window.__fx && document.getElementById("status").textContent.includes("clips loaded")', null, { timeout: 300000 })
const log = (k, v) => console.log(k.padEnd(30), typeof v === 'string' ? v : JSON.stringify(v))
const shot = async (name) => { const p = `out/fv71/${name}.png`; await page.screenshot({ path: p, timeout: 240000 }); console.log('frame', p) }
await page.evaluate(() => { const d = window.__dbg; d.renderer.setAnimationLoop(null); d.renderer.setPixelRatio(0.6); window.__freeCam = false; for (let i = 0; i < 30; i++) d.frame(1 / 60) })

// A. the camera against the facade: the character 1.2 m from the nearest wall, the camera behind the wall
const coll = await page.evaluate(() => {
  const d = window.__dbg, c = window.__cam, V = d.camera.position.constructor
  const r = d.mechSt.root; r.set(429.8, 39.7, -793.3)
  let best = null
  for (let i = 0; i < 48; i++) {
    const a = i * Math.PI / 24, dir = new V(Math.sin(a), 0, Math.cos(a))
    const h = d.cityRaycast(new V(r.x, r.y + 1.2, r.z), dir, 80)
    if (h && (!best || h.distance < best.distance)) best = { distance: h.distance, dir }
  }
  const h0 = d.cityRaycast(new V(r.x, r.y + 1.2, r.z), best.dir, 80)
  const n = new V(h0.normal.x, 0, h0.normal.z).normalize(), wall = h0.point.clone()
  const stand = wall.clone().addScaledVector(n, 1.2)
  r.set(stand.x, stand.y - 1.2, stand.z); d.mechSt.rigYaw = Math.atan2(n.x, n.z); d.fuser.State = 1; d.mechSt.phase = 'move'; d.mv._gravity = 0
  window.__camOverride = {}
  c.cam.yaw = Math.atan2(n.x, n.z); c.cam.pitch = 5   // forward = n (away from the wall): the camera wants to sit beyond the wall
  for (let i = 0; i < 60; i++) d.frame(1 / 60)
  const cam = d.camera.position.clone()
  return { cam: cam.toArray().map((v) => +v.toFixed(2)), char: r.toArray().map((v) => +v.toFixed(2)), camToChar: +cam.distanceTo(r).toFixed(2), colliding: c.state.colliding }
})
log('A camera at the wall', coll)
await shot('g-collision-toward')

// B. the water particles close up: foam quads on the surface, the jet while surfing, the splash on entry
const wa = await page.evaluate(() => {
  const d = window.__dbg, fx = window.__fx
  d.mechSt.root.set(410, 38.4, -798); d.mechSt.rigYaw = -Math.PI / 2; d.fuser.State = 0x80; d.mechSt.phase = 'move'; d.mv._gravity = 0; window.__camOverride = null
  for (let i = 0; i < 6; i++) d.frame(1 / 60)
  d.mv._waterSurfForce = 10; d.mv.surf = true
  for (let i = 0; i < 24; i++) d.frame(1 / 60)
  return { st: { ...fx.waterFX.st }, alive: fx.waterFX.debug() }
})
log('B water particles', wa)
// a close-up render with a one-off camera (the lab's own camera keeps the game's framing)
await page.evaluate(() => {
  const d = window.__dbg, p = d.mechSt.root
  const cam = new d.camera.constructor(50, 610 / 760, 0.1, 2500)
  cam.position.set(p.x + 4.5, p.y + 2.2, p.z - 5.5); cam.lookAt(p.x, p.y - 0.3, p.z); cam.updateMatrixWorld(true)
  d.renderer.render(d.scene, cam)
})
await shot('h-water-closeup')
log('errors', errors.length ? errors : 'none')
await browser.close()
