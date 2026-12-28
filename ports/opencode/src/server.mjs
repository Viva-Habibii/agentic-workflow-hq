import {createServer} from 'node:http'
import {randomBytes, timingSafeEqual, createHash} from 'node:crypto'
import {readFile} from 'node:fs/promises'
import {Store,LANES,unresolved,vaultGrant,exportNote,source} from './store.mjs'
import {renderer} from './renderer.mjs'
const files={
 '/':['text/html; charset=utf-8','index.html'],
 '/app.js':['text/javascript; charset=utf-8','app.js'],
 '/style.css':['text/css; charset=utf-8','style.css']
}
const zero=()=>({input:0,output:0,cached:0,reasoning:0,calls:0,cost:0,partial:true})
const stamp=()=>Math.floor(Date.now()/1000)
function view(s,observations=[]){
 const groups=new Map()
 for(const card of s.cards){
  if(!card.assignee||card.status==='archived')continue
  if(!groups.has(card.assignee))groups.set(card.assignee,[])
  groups.get(card.assignee).push(card)
 }
 const agents=[...groups].slice(0,16).map(([name,cards])=>{
  const profile='assignment-'+createHash('sha256').update(name).digest('hex').slice(0,16)
  const marked=cards.some(c=>c.status==='blocked')?'blocked':cards.some(c=>c.status==='running')?'working':'idle'
  return {profile,name,status:marked,activity:'Owner-marked local Kanban status — not native session activity',tokens:zero(),steps:null,attention:{waiting:marked==='blocked',stuck:false},source:'owner board'}
 })
 for(const a of observations.slice(0,Math.max(0,16-agents.length)))if(a&&/^session-[a-f0-9]{16}$/.test(a.profile))agents.push(a)
 return {privacy:1,version:'1.0.0',now:stamp(),agents,manage:[],full:[],today:zero(),workflow:false,recap:false}
}
function dataView(s,observations) {
 return {source,lanes:LANES,board:s.cards,settings:s.settings,notes:s.settings.recording?s.notes:[],observed:observations.map(a=>({name:a.name,status:a.status,source:a.source}))}
}
const json=(res,status,data)=>{res.writeHead(status,{'Content-Type':'application/json; charset=utf-8'});res.end(JSON.stringify(data))}
async function body(req){
 if(!req.headers['content-type']?.startsWith('application/json'))throw Error('JSON body required')
 const chunks=[]
 let total=0;for await(const chunk of req){total+=chunk.length;if(total>128*1024)throw Error('Request exceeds 128 KiB');chunks.push(chunk)}
 const data=JSON.parse(Buffer.concat(chunks).toString('utf8'))
 if(!data||Array.isArray(data)||typeof data!=='object')throw Error('JSON object required')
 return data
}
const auth=(header,token)=>{
 if(typeof header!=='string')return false
 const a=Buffer.from(header), b=Buffer.from('Bearer '+token)
 return a.length===b.length&&timingSafeEqual(a,b)
}
export async function startOffice({directory,vault,observe=()=>[],port=0}={}){
 const store=new Store(directory)
 const grant=vault?await vaultGrant(vault):null
 const office=await renderer()
 const token=randomBytes(32).toString('hex')
 let base
 const local=()=>new URL(base).host
 const server=createServer({requestTimeout:15000,headersTimeout:15000},async(req,res)=>{
  res.setHeader('Cache-Control','no-store')
  res.setHeader('X-Content-Type-Options','nosniff')
  res.setHeader('Referrer-Policy','no-referrer')
  res.setHeader('Cross-Origin-Resource-Policy','same-origin')
  res.setHeader('Content-Security-Policy',"default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'")
  if(req.socket.remoteAddress!=='127.0.0.1'||req.headers.host!==local()||(req.headers.origin&&req.headers.origin!==base)||(req.headers['sec-fetch-site']==='cross-site'))return json(res,403,{error:'Local HQ origin required'})
  if(!req.url?.startsWith('/')||req.url.startsWith('//'))return json(res,400,{error:'Local path required'})
  const pathname=new URL(req.url,base).pathname
  try{
   if(req.method==='GET'&&(Object.hasOwn(files,pathname)||pathname==='/office.js')){
    const f=files[pathname]
    res.writeHead(200,{'Content-Type':f?f[0]:'text/javascript; charset=utf-8'})
    return res.end(f?await readFile(new URL('../public/'+f[1],import.meta.url)):office)
   }
   if(!pathname.startsWith('/api/'))return json(res,404,{error:'No such route'})
   if(!auth(req.headers.authorization,token))return json(res,401,{error:'Owner link required'})
   const route=pathname.slice(4)
   if(req.method==='GET'){
    const observations=await observe(), s=await store.snapshot()
    if(route==='/owner')return json(res,200,{...dataView(s,observations),vault:!!grant,warnings:store.diagnostics})
    const v=view(s,observations)
    if(route==='/state')return json(res,200,v)
    if(route.startsWith('/desk/')){
     const profile=decodeURIComponent(route.slice(6));const a=v.agents.find(x=>x.profile===profile)
     if(!a)return json(res,404,{error:'Unknown agent'})
     return json(res,200,{privacy:1,full:false,agent:a,session:null,sessions:[],now:stamp(),feed:[],todos:[],problems:[],chain:{cards:[],branches:false,more:false},note:a.activity,attention:{rows:[]}})
    }
    return json(res,404,{error:'No such route'})
   }
   if(req.method!=='POST')return json(res,405,{error:'Method not allowed'})
   const a=await body(req)
   if(route==='/card')return json(res,200,await store.act(a))
   if(route==='/settings')return json(res,200,await store.settings(a))
   if(route==='/import')return json(res,200,await store.importNote(a))
   if(route==='/export'&&grant)return json(res,200,await exportNote(store,grant,a.id,a.confirmed,a.settingsRev))
   if(route==='/restore'&&a.confirmed===true)return json(res,200,{copied:await store.restoreProjections(a.settingsRev)})
   return json(res,404,{error:'No such route'})
  }catch(e){return json(res,e.code==='EEXIST'?409:400,{error:['EACCES','EPERM','ENOENT'].includes(e.code)?'Local file or permission unavailable':e.message})}
 })
 await new Promise((yes,no)=>{server.once('error',no);server.listen({host:'127.0.0.1',port},()=>{server.off('error',no);yes()})})
 base='http://127.0.0.1:'+server.address().port
 return {base,token,url:base+'/#'+token,store,close:()=>new Promise((yes,no)=>{server.close(e=>e?no(e):yes());server.closeAllConnections()})}
}
