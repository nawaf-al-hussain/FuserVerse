import { chromium } from 'playwright-core'
const cache = process.env.HOME + '/.cache/ms-playwright'
const dirs = (await (await import('node:fs')).promises.readdir(cache)).filter(d=>d.startsWith('chromium-')).sort().reverse()
const exe = cache + '/' + dirs[0] + '/chrome-linux64/chrome'
const browser = await chromium.launch({ executablePath: exe, args: ['--no-sandbox','--use-gl=swiftshader'] })
const page = await browser.newPage({ viewport: { width: 1280, height: 800 } })
const errs = []
page.on('pageerror', e=>errs.push(String(e).slice(0,200)))
await page.goto('https://fuserverse.ghostcity-mp.workers.dev/lab/lab', { waitUntil: 'domcontentloaded', timeout: 60000 })
try { await page.waitForFunction('document.querySelectorAll("#ladder tr").length > 1', null, { timeout: 45000 }); console.log('LADDER LIVE') } catch { console.log('ladder timeout') }
const ladder = await page.evaluate(()=>[...document.querySelectorAll('#ladder tr')].map(r=>r.textContent.trim().replace(/\s+/g,' ').slice(0,40)))
console.log('ladder:', JSON.stringify(ladder))
console.log('status:', (await page.evaluate(()=>document.getElementById('status').textContent)).slice(0,140))
await page.keyboard.press('w'); await page.waitForTimeout(600)
await page.keyboard.press('w'); await page.waitForTimeout(600)
await page.keyboard.press('w'); await page.waitForTimeout(2500)
console.log('HUD:', (await page.evaluate(()=>document.getElementById('hud').textContent)).slice(0,160))
const skate = await page.evaluate(()=>document.getElementById('skate').title)
console.log(skate)
await page.screenshot({ path: 'out/lab-live.png' })
console.log('page errors:', errs.length ? errs : 'none')
await browser.close()
