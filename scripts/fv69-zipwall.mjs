// fv-69 probe: the air zip (double-tap jump in the air) and the wall crash, stepped by hand.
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
try { await page.waitForFunction('document.getElementById("status").textContent.includes("clips loaded") && window.__dbg', null, { timeout: 300000 }) }
catch (e) { console.log('status:', await page.evaluate(() => document.getElementById('status').textContent)); throw e }
await page.evaluate((pr) => window.__dbg.renderer.setPixelRatio(pr), 0.2)
const r = await page.evaluate(() => {
  const d = window.__dbg; d.renderer.setAnimationLoop(null); const out = {}
  const log = []
  const snap = (l) => { const a = window.__animator; log.push(`${l}: y ${d.mechSt.root.y.toFixed(1)} x ${d.mechSt.root.x.toFixed(1)} z ${d.mechSt.root.z.toFixed(1)} L1 ${a.current(1)} g ${d.mv._gravity.toFixed(1)} force ${d.mv.force.x.toFixed(0)},${d.mv.force.y.toFixed(0)},${d.mv.force.z.toFixed(0)} yaw ${d.mechSt.rigYaw.toFixed(2)} ph ${d.mechSt.phase} gr ${+d.fuser.isGrounded} jmp ${+d.fuser.isJumping} lt ${+d.mv.landTrigger} rl ${+d.mv.rollLand} fr ${+d.fuser.forceRoll} fb ${+d.fuser.isFallingBack} cd ${(d.ctx.cooldownUntil()-d.ctx.now()).toFixed(2)} state ${d.fuser.State} wall ${+d.fuser.isWallCrash} fall ${+d.fuser.isFalling}`) }
  for (let i = 0; i < 60; i++) d.step(1 / 60)
  // --- wall crash: find a facade with the heightfield (step so the ground clamp runs), then
  // hang in the air 0.5 m in front of it, facing it, falling
  const T_ = d.mechSt.root.constructor
  const cx = Math.cos(40 * Math.PI / 180), sz = Math.sin(40 * Math.PI / 180)
  let edge = 8
  for (let t = 2; t < 12; t += 0.05) { if (d.groundYAt(429.8 + cx * t, -793.3 + sz * t) + 0.9 > 44) { edge = t; break } }
  // back off along the facade normal until the game's 1 m ray (from position + up) connects
  let stand = edge + 1.4
  const O = d.mechSt.root.constructor
  for (; stand > edge - 2; stand -= 0.1) { const o = new T_(429.8 + cx * stand, 45, -793.3 + sz * stand); if (d.raycast(o.clone().add(new T_(0, 1, 0)), new T_(cx, 0, sz), 1.0)) break }
  const wall = { x: 429.8 + cx * stand, z: -793.3 + sz * stand, yaw: Math.atan2(cx, sz), edge, stand }
  log.push('wall found: ' + JSON.stringify(wall))
  d.mechSt.root.set(wall.x, 44, wall.z); d.mechSt.rigYaw = wall.yaw; d.fuser.State = 2; d.mv._gravity = 0; d.mv.force.x = d.mv.force.y = d.mv.force.z = 0
  snap('before wall')
  for (let i = 0; i < 3; i++) d.step(1 / 60)
  snap('wall +0.05s')
  for (let i = 0; i < 20; i++) d.step(1 / 60)
  snap('wall +0.4s')
  for (let i = 0; i < 60; i++) d.step(1 / 60)
  snap('wall +1.4s')
  for (let i = 0; i < 45; i++) d.step(1 / 60)
  snap('wall +2.15s')
  dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyW' }))
  for (let i = 0; i < 60; i++) d.step(1 / 60)
  snap('walk +1s')
  dispatchEvent(new KeyboardEvent('keyup', { code: 'KeyW' }))
  out.wall = log.splice(0)
  // --- air zip: 25 m above the street, falling, then double-tap jump
  d.mechSt.root.set(429.8, 65, -793.3); d.mechSt.rigYaw = Math.PI / 2; d.mv._gravity = 0; d.mv.force.x = d.mv.force.y = d.mv.force.z = 0
  for (let i = 0; i < 20; i++) d.step(1 / 60)
  snap('before zip')
  dispatchEvent(new KeyboardEvent('keydown', { code: 'Space' })); d.step(1 / 60); dispatchEvent(new KeyboardEvent('keyup', { code: 'Space' })); for (let i = 0; i < 5; i++) d.step(1 / 60)
  dispatchEvent(new KeyboardEvent('keydown', { code: 'Space' })); d.step(1 / 60); dispatchEvent(new KeyboardEvent('keyup', { code: 'Space' }))
  for (let i = 0; i < 10; i++) d.step(1 / 60)
  snap('zip +0.17s')
  for (let i = 0; i < 14; i++) d.step(1 / 60)
  snap('zip +0.4s (launch)')
  for (let i = 0; i < 40; i++) d.step(1 / 60)
  snap('zip +1.1s')
  out.zip = log.splice(0)
  return out
})
console.log(r.zip.join('\n')); console.log('---'); console.log(r.wall.join('\n')); console.log('errors:', errors.length ? errors : 'none')
await browser.close()
