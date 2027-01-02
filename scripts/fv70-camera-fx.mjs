// fv-70: CamControl::LateUpdate, SpeedLines, WaterParticle and the ZipSpin — hand-stepped checks + frames
import { chromium } from 'playwright-core'
import { mkdirSync } from 'node:fs'
mkdirSync('out/fv70', { recursive: true })
const cache = process.env.HOME + '/.cache/ms-playwright'
const dirs = (await (await import('node:fs')).promises.readdir(cache)).filter((d) => d.startsWith('chromium-')).sort().reverse()
const browser = await chromium.launch({ executablePath: cache + '/' + dirs[0] + '/chrome-linux64/chrome', args: ['--no-sandbox', '--use-gl=swiftshader'] })
const page = await browser.newPage({ viewport: { width: 1100, height: 760 } })
const errors = []
page.on('pageerror', (e) => errors.push('pageerror: ' + e.message))
page.on('console', (m) => { if (m.type() === 'warning' || m.type() === 'error') errors.push(m.type() + ': ' + m.text().slice(0, 160)) })
await page.goto(process.argv[2] || 'http://127.0.0.1:4179/lab/lab.html', { waitUntil: 'domcontentloaded', timeout: 60000 })
await page.waitForFunction('window.__dbg && window.__fx && document.getElementById("status").textContent.includes("clips loaded")', null, { timeout: 300000 })
const results = []
const log = (k, v) => { results.push([k, v]); console.log(k.padEnd(28), typeof v === 'string' ? v : JSON.stringify(v)) }
await page.evaluate(() => { const d = window.__dbg; d.renderer.setAnimationLoop(null); d.renderer.setPixelRatio(0.35); window.__freeCam = false })
const shot = async (name) => { const p = `out/fv70/${name}.png`; await page.screenshot({ path: p, timeout: 240000 }); console.log('frame', p) }
const run = (n, pre = '') => page.evaluate(([n, pre]) => { const d = window.__dbg; for (let i = 0; i < n; i++) d.frame(1 / 60); return eval(pre) }, [n, pre])
const cam = () => page.evaluate(() => { const c = window.__cam; return { yaw: +c.cam.yaw.toFixed(3), pitch: +c.cam.pitch.toFixed(2), swingPitch: +(c.cam.swingPitch * 57.3).toFixed(2), roll: +(c.cam.roll * 57.3).toFixed(2), fov: +c.fov.toFixed(2), profile: c.profile, state: f(c.state) }; function f(s) { return { smoothFOV: +s.smoothFOV.toFixed(2), smoothCollider: +s.smoothCollider.toFixed(2), velFOV: +s.velFOV.toFixed(2), originY: +s.originOffset[1].toFixed(2), dyn: +s.dynFov.toFixed(2) } } })

// A. ground: profile Movement, FOV = 45 + |velocity| (× 1.0), PitchLock ±75
await page.evaluate(() => { const d = window.__dbg; for (let i = 0; i < 30; i++) d.frame(1 / 60); dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyW' })) })
await run(60)
const g = await cam(); log('A ground cam', g)
const gs = await page.evaluate(() => { const d = window.__dbg; return { state: d.fuser.State, grounded: d.fuser.isGrounded, pos: d.mechSt.root.toArray().map((v) => +v.toFixed(2)) } })
log('A ground state', gs)
await shot('cam-ground')
// PitchLock: push the pitch past the clamp
await page.evaluate(() => { window.__cam.cam.pitch = 100; window.__cam.cam.yaw += 0.5 })
await run(1)
log('B pitch lock (100→)', await cam())
// the look input: 200 px right / 50 px down = ×0.0032 × sensitivity
const before = await page.evaluate(() => ({ ...window.__cam.cam }))
await page.evaluate(() => window.__cam.look(200, 50))
const after = await page.evaluate(() => ({ ...window.__cam.cam }))
log('C look deltas', { dyaw: +(after.yaw - before.yaw).toFixed(4), dpitch: +(after.pitch - before.pitch).toFixed(4) })
await page.evaluate(() => dispatchEvent(new KeyboardEvent('keyup', { code: 'KeyW' })))
await run(30)
// D. swing: the Swing profile (offset.y −0.2→−0.8, fov 50→70 by the Swing float), swingPitch → 30, auto-center 0.1
const sw = await page.evaluate(() => {
  const d = window.__dbg
  d.mechSt.root.set(429.8, 75, -793.3); d.mechSt.rigYaw = Math.PI / 2; d.mv._gravity = 0
  d.frame(1 / 60)
  window.__cam.resetYaw(Math.PI / 2)
  dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyW' })); dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyE' }))
  for (let i = 0; i < 40; i++) d.frame(1 / 60)
  return { phase: d.mechSt.phase, state: d.fuser.State, swingParam: +(d.animator.params ? d.animator.params.Swing : d.animator.get('Swing')).toFixed(2) }
})
await page.evaluate(() => dispatchEvent(new KeyboardEvent('keyup', { code: 'KeyE' })))
log('D swing after 40f', sw)
log('D swing cam', await cam())
await shot('cam-swing')
// E. SpeedLines: Weight 1 → current = 1 − (1 − 7/60)^n ; the falling floor
const sl = await page.evaluate(() => {
  const d = window.__dbg, fx = window.__fx; fx.speedLines.setWeight(0); for (let i = 0; i < 120; i++) d.frame(1 / 60)
  const c0 = fx.speedLines.st.current
  fx.speedLines.setWeight(1); for (let i = 0; i < 5; i++) d.frame(1 / 60)
  return { c0, c5: +fx.speedLines.st.current.toFixed(3), expected5: +(1 - Math.pow(1 - 7 / 60, 5)).toFixed(3), weightAfter5: +fx.speedLines.st.weight.toFixed(3), vignette: document.querySelector('div[style*="radial-gradient"]').style.opacity }
})
log('E speed lines', sl)
await shot('speedlines')
await page.evaluate(() => { window.__fx.speedLines.setWeight(0); for (let i = 0; i < 60; i++) window.__dbg.frame(1 / 60) })
// F. water: SetParticle on entry, SetJetParticle on the surf flag, PitchLock lower bound 0 in water
const wa = await page.evaluate(() => {
  const d = window.__dbg, fx = window.__fx
  d.mechSt.root.set(426, 38.4, -795); d.mechSt.rigYaw = -Math.PI / 2; d.fuser.State = 0x80; d.mechSt.phase = 'move'; d.mv._gravity = 0; window.__cam.cam.pitch = -40
  for (let i = 0; i < 6; i++) d.frame(1 / 60)
  const inWater = d.fuser.isInWater, st = { ...fx.waterFX.st }
  dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyW' }))
  for (let i = 0; i < 90; i++) d.frame(1 / 60)
  return { inWater, y: +d.mechSt.root.y.toFixed(2), stAfterEntry: st, surf: !!d.mv.surf, st: { ...fx.waterFX.st }, pitch: +window.__cam.cam.pitch.toFixed(2), camState: d.fuser.State }
})
log('F water', wa)
await shot('water')
await page.evaluate(() => { dispatchEvent(new KeyboardEvent('keyup', { code: 'KeyW' })); const d = window.__dbg; d.mechSt.root.set(300, 60, -600); for (let i = 0; i < 10; i++) d.frame(1 / 60) })
log('F water exit', await page.evaluate(() => ({ ...window.__fx.waterFX.st })))
// G. ZipSpin: stand on a roof beside a derived point, face +x (a 4-way path direction), zip, arrive → spin → launch
const zp = await page.evaluate(() => {
  const d = window.__dbg, zp = d.zipPoint, c = window.__cam
  // a point with a path that leads into open air
  let p = null
  for (const q of zp.st.points) { if ([1, 0, -1, 0, 0, 1, 0, -1].some((_, k, a) => k % 2 === 0 && zp.possiblePath(q, { x: a[k], y: 0, z: a[k + 1] }))) { p = q; break } }
  // a path direction the point allows (leading off its roof), the camera facing it
  let dir = null, path = null
  for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { path = zp.possiblePath(p, { x: dx, y: 0, z: dz }); if (path) { dir = [dx, dz]; break } }
  // the lab's camera forward is (−sin yaw, ·, −cos yaw)
  c.cam.yaw = Math.atan2(dir[0], dir[1]); c.cam.pitch = 10   // the game forward is (sin yaw, 0, cos yaw)
  // stand on the roof 6 m from the corner, opposite the path
  const sx = p.x - dir[0] * 6, sz = p.z - dir[1] * 6
  d.mechSt.root.set(sx, d.groundYAt(sx, sz) + 0.9, sz); d.mechSt.rigYaw = Math.atan2(dir[0], dir[1]); d.fuser.State = 1; d.mechSt.phase = 'move'; d.mv._gravity = 0
  for (let i = 0; i < 40; i++) d.frame(1 / 60)
  const fwd = d.camera.getWorldDirection(new d.mechSt.root.constructor())
  window.__zipP = p
  return { point: [p.x, p.y, p.z].map((v) => +v.toFixed(1)), center: p.center.map((v) => +v.toFixed(1)), dir, stand: d.mechSt.root.toArray().map((v) => +v.toFixed(1)), grounded: d.fuser.isGrounded, camFwd: [fwd.x, fwd.y, fwd.z].map((v) => +v.toFixed(2)), pathB: path ? path.B.toArray().map((v) => +v.toFixed(1)) : null, aimTarget: !!zp.st.target, movePath: !!zp.st.movePath }
})
log('G zip setup', zp)
const zipTrace = await page.evaluate(() => {
  const d = window.__dbg, zp = d.zipPoint, out = []
  const p = window.__zipP
  zp.startZipPoint(window.__zipCtx, p)
  let spun = -1
  for (let i = 0; i < 600; i++) {
    d.frame(1 / 60)
    const sp = zp.st.spin
    if (sp.active && spun < 0) spun = i
    if (i % 15 === 0 || (spun >= 0 && i - spun < 4 && spun !== i) || (spun >= 0 && !sp.active && out.length && out[out.length - 1].spin !== false))
      out.push({ i, state: d.fuser.State, mover: +zp.st.mover.toFixed(2), spin: sp.active ? +sp.t.toFixed(2) : false, ign: c_ign(), pos: d.mechSt.root.toArray().map((v) => +v.toFixed(1)), force: { x: +d.mv.force.x.toFixed(1), y: +d.mv.force.y.toFixed(1), z: +d.mv.force.z.toFixed(1) }, sl: +window.__fx.speedLines.st.weight.toFixed(2), yaw: +d.mechSt.rigYaw.toFixed(2), w4: +d.animator.getLayerWeight(4).toFixed(2), w1: +d.animator.getLayerWeight(1).toFixed(2), l1: d.animator.debugLayer(1), rigQ: d.mechSt.rigQ ? d.mechSt.rigQ.toArray().map((v) => +v.toFixed(2)) : null, cQ: d.carrier.quaternion.toArray().map((v) => +v.toFixed(2)) })
    if (spun >= 0 && sp.t >= 0.5) break
  }
  function c_ign() { return window.__cam.state.smoothCollider < 0.999 }
  return out
})
log('G zip trace', zipTrace)
await shot('zipspin')   // mid-spin (t ≥ 0.5)
await page.evaluate(() => { const d = window.__dbg; for (let i = 0; i < 90; i++) d.frame(1 / 60) })
await shot('ziplaunch')
const launch = await page.evaluate(() => { const d = window.__dbg; const out = []; for (let i = 0; i < 90; i++) { d.frame(1 / 60); if (i % 15 === 0) out.push({ i, state: d.fuser.State, spin: d.zipPoint.st.spin.active, pos: d.mechSt.root.toArray().map((v) => +v.toFixed(1)), force: { x: +d.mv.force.x.toFixed(1), y: +d.mv.force.y.toFixed(1), z: +d.mv.force.z.toFixed(1) } }) } return out })
log('G after spin', launch)
log('errors', errors.length ? errors : 'none')
await browser.close()
