// fv-68 probe: the animator + camera + movement, exercised in Chromium.
// Usage: node scripts/fv68-probe.mjs [baseUrl]   (default: the local edge build)
import { chromium } from 'playwright-core'
import { mkdirSync } from 'node:fs'
const base = process.argv[2] || 'http://127.0.0.1:4179/lab/lab.html'
const cache = process.env.HOME + '/.cache/ms-playwright'
const dirs = (await (await import('node:fs')).promises.readdir(cache)).filter((d) => d.startsWith('chromium-')).sort().reverse()
const exe = cache + '/' + dirs[0] + '/chrome-linux64/chrome'
const browser = await chromium.launch({ executablePath: exe, args: ['--no-sandbox', '--use-gl=swiftshader'] })
const page = await browser.newPage({ viewport: { width: 1100, height: 760 } })
const errors = []
page.on('pageerror', (e) => errors.push('pageerror: ' + e.message))
page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') errors.push(m.type() + ': ' + m.text()) })
mkdirSync('out/fv68', { recursive: true })
await page.goto(base, { waitUntil: 'domcontentloaded', timeout: 60000 })
try { await page.waitForFunction('document.getElementById("status").textContent.includes("clips loaded")', null, { timeout: 60000 }); console.log('BOOTED') } catch { console.log('BOOT TIMEOUT') }
// the software renderer (SwiftShader) needs seconds per frame at full resolution;
// the probe renders at a reduced pixel ratio so the simulation keeps real time
await page.evaluate((pr) => window.__dbg && window.__dbg.renderer.setPixelRatio(pr), Number(process.env.FV_PR || 0.35))
await page.waitForTimeout(1500)
const info = async () => page.evaluate(() => {
  const a = window.__animator, c = window.__cam
  const hud = document.getElementById('hud').innerText.replace(/\s+/g, ' ')
  const m = hud.match(/phase (\w+) · (\w+) · vy (-?[\d.]+) m\/s · Speed ([\d.]+)/)
  return `${m ? `${m[1]} ${m[2]} vy ${m[3]} Speed ${m[4]}` : hud.slice(0, 60)} | cam yaw ${(c.cam.yaw * 57.3).toFixed(0)}° pitch ${c.cam.pitch.toFixed(0)} ${c.profile} | ${a.debug()}`
})
const step = async (label, ms, shot) => { await page.waitForTimeout(ms); console.log(`[${label}] ${await info()}`); if (shot) await page.screenshot({ path: `out/fv68/${label}.png`, timeout: 90000 }) }
const key = async (code, ms) => { await page.keyboard.down(code); await page.waitForTimeout(ms); await page.keyboard.up(code) }
console.log('[rest] ' + await info())
await page.keyboard.down('KeyW'); await step('walk-1', 700); await step('walk-2', 1200, true)
await page.keyboard.down('ShiftLeft'); await step('run-1', 800); await step('run-2', 1000, true); await page.keyboard.up('ShiftLeft')
// turn right while running: the camera must NOT spin (it lags behind the heading)
await page.keyboard.down('KeyD'); await step('turn-0.3', 300); await step('turn-0.8', 500); await step('turn-1.5', 700, true); await page.keyboard.up('KeyD'); await page.keyboard.up('KeyW')
await step('stop', 600)
// look with the mouse: drag left
await page.mouse.move(640, 400); await page.mouse.down(); await page.mouse.move(440, 400, { steps: 10 }); await page.mouse.up(); await step('look-left', 300, true)
// charge jump
await page.keyboard.down('Space'); await step('charge-0.4', 400, true); await step('charge-1.2', 800)
await page.keyboard.up('Space'); await step('launch', 200, true); await step('air-0.7', 700, true); await step('air-1.4', 700, true); await step('fall-2.2', 800, true); await step('landed', 700, true); await step('after-land', 900)
// tap jump
await key('Space', 60); await step('tap-0.4', 400, true); await step('tap-land', 2200)
// swing
await page.keyboard.down('KeyW'); await page.keyboard.down('KeyE'); await step('web-0.5', 500, true); await step('web-1.4', 900, true); await step('web-2.3', 900, true)
await page.keyboard.up('KeyE'); await step('release-0.3', 300, true); await step('release-1.2', 900, true); await page.keyboard.up('KeyW'); await step('after-web', 1800, true)
console.log('errors:', errors.length ? errors.slice(0, 8) : 'none')
await browser.close()
