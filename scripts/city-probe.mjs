import { chromium } from 'playwright-core'
const cache = process.env.HOME + '/.cache/ms-playwright'
const dirs = (await (await import('node:fs')).promises.readdir(cache)).filter(d=>d.startsWith('chromium-')).sort().reverse()
const exe = cache + '/' + dirs[0] + '/chrome-linux64/chrome'
const browser = await chromium.launch({ executablePath: exe, args: ['--no-sandbox','--use-gl=swiftshader'] })
const page = await browser.newPage({ viewport: { width: 1280, height: 800 } })
await page.goto('https://fuserverse.ghostcity-mp.workers.dev/lab/lab', { waitUntil: 'domcontentloaded', timeout: 60000 })
try { await page.waitForFunction('document.getElementById("status").textContent.includes("clips loaded")', null, { timeout: 45000 }); console.log('BOOTED') } catch { console.log('timeout') }
await page.waitForTimeout(3000)
await page.screenshot({ path: 'out/lab-city-live.png' })
const towers = await page.evaluate(()=>window.__cityTowers ?? 'n/a')
console.log('towers:', towers)
await browser.close()
