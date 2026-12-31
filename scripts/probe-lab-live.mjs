import { chromium } from 'playwright-core'
const cache = process.env.HOME + '/.cache/ms-playwright'
const dirs = (await (await import('node:fs')).promises.readdir(cache)).filter(d=>d.startsWith('chromium-')).sort().reverse()
const exe = cache + '/' + dirs[0] + '/chrome-linux64/chrome'
const browser = await chromium.launch({ executablePath: exe, args: ['--no-sandbox','--use-gl=swiftshader'] })
const page = await browser.newPage({ viewport: { width: 1280, height: 800 } })
const errs = []
page.on('pageerror', e=>errs.push(String(e).slice(0,250)))
await page.goto('https://fuserverse.ghostcity-mp.workers.dev/lab/lab', { waitUntil: 'domcontentloaded', timeout: 60000 })
try { await page.waitForFunction('document.getElementById("status").textContent.includes("clips loaded")', null, { timeout: 45000 }); console.log('BOOTED') } catch { console.log('boot timeout') }
const phase = () => page.evaluate('document.getElementById("hud").textContent.split("·")[0].trim()')
// 1. NO INPUT: the sandbox must not auto-play
await page.waitForTimeout(3000)
let p = await phase()
console.log('no-input phase:', p, '(expect ground — nothing auto-plays)')
assert: { const assert = (await import('node:assert/strict')).default; assert.equal(p, 'phase ground') }
// 2. hold Space: the web attaches and the swing runs
await page.keyboard.down('Space'); await page.waitForTimeout(1200)
p = await phase()
console.log('hold Space →', p, '(expect swing)')
await page.keyboard.down('w'); await page.waitForTimeout(2000)
console.log('steering:', (await page.evaluate(()=>document.getElementById('hud').textContent.slice(0,150))))
await page.screenshot({ path: 'out/sandbox-swing.png' })
// 3. release: let go → the fall
await page.keyboard.up('Space'); await page.waitForTimeout(700)
p = await phase()
console.log('release →', p, '(expect end/falling/ground)')
await page.keyboard.up('w')
// 4. land → run
await page.waitForTimeout(1500)
p = await phase()
console.log('after landing:', p, '(expect ground)')
// 5. Shift jump
await page.keyboard.down('ShiftLeft'); await page.waitForTimeout(400); await page.keyboard.up('ShiftLeft')
p = await phase()
console.log('jump →', p, '(expect falling)')
console.log('page errors:', errs.length ? errs : 'none')
await page.screenshot({ path: 'out/sandbox-final.png' })
await browser.close()
