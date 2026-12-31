import { chromium } from 'playwright-core'
const browser = await chromium.launch({ executablePath: process.env.HOME + '/.cache/ms-playwright/' + (await (await import('node:fs')).promises.readdir(process.env.HOME + '/.cache/ms-playwright')).filter(d=>d.startsWith('chromium-')).sort().reverse()[0] + '/chrome-linux64/chrome', args: ['--no-sandbox','--use-gl=swiftshader'] })
const page = await browser.newPage({ viewport: { width: 1280, height: 800 } })
await page.goto('https://nawaf-al-hussain.github.io/SpideyReverseEng/', { waitUntil: 'domcontentloaded', timeout: 90000 })
await page.waitForTimeout(20000) // the GLB + the UI load
await page.screenshot({ path: 'out/viewer-reference.png' })
console.log('viewer screenshot saved')
await browser.close()
