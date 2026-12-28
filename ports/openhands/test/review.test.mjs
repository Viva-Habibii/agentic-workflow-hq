import test from 'node:test';
import assert from 'node:assert/strict';
import {applyBoard,createBoard,visibleNotes} from '../src/core.mjs';
import {readConversation} from '../src/host.mjs';
const apply=(b,a)=>applyBoard(b,{consentEpoch:b.consentEpoch??0,...a});
const on=b=>apply(b,{type:'recording',enabled:true,confirmed:true});
const off=b=>apply(b,{type:'recording',enabled:false});
const ref=(text,epoch)=>({type:'reference',name:'selected.md',text,confirmed:true,consentEpoch:epoch});
const observe=(b,status,rev)=>apply(b,{type:'native',confirmed:true,observation:{workspace:'111111111111',ticket:'222222222222',status,rev,title:'Fixture ticket'}});
test('8001-character note never silently loses its tail; 8000 fits exactly',()=>{
 const b=on(createBoard()), head='a'.repeat(8000);
 assert.equal(apply(b,ref(head,b.consentEpoch??0)).notes[0].body,head);
 assert.throws(()=>apply(b,ref(head+'Z',b.consentEpoch??0)),/8,000/);
 assert.equal(b.notes.length,0);
});
test('off/on in another window invalidates the earlier pending selected-note import',()=>{
 const b=on(createBoard()), pending=ref('only my old selection',b.consentEpoch??0);
 const next=on(off(b));assert.throws(()=>apply(next,pending),/permission|recording changed/i);
 assert.equal(next.notes.length,0);
});
test('a previous native closure does not become current on a later verification cycle',()=>{
 let b=on(createBoard());for(const [i,s] of ['finished','verified','in_progress','verified','verified'].entries())b=observe(b,s,i+1);
 assert.deepEqual(visibleNotes(b).map(n=>[n.nativeRevision,n.current]),[[2,false],[4,true]]);
});
test('a first native verified observation after opting in cannot backfill earlier observations',()=>{
 let b=observe(createBoard(),'finished',1); b=on(b); b=observe(b,'verified',2);assert.equal(b.notes.length,0);
});
test('two local cards survive host run signals; explicit closure affects one; reopening never duplicates',async()=>{
 let b=on(createBoard()); for(const title of ['A','B'])b=apply(b,{type:'create',title});
 const [a,unrelated]=structuredClone(b.cards);
 for(const status of ['idle','finished','paused','interrupted']){
  const id='00000000-0000-4000-9000-000000000000';
  await readConversation(async req=>{assert.equal(req.method,'GET');return {id,execution_status:status}},id);
  assert.deepEqual(b.cards,[a,unrelated]);assert.equal(b.notes.length,0);
 }
 const close={type:'close',id:a.id,revision:a.revision,confirmed:true,evidence:'Owner verified A.'};b=apply(b,close);
 b=JSON.parse(JSON.stringify(b));assert.deepEqual(b.cards[1],unrelated);assert.equal(b.notes.length,1);
 assert.equal(b.notes[0].cardId,a.id);assert.equal(b.notes[0].provenance,'owner-confirmed');
 b=apply(b,{type:'reopen',id:a.id,revision:b.cards[0].revision});
 assert.equal(visibleNotes(b)[0].current,false);assert.deepEqual(b.cards[1],unrelated);
 assert.throws(()=>apply(b,close),/changed/);assert.equal(b.notes.length,1);
});