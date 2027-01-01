// fv-67 probe: exercise the decompile-faithful movement (walk, run, charge
// jump, landing, web) against the local test build and read the HUD at each
// step. Usage: node scripts/fv67-probe.mjs [baseUrl]
import { chromium } from 'playwright-core'
import { mkdirSync } from 'node:fs'
const base = process.argv[2] || 'http://127.0.0.1:4179'
const cache = process.env.HOME + '/.cache/ms-playwright'
const dirs = (await (await import('node:fs')).promises.readdir(cache)).filter((d) => d.startsWith('chromium-')).sort().reverse()
const exe = cache + '/' + dirs[0] + '/chrome-linux64/chrome'
const browser = await chromium.launch({ executablePath: exe, args: ['--no-sandbox', '--use-gl=swiftshader'] })
const page = await browser.newPage({ viewport: { width: 1280, height: 800 } })
const errors = []
page.on('pageerror', (e) => errors.push('pageerror: ' + e.message))
page.on('console', (m) => { if (m.type() === 'error') errors.push('console: ' + m.text()) })
mkdirSync('out/fv67', { recursive: true })
await page.goto(base + (process.argv[2] ? '' : '/lab/lab.html'), { waitUntil: 'domcontentloaded', timeout: 60000 })
try { await page.waitForFunction('document.getElementById("status").textContent.includes("clips loaded")', null, { timeout: 60000 }); console.log('BOOTED') } catch { console.log('BOOT TIMEOUT') }
await page.waitForTimeout(1500)
const hud = async () => (await page.evaluate(() => document.getElementById('hud').innerText)).replace(/\s+/g, ' ')
const step = async (label, ms, shot) => { await page.waitForTimeout(ms); console.log(`[${label}] ${(await hud()).split('WASD')[0].trim()}`); if (shot) await page.screenshot({ path: `out/fv67/${label}.png` }) }
console.log('[rest] ' + (await hud()).split('WASD')[0])
await page.keyboard.down('KeyW'); await step('walk-1', 1000); await step('walk-2', 1500, true)
await page.keyboard.down('ShiftLeft'); await step('run-1', 800); await step('run-2', 1500, true)
await page.keyboard.up('ShiftLeft'); await page.keyboard.up('KeyW'); await step('stop', 800)
// charge jump: hold Space 1.0 s, release → launch
await page.keyboard.down('Space'); await step('charge-0.3', 300); await step('charge-1.0', 700, true)
await page.keyboard.up('Space'); await step('launch', 250, true); await step('air-0.8', 800); await step('air-1.6', 800)
await step('land-wait', 1500, true)
// tap jump for contrast (minimal charge)
await page.keyboard.down('Space'); await page.waitForTimeout(60); await page.keyboard.up('Space')
await step('tap-jump', 400, true); await step('tap-air', 900); await step('tap-land', 1500)
// web: hold E, attach, release
await page.keyboard.down('KeyW'); await page.keyboard.down('KeyE'); await step('web-attach', 600, true); await step('web-swing', 900, true); await step('web-swing2', 900, true)
await page.keyboard.up('KeyE'); await step('web-release', 400, true); await page.keyboard.up('KeyW'); await step('after-web', 1800, true)
console.log('errors:', errors.length ? errors.slice(0, 6) : 'none')
await browser.close()
