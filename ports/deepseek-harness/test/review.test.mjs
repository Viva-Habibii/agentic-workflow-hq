import test from 'node:test'
import assert from 'node:assert/strict'
import vm from 'node:vm'
import {readFile} from 'node:fs/promises'
import * as b from '../src/board.js'
const src=await readFile(new URL('../src/app.js',import.meta.url),'utf8')
const tick=()=>new Promise(r=>setImmediate(r))
const tx=(s,op,opt={})=>b.applyCommand(s,{op,expected:s.revision,...opt})
const file=(name,text)=>({name,size:20,text})
class El{
 constructor(tag){this.tag=tag;this.children=[];this.attr={};this.events={};this._text=''}
 set textContent(s){this._text=s;this.children=[]}
 get textContent(){return this._text+this.children.map(x=>typeof x==='string'?x:x.textContent).join('')}
 append(...x){this.children.push(...x)} appendChild(x){this.append(x)}
 setAttribute(k,v){this.attr[k]=v} getAttribute(k){return this.attr[k]}
 addEventListener(k,fn){this.events[k]=fn} removeEventListener(k){delete this.events[k]}
 click(){this.events.click?.({})} replaceChildren(...x){this.children=x;this._text=''}
 attachShadow(){return this.shadowRoot=new El('shadow')}
 find(fn){if(fn(this))return this;for(const n of this.children)if(n instanceof El){const x=n.find(fn);if(x)return x}}
}
function setup(){
 let db=tx(b.fresh(),'recording',{value:true})
 const channels=new Set()
 class Channel {constructor(){channels.add(this)} postMessage(data){for(const c of channels)if(c!==this)queueMicrotask(()=>c.onmessage?.({data}))} close(){channels.delete(this)}}
 const document=Object.assign(new El('doc'),{visibilityState:'visible',createElement:t=>new El(t),createElementNS:(_,t)=>new El(t)})
 const window=Object.assign(new El('window'),{location:new URL('http://127.0.0.1'),BroadcastChannel:Channel})
 const context=vm.createContext({...b,window,document,BroadcastChannel:Channel,mountOffice:()=>()=>{},openLedger:()=>({read:async()=>structuredClone(db),dispatch:async cmd=>structuredClone(db=b.applyCommand(db,cmd)),close(){}})})
 const mount=vm.runInContext(src+'\nmountApp',context)
 function view(){
  const el=new El('div');const close=mount(el,{idb:{}}),root=el.shadowRoot
  return {close,root,get text(){return root.textContent},btn:t=>root.find(x=>x.tag==='button'&&x.textContent===t),pick:f=>{const x=root.find(x=>x.attr.type==='file');assert.ok(x,'picker available');x.files=[f];x.events.change()}}
 }
 return {view,get db(){return db}}
}
test('a delayed old selection cannot replace the newly previewed file',async()=>{
 const env=setup(),v=env.view();await tick();v.btn('Agentic Brain').click();await tick()
 let resolve;v.pick(file('old.md',()=>new Promise(r=>resolve=r)));await tick()
 v.pick(file('new.md',async()=>'new text'));await tick()
 resolve('old text');await tick();assert.match(v.text,/Review selected copy: new.md/);assert.doesNotMatch(v.text,/old text/);v.close()
})
test('off then on in a peer invalidates a selected-note confirmation; it never persists',async()=>{
 const env=setup(),v=env.view(),peer=env.view();await tick();for(const w of [v,peer])w.btn('Agentic Brain').click();await tick()
 v.pick(file('held.md',async()=>'sensitive fixture'));await tick();const old=v.btn('Confirm import');assert.ok(old)
 peer.btn('Stop recording').click();await tick()
 assert.doesNotMatch(v.text,/sensitive fixture/,'peer revoked still-visible preview')
 peer.btn('Enable recording').click();await tick();old.click();await tick()
 assert.equal(env.db.notes.length,0);assert.doesNotMatch(v.text,/sensitive fixture/);v.close();peer.close()
})
test('leaving and returning while a selected file is reading does not resurrect its preview',async()=>{
 const env=setup(),v=env.view();await tick();v.btn('Agentic Brain').click();await tick()
 let resolve;v.pick(file('old.md',()=>new Promise(r=>resolve=r)));await tick()
 v.btn('Kanban').click();v.btn('Agentic Brain').click();await tick()
 resolve('stale fixture');await tick();assert.doesNotMatch(v.text,/stale fixture/);v.close()
})
test('reference text keeps literal indentation and never exceeds cap after masking',()=>{
 let s=tx(b.fresh(),'recording',{value:true});const original='  indented first\n\nlabel\n   '
 let n=tx(s,'reference',{name:'preserve.md',body:original,confirm:true}).notes[0]
 assert.equal(n.body,original)
 const expanded='token=x\n'.repeat(800);assert.throws(()=>tx(s,'reference',{name:'cap.md',body:expanded,confirm:true}),/8000/)
})
test('two cards, no automatic closure; only accepted card has one note across reload and reopen',()=>{
 let s=tx(b.fresh(),'recording',{value:true})
 for(const title of ['First','Unrelated'])s=tx(s,'create',{title,assignee:'Reviewer'})
 const other=structuredClone(s.cards[1]);s=tx(s,'agent',{name:'Reviewer'})
 for(const status of ['working','idle','away'])s=tx(s,'desk-status',{id:s.agents[0].id,status})
 for(const event of ['finished','interrupted'])assert.throws(()=>tx(s,event,{id:s.cards[0].id,cardRev:1}),/Unknown board change/)
 assert.equal(s.notes.length,0)
 s=tx(s,'move',{id:s.cards[0].id,cardRev:1,lane:'review'})
 s=tx(s,'close',{id:s.cards[0].id,cardRev:2,evidence:'Verified receipt',confirm:true});s=JSON.parse(JSON.stringify(s))
 s=tx(s,'reopen',{id:s.cards[0].id,cardRev:3});assert.deepEqual(s.cards[1],other);assert.equal(s.notes.length,1);assert.equal(s.notes[0].card,'HQ-0001')
})
