import { chromium } from 'playwright-core'
const cache = process.env.HOME + '/.cache/ms-playwright'
const dirs = (await (await import('node:fs')).promises.readdir(cache)).filter(d=>d.startsWith('chromium-')).sort().reverse()
const exe = cache + '/' + dirs[0] + '/chrome-linux64/chrome'
const browser = await chromium.launch({ executablePath: exe, args: ['--no-sandbox','--use-gl=swiftshader'] })
const page = await browser.newPage({ viewport: { width: 1280, height: 800 } })
const errs = []
page.on('pageerror', e=>errs.push(String(e).slice(0,250)))
await page.goto('https://fuserverse.ghostcity-mp.workers.dev/lab/lab', { waitUntil: 'domcontentloaded', timeout: 60000 })
try { await page.waitForFunction('document.getElementById("status").textContent.includes("clips loaded")', null, { timeout: 45000 }); console.log('BOOTED') } catch { console.log('timeout') }
const phase = () => page.evaluate('document.getElementById("hud").textContent.split("·")[0].trim() + " | " + document.getElementById("hud").textContent.split("clip <b>")[1]?.split("</b>")[0]')
// 1. idle at rest → the Idle blend weight 1
await page.waitForTimeout(1200)
console.log('rest:', await phase())
// 2. run: W held → the traversal builds → Walk → Run → Sprint
await page.keyboard.down('w'); await page.waitForTimeout(1500)
console.log('running early:', await phase())
await page.waitForTimeout(2500)
console.log('running late (the speed builds):', await phase())
await page.screenshot({ path: 'out/loco-run.png' })
await page.keyboard.up('w'); await page.waitForTimeout(1200)
console.log('after stopping (the decay):', await phase())
// 3. jump → Jump_Front → Air → Fall → Fall_Loop → the land recovery → the blend
await page.keyboard.down('ShiftLeft'); await page.waitForTimeout(300)
console.log('jump:', await phase())
await page.waitForTimeout(700)
console.log('air:', await phase())
await page.waitForTimeout(1200)
console.log('fall:', await phase())
await page.waitForTimeout(1500)
console.log('landed + recovery:', await phase())
console.log('page errors:', errs.length ? errs : 'none')
await browser.close()
