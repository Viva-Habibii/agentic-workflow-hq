import {createServer} from 'node:http'
import {readFile} from 'node:fs/promises'
import {pathToFileURL} from 'node:url'
const root=new URL('../',import.meta.url)
const html='<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Agentic HQ local fixture</title></head><body style="margin:0"><div id="fixture"></div><script src="/bootstrap.js"></script><script src="/client.hq.js"></script><script src="/start.js"></script></body></html>'
const boot='window.__ModuleLoader__={load(entry){if(entry.id!=="dsh-agentic-workflow-hq"||entry.chunk!=="client.hq.js")throw Error("Unexpected bundle");window.__testHQ=entry.factory()}};'
const start='window.__testHQ.mountApp(document.getElementById("fixture"),{namespace:"isolated-preview"});'
export async function startPreview(port=43127){
  if(!Number.isSafeInteger(port)||port<0||port>65535)throw Error('Invalid port')
  const chunk=await readFile(new URL('lib/client.hq.js',root))
  const server=createServer((req,res)=>{
    const expected='127.0.0.1:'+server.address().port
    if(req.headers.host!==expected||req.headers.origin&&req.headers.origin!=='http://'+expected||req.headers['sec-fetch-site']==='cross-site'){
      res.writeHead(403);res.end();return
    }
    if(req.method!=='GET'){res.writeHead(405);res.end();return}
    const paths={
      '/':['text/html; charset=utf-8',html],
      '/bootstrap.js':['text/javascript; charset=utf-8',boot],
      '/client.hq.js':['text/javascript; charset=utf-8',chunk],
      '/start.js':['text/javascript; charset=utf-8',start],
    }
    if(req.url==='/favicon.ico'){res.writeHead(204);res.end();return}
    if(!Object.hasOwn(paths,req.url)){res.writeHead(404);res.end();return}
    const [type,body]=paths[req.url]
    res.writeHead(200,{'Content-Type':type,'Cache-Control':'no-store','X-Content-Type-Options':'nosniff',
      'Content-Security-Policy':"default-src 'none'; script-src 'self'; style-src 'unsafe-inline'; img-src data: blob:; font-src data:; frame-ancestors 'none'; connect-src 'none'; base-uri 'none'; form-action 'none'"})
    res.end(body)
  })
  server.requestTimeout=3000
  server.headersTimeout=2000
  await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(port,'127.0.0.1',resolve)})
  return {url:'http://127.0.0.1:'+server.address().port,close:()=>new Promise((resolve,reject)=>{server.close(error=>error?reject(error):resolve());server.closeAllConnections()})}
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  const service=await startPreview(process.argv[2]===undefined?undefined:Number(process.argv[2]))
  console.log('Private local preview (no Harness runtime): '+service.url)
}
