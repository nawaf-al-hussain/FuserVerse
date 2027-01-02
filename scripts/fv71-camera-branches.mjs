// fv-71: the remaining camera branches (WallCrawling, Combat, Gliding, Interaction), the swing end as Air, and —
// once decompiled — AdvCamCollision and the FOV pulse. Hand-stepped, one rendered frame per branch.
import { chromium } from 'playwright-core'
import { mkdirSync } from 'node:fs'
mkdirSync('out/fv71', { recursive: true })
const cache = process.env.HOME + '/.cache/ms-playwright'
const dirs = (await (await import('node:fs')).promises.readdir(cache)).filter((d) => d.startsWith('chromium-')).sort().reverse()
const browser = await chromium.launch({ executablePath: cache + '/' + dirs[0] + '/chrome-linux64/chrome', args: ['--no-sandbox', '--use-gl=swiftshader'] })
const page = await browser.newPage({ viewport: { width: 1100, height: 760 } })
const errors = []
page.on('pageerror', (e) => errors.push('pageerror: ' + e.message))
page.on('console', (m) => { if (m.type() === 'error') errors.push('console: ' + m.text().slice(0, 160)) })
page.on('response', (r) => { if (r.status() >= 400) errors.push('http ' + r.status() + ' ' + r.url().replace(/^https?:\/\/[^/]+/, '')) })
await page.goto(process.argv[2] || 'http://127.0.0.1:4179/lab/lab.html', { waitUntil: 'domcontentloaded', timeout: 60000 })
await page.waitForFunction('window.__dbg && window.__fx && document.getElementById("status").textContent.includes("clips loaded")', null, { timeout: 300000 })
const log = (k, v) => console.log(k.padEnd(30), typeof v === 'string' ? v : JSON.stringify(v))
const shot = async (name) => { const p = `out/fv71/${name}.png`; await page.screenshot({ path: p, timeout: 240000 }); console.log('frame', p) }
await page.evaluate(() => { const d = window.__dbg; d.renderer.setAnimationLoop(null); d.renderer.setPixelRatio(0.35); window.__freeCam = false; for (let i = 0; i < 30; i++) d.frame(1 / 60) })
const cam = () => page.evaluate(() => { const c = window.__cam; return { pitch: +c.cam.pitch.toFixed(2), yaw: +(c.cam.yaw * 57.3).toFixed(1), fov: +c.fov.toFixed(2), profile: c.profile, state: window.__dbg.fuser.State, swingEnd: window.__dbg.fuser.isSwingEnd, L1: window.__dbg.animator.current(1) } })

// A. the swing end: State Air (2) with isSwingEnd while the SwingEnd clip plays; the Air camera (no fall drift)
await page.evaluate(() => {
  const d = window.__dbg
  d.mechSt.root.set(429.8, 75, -793.3); d.mechSt.rigYaw = Math.PI / 2; d.mv._gravity = 0
  d.frame(1 / 60); window.__cam.resetYaw(Math.PI / 2)
  dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyW' })); dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyE' }))
  for (let i = 0; i < 30; i++) d.frame(1 / 60)
  dispatchEvent(new KeyboardEvent('keyup', { code: 'KeyE' }))
  for (let i = 0; i < 12; i++) d.frame(1 / 60)
})
log('A swing end (12f after release)', await cam())
log('A end numbers', await page.evaluate(() => { const d = window.__dbg; return { gravity: +d.mv._gravity.toFixed(1), force: { x: +d.mv.force.x.toFixed(1), y: +d.mv.force.y.toFixed(1), z: +d.mv.force.z.toFixed(1) }, velFOV: +window.__cam.state.velFOV.toFixed(1), root: d.mechSt.root.toArray().map((v) => +v.toFixed(2)) } }))
await shot('a-swing-end')
await page.evaluate(() => { dispatchEvent(new KeyboardEvent('keyup', { code: 'KeyW' })); for (let i = 0; i < 120; i++) window.__dbg.frame(1 / 60) })
log('A after the end', await cam())

// B. WallCrawling: pitch drifts up at 45°/s (Speed 0.2, Lean 0) inside [−60, 55]; offset.y follows the pitch
const crawl = await page.evaluate(() => {
  const d = window.__dbg, c = window.__cam
  d.mechSt.root.set(429.8, 39.7, -793.3); d.mechSt.phase = 'move'; d.fuser.State = 4; window.__camOverride = { state: 4, speedParam: 0.2, lean: 0 }
  c.cam.pitch = 20; for (let i = 0; i < 4; i++) d.frame(1 / 60)
  const p0 = c.cam.pitch; for (let i = 0; i < 20; i++) d.frame(1 / 60)
  const p20 = c.cam.pitch, prof = c.profile
  for (let i = 0; i < 120; i++) d.frame(1 / 60)
  const floor = c.cam.pitch
  window.__camOverride = { state: 4, speedParam: 0.2, lean: 0.5 }; for (let i = 0; i < 20; i++) d.frame(1 / 60)
  const leanHeld = c.cam.pitch
  window.__camOverride = { state: 4, speedParam: 0.2, lean: 0, crawlOnce: true }; c.cam.pitch = 10; for (let i = 0; i < 30; i++) d.frame(1 / 60)
  const once = c.cam.pitch
  return { p0: +p0.toFixed(2), p20: +p20.toFixed(2), expected20: +(20 - 45 * 20 / 60).toFixed(2), prof, floor: +floor.toFixed(2), leanHeld: +leanHeld.toFixed(2), crawlOnce30f: +once.toFixed(2) }
})
log('B wall crawling', crawl)
await shot('b-wallcrawl')
// C. Combat: with a target while fighting, the view turns to it (yaw dt×3, pitch dt×1.5 toward its pitch + 15)
const combat = await page.evaluate(() => {
  const d = window.__dbg, c = window.__cam
  const r = d.mechSt.root
  window.__camOverride = { state: 0x20, isFighting: true, combatTarget: { x: r.x + 10, y: r.y + 4, z: r.z, clone() { return { ...this } }, sub(v) { return { x: this.x - v.x, y: this.y - v.y, z: this.z - v.z, lengthSq() { return this.x * this.x + this.y * this.y + this.z * this.z }, normalize() { const l = Math.sqrt(this.lengthSq()); this.x /= l; this.y /= l; this.z /= l; return this } } } } }
  c.cam.yaw = 0; c.cam.pitch = 0; for (let i = 0; i < 30; i++) d.frame(1 / 60)
  const mid = { yaw: +(c.cam.yaw * 57.3).toFixed(1), pitch: +c.cam.pitch.toFixed(1), profile: c.profile }
  for (let i = 0; i < 120; i++) d.frame(1 / 60)
  const end = { yaw: +(c.cam.yaw * 57.3).toFixed(1), pitch: +c.cam.pitch.toFixed(1), fov: +c.fov.toFixed(1), profile: c.profile }
  window.__camOverride = { state: 0x20, isFinisher: true }; for (let i = 0; i < 30; i++) d.frame(1 / 60)
  c.look(100, 100); const locked = c.cam.yaw
  const fin = { fov: +c.fov.toFixed(1), profile: c.profile, lookIgnored: locked === c.cam.yaw }
  return { mid, end, fin }
})
log('C combat', combat)
await shot('c-combat')
// D. Gliding: fov = lerp(50, 70, X_OFFSET) (+15 while Glide_Start), pitch → body + 18, yaw auto-center 0.05
const glide = await page.evaluate(() => {
  const d = window.__dbg, c = window.__cam
  d.mechSt.rigQ = null; window.__camOverride = { state: 0x80, glideX: 0.5 }; c.cam.pitch = 0
  for (let i = 0; i < 120; i++) d.frame(1 / 60)
  const a = { fov: +c.fov.toFixed(1), pitch: +c.cam.pitch.toFixed(1), profile: c.profile }
  window.__camOverride = { state: 0x80, glideX: 1, glideStarting: true, rigPitch: 20 }
  for (let i = 0; i < 120; i++) d.frame(1 / 60)
  const b = { fov: +c.fov.toFixed(1), pitch: +c.cam.pitch.toFixed(1), sl: +window.__fx.speedLines.st.weight.toFixed(2) }
  return { a, b }
})
log('D gliding', glide)
await shot('d-glide')
// E. Interaction (slingshot hold): fov → 55, offset.z → 2.5, pitch → −5, yaw auto-center 0.2 extra 15
const sling = await page.evaluate(() => {
  const d = window.__dbg, c = window.__cam
  window.__camOverride = { state: 0x100, isSlingHold: true, hold: 1.5 }; for (let i = 0; i < 120; i++) d.frame(1 / 60)
  const full = { fov: +c.fov.toFixed(1), pitch: +c.cam.pitch.toFixed(1), profile: c.profile }
  window.__camOverride = { state: 0x100, isSlingHold: true, hold: 0.5 }; for (let i = 0; i < 120; i++) d.frame(1 / 60)
  const half = { fov: +c.fov.toFixed(1), profile: c.profile }
  window.__camOverride = null; d.fuser.State = 1
  return { full, half }
})
log('E slingshot hold', sling)
// F. the FOV pulse: AddInOutEvent(20.5, 1.2, "Point Launch", 0.15): rises to 20.5 by 0.18 s, holds to 1.2 s, then eases out at 15/s
const pulse = await page.evaluate(() => {
  const d = window.__dbg, c = window.__cam; window.__camOverride = {}; c.clearFovPulses(); d.fuser.State = 1
  for (let i = 0; i < 60; i++) d.frame(1 / 60)
  const base = c.state.dynFov; c.pulseFov(20.5, 1.2, 0.15)
  const out = []; let t = 0
  for (let i = 0; i < 150; i++) { d.frame(1 / 60); t += 1 / 60; if (i === 5 || i === 10 || i === 20 || i === 50 || i === 71 || i === 72 || i === 80 || i === 100 || i === 140) out.push([+t.toFixed(2), +c.state.dynFov.toFixed(2)]) }
  return { base, out }
})
log('F fov pulse (t, dynFov)', pulse)
// G. the camera collision: the nearest facade around the spawn; the character 1.2 m from it facing away, the camera behind the wall
const coll = await page.evaluate(() => {
  const d = window.__dbg, c = window.__cam, V = d.camera.position.constructor
  const r = d.mechSt.root
  r.set(429.8, 39.7, -793.3)
  let best = null
  for (let i = 0; i < 48; i++) {
    const a = i * Math.PI / 24, dir = new V(Math.sin(a), 0, Math.cos(a))
    const h = d.cityRaycast(new V(r.x, r.y + 1.2, r.z), dir, 80)
    if (h && (!best || h.distance < best.distance)) best = { distance: h.distance, dir }
  }
  if (!best) return { noWall: true }
  const h0 = d.cityRaycast(new V(r.x, r.y + 1.2, r.z), best.dir, 80)
  const n = new V(h0.normal.x, 0, h0.normal.z).normalize()
  const wall = new V(h0.point.x, h0.point.y, h0.point.z)
  const stand = wall.clone().addScaledVector(n, 1.2)
  r.set(stand.x, stand.y - 1.2, stand.z); d.mechSt.rigYaw = Math.atan2(n.x, n.z); d.fuser.State = 1; d.mechSt.phase = 'move'; d.mv._gravity = 0
  window.__camOverride = {}
  c.cam.yaw = Math.atan2(n.x, n.z); c.cam.pitch = 10; window.__freeCam = false   // forward = n (away from the wall): the camera sits beyond the wall
  for (let i = 0; i < 60; i++) d.frame(1 / 60)
  const camA = d.camera.position.clone()
  // the wall's surface at the camera's own height (the facade may not be plumb)
  const atHeight = d.cityRaycast(camA.clone().addScaledVector(n, 5), n.clone().negate(), 10)
  const gap = atHeight ? +Math.abs(camA.clone().sub(atHeight.point).dot(n)).toFixed(3) : null
  const a = { wall: wall.toArray().map((v) => +v.toFixed(2)), normal: n.toArray().map((v) => +v.toFixed(2)), char: r.toArray().map((v) => +v.toFixed(2)), colliding: c.state.colliding, cam: camA.toArray().map((v) => +v.toFixed(2)), gapToWallAtCamHeight: gap, camToChar: +camA.distanceTo(r).toFixed(2), smoothCollider: +c.state.smoothCollider.toFixed(2) }
  c.cam.yaw += Math.PI   // the camera on the open side
  for (let i = 0; i < 60; i++) d.frame(1 / 60)
  const camB = d.camera.position.clone()
  const b = { colliding: c.state.colliding, cam: camB.toArray().map((v) => +v.toFixed(2)), camToChar: +camB.distanceTo(r).toFixed(2) }
  return { scan: { distance: +best.distance.toFixed(2) }, towardWall: a, away: b }
})
log('G collision', coll)
await shot('g-collision')
// H. the water particles with the game's systems: foam quads on the surface, the jet while surfing, the splash on entry
const wa = await page.evaluate(() => {
  const d = window.__dbg, fx = window.__fx
  d.mechSt.root.set(426, 38.4, -795); d.mechSt.rigYaw = -Math.PI / 2; d.fuser.State = 0x80; d.mechSt.phase = 'move'; d.mv._gravity = 0; window.__camOverride = null
  window.__cam.cam.pitch = -35
  for (let i = 0; i < 6; i++) d.frame(1 / 60)
  const splashAlive = fx.waterFX.st.inWater
  d.mv._waterSurfForce = 10; d.mv.surf = true
  for (let i = 0; i < 40; i++) d.frame(1 / 60)
  return { inWater: splashAlive, st: { ...fx.waterFX.st }, foamVisible: fx.waterFX.debug ? fx.waterFX.debug() : null, y: +d.mechSt.root.y.toFixed(2) }
})
log('H water particles', wa)
await shot('h-water')
await page.evaluate(() => { const d = window.__dbg; d.mv.surf = false; d.mv._waterSurfForce = 0; d.mechSt.root.set(300, 60, -600); for (let i = 0; i < 10; i++) d.frame(1 / 60) })
// I. the speed lines with the game's vignette sprite: Weight 1 against the sky and against the city
const sl = await page.evaluate(() => {
  const d = window.__dbg, fx = window.__fx
  d.mechSt.root.set(429.8, 75, -793.3); d.fuser.State = 2; d.mv._gravity = 0
  window.__cam.cam.pitch = -60; window.__cam.cam.yaw = Math.PI / 2
  for (let i = 0; i < 10; i++) d.frame(1 / 60)
  fx.speedLines.setWeight(1); for (let i = 0; i < 40; i++) d.frame(1 / 60)
  const vig = document.querySelector('div[style*="speedlines-vignette"]')
  return { current: +fx.speedLines.st.current.toFixed(2), weight: +fx.speedLines.st.weight.toFixed(2), vignette: vig ? +vig.style.opacity : 'missing' }
})
log('I speed lines', sl)
await shot('i-speedlines-sky')
await page.evaluate(() => { const d = window.__dbg; window.__cam.cam.pitch = 20; window.__fx.speedLines.setWeight(1); for (let i = 0; i < 20; i++) d.frame(1 / 60) })
await shot('i-speedlines-city')
await page.evaluate(() => { window.__fx.speedLines.setWeight(0); for (let i = 0; i < 120; i++) window.__dbg.frame(1 / 60) })
log('errors', errors.length ? errors : 'none')
await browser.close()
