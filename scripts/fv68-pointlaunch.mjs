import { chromium } from 'playwright-core'
const cache = process.env.HOME + '/.cache/ms-playwright'
const dirs = (await (await import('node:fs')).promises.readdir(cache)).filter((d) => d.startsWith('chromium-')).sort().reverse()
const browser = await chromium.launch({ executablePath: cache + '/' + dirs[0] + '/chrome-linux64/chrome', args: ['--no-sandbox', '--use-gl=swiftshader'] })
const page = await browser.newPage({ viewport: { width: 1100, height: 760 } })
page.on('pageerror', (e) => console.log('pageerror', e.message))
await page.goto('http://127.0.0.1:4179/lab/lab.html', { waitUntil: 'domcontentloaded', timeout: 60000 })
await page.waitForFunction('document.getElementById("status").textContent.includes("clips loaded")', null, { timeout: 120000 })
await page.evaluate((pr) => window.__dbg.renderer.setPixelRatio(pr), 0.2)
const info = async (label) => console.log(label, await page.evaluate(() => { const h = document.getElementById('hud').innerText.replace(/\s+/g, ' '); const m = h.match(/phase (\w+) · (\w+) · vy (-?[\d.]+) m\/s[^|]*\| (L0:[^|]*L1:[^|]*)/); return (m ? `${m[1]} ${m[2]} vy ${m[3]} ${m[4]}` : h.slice(0, 120)) + ' | ' + window.__animator.activeClips().map((c) => c[0] + '@' + c[1]).join(',') }))
// drop from 30 m onto the open ground, step the simulation by hand (deterministic), press jump during the roll
const r = await page.evaluate(() => {
  const d = window.__dbg; d.renderer.setAnimationLoop(null)
  const log = []
  d.mechSt.root.set(150, 70, -795); d.mechSt.rigYaw = 0
  let pressed = false, logged = false
  for (let i = 0; i < 600; i++) {
    if (!pressed && window.__animator.isTagPlaying('Roll', 0)) { pressed = true; log.push(['roll seen at step', i, 'root y', +d.mechSt.root.y.toFixed(2), 'L0', window.__animator.current(0), 'isRolling', d.fuser.isRolling, 'grounded', d.fuser.isGrounded, 'state', d.fuser.State, 'isJumping', d.fuser.isJumping, 'norm', +window.__animator.normalizedTime(0).toFixed(2), 'power', d.mv.skills.powerJumpLevel].join(' ')); dispatchEvent(new KeyboardEvent('keydown', { code: 'Space' })) }
    d.step(1 / 60)
    if (pressed && !logged) { logged = true; log.push('jump debug ' + JSON.stringify(d.mv.debugJump) + ' launched=' + d.mv.launched + ' gravity=' + d.mv._gravity) }
    if (pressed) dispatchEvent(new KeyboardEvent('keyup', { code: 'Space' }))
    if (i % 30 === 0 || (pressed && i % 6 === 0 && i < 400)) log.push([i, d.mechSt.phase, 'y', +d.mechSt.root.y.toFixed(1), 'vy', +d.mechSt.vy.toFixed(1), 'L0', window.__animator.current(0), 'L1', window.__animator.current(1), 'clips', window.__animator.activeClips().map((c) => c[0]).join('/')].join(' '))
  }
  return log.slice(0, 40).map((l) => Array.isArray(l) ? l.join(' ') : l).join('\n')
})
console.log(r)
await browser.close()
