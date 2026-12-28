import test from 'node:test';
import assert from 'node:assert/strict';
import * as core from '../src/core.mjs';
import * as host from '../src/host.mjs';

let seq=0; const make=()=>core.createBoard(); const apply=(b,a)=>core.applyBoard(b,{consentEpoch:core.brainEpoch(b),...a},{time:new Date('2026-12-28T12:00:00Z'),id:()=>('0'.repeat(11)+ (++seq).toString(16)).slice(-12)});
const create=(b,title='Design cards',more={})=>apply(b,{type:'create',title,project:'Lab',...more});
const card=(b)=>b.cards.at(-1);
const action=(b,type,more={})=>apply(b,{type,id:card(b).id,revision:card(b).revision,...more});
const enable=(b)=>apply(b,{type:'recording',enabled:true,confirmed:true});
test('real creation, field edit, seven lanes and stale revision protection',()=>{
  const a=create(make()); assert.equal(a.cards.length,1); assert.equal(card(a).status,'backlog');
  assert.equal(core.LANES.length,7); assert.match(card(a).id,/^HQ-[a-f0-9]{12}$/);
  const b=action(a,'edit',{title:'Build cards',assignee:'Research',project:'HQ',description:'Test Story'});
  assert.equal(card(b).id,card(a).id); assert.equal(card(b).assignee,'Research');
  assert.throws(()=>apply(b,{type:'edit',id:card(a).id,revision:card(a).revision,title:'stale'}),/changed/);
  assert.deepEqual(card(b).history.map(h=>h.action),['created','edited']);
});
test('blocked and review transitions, dependencies, cycle rejection and no unconfirmed completion',()=>{
  let a=create(make(),'First');
  const id=card(a).id;
  a=create(a,'Second',{dependencies:[id]});
  assert.throws(()=>action(a,'move',{status:'running'}),/dependencies/);
  assert.throws(()=>apply(a,{type:'edit',id,revision:a.cards[0].revision,dependencies:[card(a).id]}),/cycle/);
  assert.throws(()=>action(a,'move',{status:'done'}),/explicit/);
  assert.throws(()=>action(a,'close',{evidence:'verified output'}),/confirm/i);
  const b=apply(a,{type:'close',id,revision:a.cards[0].revision,evidence:'Review accepted',confirmed:true});
  const c=action(b,'move',{status:'blocked',reason:'Needs approval'});
  const d=action(c,'move',{status:'running'});
  assert.equal(card(d).status,'running'); assert.match(card(c).history.at(-1).note,/blocked: Needs approval/);
});
test('recording off by default, no backfill, repeat/reopen generates distinct historic receipts',()=>{
  let a=create(make()); a=action(a,'close',{confirmed:true,evidence:'Actual owner checked output'});
  assert.equal(a.notes.length,0);
  let b=enable(a); assert.equal(b.notes.length,0); b=action(b,'reopen'); b=action(b,'close',{confirmed:true,evidence:'Accepted revised output'});
  assert.equal(b.notes.length,1); assert.equal(b.notes[0].cardId,card(b).id); assert.equal(b.notes[0].provenance,'owner-confirmed');
  assert.throws(()=>action(b,'close',{confirmed:true,evidence:'duplicate'}),/already/);
  let c=action(b,'reopen'); assert.equal(core.visibleNotes(c)[0].current,false);
  c=action(c,'close',{confirmed:true,evidence:'Third version'}); assert.equal(c.notes.length,2); assert.notEqual(c.notes[0].id,c.notes[1].id);
  assert.equal(core.visibleNotes(apply(c,{type:'recording',enabled:false})).length,0);
});
test('selected reference is literal, scoped, masked, requires recording and deliberate confirmation',()=>{
  const a=make(); const text='Untrusted ![pic](https://example.invalid/x)\n<script>run()</script>\napi_key=synthetic-secret-value';
  assert.throws(()=>apply(a,{type:'reference',name:'topic.md',text,confirmed:true}),/recording/);
  assert.throws(()=>apply(enable(a),{type:'reference',name:'topic.md',text}),/confirm/i);
  assert.throws(()=>apply(enable(a),{type:'reference',name:'../topic.md',text,confirmed:true}),/Markdown/);
  const b=apply(enable(a),{type:'reference',name:'topic.md',text,confirmed:true});
  const md=core.noteMarkdown(b.notes[0]); assert.match(md,/^    Untrusted !\[pic\]/m); assert.match(md,/^    <script>/m); assert.equal(md.includes('synthetic-secret-value'),false);
  assert.equal(core.visibleNotes(b,'untrusted').length,1);
});
test('selected native ticket only, verified versus finished, actual read-only paths and no first-run backfill',async()=>{
  const ids={workspace:'aa1122334455',ticket:'bb1122334455'}; const req=[];
  const request=async x=>{req.push(x);return req.length===1?{home:'/workspace/user'}:{id:ids.ticket,title:'Real ticket',status:'finished',rev:2}};
  const finished=await host.readNativeTicket(request,ids); assert.equal(finished.status,'finished');
  assert.equal(req.every(r=>r.method==='GET'),true);
  assert.equal(new URLSearchParams(req[1].path.split('?')[1]).get('path'),'/workspace/user/.openhands/vibe-manager/workspaces/aa1122334455/tickets/bb1122334455/ticket.json');
  await assert.rejects(host.readNativeTicket(request,{...ids,ticket:'../escape'}),/ticket/);
  let b=enable(make()), verified={...finished,status:'verified',rev:3};
  b=apply(b,{type:'native',observation:verified,confirmed:true}); assert.equal(b.notes.length,0);
  b=apply(b,{type:'native',observation:{...finished,rev:4},confirmed:true});
  b=apply(b,{type:'native',observation:{...verified,rev:5},confirmed:true});
  assert.equal(b.notes.length,1); assert.equal(b.notes[0].provenance,'native-verified');
  b=apply(b,{type:'native',observation:{...verified,rev:5},confirmed:true}); assert.equal(b.notes.length,1);
  assert.throws(()=>apply(b,{type:'native',observation:finished,confirmed:true}),/older/);
});
test('explicit one-conversation metadata reads only allowlisted ID and does not imply board completion',async()=>{
 const id='12345678-1234-4234-9234-123456789012';
 const d=await host.readConversation(async({method,path})=>{assert.equal(method,'GET');assert.equal(path,'/api/conversations/'+id);return {id,execution_status:'finished',title:'PRIVATE',extra:'secret'}},id);
 assert.deepEqual(d,{id,status:'idle',label:'Run finished; task completion not inferred'});
 await assert.rejects(host.readConversation(()=>assert.fail('no request'),'/../../secret'),/conversation/);
});
test('backend storage namespace requires known backend and separates organizations/servers',()=>{
 const b={id:'dev',kind:'local',orgId:'x'};
 assert.notEqual(host.storageScope(b),host.storageScope({...b,orgId:'y'}));
 assert.notEqual(host.storageScope(b),host.storageScope({...b,id:'other'}));
 assert.throws(()=>host.storageScope({kind:'cloud',id:'c'}),/Cloud/);
 assert.throws(()=>host.storageScope({kind:'local'}),/backend/);
});
