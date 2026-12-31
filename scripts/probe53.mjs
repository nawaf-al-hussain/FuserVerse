import fs from 'node:fs'
import http from 'node:http'
import path from 'node:path'
import { chromium } from 'playwright-core'
const repo = path.resolve('.')
const build = path.join(repo, 'out', 'test')
const MIME = {'.html':'text/html','.js':'text/javascript','.json':'application/json','.glb':'model/gltf-binary','.png':'image/png','.css':'text/css','.svg':'image/svg+xml','.woff2':'font/woff2','.mp3':'audio/mpeg','.bin':'application/octet-stream','.jpg':'image/jpeg'}
const server = http.createServer((req,res)=>{
  const url = decodeURIComponent(new URL(req.url,'http://x').pathname)
  let file = path.join(build, url==='/'?'index.html':url.replace(/^\//,''))
  file = path.normalize(file)
  if(!file.startsWith(build)){res.writeHead(403);return res.end()}
  fs.readFile(file,(err,data)=>{ if(err){res.writeHead(404);return res.end('nf '+url)} res.writeHead(200,{'content-type':MIME[path.extname(file)]??'application/octet-stream'}); res.end(data)})
})
await new Promise(r=>server.listen(0,'127.0.0.1',r))
const base = `http://127.0.0.1:${server.address().port}`
const cache = path.join(process.env.HOME ?? '', '.cache/ms-playwright')
const dirs = fs.readdirSync(cache).filter(d=>d.startsWith('chromium-')).sort().reverse()
const exe = path.join(cache, dirs[0], 'chrome-linux64/chrome')
const browser = await chromium.launch({ executablePath: exe, args: ['--no-sandbox','--use-gl=swiftshader'] })
const page = await browser.newPage()
page.on('pageerror', e=>console.log('PAGEERROR:', String(e).slice(0,400)))
page.on('console', m=>{ const t=m.text(); if(m.type()==='error'||/fuser|fv|error/i.test(t)) console.log('CONSOLE['+m.type()+']:', t.slice(0,200)) })
await page.goto(`${base}/?fuser=1&fuserprobe`, { waitUntil: 'domcontentloaded' })
for (let s = 0; s < 8; s++) {
  await new Promise(r=>setTimeout(r,10000))
  const st = await page.evaluate(()=>({fv:typeof window.__fv!=='undefined',dawn:document.querySelector('#dawn')?.className??'none',dawnText:document.querySelector('#dawn')?.textContent?.slice(0,120)??'',prog:(document.querySelector('.bar')?.style?.width)||''})).catch(e=>({err:String(e).slice(0,120)}))
  console.log(`t=${(s+1)*10}s`, JSON.stringify(st).slice(0,220))
  if (st.fv) break
}
await browser.close(); server.close()
