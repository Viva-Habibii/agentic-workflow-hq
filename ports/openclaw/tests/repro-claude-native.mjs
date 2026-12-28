// OpenClaw slice of Claude repro2.mjs; absence of a pending endpoint reproduces 1.0.0.
import {resolve} from 'node:path'
import {pathToFileURL} from 'node:url'
const root=resolve(process.argv[2]||resolve(import.meta.dirname,'..'))
const imp=file=>import(pathToFileURL(resolve(root,file)).href)
const {mask}=await imp('src/store.js'),{createAdapter,maskText}=await imp('src/adapter.js')
let failures=0
for(const label of ['','RSA ','EC ','OPENSSH '])for(const complete of [true,false]){
 const k='-----BEGIN '+label+'PRIVATE KEY-----\nFAKEBODY123'+(complete?'\n-----END '+label+'PRIVATE KEY-----':'')
 const result=mask(k).includes('FAKEBODY')||maskText({redact:s=>s},k).includes('FAKEBODY')
 console.log('header "'+label+'PRIVATE KEY" '+(complete?'complete':'cut off')+' leaks -> openclaw',result)
 if(result)failures++
}
let status='review',rev=1
const values=new Map(),host={apiVersion:1,signal:new AbortController().signal,connection:{connected:true,canRead:true,canWrite:true,canAdmin:true},redact:s=>s,agents:{rows:[{id:'alpha',name:'Alpha'}]},
 recoveryStorage:{assertCurrent(){},getItem:k=>values.get(k)??null,setItem:(k,v)=>values.set(k,v),removeItem:k=>values.delete(k)},
 request:async m=>{if(m==='workboard.cards.list')return{revision:rev,cards:[{id:'native-card',status,title:'T',agentId:'alpha',updatedAt:rev}]};throw Error('Unknown method')}}
const a=createAdapter(host),rest=(p,body)=>a.ctx.rest(p,body?{method:'POST',body}:{})
await a.refreshBoard();await rest('/agentic-brain/settings',{enabled:true,agents:['alpha'],titles:false})
async function show(label,expectedBefore,expectedAfter,approve){
 let b=await rest('/agentic-brain/sync',{})
 console.log(label,'before confirm:',b.records.length,'pending:',b.pending?.length??0)
 if(b.records.length!==expectedBefore)failures++
 if(approve&&b.pending?.length){
  const p=b.pending[0];b=await rest('/agentic-brain/accept-native',{id:p.id,stamp:p.stamp,confirmed:true})
 }
 console.log(label,'after confirm:',JSON.stringify(b.records.map(r=>({id:r.id,event:r.event}))))
 if(b.records.length!==expectedAfter)failures++
}
status='done';rev=2;await show('first close',0,1,true)
status='ready';rev=3;await show('reopened',1,1,false)
status='done';rev=4;await show('second close',1,2,true)
await show('repeated Sync',2,2,false)
a.stop()
if(failures)process.exitCode=1
