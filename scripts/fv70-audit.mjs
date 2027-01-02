// fv-70 animation audit: everyday actions stepped by hand, one rendered frame each.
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
await page.evaluate(() => { window.__dbg.renderer.setAnimationLoop(null); window.__dbg.renderer.setPixelRatio(0.3) })
const run = (n) => page.evaluate((n) => { for (let i = 0; i < n; i++) window.__dbg.frame(1 / 60) }, n)
const key = async (code, down) => { await page.evaluate(([c, d]) => dispatchEvent(new KeyboardEvent(d ? 'keydown' : 'keyup', { code: c })), [code, down]) }
const info = () => page.evaluate(() => { const d = window.__dbg; return `L0 ${d.animator.current(0)} L1 ${d.animator.current(1)} w1 ${d.animator.getLayerWeight(1).toFixed(2)} w4 ${d.animator.getLayerWeight(4).toFixed(2)} state ${d.fuser.State} g ${+d.fuser.isGrounded} Speed ${d.animator.get('Speed').toFixed(2)} y ${d.mechSt.root.y.toFixed(1)}` })
const shot = async (name) => { const s = await info(); await page.screenshot({ path: `out/fv70/${name}.png`, timeout: 240000 }); console.log(name, '·', s) }
const reset = () => page.evaluate(() => { const d = window.__dbg; window.__freeCam = false; d.mechSt.root.set(429.8, 39.7, -793.3); d.mechSt.rigYaw = Math.PI / 2; d.mechSt.phase = 'move'; d.fuser.State = 1; d.mv._gravity = 0; Object.assign(d.mv.force, { x: 0, y: 0, z: 0 }) })
await run(30)
await reset(); await run(60); await shot('01-idle')
await key('KeyW', true); await run(75); await shot('02-walk')
await key('ShiftLeft', true); await run(90); await shot('03-sprint')
await key('Space', true); await run(20); await shot('04-jump')
await key('Space', false); await key('KeyW', false); await key('ShiftLeft', false)
await run(90); await shot('05-land')
await run(60); await shot('06-after-land')
await reset(); await page.evaluate(() => { window.__dbg.mechSt.root.y = 70 }); await run(50); await shot('07-fall')
await run(150); await shot('08-fall-land')
// a swing from the rooftop height with the free camera beside the character
await page.evaluate(() => { const d = window.__dbg; d.mechSt.root.set(429.8, 75, -793.3); d.mechSt.rigYaw = Math.PI / 2; d.mv._gravity = 0; d.frame(1 / 60) })
await key('KeyW', true); await key('KeyE', true)
for (let i = 0; i < 240; i++) { await run(1); const ph = await page.evaluate(() => window.__dbg.mechSt.phase); if (ph === 'swing' && i > 5) break }
await run(25)
await page.evaluate(() => { const d = window.__dbg; window.__freeCam = true; const r = d.mechSt.root; d.camera.position.set(r.x - 2, r.y + 1.5, r.z - 7); d.camera.lookAt(r.x, r.y + 2.5, r.z); d.frame(1 / 60) })
await shot('09-swing')
await run(40)
await page.evaluate(() => { const d = window.__dbg; const r = d.mechSt.root; d.camera.position.set(r.x - 2, r.y + 1.5, r.z - 7); d.camera.lookAt(r.x, r.y + 2.5, r.z); d.frame(1 / 60) })
await shot('10-swing-late')
await key('KeyE', false); await key('KeyW', false); await run(30)
await page.evaluate(() => { const d = window.__dbg; const r = d.mechSt.root; d.camera.position.set(r.x - 2, r.y + 1.5, r.z - 7); d.camera.lookAt(r.x, r.y + 2.5, r.z); d.frame(1 / 60) })
await shot('11-swing-end')
console.log('errors:', errors.length ? errors : 'none')
await browser.close()
