import { chromium } from 'playwright-core'
const cache = process.env.HOME + '/.cache/ms-playwright'
const dirs = (await (await import('node:fs')).promises.readdir(cache)).filter(d=>d.startsWith('chromium-')).sort().reverse()
const exe = cache + '/' + dirs[0] + '/chrome-linux64/chrome'
const browser = await chromium.launch({ executablePath: exe, args: ['--no-sandbox','--use-gl=swiftshader'] })
const page = await browser.newPage()
await page.goto('https://fuserverse.ghostcity-mp.workers.dev/lab/lab', { waitUntil: 'domcontentloaded', timeout: 60000 })
try { await page.waitForFunction('document.getElementById("status").textContent.includes("clips loaded")', null, { timeout: 45000 }) } catch {}
const diag = await page.evaluate(() => {
  const rig = window.__labRig
  const boneNames = []
  rig?.traverse(o => { if (o.isBone) boneNames.push(o.name) })
  // find the CombatRun clip's track names from the mixer's bound actions
  const out = { boneCount: boneNames.length, boneSample: boneNames.slice(0, 6), trackSample: [], mismatches: 0, checked: 0 }
  // reach the mixer's clip via the lab's byName: re-fetch from the global hack
  try {
    const trackProbe = []
    rig.traverse(() => {})
    // the pose cache: sample one pose clip from the mixer root
    const mixerRoot = rig
    // walk the THREE internals: find the clip via the actions map is not exposed — sample from the animations global
    void mixerRoot
  } catch (e) { out.err = String(e) }
  out.boneAll = boneNames.join(',').slice(0, 400)
  return out
})
// the track names: fetch the raw GLB channel node names instead (the authoritative pre-parse names)
const raw = await page.evaluate(async () => {
  const manifest = await (await fetch('/glb/manifest.json')).json()
  const parts = []
  for (const p of manifest.parts) parts.push(new Uint8Array(await (await fetch(p.url)).arrayBuffer()))
  return { total: manifest.total, bytes: parts.reduce((a, b) => a + b.length, 0) }
})
console.log(JSON.stringify(diag, null, 1))
console.log('blocks:', JSON.stringify(raw))
// the decisive test: does ANY bone rotate over time while CombatRun plays?
const moving = await page.evaluate(async () => {
  const rig = window.__labRig
  const bone = rig.getObjectByName('mixamorigSpine1') || rig.getObjectByName('mixamorig:Spine1') || rig.getObjectByName('spine_01')
  if (!bone) return { err: 'no spine found' }
  const q0 = bone.quaternion.clone()
  await new Promise(r => setTimeout(r, 400))
  const q1 = bone.quaternion.clone()
  const angle = Math.acos(Math.min(1, Math.abs(q0.dot(q1)))) * 2 * 180 / Math.PI
  return { name: bone.name, movedDeg: +angle.toFixed(3) }
})
console.log('bone motion during CombatRun:', JSON.stringify(moving))
await browser.close()
