import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';import path from 'node:path';import os from 'node:os';
import {Store} from '../companion/store.mjs';
import {Board} from '../companion/board.mjs';
import {start} from '../companion/server.mjs';
function fixture(t){
  const home=fs.mkdtempSync(path.join(os.tmpdir(),'astra-claude-fixture-'));
  t.after(()=>fs.rmSync(home,{recursive:true,force:true}));const again=()=>new Store(home,home);
  const s=again();s.configure({observe:true,brain:true,titles:false});const b=new Board(s);
  const change=(action,fields={})=>b.mutate({revision:b.read().revision,action,...fields});
  return {home,again,s,b,change};
}
test('two cards: idle, session end, interrupt, and a vetoable notice leave both open; only accepted local closure has an auditable local Markdown source',t=>{
 const {s,b,change,home,again}=fixture(t);
 for(const title of ['First','Second'])change('create',{title,description:'',depends:[]});
 const before=b.snapshot().cards;
 for(const hook_event_name of ['Stop','Interrupt','TaskCompleted','SessionEnd'])s.accept({hook_event_name,cwd:home,session_id:'test',task_id:'1'});
 assert.deepEqual(b.snapshot().cards,before);assert.equal(s.notes().length,0);
 change('close',{id:'HQ-1',evidence:'Owner checked the change.'});
 const r=again();const fresh=new Board(r);
 assert.equal(fresh.reconcile(),0);assert.equal(r.notes().length,1);
 assert.deepEqual(fresh.snapshot().cards[1],before[1]);
 const note=r.notes()[0];assert.equal(note.task,'HQ-1');
 const md=r.download(note.id).split('\n').slice(1).join('\n');
 assert.match(md,/Source: .*local.*audit event/i);assert.doesNotMatch(md,/TaskCompleted notice/);
 assert.match(md,/Assignee.*execution not verified/i);
 change('reopen',{id:'HQ-1',reason:'Follow-up'});assert.equal(s.notes().length,1);
 assert.deepEqual(b.snapshot().cards[0].history.map(e=>e.action),['create','close','reopen']);
 assert.deepEqual(b.snapshot().cards[1],before[1]);
});
test('full allowed Markdown survives download; over-limit notes are rejected before recording',t=>{
 const {s,again}=fixture(t);const head='x'.repeat(7996);
 assert.throws(()=>s.importNote({title:'long.md',text:head+'12345',confirmed:true}),/8,000/);
 assert.equal(s.notes().length,0);
 const a=s.importNote({title:'long.md',text:head+'endA',confirmed:true});
 const b=s.importNote({title:'long.md',text:head+'endB',confirmed:true});
 const fresh=again();assert.notEqual(a,b);assert.equal(fresh.notes().find(n=>n.id===a)?.text.length,8000);assert.ok(fresh.download(b)?.endsWith('endB\n'));
});
test('Brain reports per-type totals when its bounded display hides older references',t=>{
 const {s}=fixture(t);for(let i=0;i<42;i++)s.importNote({title:i+'.md',text:'fixture',confirmed:true});
 assert.equal(s.brain().imports.length,40);assert.deepEqual(s.brain().totals,{completions:0,references:42});
 assert.equal(s.brain().more,false);
});
test('saving stale unrelated controls cannot re-enable recording disabled in another companion window',async t=>{
 const {s}=fixture(t);const app=await start(s);t.after(()=>new Promise(r=>app.server.close(r)));
 const api=(data)=>fetch(app.base+'/api/config',{method:data?'POST':'GET',headers:{'X-AHQ-Session':app.secret,...(data?{'Content-Type':'application/json'}:{})},...(data?{body:JSON.stringify(data)}:{})});
 const view=await(await api()).json();
 assert.equal((await api({...view,brain:false})).status,200);
 assert.equal((await api({...view,titles:true})).status,409);assert.equal(s.consent().brain,false);
});
test('a delayed import confirmed before off then on is rejected under the replacement grant',async t=>{
 const {s}=fixture(t);const app=await start(s);t.after(()=>new Promise(r=>app.server.close(r)));
 const old=s.consent().brainEpoch;
 s.configure({observe:false,brain:false,titles:false});s.configure({observe:false,brain:true,titles:false});
 const submit=grant=>fetch(app.base+'/api/agentic-brain/import',{method:'POST',headers:{'X-AHQ-Session':app.secret,'Content-Type':'application/json'},body:JSON.stringify({title:'picked.md',text:'fixture',confirmed:true,grant})});
 assert.equal((await submit(old)).status,409);assert.equal(s.notes().length,0);
 assert.equal((await submit(s.consent().brainEpoch)).status,200);assert.equal(s.notes().length,1);
});
