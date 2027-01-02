// fv-69 visual check: wall crash (splat → fall → roll landing) and the air zip, rendered
// frames through window.__dbg.frame (camera + web line + HUD included).
import { chromium } from 'playwright-core'
const base = process.argv[2] || 'http://127.0.0.1:4179/lab/lab.html'
const cache = process.env.HOME + '/.cache/ms-playwright'
const dirs = (await (await import('node:fs')).promises.readdir(cache)).filter((d) => d.startsWith('chromium-')).sort().reverse()
const browser = await chromium.launch({ executablePath: cache + '/' + dirs[0] + '/chrome-linux64/chrome', args: ['--no-sandbox', '--use-gl=swiftshader'] })
const page = await browser.newPage({ viewport: { width: 1100, height: 760 } })
const errors = []
page.on('pageerror', (e) => errors.push('pageerror: ' + e.message))
page.on('console', (m) => { if (m.type() === 'error') errors.push('console: ' + m.text().slice(0, 200)) })
await page.goto(base, { waitUntil: 'domcontentloaded', timeout: 60000 })
await page.waitForFunction('window.__dbg && document.getElementById("status").textContent.includes("clips loaded")', null, { timeout: 300000 })
await page.evaluate(() => { window.__dbg.renderer.setAnimationLoop(null); window.__dbg.renderer.setPixelRatio(0.35) })
const shot = async (name) => { await page.screenshot({ path: `out/fv69/${name}.png`, timeout: 240000 }); console.log('shot', name) }
const run = (n) => page.evaluate((n) => { for (let i = 0; i < n; i++) window.__dbg.frame(1 / 60) }, n)
// frame the character with the free camera (the follow camera trails a fast fall in stepped mode)
const freeShot = async (name, off, look) => {
  await page.evaluate(([off, look]) => {
    const d = window.__dbg; window.__freeCam = true; const r = d.mechSt.root
        if (off === 'web') {   // from the open street ahead of the character: the web runs up the left of the canvas
      const a = d.zipWeb.on ? d.zipWeb.point : r
      d.camera.position.set(r.x + 48, r.y + 10, r.z + 8); d.camera.lookAt((r.x * 2 + a.x) / 3, (r.y * 2 + a.y) / 3, (r.z * 2 + a.z) / 3)
    } else { d.camera.position.set(r.x + off[0], r.y + off[1], r.z + off[2]); d.camera.lookAt(r.x + look[0], r.y + look[1], r.z + look[2]) }
    d.frame(1 / 60)
  }, [off, look])
  await shot(name)
}
const state = () => page.evaluate(() => { const d = window.__dbg; return `L1 ${d.animator.current(1)} L0 ${d.animator.current(0)} y ${d.mechSt.root.y.toFixed(1)} wall ${+d.fuser.isWallCrash}` })
const key = async (code) => { await page.evaluate((c) => dispatchEvent(new KeyboardEvent('keydown', { code: c })), code); await run(1); await page.evaluate((c) => dispatchEvent(new KeyboardEvent('keyup', { code: c })), code) }
await run(30)
// --- wall crash
await page.evaluate(() => {
  const d = window.__dbg; const T = d.mechSt.root.constructor
  const cx = Math.cos(40 * Math.PI / 180), sz = Math.sin(40 * Math.PI / 180)
  let edge = 8
  for (let t = 2; t < 12; t += 0.05) { if (d.groundYAt(429.8 + cx * t, -793.3 + sz * t) + 0.9 > 44) { edge = t; break } }
  let stand = edge + 1.4
  for (; stand > edge - 2; stand -= 0.1) { const o = new T(429.8 + cx * stand, 45, -793.3 + sz * stand); if (d.raycast(o.clone().add(new T(0, 1, 0)), new T(cx, 0, sz), 1.0)) break }
  d.mechSt.root.set(429.8 + cx * (stand - 4), 46, -793.3 + sz * (stand - 4)); d.mechSt.rigYaw = Math.atan2(cx, sz); d.fuser.State = 0x80; d.mechSt.phase = 'end'; d.mv._gravity = 0; d.animator.crossFade('SwingEnd1', 0.05, { layer: 1 })   // a swing-end flight into the facade (the lab's end phase)
  Object.assign(d.mv.force, { x: cx * 14, y: 0, z: sz * 14 })   // swinging into the facade
})
await run(1)
for (let i = 0; i < 90; i++) { await run(1); const s = await state(); if (s.includes('wall 1')) { console.log('crash at frame', i, s); break } }
await run(10); console.log(await state()); await shot('wallcrash')
await run(50); console.log(await state()); await shot('wallcrash-fall')
for (let i = 0; i < 120; i++) { await run(1); const s = await state(); if (s.includes('Roll_Land')) { console.log('roll land', s); break } }
await shot('wallcrash-land')
await run(90); console.log(await state())
// --- air zip: 25 m above the street
await page.evaluate(() => { const d = window.__dbg; d.mechSt.root.set(429.8, 82, -793.3); d.mechSt.rigYaw = Math.PI / 2; d.mv._gravity = 0; Object.assign(d.mv.force, { x: 0, y: 0, z: 0 }) })
await run(60); console.log(await state())
await key('Space'); await run(6); await key('Space')
await run(15); console.log(await state()); await freeShot('airzip', 'web')
await run(12); console.log(await state()); await freeShot('airzip-launch', 'web')
await run(30); console.log(await state())
console.log('errors:', errors.length ? errors : 'none')
await browser.close()
