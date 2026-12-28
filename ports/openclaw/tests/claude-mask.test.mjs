import test from 'node:test'
import assert from 'node:assert/strict'
import {mask} from '../src/store.js'
import {maskText} from '../src/adapter.js'

const masks=[['local Gateway',mask],['native browser',v=>maskText({redact:x=>x},v)]]
const payload='HQsyntheticKEYBODY0123'
for(const [scope,redact] of masks){
  for(const variant of ['PRIVATE KEY','RSA PRIVATE KEY','EC PRIVATE KEY','OPENSSH PRIVATE KEY']){
    for(const complete of [true,false])test(scope+' masks '+variant+' ('+(complete?'complete':'cut off')+')',()=>{
      const value='ordinary header\r\n-----BEGIN '+variant+'-----\r\n'+payload+(complete?'\r\n-----END '+variant+'-----\r\nordinary footer':'')
      const cleaned=redact(value)
      assert.match(cleaned,/^ordinary header\r\n\[redacted key\]/)
      assert.equal(cleaned.includes(payload),false)
      if(complete)assert.match(cleaned,/ordinary footer$/)
    })
  }
}

const secretCases={
  bearer:['Bearer FAKEbearer123456789','FAKEbearer'],
  json:['{"password": "FAKEjsonpw99"}','FAKEjsonpw'],
  escapedJson:[String.raw`{"password": "FAKE\"escapedSecret","note":"retain"}`,'escapedSecret'],
  pat:['github_pat_FAKEFAKEFAKEFAKEFAKE1234','FAKEFAKEFAKE'],
  akia:['AKIAFAKEFAKEFAKE1234','AKIAFAKE']
}
for(const [scope,redact] of masks)for(const [name,[value,probe]] of Object.entries(secretCases))test(scope+' masks '+name,()=>{
  const cleaned=redact(value)
  assert.ok(!cleaned.includes(probe))
  if(name==='escapedJson')assert.match(cleaned,/"note":"retain"/)
})

test('old local Brain copies and accepted card titles are redacted when served',async()=>{
 const {mkdtempSync,rmSync}=await import('node:fs'),{tmpdir}=await import('node:os'),{join}=await import('node:path')
 const {BoardStore}=await import('../src/store.js'),d=mkdtempSync(join(tmpdir(),'ahq-openclaw-legacy-mask-'))
 try{
   const s=new BoardStore(d,()=>['alpha']),key='-----BEGIN PRIVATE KEY-----\n'+payload
   const card={id:'fictional-card',status:'done',agentId:'alpha'}
   s.writeRaw({schema:1,revision:0,cards:[card],brain:{settings:{enabled:true,agents:['alpha'],readers:['alpha'],titles:true},
     records:[{id:'note-test',task:card.id,agent:'alpha',title:key}],imports:[{id:'import-test',title:'Fictional reference',text:key,readers:['alpha']}]}},()=>{})
   const owner={scopes:['operator.admin'],isSharedGateway:()=>false,allowsAgent:()=>true,assertCurrent(){}}
   const agent={senderIsOwner:true,agentId:'alpha',sessionKey:'fictional',assertInvocationCurrent(){},assertMemoryAudienceCurrent(){},memoryAudience:{kind:'owner-private',agentId:'alpha'}}
   assert.equal(JSON.stringify(s.brain(owner)).includes(payload),false)
   assert.equal(JSON.stringify(s.agentSearch(agent,'fictional')).includes(payload),false)
   assert.ok(JSON.stringify(s.readRaw()).includes(payload),'existing bytes should not be rewritten by a read')
 }finally{rmSync(d,{force:true,recursive:true})}
})
test('old native selected-note copies are redacted on the owner view',async()=>{
 const values=new Map()
 const {createAdapter}=await import('../src/adapter.js')
 const host={signal:new AbortController().signal,connection:{connected:true,canRead:true,canWrite:true,canAdmin:true},agents:{rows:[{id:'alpha'}]},redact:v=>v,
  recoveryStorage:{assertCurrent(){},getItem:k=>values.get(k)||null,setItem:(k,v)=>values.set(k,v)},request:async()=>({revision:1,cards:[]})}
 const a=createAdapter(host)
 const key='agentic-hq-workboard-brain-v1'
 values.set(key,JSON.stringify({settings:{enabled:true,agents:['alpha']},records:[],baseline:[],imports:[{id:'import-test',title:'Fictional reference',text:'-----BEGIN PRIVATE KEY-----\n'+payload}]}))
 await a.refreshBoard();const v=await a.ctx.rest('/agentic-brain')
 assert.equal(v.imports[0].text,'[redacted key]')
 assert.ok(values.get(key).includes(payload))
})
