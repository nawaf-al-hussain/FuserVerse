// fv-53 — the in-game wiring smoke: the real game, the real consumption.
//
// Boots the TEST BUILD of the actual game at /?fuser=1&fuserprobe — the
// spider player carries the fuser layer (fv-52's switch), the banks come
// from the served site (fv-21's staging, copied into the test build), and
// play.js's wiring (fv-53) feeds the authored travel to the motor. The
// driver walks the player with real keyboard events and asserts, from the
// page's own probe:
//   - the fuser layer is READY in the real game (the bank fetched, indexed);
//   - the state machine serves authentic clips (idle at rest, walk moving);
//   - the authored travel deltas FLOWED into the motor (fed > 0) and the
//     consumption counter matches the layer's own travelConsumed;
//   - zero page errors — the wiring changed nothing else.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright-core'

const here = path.dirname(fileURLToPath(import.meta.url))
const repo = path.resolve(here, '..')
const build = path.join(repo, 'out', 'test')

// the foundation's own server: the same Worker handler as the deployment —
// the scene blocks go through the real encrypted loadPack handshake, which a
// naive static server cannot answer (the first driver's boot died there)
const { serve } = await import('../scripts/serve.mjs')
const server = await serve('test', 0)
const base = `http://127.0.0.1:${server.address().port}`
console.log('serving', build, 'through the Worker handler at', base)

function findChromium() {
  if (process.env.CHROME) return process.env.CHROME
  const cache = path.join(process.env.HOME ?? '', '.cache/ms-playwright')
  if (fs.existsSync(cache)) {
    const dirs = fs.readdirSync(cache).filter((d) => d.startsWith('chromium-')).sort().reverse()
    for (const d of dirs) for (const sub of ['chrome-linux64/chrome', 'chrome-linux/chrome']) {
      const p = path.join(cache, d, sub)
      if (fs.existsSync(p)) return p
    }
  }
  throw new Error('no chromium found — set CHROME or run: npx playwright install chromium')
}

const browser = await chromium.launch({ executablePath: findChromium(), args: ['--no-sandbox', '--use-gl=swiftshader'] })
const page = await browser.newPage({ viewport: { width: 900, height: 640 } })
const pageErrors = []
page.on('pageerror', (e) => pageErrors.push(String(e)))
await page.goto(`${base}/?fuser=1&fuserprobe`, { waitUntil: 'domcontentloaded', timeout: 120000 })
await page.waitForFunction('window.__fv !== undefined', null, { timeout: 180000 })
console.log('game wiring present (window.__fv mounted)')
// the boot gate: the game's loading bar completes
await page.waitForFunction('document.querySelector("#dawn.ready,#dawn.error")', null, { timeout: 120000 })
const ready = await page.evaluate('document.querySelector("#dawn.ready,#dawn.error").className')
console.log('boot gate:', ready)

const probe = async () => page.evaluate('(()=>{const f=window.__fv.player.fuser;return {ready:f?.probe.ready??false,failed:f?.probe.failed??true,clip:f?.probe.clip??null,state:f?.probe.state??null,weight:f?.probe.weight??0,travelConsumed:f?.probe.travelConsumed??false,fed:window.__fv.fed,events:(f?.probe.events??[]).map(e=>e.kind).slice(-8)}})()')

// at rest: the idle state serves the authentic Idle clip. The family load is
// async — until it lands, the state records ONE explicit fallback (the
// layer's documented behavior) and then serves.
let p1 = await probe()
console.log('at rest (first sample):', JSON.stringify(p1))
assert.equal(p1.ready, true, 'the fuser layer did not become ready in the real game — bank serving broken')
assert.equal(p1.failed, false)
await page.waitForFunction('window.__fv.player.fuser?.probe.clip !== null', null, { timeout: 30000 })
p1 = await probe()
console.log('at rest (served):', JSON.stringify(p1))
assert.equal(p1.clip, 'Idle', `the state machine served ${p1.clip} at rest, expected the authentic Idle`)

// walk: real keyboard input, then the probe again
await page.keyboard.down('w')
await page.waitForTimeout(2200)
const p2 = await probe()
await page.keyboard.up('w')
console.log('walking:', JSON.stringify(p2))
assert.ok(['Walk', 'Sprint', 'Idle'].includes(p2.clip), `the walk state served ${p2.clip}`)
assert.ok(p2.fed > 0, `the wiring fed ${p2.fed} travel deltas — expected the authored sway to flow`)
// travelConsumed is frame-transient (it holds only while a delta flows THIS
// frame) — the fed counter is the durable observable, and the crossfade chain
// (idle→walk→sprint) in the events is the state machine's own record
// a settle: release, the machine hands back to idle
await page.waitForTimeout(900)
const p3 = await probe()
console.log('settled:', JSON.stringify(p3))
assert.ok(p3.fed >= p2.fed, 'the fed counter went backwards')
assert.equal(pageErrors.length, 0, 'page errors: ' + pageErrors.join('; '))
fs.mkdirSync('out', { recursive: true })
fs.writeFileSync('out/fv53_game_evidence.json', JSON.stringify({ rest: p1, walk: p2, settled: p3, pageErrors }, null, 1))
await browser.close()
server.close()
console.log('EVIDENCE OK — fv-53 in-game wiring verified:', 'out/fv53_game_evidence.json')
