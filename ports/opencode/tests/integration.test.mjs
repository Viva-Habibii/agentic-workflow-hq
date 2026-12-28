import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtemp,rm,readFile,mkdir} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import vm from 'node:vm'
import {get} from 'node:http'
import {startOffice} from '../src/server.mjs'
import {renderer,rendererPin} from '../src/renderer.mjs'
import {Store} from '../src/store.mjs'
import {setupNative} from '../src/native.mjs'
const tmp=async t=>{const d=await mkdtemp(join(tmpdir(),'opencode-hq-ui-test-'));t.after(()=>rm(d,{recursive:true,force:true}));return d}
test('pinned renderer serves real office and both games; browser routes contain no upstream URL resources',async t=>{
 const dir=await tmp(t);const h=await startOffice({directory:dir});t.after(h.close)
 assert.equal((await fetch(h.base+'/')).status,200)
 const served=await fetch(h.base+'/office.js');assert.equal(served.status,200)
 assert.equal(served.headers.get('referrer-policy'),'no-referrer')
 const js=await served.text()
 assert.match(js,/export function mountOffice/)
 assert.match(js,/export function stepPinball/)
 assert.match(js,/export function rally/)
 assert.doesNotMatch(js,/from '@hermes/)
 assert.equal(js,await renderer());assert.equal(rendererPin.length,64)
})
test('loopback owner auth, same-origin policy, real board and linked Markdown via HTTP',async t=>{
 const dir=await tmp(t);const h=await startOffice({directory:dir});t.after(h.close)
 assert.equal((await fetch(h.base+'/api/owner')).status,401)
 const headers={Authorization:'Bearer '+h.token,'Content-Type':'application/json'}
 assert.equal((await fetch(h.base+'/api/owner',{headers:{...headers,Origin:'https://example.test'}})).status,403)
 assert.equal(await new Promise((yes,no)=>get(h.base+'/api/owner',{headers:{...headers,Host:'example.test'}},r=>{r.resume();yes(r.statusCode)}).once('error',no)),403)
 const req=async(path,b)=>{const r=await fetch(h.base+'/api'+path,{headers,...(b?{method:'POST',body:JSON.stringify(b)}:{})}),data=await r.json();assert.equal(r.status,200,JSON.stringify(data));return data}
 await req('/settings',{recording:true,readers:[],rev:0})
 let card=await req('/card',{op:'create',title:'Synthetic release',assignee:'Owner Assigns'})
 for(const status of ['ready','running','review'])card=await req('/card',{op:'move',id:card.id,rev:card.rev,status})
 const own=await req('/owner');assert.equal(own.notes.length,0)
 assert.match((await req('/state')).agents[0].activity,/not native session activity/)
 await req('/card',{op:'close',settingsRev:1,id:card.id,rev:card.rev,confirmed:true,summary:'Tested',evidence:'Fixture suite'})
 const built=await req('/owner');assert.equal(built.notes.length,1);assert.equal(built.notes[0].task,card.id)
 assert.match(await readFile(join(dir,'notes',built.notes[0].file),'utf8'),/Fixture suite/)
 await req('/settings',{recording:false,readers:[],rev:1});assert.equal((await req('/owner')).notes.length,0)
})
test('actual native setup respects opt-in and fresh per-session permission',async t=>{
 const dir=await tmp(t), store=new Store(join(dir,'hq'))
 await store.settings({recording:true,rev:0,readers:['ses_scope','ses_foreign']})
 await store.importNote({settingsRev:1,name:'share.md',text:'documented synthetic fact',share:true,confirmed:true})
 await store.importNote({settingsRev:1,name:'private.md',text:'private synthetic fact',confirmed:true})
 let registered=0,disposes=0,tool,status
 const ctx={location:{directory:dir},options:{},session:{get:async({sessionID})=>({id:sessionID,directory:sessionID==='ses_foreign'?join(dir,'foreign'):dir})},
 rpc:{register:async(_,handlers)=>{registered++;status=handlers.status;return {dispose:()=>{disposes++}}}},
 tool:{transform:async fn=>{registered++;fn({add:t=>tool=t});return {dispose:()=>{disposes++}}}}}
 const overrides={makeStore:()=>store,tty:false,office:()=>{throw Error('Must not start a private server implicitly')}}
 await setupNative(ctx,{},overrides);assert.equal(registered,0)
 ctx.options={localOwner:true,enableBrainTool:true,shareCounts:true,startLocalCompanion:true}
 const dispose=await setupNative(ctx,{},overrides)
 assert.equal(registered,2);assert.equal((await status()).recording,true)
 assert.match((await tool.execute({query:'synthetic'},{sessionID:'ses_scope'})).content,/documented/);assert.doesNotMatch((await tool.execute({query:'synthetic'},{sessionID:'ses_scope'})).content,/private/)
 assert.match((await tool.execute({query:'synthetic'},{sessionID:'ses_foreign'})).content,/No scoped/)
 await store.settings({recording:false,rev:1,readers:[]})
 assert.equal((await tool.execute({query:'synthetic'},{sessionID:'ses_scope'})).content,'[]')
 await dispose();assert.equal(disposes,2)
})
test('native GUI bridge validates approved loopback links and creates a real host embed request',async()=>{
 const source=await readFile(new URL('../gui/init.js',import.meta.url),'utf8')
 const rendered=[], calls=[], registered={}
 let typed='',version=0
 const edit={Text:()=>typed,SetText:v=>typed=v}
 const services={Layout:{OpenPanel:id=>calls.push(['panel',id])},Embeds:{Available:()=>true,CreateAsync:async o=>(calls.push(['embed',o.url]),'embed-1'),Close:id=>calls.push(['close',id])},System:{OpenExternal:u=>calls.push(['browser',u])}}
 const context={GetService:k=>services[k],CreateSignal:()=>({Fire:()=>version++,Version:()=>version}),CreateEditor:()=>edit,AddPanel:o=>registered.panel=o,AddCommand:o=>registered.command=o,AddTitlebarItem:o=>registered.shortcut=o}
 const ui=new Proxy({},{get:(_,name)=>(...args)=>({name,args})})
 const module={}
 vm.runInNewContext(source,{module,require:n=>n==='@opencode/plugin'?{defineWindow:cb=>cb(context)}:ui})
 const draw=()=>registered.panel.render({Memo:(key,version,fn)=>{assert.equal(key,"agentic-hq-office");assert.equal(typeof version,"number");return fn()}})
 const button=(x,label)=>x.args[1].find(v=>v.name==='button'&&v.args[0].text===label)
 registered.command.run();assert.deepEqual(calls[0],['panel','office'])
 typed='https://example.test/#'+('f'.repeat(64))
 await button(draw(),'Open local HQ').args[0].onPress();assert.equal(calls.length,1)
 typed='http://127.0.0.1:4343/#'+('f'.repeat(64));const own=typed
 await button(draw(),'Open local HQ').args[0].onPress();assert.equal(typed,'')
 assert.deepEqual(calls[1],['embed',own]);assert.equal(draw().args[1].find(x=>x.name==='embed').args[0].embed,'embed-1')
 button(draw(),'Disconnect').args[0].onPress();assert.deepEqual(calls[2],['close','embed-1'])
})
