import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import vm from 'node:vm'
import {LANES,fresh,applyCommand,markdown,mask,allowedOrigin} from '../src/board.js'
import {startPreview} from '../src/preview.mjs'
const at='2026-12-28T00:00:00.000Z'
const tx=(s,op,extra={})=>applyCommand(s,{expected:s.revision,op,...extra},at)
const mk=(s=fresh(),title='Verify isolated output')=>tx(s,'create',{title,assignee:'Reviewer'})
const card=(s,op,extra={},id='HQ-0001')=>tx(s,op,{id,cardRev:s.cards.find(x=>x.id===id).rev,...extra})
const review=s=>card(card(card(s,'move',{lane:'ready'}),'move',{lane:'running'}),'move',{lane:'review'})
test('eight distinct lanes and initial state is private, recording off',()=>{
  assert.deepEqual(LANES.map(x=>x[0]),['triage','backlog','ready','running','blocked','review','done','archived'])
  assert.equal(fresh().recording,false);assert.deepEqual(fresh().agents,[])
})
test('stable IDs, local assignment, revision and audit history; old state is immutable',()=>{
  const before=fresh(), s=mk(mk(before),'Second task')
  assert.equal(before.cards.length,0);assert.deepEqual(s.cards.map(c=>c.id),['HQ-0001','HQ-0002'])
  const next=card(s,'edit',{title:'Updated',assignee:'Builder',priority:'High',depends:['HQ-0002']})
  assert.equal(next.cards[0].assignee,'Builder')
  assert.equal(next.cards[0].rev,2)
  assert.equal(s.cards[0].title,'Verify isolated output')
  assert.equal(next.cards[0].history.at(-1).action,'edited')
})
test('stale board/window and card mutations fail closed',()=>{
  const s=mk()
  assert.throws(()=>applyCommand(s,{op:'recording',value:true,expected:0}),/another view/)
  assert.throws(()=>tx(s,'close',{id:'HQ-0001',cardRev:0,confirm:true,evidence:'ok'}),/card changed/)
})
test('unfinished prerequisites and cyclic dependencies cannot bypass Kanban',()=>{
  const s=card(mk(mk()),'edit',{title:'Current',assignee:'Builder',depends:['HQ-0002']})
  assert.throws(()=>card(s,'move',{lane:'ready'}),/dependencies/)
  assert.throws(()=>card(s,'edit',{title:'Other',assignee:'Builder',depends:['HQ-0001']},'HQ-0002'),/acyclic/)
})
test('running and review require an owner label; Done is not a generic move',()=>{
  const s=tx(fresh(),'create',{title:'No assignee'})
  assert.throws(()=>card(s,'move',{lane:'running'}),/Assign/)
  assert.throws(()=>card(s,'move',{lane:'done'}),/Close/)
})
test('only explicit reviewed evidence closes a task; no pre-opt-in history',()=>{
  const s=review(mk())
  assert.throws(()=>card(s,'close',{confirm:false,evidence:'Reviewed'}),/explicitly confirm/)
  assert.throws(()=>card(s,'close',{confirm:true,evidence:''}),/required/)
  const noNote=card(s,'close',{confirm:true,evidence:'Reviewed'})
  assert.equal(noNote.cards[0].lane,'done');assert.equal(noNote.notes.length,0)
  assert.equal(tx(noNote,'recording',{value:true}).notes.length,0)
})
test('confirmed completion creates immutable linked Markdown; reopen is not completion',()=>{
  let s=tx(review(mk()),'recording',{value:true})
  s=card(s,'close',{confirm:true,evidence:'Receipt A\n\nReviewed docs\nBearer really-secret'})
  const n=s.notes[0], body=markdown(n)
  assert.match(body,/source: owner-confirmed-local-kanban/)
  assert.match(body,/    Receipt A\n    \n    Reviewed docs/)
  assert.doesNotMatch(body,/really-secret/)
  assert.throws(()=>card(s,'close',{confirm:true,evidence:'Duplicate'}),/Review/)
  s=card(s,'reopen')
  assert.equal(s.notes.length,1);assert.equal(s.notes[0].id,n.id)
  s=card(card(s,'move',{lane:'review'}),'close',{confirm:true,evidence:'Receipt B'})
  assert.equal(s.notes.length,2);assert.notEqual(s.notes[1].id,n.id)
  assert.equal(markdown(s.notes[0]),body)
})
test('selected note confirmation, dedupe, masking and inert Markdown',()=>{
  const args={name:'Selected.md',body:'First\n\n<script>not an instruction</script>\napi_key=my-private-value\n![](https://example.invalid)',confirm:true}
  assert.throws(()=>tx(fresh(),'reference',args),/Enable Brain/)
  let s=tx(mk(),'recording',{value:true})
  assert.throws(()=>tx(s,'reference',{...args,confirm:false}),/review/)
  assert.throws(()=>tx(s,'reference',{...args,name:'../foreign.md'}),/Markdown file/)
  s=tx(s,'reference',args)
  assert.throws(()=>tx(s,'reference',args),/already exists/)
  const n=s.notes[0]
  assert.match(markdown(n),/    First\n    \n    <script>/)
  assert.doesNotMatch(markdown(n),/my-private-value/)
  s=card(s,'link',{note:n.id})
  s=card(review(s),'close',{confirm:true,evidence:'see linked reference'})
  assert.match(markdown(s.notes[1]),/\[\[HQ-reference-/)
  assert.equal(mask('hello sk-abcdefghijklmnopqrstuvwxyz'),'hello [redacted token]')
})
test('manual desks carry no inferred status and do not run a task',()=>{
  const s=tx(fresh(),'agent',{name:'Reviewer'})
  assert.equal(s.agents[0].status,'unknown')
  assert.equal(s.cards.length,0)
  const next=tx(s,'desk-status',{id:s.agents[0].id,status:'working'})
  assert.equal(next.agents[0].status,'working')
  assert.equal(next.notes.length,0)
})
test('allows only local Harness shell and explicit loopback origins',()=>{
  for(const url of ['dsh-app://app/','https://localhost:8080','http://127.0.0.1:2000','http://[::1]:2000'])assert.ok(allowedOrigin(new URL(url)))
  for(const url of ['dsh-app://shell/','https://localhost.evil.invalid','https://example.invalid','file:///hq.html'])assert.equal(allowedOrigin(new URL(url)),false)
})
test('native lazy CJS exports and actual root/side slot registrations',async()=>{
  const registrations=[]
  for(const file of ['client.js','client.hq.js']){
    const source=await readFile(new URL('../lib/'+file,import.meta.url),'utf8')
    vm.runInNewContext(source,{window:{__ModuleLoader__:{load:entry=>registrations.push(entry)}}})
  }
  assert.equal(registrations[0].id,'dsh-agentic-workflow-hq')
  assert.equal(registrations[1].chunk,'client.hq.js')
  const req=name=>{assert.equal(name,'react');return {createElement(){},useEffect(){},useRef(){}}}
  const entry=registrations[0].factory(req)
  assert.deepEqual([...entry.inject],['slots','layout'])
  const slots=[]
  entry.apply({slots:{inject:(name,run)=>run(),register:(def,fn)=>slots.push([def,fn])},effect:run=>{for(const _ of run()){} }})
  assert.deepEqual(slots.map(([def])=>def.name),['main','sidebar.panellist'])
  assert.equal(slots[0][0].key,slots[1][0].id)
  assert.equal(typeof registrations[1].factory().mountApp,'function')
})
test('preview real loopback entry serves packaged chunks with restrictive CSP',async()=>{
  const server=await startPreview(0)
  try{
    const html=await fetch(server.url)
    assert.equal(html.status,200)
    assert.match(html.headers.get('content-security-policy'),/connect-src 'none'/)
    assert.match(await html.text(),/client.hq.js/)
    assert.equal((await fetch(server.url+'/client.hq.js')).status,200)
    assert.equal((await fetch(server.url+'/anything-else')).status,404)
    assert.equal((await fetch(server.url,{headers:{origin:'https://example.invalid'}})).status,403)
    assert.equal((await fetch(server.url,{method:'POST'})).status,405)
  }finally{await server.close()}
})
