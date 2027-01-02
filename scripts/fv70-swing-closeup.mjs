// fv-70: close-ups of one swing — the hand IK toward the web, the swing pose over the arc
import { chromium } from 'playwright-core'
const cache = process.env.HOME + '/.cache/ms-playwright'
const dirs = (await (await import('node:fs')).promises.readdir(cache)).filter((d) => d.startsWith('chromium-')).sort().reverse()
const browser = await chromium.launch({ executablePath: cache + '/' + dirs[0] + '/chrome-linux64/chrome', args: ['--no-sandbox', '--use-gl=swiftshader'] })
const page = await browser.newPage({ viewport: { width: 1100, height: 760 } })
const errors = []
page.on('pageerror', (e) => errors.push('pageerror: ' + e.message))
await page.goto(process.argv[2] || 'http://127.0.0.1:4179/lab/lab.html', { waitUntil: 'domcontentloaded', timeout: 60000 })
await page.waitForFunction('window.__dbg && document.getElementById("status").textContent.includes("clips loaded")', null, { timeout: 300000 })
// step inside the page until the swing is `after` frames old, then frame the character from the side
const advance = (after, side) => page.evaluate(([after, side]) => {
  const d = window.__dbg; d.renderer.setAnimationLoop(null); d.renderer.setPixelRatio(0.35)
  const key = (c, t) => dispatchEvent(new KeyboardEvent(t, { code: c }))
  if (!window.__swingStarted) {
    for (let i = 0; i < 20; i++) d.frame(1 / 60)
    d.mechSt.root.set(429.8, 75, -793.3); d.mechSt.rigYaw = Math.PI / 2; d.mv._gravity = 0
    d.frame(1 / 60)
    key('KeyW', 'keydown'); key('KeyE', 'keydown'); window.__swingStarted = true; window.__swingFrames = -1
  }
  for (let i = 0; i < 400; i++) {
    d.frame(1 / 60)
    if (window.__swingFrames < 0 && d.mechSt.phase === 'swing') window.__swingFrames = 0
    else if (window.__swingFrames >= 0) window.__swingFrames++
    if (window.__swingFrames >= after) break
  }
  const r = d.mechSt.root; window.__freeCam = true
  const yaw = d.mechSt.rigYaw, fx = Math.sin(yaw), fz = Math.cos(yaw), rx = fz, rz = -fx
  d.camera.position.set(r.x + rx * 3.4 * side + fx * 1.0, r.y + 1.0, r.z + rz * 3.4 * side + fz * 1.0)
  d.camera.lookAt(r.x, r.y + 1.2, r.z)
  d.renderer.render(d.scene, d.camera)   // the swing moves metres per frame: aim after the step, then render only
  return `phase ${d.mechSt.phase} ${d.animator.debug().split('  ').filter((x) => /^L[14]:/.test(x)).join(' ')} ikLerp ${d.swing.mech.ikLerp.toFixed(2)} mirror ${+d.animator.getBool('SwingMirror')} ik ${JSON.stringify(d.ikDebug())}`
}, [after, side])
let last = 0
for (const [after, side] of [[6, -1], [16, 1], [26, -1], [40, 1], [55, -1], [75, 1]]) {
  const s = await advance(after - last, side); last = after
  const name = `out/fv70/swing-cu-${String(after).padStart(3, '0')}.png`
  await page.screenshot({ path: name, timeout: 240000 }); console.log(name, '·', s)
}
console.log('errors:', errors.length ? errors : 'none')
await browser.close()
