import { chromium } from 'playwright-core'
const cache = process.env.HOME + '/.cache/ms-playwright'
const dirs = (await (await import('node:fs')).promises.readdir(cache)).filter(d=>d.startsWith('chromium-')).sort().reverse()
const exe = cache + '/' + dirs[0] + '/chrome-linux64/chrome'
const browser = await chromium.launch({ executablePath: exe, args: ['--no-sandbox','--use-gl=swiftshader'] })
const page = await browser.newPage()
await page.goto('https://fuserverse.ghostcity-mp.workers.dev/lab/lab', { waitUntil: 'domcontentloaded', timeout: 60000 })
try { await page.waitForFunction('document.getElementById("status").textContent.includes("clips loaded")', null, { timeout: 45000 }) } catch {}
// dispatch the Shift keydown directly on the window (the listener target)
const samples = await page.evaluate(async () => {
  const out = []
  window.dispatchEvent(new KeyboardEvent('keydown', { code: 'ShiftLeft' }))
  for (let i = 0; i < 10; i++) {
    await new Promise(r => setTimeout(r, 120))
    const txt = document.getElementById('hud').textContent
    out.push(txt.split('·')[0].trim() + ' | ' + (txt.match(/position <b>[^<]*/) ?? [''])[0])
  }
  window.dispatchEvent(new KeyboardEvent('keyup', { code: 'ShiftLeft' }))
  return out
})
console.log(samples.join('\n'))
await browser.close()
