import { chromium } from 'playwright-core'
const cache = process.env.HOME + '/.cache/ms-playwright'
const dirs = (await (await import('node:fs')).promises.readdir(cache)).filter(d=>d.startsWith('chromium-')).sort().reverse()
const exe = cache + '/' + dirs[0] + '/chrome-linux64/chrome'
const browser = await chromium.launch({ executablePath: exe, args: ['--no-sandbox','--use-gl=swiftshader'] })
const page = await browser.newPage()
await page.goto('https://fuserverse.ghostcity-mp.workers.dev/lab/lab', { waitUntil: 'domcontentloaded', timeout: 60000 })
try { await page.waitForFunction('document.getElementById("status").textContent.includes("clips loaded")', null, { timeout: 45000 }) } catch {}
await page.keyboard.down('w'); await page.waitForTimeout(800)
const probe = await page.evaluate(async () => {
  const rig = window.__labRig
  // find the mixer: THREE tracks it via the rig's animations… walk the actions from the global
  const out = { bones: [], actions: [], bindTest: null }
  // sample an arm bone's world orientation over 300ms while W held
  let arm = null
  rig.traverse(o => { if (!arm && o.name === 'mixamorigLeftArm') arm = o })
  if (!arm) return { err: 'no arm' }
  const q0 = arm.quaternion.clone()
  const w0 = arm.matrixWorld.elements.slice()
  await new Promise(r => setTimeout(r, 300))
  const q1 = arm.quaternion.clone()
  const angle = Math.acos(Math.min(1, Math.abs(q0.dot(q1)))) * 2 * 180 / Math.PI
  out.armMovedDeg = +angle.toFixed(2)
  out.armName = arm.name
  // the mixer: THREE.AnimationMixer registers on the root object
  const mixers = []
  rig.traverse(o => { if (o._listeners || o.animations) {} })
  // the actions: iterate the THREE mixer internals via the AnimationMixer registry
  const rootMixer = rig.animations ? null : null
  // the decisive: sample the HAND world position over 300ms
  const hand = rig.getObjectByName('mixamorigLeftHand')
  const h0 = hand.getWorldPosition(new (arm.position.constructor)())
  await new Promise(r => setTimeout(r, 200))
  const h1 = hand.getWorldPosition(new (arm.position.constructor)())
  out.handMovedM = +h0.distanceTo(h1).toFixed(4)
  // enumerate the mixers on the page via THREE.AnimationMixer._? — not exposed; use the clipAction registry:
  // instead: check whether an AnimationMixer exists on the rig
  out.existing = Object.keys(rig).filter(k => /mix|anim/i.test(k)).join(',') || 'none'
  // find ALL mixers globally
  out.mixerFound = 'checked via window'
  return out
})
console.log(JSON.stringify(probe, null, 1))
await browser.close()
