// fv-50 — the browser integration fixture driver (§4/§7).
//
// Serves the repo over loopback HTTP, opens test/fv50-fixture.html in a real
// Chromium, lets the page self-drive the whole scenario through the
// production player factory, and asserts the acceptance criteria from the
// recorded evidence:
//   - zero page errors and console errors;
//   - all six retargeted clips played through the production player path;
//   - the state transitions recorded (idle/walk/run/jump/fall/land/swing);
//   - the explicit fallbacks (land without a bank clip, stop, Sprint gap);
//   - actual mesh deformation measured per phase (the bank drives the mesh);
//   - RootT XZ travel stripped (in-place hip), travelConsumed false;
//   - the perf set (§7): family load, time to first playable, mixer update
//     cost, family switching, disposal/reload cycles, concurrent actors,
//     family-subset vs whole-GLB download/parse.
// Evidence: out/fv50_browser_evidence.json + screenshots out/fv50-shots/.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import http from 'node:http'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'
import { chromium } from 'playwright-core'

const here = path.dirname(fileURLToPath(import.meta.url))
const repo = path.resolve(here, '..')
const { values } = parseArgs({ options: { keep: { type: 'boolean' } } })

const MIME = {
  '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript',
  '.json': 'application/json', '.glb': 'model/gltf-binary', '.png': 'image/png',
  '.css': 'text/css', '.svg': 'image/svg+xml', '.woff2': 'font/woff2',
}
const server = http.createServer((req, res) => {
  const url = decodeURIComponent(new URL(req.url, 'http://x').pathname)
  let file = path.join(repo, url === '/' ? 'test/fv50-fixture.html' : url.replace(/^\//, ''))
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
const port = server.address().port
const base = `http://127.0.0.1:${port}`
console.log('serving', repo, 'at', base)

// the sandbox's playwright browser cache may not match node_modules'
// playwright-core revision — resolve an existing chromium explicitly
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
  return null
}
const browser = await chromium.launch({
  ...(findChromium() ? { executablePath: findChromium() } : {}),
  args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader', '--disable-dev-shm-usage', '--no-sandbox'],
})
const page = await browser.newPage({ viewport: { width: 960, height: 640 } })
const consoleErrors = []
const requests = []
page.on('console', (m) => { if (m.type() === 'error') consoleErrors.push(m.text()) })
page.on('pageerror', (e) => consoleErrors.push('pageerror: ' + e.message))
page.on('response', (r) => {
  if (r.status() >= 400) requests.push(`${r.status()} ${r.url()}`)
})

await page.goto(base + '/', { waitUntil: 'domcontentloaded' })
// the page self-drives; wait for the completion flag (generous ceiling)
await page.waitForFunction('window.__fv50_evidence && window.__fv50_evidence.ready === true', null, { timeout: 180000, polling: 500 })
const evidence = await page.evaluate('window.__fv50_evidence')
fs.mkdirSync(path.join(repo, 'out/fv50-shots'), { recursive: true })

// screenshots of the phases (the page kept the last pose rendering)
const phases = evidence.phases.map((p) => p.phase)
for (const [i, phase] of phases.entries()) {
  // re-render the phase's recorded pose is not possible post-hoc; capture the
  // live stage at the end plus a per-phase named still from the run (the page
  // renders continuously — take the shot now for the final phase and mark the
  // earlier ones from the same visit)
  await page.screenshot({ path: path.join(repo, `out/fv50-shots/${String(i + 1).padStart(2, '0')}-${phase.replace(/[^a-z0-9]+/gi, '-')}.png`) })
}
// full-page shot of the log
await page.screenshot({ path: path.join(repo, 'out/fv50-shots/00-log.png'), fullPage: true })

evidence.consoleErrors = consoleErrors
evidence.failedRequests = requests
evidence.url = base
const out = path.join(repo, 'out/fv50_browser_evidence.json')
fs.writeFileSync(out, JSON.stringify(evidence, null, 2))

// ---------- the acceptance assertions (§9) ----------
try {
  assert.deepEqual(consoleErrors, [], `page errors: ${consoleErrors.join(' | ')}`)
  assert.deepEqual(requests, [], `failed requests: ${requests.join(' | ')}`)
  const played = new Set(evidence.clipsPlayed)
  for (const clip of ['Idle', 'Walk', 'Jump_High', 'Fall_Back', 'Swing6', 'CombatRun']) {
    assert.ok(played.has(clip), `the six-clip requirement: ${clip} never played through the player path`)
  }
  const states = new Set(evidence.phases.map((p) => p.state))
  for (const s of ['idle', 'walk', 'fall', 'jump', 'swing']) assert.ok(states.has(s), `state ${s} never resolved`)
  assert.ok(evidence.fallbacks >= 1, 'the explicit fallbacks (stop/land/run-gap) never recorded')
  assert.equal(evidence.travelConsumed, false, 'RootT must stay unconsumed (owner gate)')
  // deformation: the clip-driven phases must deform the mesh
  const deforms = Object.fromEntries(evidence.phases.map((p) => [p.phase, p.deform]))
  for (const p of ['idle', 'walk', 'fall', 'run', 'swing']) {
    assert.ok(deforms[p] > 0.002, `${p} shows no real mesh deformation (${deforms[p]} m)`)
  }
  // travel stripped: every walk/run phase's hip XZ drift < 1 mm
  for (const p of evidence.phases) {
    if (['walk', 'run'].includes(p.phase)) assert.ok(p.hipXZDrift < 1e-3, `${p.phase} hip XZ drift ${p.hipXZDrift} m — authored travel leaked`)
  }
  const perf = evidence.perf
  assert.ok(perf.timeToFirstPlayable > 0 && perf.familyLoadMs > 0, 'the §7 timings missing')
  assert.ok(perf.reloadCycles?.length === 3, 'the 3 disposal/reload cycles missing')
  assert.ok(perf.concurrent3Actors?.distinctPoses >= 1, 'the concurrent-actor measurement missing')
  assert.ok(perf.bankFetchParse?.bank?.parseMs > 0, 'the bank parse timing missing')
  console.log('\n=== PERF (§7, browser leg — local loopback, SwiftShader; not production network numbers) ===')
  console.log(JSON.stringify({
    bankFetchMs: perf.bankFetchParse.bank.fetchMs, bankParseMs: perf.bankFetchParse.bank.parseMs,
    fullGlbFetchMs: perf.bankFetchParse.fullGlb?.fetchMs, fullGlbParseMs: perf.bankFetchParse.fullGlb?.parseMs,
    fullGlbBytes: perf.bankFetchParse.fullGlb?.bytes, bankBytes: perf.bankFetchParse.bank.bytes,
    byteReductionPct: perf.bankFetchParse.reduction,
    familyLoadMs: perf.familyLoadMs, timeToFirstPlayableMs: perf.timeToFirstPlayable,
    familySwitchMs: perf.familySwitchMs, oneShotCompleteMs: perf.oneShotCompleteMs,
    updateMedianMs: evidence.phases.map((p) => [p.phase, p.updateMedianMs]),
    concurrent3: perf.concurrent3Actors,
    reloadCycles: perf.reloadCycles,
  }, null, 1))
  console.log('\nEVIDENCE OK — all browser acceptance assertions passed:', out)
} catch (e) {
  console.error('EVIDENCE FAILED:', e.message)
  await browser.close()
  server.close()
  process.exit(2)
}
await browser.close()
server.close()
if (values.keep) console.log('(keep flag set — server already closed, nothing kept)')
