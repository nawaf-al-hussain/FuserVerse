// City views for visual checks: free camera at fixed positions, one frame each.
import { chromium } from 'playwright-core'
import { mkdirSync } from 'node:fs'
const cache = process.env.HOME + '/.cache/ms-playwright'
const dirs = (await (await import('node:fs')).promises.readdir(cache)).filter((d) => d.startsWith('chromium-')).sort().reverse()
const browser = await chromium.launch({ executablePath: cache + '/' + dirs[0] + '/chrome-linux64/chrome', args: ['--no-sandbox', '--use-gl=swiftshader'] })
const page = await browser.newPage({ viewport: { width: 1100, height: 760 } })
page.on('pageerror', (e) => console.log('pageerror', e.message))
page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') console.log('console', m.type(), m.text().slice(0, 200)) })
mkdirSync('out/fv68', { recursive: true })
await page.goto('http://127.0.0.1:4179/lab/lab.html', { waitUntil: 'domcontentloaded', timeout: 60000 })
await page.waitForFunction('document.getElementById("status").textContent.includes("clips loaded")', null, { timeout: 120000 })
const pr = Number(process.env.FV_PR || 0.5)
const views = {
  overview: { pos: [330, 200, -650], look: [430, 60, -810] },
  street: { pos: [452, 42, -772], look: [418, 48, -808] },
  spawn: { pos: [436, 43, -782], look: [430, 41, -793] },
  rooftops: { pos: [360, 125, -700], look: [430, 70, -820] },
}
const names = process.argv.slice(2).length ? process.argv.slice(2) : Object.keys(views)
for (const name of names) {
  const v = views[name]
  await page.evaluate(({ v, pr }) => {
    window.__freeCam = true
    const d = window.__dbg
    d.renderer.setPixelRatio(pr)
    d.camera.position.set(...v.pos); d.camera.lookAt(...v.look); d.camera.updateMatrixWorld()
    d.camera.updateProjectionMatrix()
  }, { v, pr })
  await page.waitForTimeout(6000)
  await page.screenshot({ path: `out/fv68/view-${name}.png`, timeout: 240000 })
  console.log('shot', name)
}
await browser.close()
