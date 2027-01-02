// fv-69 probe: zip-to-point — aim at a derived roof-corner point, press Q, trace the
// ZipHand beats, the lerp move, the arrival (corner perch) and the point launch.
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
await page.waitForFunction('window.__dbg && window.__dbg.CITY && window.__dbg.CITY.h', null, { timeout: 300000 })
await page.evaluate(() => { window.__dbg.renderer.setAnimationLoop(null); window.__dbg.renderer.setPixelRatio(0.3) })
const r = await page.evaluate(() => {
  const d = window.__dbg, zp = d.zipPoint, out = { log: [] }
  if (!zp.st.points.length) zp.setPoints(zp.derivePoints(d.groundYAt, d.CITY, d.CITY.streetY))
  out.nPoints = zp.st.points.length
  // the nearest point above the street, in front of the spawn
  const root = d.mechSt.root; root.set(429.8, 39.8, -793.3); d.fuser.State = 1
  const T = root.constructor
  let target = null, bd = Infinity
  for (const p of zp.st.points) { const dd = Math.hypot(p.x - root.x, p.z - root.z); if (dd < bd && p.y > 50) { bd = dd; target = p } }
  out.target = [target.x, target.y, target.z].map((v) => +v.toFixed(1)); out.dist = +bd.toFixed(1)
  window.__freeCam = true
  for (let i = 0; i < 5; i++) d.frame(1 / 60)
  d.camera.position.set(root.x, root.y + 1.6, root.z); d.camera.lookAt(target.x, target.y, target.z)
  d.frame(1 / 60)
  out.aimed = zp.st.target ? [zp.st.target.x, zp.st.target.y, zp.st.target.z].map((v) => +v.toFixed(1)) : null
  out.marker = d.zipMarker.visible
  const snap = (l) => out.log.push(`${l}: state ${d.fuser.State} L1 ${d.animator.current(1)} y ${root.y.toFixed(1)} mover ${zp.st.mover.toFixed(2)} zipMove ${+zp.st.zipMove} web ${+d.zipWeb.on} launch ${+zp.st.pointLaunch}`)
  dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyQ' })); d.frame(1 / 60); dispatchEvent(new KeyboardEvent('keyup', { code: 'KeyQ' }))
  window.__shots = []
  for (let i = 0; i < 120; i++) { d.frame(1 / 60); if (i % 6 === 0 || d.fuser.State === 0x10) { snap(`t+${(i / 60).toFixed(2)}s`); if (d.fuser.State === 0x10) break } ; if (i === 9 || i === 20 || d.fuser.State === 0x10) window.__shots.push(i) }
  // --- the point launch: jump pressed past the half-way point of the zip
  root.set(429.8, 39.8, -793.3); d.fuser.State = 1; d.mechSt.phase = 'move'; Object.assign(d.mv.force, { x: 0, y: 0, z: 0 })
  for (let i = 0; i < 5; i++) d.frame(1 / 60)
  d.camera.position.set(root.x, root.y + 1.6, root.z); d.camera.lookAt(target.x, target.y, target.z); d.frame(1 / 60)
  dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyQ' })); d.frame(1 / 60); dispatchEvent(new KeyboardEvent('keyup', { code: 'KeyQ' }))
  for (let i = 0; i < 60; i++) { d.frame(1 / 60); if (zp.st.mover > 0.6) break }
  out.log.push(`before space: mover ${zp.st.mover.toFixed(2)} state ${d.fuser.State} zipMove ${+zp.st.zipMove}`)
  dispatchEvent(new KeyboardEvent('keydown', { code: 'Space' })); d.frame(1 / 60)
  out.log.push(`after space frame: pointLaunch ${+zp.st.pointLaunch} mover ${zp.st.mover.toFixed(2)} jumpingAnim ${+d.fuser.isJumpingAnim} hold ${+d.fuser.isJumpHold}`)
  dispatchEvent(new KeyboardEvent('keyup', { code: 'Space' }))
  for (let i = 0; i < 60; i++) { d.frame(1 / 60); if (d.fuser.State === 2) break }
  out.log.push(`launch: state ${d.fuser.State} L0 ${d.animator.current(0)} L1 ${d.animator.current(1)} isPointLaunch ${+d.fuser.isPointLaunch} force ${d.mv.force.x.toFixed(0)},${d.mv.force.y.toFixed(0)},${d.mv.force.z.toFixed(0)} g ${d.mv._gravity.toFixed(0)} y ${root.y.toFixed(1)}`)
  for (let i = 0; i < 30; i++) d.frame(1 / 60)
  out.log.push(`launch +0.5s: state ${d.fuser.State} y ${root.y.toFixed(1)} x ${root.x.toFixed(1)} z ${root.z.toFixed(1)}`)
  return out
})
console.log('points', r.nPoints, 'target', r.target, 'dist', r.dist, 'aimed', r.aimed, 'marker', r.marker)
console.log(r.log.join('\n'))
// rendered frames: the web beat, mid-move, the perch (free camera beside the character)
for (const [k, off] of [[0, [6, 1, -7]], [1, [7, 2, -8]], [2, [5, 1.5, -6]]]) {
  await page.evaluate((off) => { const d = window.__dbg, r = d.mechSt.root; window.__freeCam = true; d.camera.position.set(r.x + off[0], r.y + off[1], r.z + off[2]); d.camera.lookAt(r.x, r.y + 1, r.z); d.frame(1 / 60) }, off)
  await page.screenshot({ path: `out/fv69/zippoint-${k}.png`, timeout: 240000 })
}
console.log('errors:', errors.length ? errors : 'none')
await browser.close()
