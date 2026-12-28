import {test} from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,rmSync,readFileSync,writeFileSync,existsSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {BoardStore,mask} from '../src/store.js'
import {projectOffice,readWorkboard,createAdapter,HQ_ID} from '../src/adapter.js'
import {newPinball,pinLaunch,stepPinball,newMatch,windUp,letGo,rally,brainExportFiles} from '../src/office.js'
import nativePlugin from '../index.js'
const auth=(extra={})=>({scopes:['operator.admin'],isSharedGateway:()=>false,assertCurrent:()=>{},allowsAgent:()=>true,...extra})
function storeFixture(fn){
  const d=mkdtempSync(join(tmpdir(),'ahq-openclaw-safe-'))
  try{return fn(new BoardStore(d,()=>['alpha','beta']),d)}finally{rmSync(d,{recursive:true,force:true})}
}
const add=(s,c,fields={})=>s.mutate(c,{op:'create',revision:s.board(c).revision,title:'Fixture card',notes:'synthetic',agentId:'alpha',...fields})
const move=(s,c,id,status,fields={})=>s.mutate(c,{op:'move',revision:s.board(c).revision,id,status,...fields})
test('durable board creates edits assigns moves closes reopens and preserves exact receipt after process reopen',()=>storeFixture((s,d)=>{
  const c=auth();let b=add(s,c),id=b.cards[0].id
  b=s.mutate(c,{op:'edit',revision:b.revision,id,title:'Revised',notes:'reference',agentId:'beta'})
  assert.equal(b.cards[0].agentId,'beta');assert.equal(b.cards[0].title,'Revised')
  for(const st of ['ready','running','review'])b=move(s,c,id,st)
  assert.equal(b.cards[0].proof.length,0)
  b=move(s,c,id,'done',{confirmed:true,evidence:'Owner verified fixture output'})
  assert.equal(b.cards[0].proof.length,1);assert.equal(b.cards[0].history.at(-1).to,'done')
  b=move(s,c,id,'todo')
  const restarted=new BoardStore(d,()=>['alpha','beta']).board(c)
  assert.deepEqual(restarted,b);assert.equal(restarted.cards[0].status,'todo');assert.equal(restarted.cards[0].proof.length,1)
}))
test('done needs explicit evidence; review is not done; invalid/status edits never mutate',()=>storeFixture(s=>{
  const c=auth(),b=add(s,c),id=b.cards[0].id
  assert.throws(()=>move(s,c,id,'done',{evidence:'no approval'}),/Accept completion/)
  assert.throws(()=>move(s,c,id,'done',{confirmed:true,evidence:''}),/Accept completion/)
  assert.throws(()=>move(s,c,id,'finished'),/different valid/)
  assert.deepEqual(s.board(c),b)
}))
test('stale writer and unauthorized assignment fail without overwriting',()=>storeFixture(s=>{
  const c=auth(),b=add(s,c)
  assert.throws(()=>s.mutate(c,{op:'create',revision:0,title:'stale'}),/Board changed/)
  assert.throws(()=>add(s,c,{agentId:'unconfigured'}),/Agent unavailable/)
  assert.throws(()=>add(s,auth({allowsAgent:id=>id==='beta'}),{agentId:'alpha'}),/Agent unavailable/)
  assert.deepEqual(s.board(c),b)
}))
test('shared or unscoped clients fail closed; limited admin sees only authorized card',()=>storeFixture(s=>{
  const c=auth();add(s,c);add(s,c,{title:'Other',agentId:'beta'})
  for(const bad of [auth({isSharedGateway:()=>true}),auth({scopes:['operator.read']}),auth({assertCurrent:undefined})])assert.throws(()=>s.board(bad),/authority/)
  const scoped=auth({allowsAgent:id=>id==='beta'})
  assert.equal(s.board(scoped).cards.length,1);assert.equal(s.board(scoped).cards[0].agentId,'beta')
  assert.throws(()=>s.brain(scoped),/authority/)
}))
test('Brain records only owner-accepted transitions after opt-in, records repeat closure as distinct receipts',()=>storeFixture(s=>{
  const c=auth();let b=add(s,c),id=b.cards[0].id
  b=move(s,c,id,'done',{confirmed:true,evidence:'prior'})
  s.changeBrain(c,'configure',{enabled:true,agents:['alpha'],readers:['alpha'],titles:true})
  assert.equal(s.brain(c).records.length,0)
  move(s,c,id,'review');assert.equal(s.brain(c).records.length,0)
  move(s,c,id,'done',{confirmed:true,evidence:'new accepted'})
  const first=s.brain(c).records[0]
  assert.equal(first.provenance,'Owner-confirmed accepted card, not proof of a native run')
  move(s,c,id,'todo');move(s,c,id,'done',{confirmed:true,evidence:'second accepted'})
  const records=s.brain(c).records;assert.equal(records.length,2);assert.notEqual(records[1].id,first.id)
  s.changeBrain(c,'configure',{enabled:false});assert.equal(s.brain(c).records.length,0)
}))
test('explicit backfill honors valid existing accepted cards only, deduplicates',()=>storeFixture(s=>{
  const c=auth(),b=add(s,c),id=b.cards[0].id;move(s,c,id,'done',{confirmed:true,evidence:'prior accepted'})
  const options={enabled:true,agents:['alpha'],readers:[],titles:true,backfill:true}
  s.changeBrain(c,'configure',options);s.changeBrain(c,'configure',options)
  assert.equal(s.brain(c).records.length,1)
}))
test('selected reference needs confirmation; masks bounded text; optional readers must be approved and current',()=>storeFixture(s=>{
  const c=auth();s.changeBrain(c,'configure',{enabled:true,agents:['alpha'],readers:['alpha'],titles:true})
  const input={title:'Note',text:'# Head\n\nkey=not-secret\nalice@example.invalid\n![[untrusted]]',readers:['alpha'],confirmed:true}
  assert.throws(()=>s.changeBrain(c,'import',{...input,confirmed:false}),/Confirmed/)
  assert.throws(()=>s.changeBrain(c,'import',{...input,readers:['beta']}),/reader permission/)
  s.changeBrain(c,'import',input);s.changeBrain(c,'import',input);assert.equal(s.brain(c).imports.length,1)
  const ctx={senderIsOwner:true,agentId:'alpha',sessionKey:'agent:alpha:fixture',memoryAudience:{kind:'owner-private',agentId:'alpha'},assertInvocationCurrent:()=>{},assertMemoryAudienceCurrent:()=>{}}
  const record=s.agentSearch(ctx,'head')[0];assert.match(record.text,/\[redacted email\]/)
  assert.throws(()=>s.agentSearch({...ctx,senderIsOwner:false},'head'),/owner/)
  assert.throws(()=>s.agentSearch({...ctx,agentId:'beta',memoryAudience:{kind:'owner-private',agentId:'beta'}},'head'),/not granted/)
  assert.throws(()=>s.agentSearch({...ctx,memoryAudience:{kind:'conversation',agentId:'alpha'}},'head'),/owner-private/)
  assert.throws(()=>s.agentSearch({...ctx,assertMemoryAudienceCurrent:()=>{throw Error('audience revoked')}},'head'),/audience revoked/)
  s.changeBrain(c,'configure',{enabled:true,agents:['alpha'],readers:[],titles:true})
  assert.throws(()=>s.agentSearch(ctx,'head'),/not granted/)
}))
test('clear Brain requires confirmation and preserves card/audit history',()=>storeFixture(s=>{
  const c=auth();add(s,c);s.changeBrain(c,'configure',{enabled:true,agents:['alpha'],readers:[]})
  assert.throws(()=>s.changeBrain(c,'erase',{}),/Confirm/)
  s.changeBrain(c,'erase',{confirmed:true});assert.equal(s.board(c).cards.length,1);assert.equal(s.brain(c).enabled,false)
}))
test('native registration actual sessionAction semantics, scopes, guarded mutation, JSON-only response',()=>storeFixture((s,d)=>{
  const actions=new Map(),tools=[]
  nativePlugin.register({registrationMode:'full',config:{agents:{list:[{id:'alpha'},{id:'beta'}]}},runtime:{state:{resolveStateDir:()=>d}},session:{controls:{registerSessionAction:x=>actions.set(x.id,x)}},registerTool:(...x)=>tools.push(x)})
  assert.equal(actions.size,6);assert.ok([...actions.values()].every(a=>a.requiredScopes.includes('operator.admin')))
  const c=auth(),read=actions.get('board.read')
  assert.equal(read.handler({client:auth({isSharedGateway:()=>true})}).ok,false)
  const done=actions.get('board.mutate').handler({client:c,payload:{op:'create',revision:0,title:'Native entry fixture',agentId:'alpha'}})
  assert.equal(done.ok,true);assert.equal(done.result.cards.length,1);assert.equal(JSON.stringify(done.result),JSON.stringify(JSON.parse(JSON.stringify(done.result))))
  assert.equal(tools[0][1].optional,true)
}))
test('true host session evidence only: unknown and incomplete are never working or idle',()=>{
  const a=[{id:'alpha'},{id:'beta'},{id:'system',kind:'system'}]
  const rows=[{agentId:'alpha',key:'a',hasActiveRun:true},{agentId:'beta',key:'b',status:'running'}]
  assert.deepEqual(projectOffice(a,{result:{sessions:rows,hasMore:false}},null,null).state.map(x=>x.status),['working','unknown'])
  assert.equal(projectOffice(a,{result:{sessions:[{agentId:'beta',key:'b',hasActiveRun:false}],hasMore:false}},null,'beta').state[0].status,'idle')
  assert.equal(projectOffice(a,{result:{sessions:[{agentId:'beta',key:'b',hasActiveRun:false}],hasMore:true}},null,'beta').state[0].status,'unknown')
  assert.equal(projectOffice(a,{result:{sessions:[]}}, {cards:[{agentId:'alpha',status:'running'}]},'alpha').state[0].status,'unknown')
})
test('scope and incognito/archived/dock sessions are never projected, token numbers not invented as known',()=>{
  const rows=[{agentId:'alpha',key:'a',hasActiveRun:true,incognito:true},{agentId:'alpha',key:'z',hasActiveRun:false,inputTokens:12},{agentId:'beta',key:'b',hasActiveRun:true}]
  const p=projectOffice([{id:'alpha'},{id:'beta'}],{result:{sessions:rows}},null,'alpha')
  assert.equal(p.rows.length,1);assert.equal(p.state.length,1);assert.equal(p.state[0].tokenKnown,false)
})
test('native Workboard paginates with exact cursor, revision, and refuses unstable snapshots',async()=>{
  const calls=[],host={request:async(_,p)=>{calls.push(p);return p.sinceRevision!==undefined?{revision:4,unchanged:true}:calls.length===1?{revision:4,cards:[{id:'a',status:'review'}],nextCursor:{id:'a'}}:{revision:4,cards:[{id:'b',status:'done'}]}}}
  const b=await readWorkboard(host);assert.deepEqual(b.cards.map(c=>c.status),['review','done']);assert.deepEqual(calls[1].after,{id:'a'});assert.equal(calls[0].boardId,'default');assert.equal(calls[2].sinceRevision,4)
  let i=0;await assert.rejects(()=>readWorkboard({request:async()=>({revision:++i,cards:[{id:'id'+i,status:'done'}],nextCursor:{id:i}})}),/revision changed/)
})
test('native Workboard failure only falls back on explicit method absence, not access denied',async()=>{
 const fixture=error=>{
  const calls=[],host={apiVersion:1,pluginId:HQ_ID,signal:new AbortController().signal,connection:{connected:true,canRead:true,canWrite:true,canAdmin:true},agents:{rows:[{id:'alpha'}]},sessions:{observe(q,cb){cb({result:{sessions:[]}});return{dispose(){}}}},request:async(m,p)=>{calls.push(m);if(m==='workboard.cards.list')throw Error(error);return{ok:true,result:{source:'local',revision:0,cards:[],agents:['alpha']}}}}
  return {host,calls}
 }
 for(const error of ['Unknown method workboard.cards.list','403: access denied']){
  const {host,calls}=fixture(error),a=createAdapter(host);await a.refreshBoard()
  assert.equal(calls.includes('plugins.sessionAction'),error.startsWith('Unknown'));a.stop()
 }
})
test('scope loss disposes adapter data and drops pending native reply',async()=>{
 let finish,notified=0
 const host={signal:new AbortController().signal,connection:{connected:true,canRead:true,canWrite:true,canAdmin:true},agents:{rows:[{id:'alpha'}],scopeId:null},request:()=>new Promise(r=>finish=r)}
 const a=createAdapter(host,{onPrivacyLoss:()=>notified++}),p=a.refreshBoard()
 host.connection.canRead=false;finish({revision:1,cards:[{id:'private',status:'done'}]})
 await assert.rejects(p,/authority/);await assert.rejects(()=>a.ctx.rest('/state'),/authority/);a.stop()
})
test('canonical pinball clears passive launches and drains, exact games remain',()=>{
 for(const charge of [0,.17,.5,.83,1]){
  const m=newPinball();m.charge=charge;pinLaunch(m)
  for(let i=0;i<240*60&&m.balls===3;i++)stepPinball(m,1/240)
  assert.equal(m.balls,2);assert.ok(Number.isFinite(m.x+m.y+m.vx+m.vy))
 }
 const match=newMatch(1);windUp(match);letGo(match);for(let i=0;i<100;i++)rally(match,1/60,()=>.5);assert.ok(Number.isFinite(match.time))
})
test('reference export preserves literal multi-line links and HTML without active embeds',()=>{
 const data={records:[],imports:[{id:'import-abcdef0123456789abcdef0123456789',title:'Fixture',text:'# Head\n\n![[private]]\n<img src="https://example.invalid/pixel">'}],links:[]}
 const f=brainExportFiles(data).find(x=>x.name.startsWith('ahq-reference-'));assert.ok(f);assert.match(f.text,/\n    # Head\n    \n    !\[\[private\]\]/);assert.doesNotMatch(f.text,/^<img/m)
})
test('built manifest/entry loads native page/navigation registration, no Hermes or third-party dependencies',async()=>{
 const manifest=JSON.parse(readFileSync(new URL('../openclaw.plugin.json',import.meta.url),'utf8'))
 const mod=await import(new URL('../'+manifest.controlUi.entry,import.meta.url))
 const regs=[],off=[];const host={apiVersion:1,pluginId:HQ_ID,ui:{registerPage:p=>(regs.push(p),()=>off.push('page')),registerNavigation:n=>(regs.push(n),()=>off.push('nav'))}}
 const dispose=mod.default.activate(host);assert.equal(regs[0].id,'office');assert.equal(typeof regs[0].mount,'function');assert.equal(regs[1].page.id,'office');dispose();assert.deepEqual(off,['nav','page'])
})

test('native Brain baseline excludes prior Done and Review, offers only newly observed Done and hides lost cards',async()=>{
 const values=new Map();let revision=1,cards=[{id:'prior',status:'done',agentId:'alpha',title:'Prior'},{id:'review',status:'review',agentId:'alpha',title:'Review'}]
 const host={signal:new AbortController().signal,connection:{connected:true,canRead:true,canWrite:true,canAdmin:true},agents:{rows:[{id:'alpha'}],scopeId:null},
   recoveryStorage:{assertCurrent(){},getItem:k=>values.get(k)||null,setItem:(k,v)=>values.set(k,v)},request:async(m)=>{assert.equal(m,'workboard.cards.list');return{revision,cards}}}
 const a=createAdapter(host);await a.refreshBoard()
 let b=await a.ctx.rest('/agentic-brain/settings',{body:{enabled:true,agents:['alpha'],readers:['alpha'],titles:true}})
 assert.equal(b.records.length,0);assert.deepEqual(b.settings.readers,[])
 b=await a.ctx.rest('/agentic-brain/sync');assert.equal(b.records.length,0)
 ++revision;cards=[cards[0],{...cards[1],status:'done'}]
 b=await a.ctx.rest('/agentic-brain/sync');assert.equal(b.records.length,0);assert.equal(b.pending.length,1)
 b=await a.ctx.rest('/agentic-brain/accept-native',{method:'POST',body:{...b.pending[0],confirmed:true}});assert.equal(b.records.length,1);assert.equal(b.records[0].task,'review');assert.match(b.records[0].provenance,/not proof of run/)
 b=await a.ctx.rest('/agentic-brain/sync');assert.equal(b.records.length,1)
 ++revision;cards=[cards[0]]
 b=await a.ctx.rest('/agentic-brain/sync');assert.equal(b.records.length,0)
 a.stop()
})
test('board source changes never migrate or overwrite independently owned local records',async()=>{
 let native=false;const host={signal:new AbortController().signal,connection:{connected:true,canRead:true,canWrite:true,canAdmin:true},agents:{rows:[{id:'alpha'}]},
 request:async(m,p)=>{if(m==='workboard.cards.list'){if(!native)throw Error('Unknown method');return{revision:1,cards:[{id:'native',agentId:'alpha',status:'done'}]}}return{ok:true,result:{source:'local',revision:1,cards:[{id:'local',agentId:'alpha',status:'todo'}]}}}}
 const a=createAdapter(host);assert.equal((await a.refreshBoard()).cards[0].id,'local')
 native=true;assert.equal((await a.refreshBoard()).cards[0].id,'native')
 await assert.rejects(()=>a.boardMutate({op:'create'}),/Only the local/)
 native=false;assert.equal((await a.refreshBoard()).cards[0].id,'local');a.stop()
})
