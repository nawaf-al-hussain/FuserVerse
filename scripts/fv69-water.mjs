// fv-69 probe: water — a swing-end entry into the basin builds the surf force (WaterSurf),
// the surf carries the character across, and the far quay ends it.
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
const r = await page.evaluate(() => {
  const d = window.__dbg, out = []
  const snap = (l) => out.push(`${l}: x ${d.mechSt.root.x.toFixed(1)} y ${d.mechSt.root.y.toFixed(1)} z ${d.mechSt.root.z.toFixed(1)} water ${+d.fuser.isInWater} surfF ${d.mv._waterSurfForce.toFixed(1)} surf ${+d.mv.surf} L6 ${d.animator.current(6)} Surf ${+d.animator.getBool('Surf')} Wind ${d.animator.get('WindAdd').toFixed(2)} grounded ${+d.fuser.isGrounded} yaw ${d.mechSt.rigYaw.toFixed(2)} gW ${d.groundYAt(d.mechSt.root.x - 1, d.mechSt.root.z).toFixed(1)} state ${d.fuser.State} fm ${Math.hypot(d.mv.force.x, d.mv.force.y, d.mv.force.z).toFixed(1)}`)
  for (let i = 0; i < 10; i++) d.frame(1 / 60)
  // on the east quay, a swing-end entry flying west into the basin
  d.mechSt.root.set(426, 38.4, -795); d.mechSt.rigYaw = -Math.PI / 2; d.fuser.State = 0x80; d.mechSt.phase = 'move'; d.mv._gravity = 0
  Object.assign(d.mv.force, { x: -25, y: 0, z: 0 })
  d.frame(1 / 60); d.fuser.State = 2   // the swing end hands off to Air after the entry
  snap('start')
  for (let i = 0; i < 300; i++) { d.frame(1 / 60); if (i % 20 === 0 || i < 24) snap(`t+${(i / 60).toFixed(2)}s`); if (i === 40) { window.__surfY = d.mechSt.root.y; window.__surfX = d.mechSt.root.x; window.__surfZ = d.mechSt.root.z } }
  return out
})
console.log(r.join('\n'))
// a rendered frame of the surf (re-run to the surf moment with the free camera)
await page.evaluate(() => {
  const d = window.__dbg
  d.mechSt.root.set(426, 38.4, -795); d.mechSt.rigYaw = -Math.PI / 2; d.fuser.State = 0x80; d.mechSt.phase = 'move'; d.mv._gravity = 0
  Object.assign(d.mv.force, { x: -25, y: 0, z: 0 })
  for (let i = 0; i < 40; i++) d.frame(1 / 60)
  window.__freeCam = true
  const r = d.mechSt.root; d.camera.position.set(r.x + 6, r.y + 3, r.z - 9); d.camera.lookAt(r.x, r.y + 0.5, r.z); d.frame(1 / 60)
})
await page.screenshot({ path: 'out/fv69/water-surf.png', timeout: 240000 })
console.log('errors:', errors.length ? errors : 'none')
await browser.close()
