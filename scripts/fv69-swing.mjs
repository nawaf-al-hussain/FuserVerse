// fv-69 swing probe: attach, swing, release against the real city, with a position trace.
import { chromium } from 'playwright-core'
const base = process.argv[2] || 'http://127.0.0.1:4179/lab/lab.html'
const cache = process.env.HOME + '/.cache/ms-playwright'
const dirs = (await (await import('node:fs')).promises.readdir(cache)).filter((d) => d.startsWith('chromium-')).sort().reverse()
const browser = await chromium.launch({ executablePath: cache + '/' + dirs[0] + '/chrome-linux64/chrome', args: ['--no-sandbox', '--use-gl=swiftshader'] })
const page = await browser.newPage({ viewport: { width: 1100, height: 760 } })
const errors = []
page.on('pageerror', (e) => errors.push('pageerror: ' + e.message))
page.on('console', (m) => { if (m.type() === 'error') errors.push('console: ' + m.text().slice(0, 200)) })
await page.goto(base, { waitUntil: 'domcontentloaded', timeout: 60000 })
await page.waitForFunction('document.getElementById("status").textContent.includes("clips loaded") && window.__dbg', null, { timeout: 120000 })
await page.evaluate((pr) => window.__dbg.renderer.setPixelRatio(pr), Number(process.env.FV_PR || 0.35))
// start high above the street so the first web hit is a real facade, then hold W + E
await page.evaluate(() => { const d = window.__dbg; d.mechSt.root.set(429.8, 70, -793.3); d.mechSt.vy = 0 })
await page.keyboard.down('KeyW'); await page.keyboard.down('KeyE')
const trace = async (label) => { const r = await page.evaluate(() => { const d = window.__dbg; return { y: +d.mechSt.root.y.toFixed(1), x: +d.mechSt.root.x.toFixed(1), z: +d.mechSt.root.z.toFixed(1), phase: d.mechSt.phase, style: d.mechSt.styleName, len: +(d.mv && 0), sw: +(window.__animator.get('Swing')).toFixed(2), L4: window.__animator.current(4) } }); console.log(label, JSON.stringify(r)) }
for (let i = 0; i < 6; i++) { await page.waitForTimeout(1500); await trace(`t+${(i + 1) * 1.5}s`) }
await page.screenshot({ path: 'out/fv68/swing-mid.png', timeout: 240000 })
await page.keyboard.up('KeyE'); await page.waitForTimeout(1200); await trace('released'); await page.screenshot({ path: 'out/fv68/swing-release.png', timeout: 240000 })
await page.keyboard.up('KeyW'); await page.waitForTimeout(3000); await trace('after')
console.log('errors:', errors.length ? errors : 'none')
await browser.close()
