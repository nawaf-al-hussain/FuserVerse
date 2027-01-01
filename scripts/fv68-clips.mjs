import { chromium } from 'playwright-core'
const cache = process.env.HOME + '/.cache/ms-playwright'
const dirs = (await (await import('node:fs')).promises.readdir(cache)).filter((d) => d.startsWith('chromium-')).sort().reverse()
const browser = await chromium.launch({ executablePath: cache + '/' + dirs[0] + '/chrome-linux64/chrome', args: ['--no-sandbox', '--use-gl=swiftshader'] })
const page = await browser.newPage({ viewport: { width: 1100, height: 760 } })
await page.goto('http://127.0.0.1:4179/lab/lab.html', { waitUntil: 'domcontentloaded', timeout: 60000 })
await page.waitForFunction('document.getElementById("status").textContent.includes("clips loaded")', null, { timeout: 120000 })
await page.evaluate((pr) => window.__dbg.renderer.setPixelRatio(pr), 0.3)
const snap = async (label) => console.log(label, JSON.stringify(await page.evaluate(() => window.__animator.activeClips().filter((c) => c[1] > 0.01))))
await page.keyboard.down('KeyW'); await page.waitForTimeout(3000); await snap('walk')
await page.keyboard.down('ShiftLeft'); await page.waitForTimeout(4000); await snap('run-1'); await page.waitForTimeout(1500); await snap('run-2')
await browser.close()
