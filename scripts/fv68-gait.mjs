import { chromium } from 'playwright-core'
const cache = process.env.HOME + '/.cache/ms-playwright'
const dirs = (await (await import('node:fs')).promises.readdir(cache)).filter((d) => d.startsWith('chromium-')).sort().reverse()
const browser = await chromium.launch({ executablePath: cache + '/' + dirs[0] + '/chrome-linux64/chrome', args: ['--no-sandbox', '--use-gl=swiftshader'] })
const page = await browser.newPage({ viewport: { width: 1100, height: 760 } })
await page.goto('http://127.0.0.1:4179/lab/lab.html', { waitUntil: 'domcontentloaded', timeout: 60000 })
await page.waitForFunction('document.getElementById("status").textContent.includes("clips loaded")', null, { timeout: 120000 })
await page.evaluate((pr) => window.__dbg.renderer.setPixelRatio(pr), 0.2)
const run = async (keys, label) => {
  for (const k of keys) await page.keyboard.down(k)
  const r = await page.evaluate(() => {
    const d = window.__dbg; d.renderer.setAnimationLoop(null)
    d.mechSt.root.set(150, 39.7, -795); d.mechSt.rigYaw = Math.PI / 2   // open ground west of the block, facing +x
    const dt = 1 / 60; for (let i = 0; i < 120; i++) d.step(dt)
    const samples = []; let prev = null, prevRoot = null, prevLz = 0
    for (let i = 0; i < 120; i++) {
      d.step(dt); d.carrier.updateMatrixWorld(true)
      const f = d.feet(); const low = f.reduce((a, b) => (a.y < b.y ? a : b))
      const lz = d.carrier.worldToLocal(low.clone()).z
      if (prev) samples.push({ h: low.y - d.mechSt.root.y, dz: lz - prevLz, fv: low.distanceTo(prev) / dt, bv: Math.hypot(d.mechSt.root.x - prevRoot.x, d.mechSt.root.z - prevRoot.z) / dt })
      prev = low.clone(); prevRoot = d.mechSt.root.clone(); prevLz = lz
    }
    // stance = the lowest foot while it sweeps backward through the body frame
    const stance = samples.filter((s) => s.dz < -0.002)
    const mean = (a) => a.reduce((x, y) => x + y, 0) / Math.max(1, a.length)
    const times = []; for (let i = 0; i < 6; i++) { d.step(dt); times.push(window.__animator.activeClips().map((c) => c[0] + '@' + c[2]).join(',')) }
    return { times, phase: d.mechSt.phase, hud: document.getElementById('hud').innerText.match(/phase[^·]*·[^·]*·/)[0], bodySpeed: +mean(samples.map((s) => s.bv)).toFixed(2), stanceSamples: stance.length, stanceFootWorldSpeed: +mean(stance.map((s) => s.fv)).toFixed(2), clip: window.__animator.activeClips().map((c) => c[0] + '@' + c[1]).join(',') }
  })
  console.log(label, JSON.stringify(r))
  for (const k of keys) await page.keyboard.up(k)
}
await run(['KeyW'], 'walk ')
await run(['KeyW', 'ShiftLeft'], 'sprint')
await browser.close()
