import { chromium } from 'playwright-core'
const cache = process.env.HOME + '/.cache/ms-playwright'
const dirs = (await (await import('node:fs')).promises.readdir(cache)).filter(d=>d.startsWith('chromium-')).sort().reverse()
const exe = cache + '/' + dirs[0] + '/chrome-linux64/chrome'
const browser = await chromium.launch({ executablePath: exe, args: ['--no-sandbox','--use-gl=swiftshader'] })
const page = await browser.newPage({ viewport: { width: 1280, height: 800 } })
await page.goto('https://fuserverse.ghostcity-mp.workers.dev/lab/lab', { waitUntil: 'domcontentloaded', timeout: 60000 })
try { await page.waitForFunction('document.getElementById("status").textContent.includes("clips loaded")', null, { timeout: 45000 }); console.log('BOOTED') } catch {}
await page.waitForTimeout(2000)
// 1. RUN: hold W, capture 4 frames across the run
await page.keyboard.down('w')
for (let i = 0; i < 4; i++) { await page.waitForTimeout(500); await page.screenshot({ path: `out/play-run-${i}.png` }) }
await page.keyboard.up('w')
// 2. JUMP: Shift, capture the rise and the fall
await page.keyboard.down('ShiftLeft'); await page.waitForTimeout(250); await page.screenshot({ path: 'out/play-jump-0.png' })
await page.waitForTimeout(400); await page.screenshot({ path: 'out/play-jump-1.png' })
await page.keyboard.up('ShiftLeft'); await page.waitForTimeout(800); await page.screenshot({ path: 'out/play-jump-2.png' })
// 3. SWING: hold Space, capture the attach and the arc
await page.keyboard.down('Space'); await page.waitForTimeout(500); await page.screenshot({ path: 'out/play-swing-0.png' })
await page.waitForTimeout(900); await page.screenshot({ path: 'out/play-swing-1.png' })
await page.waitForTimeout(900); await page.screenshot({ path: 'out/play-swing-2.png' })
await page.keyboard.up('Space')
const hud = await page.evaluate(()=>document.getElementById('hud').textContent.slice(0,200))
console.log('final HUD:', hud)
await browser.close()
