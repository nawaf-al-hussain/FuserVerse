import { chromium } from 'playwright-core'
const cache = process.env.HOME + '/.cache/ms-playwright'
const dirs = (await (await import('node:fs')).promises.readdir(cache)).filter(d=>d.startsWith('chromium-')).sort().reverse()
const exe = cache + '/' + dirs[0] + '/chrome-linux64/chrome'
const browser = await chromium.launch({ executablePath: exe, args: ['--no-sandbox','--use-gl=swiftshader'] })
const page = await browser.newPage({ viewport: { width: 1280, height: 800 } })
const errs = []
page.on('pageerror', e=>errs.push(String(e).slice(0,300)))
await page.goto('https://fuserverse.ghostcity-mp.workers.dev/lab/lab', { waitUntil: 'domcontentloaded', timeout: 60000 })
try { await page.waitForFunction('window.__labReady === true || document.getElementById("status").textContent.includes("clips loaded")', null, { timeout: 45000 }); console.log('LAB BOOTED') } catch { console.log('boot timeout'); }
console.log('status:', (await page.evaluate(()=>document.getElementById('status').textContent)).slice(0,160))
// walk forward a bit, then swing: Space attach
await page.keyboard.down('w'); await page.waitForTimeout(1500); await page.keyboard.up('w')
await page.keyboard.press('Space'); await page.waitForTimeout(100)
await page.keyboard.down('w'); await page.waitForTimeout(3500); await page.keyboard.up('w')
const hud = await page.evaluate(()=>document.getElementById('hud').textContent)
console.log('HUD mid-swing:', hud.slice(0,220))
await page.screenshot({ path: 'out/lab-swing-live.png' })
// release into the fall
await page.keyboard.press('Space'); await page.waitForTimeout(1600)
console.log('HUD after release:', (await page.evaluate(()=>document.getElementById('hud').textContent)).slice(0,200))
await page.screenshot({ path: 'out/lab-fall-live.png' })
console.log('page errors:', errs.length ? errs : 'none')
await browser.close()
