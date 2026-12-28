// Independent Sol controls on actual panel declarations, with synthetic delayed host replies.
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
import {markdown,projectAgents} from '../src/core.mjs';

const src=readFileSync(new URL('../src/app.mjs',import.meta.url),'utf8').replace(/^import .*?;$/gm,'');
const record={id:'REC-0001',kind:'selected',at:'2026-12-28T12:00:00Z',title:'fixture.md',body:'synthetic only',card:null,depends:[]};
const chosen={revision:2,recording:true,records:[record],cards:[]};
const flush=()=>new Promise(r=>setImmediate(r));
function deferred(){let release;const promise=new Promise(r=>{release=r;});return {promise,release};}
function fixture(){
 const store=new Map(),nodes=new Map(),saves=[],events=new Map();
 let db=structuredClone(chosen),readGate=null,writeGate=null;
 class El {
  children=[];attrs={};events={};textContent='';dataset={};style={};
  append(...v){this.children.push(...v);}
  replaceChildren(...v){this.children=[...v];}
  setAttribute(k,v){this.attrs[k]=v}
  getAttribute(k){return this.attrs[k]}
  removeAttribute(k){delete this.attrs[k]}
  querySelector(){return null}
  addEventListener(k,f){this.events[k]=f}
 }
 const document={hidden:false,createElement:()=>new El(),createElementNS:()=>new El(),querySelector:s=>{if(!nodes.has(s))nodes.set(s,new El());return nodes.get(s)},querySelectorAll:()=>[],addEventListener(){}};
 const orca={api:{major:1,minor:10},host:{has:()=>true,call:async(n,p)=>{
   if(n==='workspace.readContext')return {workspaceId:'w',displayName:'Synthetic'};
   if(n==='agents.list')return {agents:[]};
   if(n==='plugin.request'){
     const i=p.input;
     if(i.op==='list'){
       const reply=structuredClone(db),hold=readGate;readGate=null;
       if(hold)await hold.promise;
       return {output:reply};
     }
     if(i.op==='recording'){
       db={...db,revision:db.revision+1,recording:i.enabled,records:[]};
       const hold=writeGate;writeGate=null;
       if(hold)await hold.promise;
       return {output:structuredClone(db)};
     }
   }
   throw Error('Unexpected fixture call: '+n);
 }},plugin:{on:(n,f)=>events.set(n,f)},on:(n,f)=>events.set(n,f),files:{saveAs:async p=>{saves.push(p);return {status:'saved'}}},document:{get:async()=>({})}};
 const ctx=vm.createContext({document,window:{localStorage:{getItem:k=>store.get(k)??null,setItem:(k,v)=>store.set(k,v)},addEventListener:(k,f)=>events.set(k,f)},orca,navigator:{userActivation:{isActive:true}},mountOffice:()=>()=>{},markdown,projectAgents,brainLayout:()=>[],connectOffice(){},structuredClone,Promise,record,chosen});
 const run=s=>vm.runInContext(s,ctx);run(src);
 return {run,saves,
  ready:async()=>{await flush();run("tab='brain';workspace='w';model=structuredClone(chosen);selectedRecord=record.id");},
  beginSave:()=>run("recordDetail(record).children.find(e=>e.children?.includes('Save Markdown copy')).events.click()"),
  pauseRead:()=>{readGate=deferred();return readGate;},
  pauseWrite:()=>{writeGate=deferred();return writeGate;},
  shareWithoutEvent:()=>store.set('orca-hq-pref-v1:share-private','true')
 };
}
test('a local Stop already initiated fences an earlier in-flight Save As verification reply',async()=>{
 const f=fixture();await f.ready();
 const earlier=f.pauseRead(),stopReply=f.pauseWrite();
 const saving=f.beginSave();await flush();
 const stopping=f.run("change('recording',{enabled:false,confirm:true},'Stopped')");await flush();
 assert.equal(f.run('busy'),true);
 earlier.release();await saving;await flush();
 stopReply.release();await stopping;
 assert.equal(f.saves.length,0,'a new native chooser must not be dispatched after the local Stop click');
});
test('a delayed peer share storage notification cannot redraw a newly returned private Brain snapshot',async()=>{
 const f=fixture();await f.ready();const read=f.pauseRead();
 const reading=f.run('readBoard()');await flush();
 f.shareWithoutEvent();read.release();await reading;
 assert.equal(f.run("tab==='office'&&model===null"),true,'private DOM must not be painted when storage already shows peer share on');
});
