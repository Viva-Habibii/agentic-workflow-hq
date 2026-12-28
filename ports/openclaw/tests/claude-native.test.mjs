import test from 'node:test'
import assert from 'node:assert/strict'
import {createAdapter} from '../src/adapter.js'

const key='agentic-hq-workboard-brain-v1'
function fixture(){
  const values=new Map()
  let revision=1,card={id:'native-card',status:'review',title:'Fictional task',agentId:'alpha',updatedAt:revision},visible=true
  const host={apiVersion:1,signal:new AbortController().signal,connection:{connected:true,canRead:true,canWrite:true,canAdmin:true},redact:x=>x,agents:{rows:[{id:'alpha'},{id:'beta'}]},
    recoveryStorage:{assertCurrent(){},getItem:k=>values.get(k)||null,setItem:(k,v)=>values.set(k,v)},
    request:async method=>{assert.equal(method,'workboard.cards.list');return {revision,cards:visible?[card]:[]}}}
  const a=createAdapter(host),brain=(suffix='',body)=>a.ctx.rest('/agentic-brain'+suffix,body===undefined?{}:{method:'POST',body})
  const set=(status,patch={})=>{++revision;card={...card,status,updatedAt:revision,...patch}}
  const settings=(more={})=>brain('/settings',{enabled:true,agents:['alpha'],titles:true,...more})
  return {host,a,brain,set,settings,values,key,hide:()=>{visible=false;++revision}}
}

test('native Workboard records both observed Done episodes, once each',async()=>{
 const f=fixture();await f.a.refreshBoard();await f.settings()
 f.set('done')
 let first=await f.brain('/sync')
 assert.equal(first.records.length,0);assert.equal(first.pending.length,1)
 first=await confirm(f,first.pending[0]);assert.equal(first.records.length,1)
 assert.equal((await f.brain('/sync')).records.length,1)
 f.set('ready');await f.brain('/sync')
 assert.equal(JSON.parse(f.values.get(key)).records.length,1)
 f.set('done')
 let second=await f.brain('/sync')
 assert.equal(second.records.length,1);assert.equal(second.pending.length,1)
 second=await confirm(f,second.pending[0])
 assert.deepEqual(second.records.map(r=>r.event),['2','4'])
 assert.equal(new Set(second.records.map(r=>r.id)).size,2)
 assert.equal((await f.brain('/sync')).records.length,2)
})

const confirm=(f,p,confirmed=true)=>f.brain('/accept-native',{id:p.id,stamp:p.stamp,confirmed})
test('native Done only offers a confirmation; owner acceptance creates exactly one receipt',async()=>{
 const f=fixture();await f.a.refreshBoard();await f.settings()
 f.set('done')
 let v=await f.brain('/sync')
 assert.equal(v.records.length,0)
 assert.equal(v.pending.length,1)
 const p=v.pending[0]
 await assert.rejects(()=>confirm(f,p,false),/Owner confirmation/)
 v=await confirm(f,p)
 assert.equal(v.records.length,1)
 assert.equal(v.pending.length,0)
 assert.equal(v.records[0].ownerConfirmed,true)
 await assert.rejects(()=>confirm(f,p),/expired/)
 assert.equal((await f.brain('/sync')).records.length,1)
})
test('native backfill only requests confirmations, never infers owner acceptance',async()=>{
 const f=fixture();f.set('done');await f.a.refreshBoard()
 const v=await f.settings({backfill:true})
 assert.equal(v.records.length,0);assert.equal(v.pending.length,1)
 assert.equal((await confirm(f,v.pending[0])).records.length,1)
})
test('legacy inferred records are retained on disk but never displayed as accepted',async()=>{
 const f=fixture();f.set('done');await f.a.refreshBoard()
 f.values.set(key,JSON.stringify({settings:{enabled:true,agents:['alpha'],readers:[],titles:true},records:[{id:'note-legacy',task:'native-card',agent:'alpha',title:'Legacy inferred content'}],imports:[],baseline:['native-card']}))
 const v=await f.brain('/sync')
 assert.equal(v.records.length,0);assert.equal(v.pending.length,0)
 assert.equal(JSON.parse(f.values.get(key)).records.length,1)
})
test('reopen, reassignment, hidden card, or disable invalidates an unaccepted native confirmation',async()=>{
 for(const transition of [
   f=>f.set('ready'),
   f=>f.set('done',{agentId:'beta'}),
   f=>f.hide(),
   async f=>{await f.brain('/settings',{enabled:false});await f.settings()}
 ]){
  const f=fixture();await f.a.refreshBoard();await f.settings();f.set('done')
  const v=await f.brain('/sync'),p=v.pending[0]
  assert.ok(p)
  await transition(f)
  await assert.rejects(()=>confirm(f,p),/expired/)
  assert.equal(JSON.parse(f.values.get(key)).records.length,0)
 }
})
test('observed native closure event identifies a re-close between Syncs but not a same-lane move',async()=>{
 const f=fixture();await f.a.refreshBoard();await f.settings()
 const first={id:'event1',kind:'moved',fromStatus:'review',toStatus:'done'}
 f.set('done',{events:[first]})
 let v=await f.brain('/sync')
 assert.equal(v.pending.length,1);await confirm(f,v.pending[0])
 f.set('done',{events:[first,{id:'lane-sort',kind:'moved',fromStatus:'done',toStatus:'done'}]})
 v=await f.brain('/sync');assert.equal(v.records.length,1);assert.equal(v.pending.length,0)
 f.set('done',{events:[first,{id:'reopen',kind:'moved',fromStatus:'done',toStatus:'ready'},{id:'event2',kind:'moved',fromStatus:'ready',toStatus:'done'}]})
 v=await f.brain('/sync')
 assert.equal(v.pending.length,1)
 v=await confirm(f,v.pending[0]);assert.deepEqual(v.records.map(r=>r.event),['event1','event2'])
})
test('native confirmation must be explicit POST and re-read current authority and Workboard snapshot',async()=>{
 const f=fixture();await f.a.refreshBoard();await f.settings();f.set('done')
 const p=(await f.brain('/sync')).pending[0]
 await assert.rejects(()=>f.a.ctx.rest('/agentic-brain/accept-native',{body:{...p,confirmed:true}}),/Owner confirmation/)
 f.host.connection.canWrite=false
 await assert.rejects(()=>confirm(f,p),/authority/)
 assert.equal(JSON.parse(f.values.get(key)).records.length,0)
})

test('clearing recovery data and re-enabling does not revive an old owner confirmation',async()=>{
 const f=fixture();f.set('done');await f.a.refreshBoard()
 const old=(await f.settings({backfill:true})).pending[0]
 await f.brain('/erase',{confirmed:true})
 const fresh=(await f.settings({backfill:true})).pending[0]
 assert.equal(fresh.id,old.id)
 await assert.rejects(()=>confirm(f,old),/expired/)
 assert.equal((await confirm(f,fresh)).records.length,1)
})

test('native closure after aged-out event history is a new episode, not a relabel of a confirmed receipt',async()=>{
 const f=fixture();await f.a.refreshBoard();await f.settings()
 f.set('done',{updatedAt:100,events:[{id:'comment',kind:'comment_added',at:100}]})
 const first=(await f.brain('/sync')).pending[0];await confirm(f,first)
 f.set('done',{updatedAt:300,events:[{id:'reopen',kind:'moved',fromStatus:'done',toStatus:'ready',at:200},{id:'new-done',kind:'moved',fromStatus:'ready',toStatus:'done',at:300}]})
 let v=await f.brain('/sync');assert.equal(v.records.length,1);assert.equal(v.pending.length,1,'new dated closure must be offered')
 v=await confirm(f,v.pending[0]);assert.deepEqual(v.records.map(r=>r.event),['2','new-done'])
 v=await f.brain('/sync');assert.equal(v.pending.length,0);assert.equal(v.records.length,2)
})
test('a delayed native event at or before the first observation does not duplicate a receipt',async()=>{
 const f=fixture();await f.a.refreshBoard();await f.settings();f.set('done',{updatedAt:100,events:[]})
 await confirm(f,(await f.brain('/sync')).pending[0]);f.set('done',{updatedAt:120,events:[{id:'original',kind:'moved',fromStatus:'ready',toStatus:'done',at:90}]})
 const v=await f.brain('/sync');assert.equal(v.pending.length,0);assert.equal(v.records.length,1)
})
