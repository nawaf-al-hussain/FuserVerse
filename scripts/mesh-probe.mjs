import { chromium } from 'playwright-core'
const cache = process.env.HOME + '/.cache/ms-playwright'
const dirs = (await (await import('node:fs')).promises.readdir(cache)).filter(d=>d.startsWith('chromium-')).sort().reverse()
const exe = cache + '/' + dirs[0] + '/chrome-linux64/chrome'
const browser = await chromium.launch({ executablePath: exe, args: ['--no-sandbox','--use-gl=swiftshader'] })
const page = await browser.newPage()
await page.goto('https://fuserverse.ghostcity-mp.workers.dev/lab/lab', { waitUntil: 'domcontentloaded', timeout: 60000 })
try { await page.waitForFunction('document.getElementById("status").textContent.includes("clips loaded")', null, { timeout: 45000 }) } catch { console.log('boot timeout') }
const meshes = await page.evaluate(()=>{
  const found = []
  window.__labRig?.traverse(o=>{ if(o.isMesh||o.isSkinnedMesh) found.push({name:o.name, type:o.type, visible:o.visible, verts:o.geometry.getAttribute('position')?.count, skinned:!!o.isSkinnedMesh, parent:o.parent?.name}) })
  return found
})
console.log(JSON.stringify(meshes, null, 1))
await browser.close()
