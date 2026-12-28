// Isolated component controls: real panel declarations/handlers, synthetic DOM and host only.
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
import {markdown,projectAgents} from '../src/core.mjs';
const source=readFileSync(new URL('../src/app.mjs',import.meta.url),'utf8').replace(/^import .*?;$/gm,'');
const rec={id:'REC-0001',kind:'selected',at:'2026-12-28T12:00:00Z',title:'fixture.md',body:'synthetic row',card:null,depends:[]};
const chosen={revision:2,recording:true,records:[rec],cards:[]};
const flush=()=>new Promise(r=>setImmediate(r));
function fixture(){
 const evts=new Map(),windowEvts=new Map(),saves=[],agentArgs=[],docReads=[],store=new Map(),nodes=new Map();let db=structuredClone(chosen),ws='w';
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
 const doc={hidden:false,createElement:()=>new El(),createElementNS:()=>new El(),querySelector:s=>{if(!nodes.has(s))nodes.set(s,new El());return nodes.get(s)},querySelectorAll:()=>[],addEventListener(){}};
 const orca={api:{major:1,minor:10},host:{has:()=>true,call:async(n,p)=>{
   if(n==='workspace.readContext')return {workspaceId:ws,displayName:'test'};
   if(n==='agents.list'){agentArgs.push(p);return {agents:[]}}
   if(n==='plugin.request'){if(p.input.workspace!==ws)throw Error('Workspace changed');return {output:structuredClone(db)}}
   throw Error('unexpected: '+n);
 }},plugin:{on:(n,f)=>evts.set(n,f)},on:(n,f)=>evts.set(n,f),files:{saveAs:async p=>{saves.push(p);return {status:'saved'}}},document:{get:async()=>{docReads.push(true);return {}}}};
 const ctx=vm.createContext({document:doc,window:{localStorage:{getItem:k=>store.get(k)??null,setItem:(k,v)=>store.set(k,v)},addEventListener:(k,f)=>windowEvts.set(k,f)},orca,navigator:{userActivation:{isActive:true}},mountOffice:()=>()=>{},markdown,projectAgents,brainLayout:()=>[],connectOffice(){},structuredClone,Promise,rec,chosen});
 const run=s=>vm.runInContext(s,ctx);run(source);
 const ready=async()=>{await flush();run("tab='brain';workspace='w';model=structuredClone(chosen);selectedRecord=rec.id");};
 const save=async()=>{run("recordDetail(rec).children.find(e=>e.children?.includes('Save Markdown copy')).events.click()");await flush();};
 return {run,saves,agentArgs,docReads,ready,save,emit:n=>evts.get(n)?.({}),share:()=>{store.set('orca-hq-pref-v1:share-private','true');windowEvts.get('storage')?.({key:'orca-hq-pref-v1:share-private',newValue:'true'})},db:x=>db=x,ws:x=>ws=x};
}
test('Save As uses fresh workspace and consent even when panel-change notification has not arrived',async()=>{
 const f=fixture();await f.ready();await f.save();assert.equal(f.saves.length,1);
 f.db({...chosen,recording:false,records:[],revision:3});await f.save();assert.equal(f.saves.length,1);
 f.db(chosen);await f.ready();f.ws('other');await f.save();assert.equal(f.saves.length,1);
});
test('selection draft and private display are retired when a second panel stops recording',async()=>{
 const f=fixture();await f.ready();f.run("pending={name:'draft.md',text:'test'};draft=true");
 f.db({...chosen,recording:false,records:[],revision:3});f.emit('hq.changed');await flush();
 assert.equal(f.run('model?.recording'),false);assert.equal(f.run('pending'),null);
});
test('privacy toggled in another same-origin panel hides private views',async()=>{
 const f=fixture();await f.ready();f.share();await flush();assert.equal(f.run('shared'),true);assert.equal(f.run('tab'),'office');
});
test('workspace change clears the prior workspace search text',async()=>{
 const f=fixture();await f.ready();f.run("query='synthetic prior query'");f.ws('other');f.emit('workspace.changed');await flush();
 assert.equal(f.run('workspace'),'other');assert.equal(f.run('query'),'');
});
test('asks for scoped roster on supported API, does not read editor file contents',async()=>{
 const f=fixture();await f.ready();assert.ok(f.agentArgs.length);assert.equal(f.agentArgs.at(-1).workspaceId,'w');assert.equal(f.docReads.length,0);
});
