import test from 'node:test';
import assert from 'node:assert/strict';
import {initial,transition,projectAgents} from '../src/core.mjs';
const go=(s,op,v={})=>transition(s,{revision:s.revision,op,...v},{workspace:'synthetic'});
const close=(s,id)=>go(s,'close',{id,confirm:true,evidence:'Owner accepted this card'});
test('two cards, host status cannot complete either, exactly one owner receipt across reload, unrelated card unchanged',()=>{
 let s=go(initial(),'recording',{enabled:true,confirm:true});
 s=go(s,'create',{title:'One',assignee:'Reviewer'});s=go(s,'create',{title:'Unrelated'});
 const untouched=structuredClone(s.cards[1]),before=JSON.stringify(s);
 for(const state of ['idle','done','finished','interrupted','waiting','blocked','working'])projectAgents([{state,title:'Synthetic'}]);
 assert.equal(JSON.stringify(s),before);assert.equal(s.records.length,0);
 s=close(s,s.cards[0].id);s=JSON.parse(JSON.stringify(s));const rec=structuredClone(s.records);
 assert.equal(rec.length,1);assert.equal(rec[0].card,s.cards[0].id);assert.equal(rec[0].assignee,'Reviewer');
 assert.throws(()=>close(s,s.cards[0].id),/already/);
 s=go(s,'reopen',{id:s.cards[0].id});assert.deepEqual(s.records,rec);assert.deepEqual(s.cards[1],untouched);
});
test('restoring an archived ready dependent cannot skip a reopened prerequisite',()=>{
 let s=go(initial(),'create',{title:'First'});s=close(s,s.cards[0].id);
 s=go(s,'create',{title:'Second',depends:[s.cards[0].id]});
 s=go(s,'move',{id:s.cards[1].id,status:'ready'});s=go(s,'archive',{id:s.cards[1].id});s=go(s,'reopen',{id:s.cards[0].id});
 assert.throws(()=>go(s,'restore',{id:s.cards[1].id}),/prerequisite/i);
});
test('masked display filename still de-duplicates the same selected note',()=>{
 let s=go(initial(),'recording',{enabled:true,confirm:true});
 const args={name:'password=synthetic.md',text:'test note',confirm:true};s=go(s,'import',args);
 assert.throws(()=>go(s,'import',args),/already copied/);
});
test('selected note preserves literal indentation, blank lines and final newline',()=>{
 let s=go(initial(),'recording',{enabled:true,confirm:true});const raw='\n    fixture example\n\n  continuation\n';
 s=go(s,'import',{name:'layout.md',text:raw,confirm:true});assert.equal(s.records[0].body,raw);
});
test('selected note limit refuses oversized retained content instead of clipping it',()=>{
 let s=go(initial(),'recording',{enabled:true,confirm:true});
 assert.throws(()=>go(s,'import',{name:'test.md',text:'x'.repeat(8001),confirm:true}),/8,000/);
 assert.equal(s.records.length,0);
});