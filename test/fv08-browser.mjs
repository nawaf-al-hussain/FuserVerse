// fv-08 — the roster fixture driver (the real pipeline in Chromium).
//
// Serves the repo over loopback HTTP, opens test/fv08-fixture.html, and lets
// the page self-drive the scenario: the REAL Agent Venom package (DAE +
// textures through the v35 resolver), the REAL canonical GLB, the precomputed
// source rest, the viewer-proven retarget engine, the state machine on the
// foreign rig. Asserts the acceptance criteria from the recorded evidence:
//   - zero page errors; the scenario completed;
//   - the core states served authentic clips (Idle, a walk, a run, a fall);
//   - the CombatRun one-shot played and completed;
//   - the retarget moved the figure (forearm quaternion delta);
//   - the fv-53 travel payload flowed with its class field;
//   - the texture repair ran (the v35 resolver served the package's files).
// Evidence: out/fv08_browser_evidence.json + the final frame screenshot.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import http from 'node:http'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright-core'

const here = path.dirname(fileURLToPath(import.meta.url))
const repo = path.resolve(here, '..')

const MIME = {
  '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript',
  '.json': 'application/json', '.glb': 'model/gltf-binary', '.png': 'image/png',
  '.jpg': 'image/jpeg', '.dae': 'model/vnd.collada+xml', '.css': 'text/css',
  '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.tga': 'image/x-tga',
}
const server = http.createServer((req, res) => {
  const url = decodeURIComponent(new URL(req.url, 'http://x').pathname)
  let file = path.join(repo, url === '/' ? 'test/fv08-fixture.html' : url.replace(/^\//, ''))
  file = path.normalize(file)
  if (!file.startsWith(repo)) { res.writeHead(403); return res.end() }
  if (url === '/favicon.ico') { res.writeHead(204); return res.end() }
  fs.readFile(file, (err, data) => {
    if (err) { res.writeHead(404); return res.end('not found: ' + url) }
    res.writeHead(200, { 'content-type': MIME[path.extname(file)] ?? 'application/octet-stream' })
    res.end(data)
  })
})
await new Promise((r) => server.listen(0, '127.0.0.1', r))
const base = `http://127.0.0.1:${port = server.address().port}`
var port
console.log('serving', repo, 'at', base)

function findChromium() {
  if (process.env.CHROME) return process.env.CHROME
  const cache = path.join(process.env.HOME ?? '', '.cache/ms-playwright')
  if (fs.existsSync(cache)) {
    const dirs = fs.readdirSync(cache).filter((d) => d.startsWith('chromium-')).sort().reverse()
    for (const d of dirs) {
      for (const sub of ['chrome-linux/chrome', 'chrome-linux64/chrome']) {
        const p = path.join(cache, d, sub)
        if (fs.existsSync(p)) return p
      }
    }
  }
  throw new Error('no chromium found — set CHROME or run: npx playwright install chromium')
}

const browser = await chromium.launch({ executablePath: findChromium(), args: ['--no-sandbox', '--use-gl=swiftshader'] })
const page = await browser.newPage({ viewport: { width: 620, height: 720 } })
const pageErrors = []
page.on('pageerror', (e) => pageErrors.push(String(e)))
page.on('console', (m) => { if (m.type() === 'error') pageErrors.push('console: ' + m.text()) })
await page.goto(base, { waitUntil: 'domcontentloaded', timeout: 120000 })
await page.waitForFunction('window.__fv08_done === true', null, { timeout: 180000 })
const evidence = await page.evaluate('window.__fv08_evidence')
fs.mkdirSync('out', { recursive: true })
fs.writeFileSync('out/fv08_browser_evidence.json', JSON.stringify(evidence, null, 1))
const shot = 'out/fv08-final-frame.png'
await page.screenshot({ path: shot })
await browser.close()
server.close()

console.log('phases:', JSON.stringify(evidence.phases))
const playedList = Array.isArray(evidence.clipsPlayed) ? evidence.clipsPlayed : Object.keys(evidence.clipsPlayed ?? {})
console.log('clips played:', playedList.join(', '))
console.log('tex stats:', JSON.stringify(evidence.texStats), '| forearm moved', (+evidence.forearmMoved).toFixed(3), 'rad')
console.log('travel payloads:', evidence.travelPayloads, '| last:', JSON.stringify(evidence.lastTravel))
console.log('page errors:', pageErrors.length ? pageErrors : 'none')

assert.equal(evidence.errors?.length ?? 0, 0, 'fixture errors: ' + (evidence.errors ?? []).join('; '))
assert.equal(pageErrors.length, 0, 'page errors: ' + pageErrors.join('; '))
const played = playedList
assert.ok(played.includes('Idle'), 'Idle never served')
assert.ok(played.some((c) => /^(Walk|Sprint)/.test(c)), 'no walk/run clip served')
assert.ok(played.some((c) => /^Fall/.test(c)), 'no fall clip served')
assert.ok(played.includes('CombatRun'), 'the CombatRun one-shot never served')
assert.equal(evidence.oneShotComplete, true, 'the one-shot never completed')
assert.ok(evidence.forearmMoved > 0.05, `the forearm moved only ${evidence.forearmMoved} rad`)
assert.ok(evidence.travelPayloads > 0, 'no travel payload flowed')
assert.ok(evidence.lastTravel?.cls, 'the travel payload lacks its class')
assert.ok(evidence.texStats, 'no texture stats recorded')
console.log('EVIDENCE OK — fv-08 roster fixture passed:', shot)
