import http from 'node:http'
import path from 'node:path'
import fs from 'node:fs'
import { chromium } from 'playwright-core'
const repo = process.cwd()
const MIME = {'.html':'text/html','.js':'text/javascript','.json':'application/json','.glb':'model/gltf-binary','.png':'image/png','.jpg':'image/jpeg','.css':'text/css'}
const server = http.createServer((req,res)=>{
  const url = decodeURIComponent(new URL(req.url,'http://x').pathname)
  let file = path.join(repo, (url==='/'?'lab/index.html':url.replace(/^\//,'')) + (url.endsWith('/')?'index.html':''))
  file = path.normalize(file)
  if(!file.startsWith(repo)){res.writeHead(403);return res.end()}
  if(url==='/favicon.ico'){res.writeHead(204);return res.end()}
  fs.readFile(file,(err,data)=>{ if(err){res.writeHead(404);return res.end('nf '+url)} res.writeHead(200,{'content-type':MIME[path.extname(file)]??'application/octet-stream'}); res.end(data)})
})
await new Promise(r=>server.listen(0,'127.0.0.1',r))
const base = `http://127.0.0.1:${server.address().port}`
const cache = path.join(process.env.HOME ?? '', '.cache/ms-playwright')
const dirs = fs.readdirSync(cache).filter(d=>d.startsWith('chromium-')).sort().reverse()
const exe = path.join(cache, dirs[0], 'chrome-linux64/chrome')
const browser = await chromium.launch({ executablePath: exe, args: ['--no-sandbox','--use-gl=swiftshader'] })
const page = await browser.newPage({ viewport: { width: 1200, height: 760 } })
page.on('pageerror', e=>console.log('PAGEERROR:', String(e).slice(0,300)))
page.on('response', r=>{ if(r.status()>=400) console.log('HTTP'+r.status()+':', r.url().slice(base.length)) })
page.on('console', m=>{ if(m.type()==='error') console.log('CONSOLE[error]:', m.text().slice(0,200)) })
await page.goto(`${base}/lab/`, { waitUntil: 'domcontentloaded', timeout: 120000 })
try { await page.waitForFunction('document.querySelectorAll("#ladder tr").length > 1', null, { timeout: 90000 }); console.log('LADDER MEASURED') } catch { console.log('ladder timeout'); }
const ladder = await page.evaluate(()=>[...document.querySelectorAll('#ladder tr')].map(r=>r.textContent.trim().replace(/\s+/g,' ').slice(0,60)))
console.log('ladder rows:', JSON.stringify(ladder, null, 0))
const status = await page.evaluate(()=>document.getElementById('status').textContent)
console.log('status:', status.slice(0,200))
// walk: press W twice, sample the HUD + skate
await page.keyboard.press('w'); await page.waitForTimeout(900)
await page.keyboard.press('w'); await page.waitForTimeout(2500)
const dims = await page.evaluate(()=>{const v=new (window.__three?.Vector3||Object)();const f=window.__labFoot;if(!f)return 'no probe';return 'n/a'})
const hud = await page.evaluate(()=>document.getElementById('hud').textContent)
const skate = await page.evaluate('parseFloat(document.getElementById("skate").title.match(/[\\d.]+ m\\/s/)?.[0])||0')
console.log('HUD:', hud)
console.log('skate:', skate.toFixed(2), 'm/s')
await page.screenshot({ path: 'out/lab-first-frame.png' })
await browser.close(); server.close()
