import {test} from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,rmSync,readFileSync,writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {BoardStore} from '../src/store.js'
import {createAdapter} from '../src/adapter.js'
const c={scopes:['operator.admin'],isSharedGateway:()=>false,assertCurrent(){},allowsAgent:()=>true}
const setup=async f=>{const d=mkdtempSync(join(tmpdir(),'ahq-review-'));const s=new BoardStore(d,()=>['alpha','beta']);try{await f(s,d)}finally{rmSync(d,{recursive:true,force:true})}}
const mutate=(s,v)=>s.mutate(c,{...v,revision:s.board(c).revision})
const add=(s,title,more={})=>mutate(s,{op:'create',title,agentId:'alpha',...more}).cards.at(-1)
const end=(s,id)=>mutate(s,{op:'move',id,status:'done',confirmed:true,evidence:'Owner accepted fixture'})
const config=(s,more={})=>s.changeBrain(c,'configure',{enabled:true,agents:['alpha','beta'],readers:[],titles:true,...more})
test('fallback keeps dependency IDs, refuses cycles and gates Ready / Done until prerequisite accepted',()=>setup(s=>{
 const a=add(s,'Foundation'),b=add(s,'Build',{dependencies:[a.id]})
 assert.deepEqual(b.dependencies,[a.id]);assert.throws(()=>mutate(s,{op:'edit',id:a.id,title:a.title,agentId:'alpha',dependencies:[b.id]}),/cycle/i)
 assert.throws(()=>mutate(s,{op:'move',id:b.id,status:'ready'}),/prerequisite/i)
 assert.throws(()=>end(s,b.id),/prerequisite/i);end(s,a.id);end(s,b.id)
 assert.equal(s.board(c).cards.find(x=>x.id===b.id).status,'done')
}))
test('backfill after reassignment attributes acceptance to assignee and title at closure',()=>setup(s=>{
 const a=add(s,'Original');end(s,a.id)
 mutate(s,{op:'edit',id:a.id,title:'Different name',agentId:'beta'})
 const b=config(s,{backfill:true});assert.equal(b.records[0].agent,'alpha');assert.equal(b.records[0].title,'Original')
}))
test('local and native note copies preserve complete accepted input through final line',async()=>setup(async s=>{
 const body={confirmed:true,title:'Fixture',text:'A'.repeat(7990)+'\nLAST LINE',readers:[]},over={...body,text:body.text+'X'};config(s)
 assert.throws(()=>s.changeBrain(c,'import',over),/8,000/);assert.equal(s.brain(c).imports.length,0)
 assert.equal(s.changeBrain(c,'import',body).imports[0].text,body.text)
 const v=new Map(),host={connection:{connected:true,canRead:true,canWrite:true,canAdmin:true},agents:{rows:[{id:'alpha'}]},recoveryStorage:{assertCurrent(){},getItem:k=>v.get(k),setItem:(k,val)=>v.set(k,val)},request:async()=>({revision:1,cards:[]})}
 const a=createAdapter(host);await a.refreshBoard();await a.ctx.rest('/agentic-brain/settings',{body:{enabled:true,agents:['alpha']}})
 await assert.rejects(a.ctx.rest('/agentic-brain/import',{body:over}),/8,000/);assert.equal((await a.ctx.rest('/agentic-brain')).imports.length,0)
 assert.equal((await a.ctx.rest('/agentic-brain/import',{body})).imports[0].text,body.text);a.stop()
}))
test('private fallback data is immediately invalidated on loss of administrator rights even when operator still can read',async()=>setup(async s=>{
 add(s,'private');let listener
 const host={connection:{connected:true,canRead:true,canWrite:true,canAdmin:true},agents:{rows:[{id:'alpha'}]},subscribe(cb){listener=cb;return()=>{}},request:async(m)=>{if(m==='workboard.cards.list')throw Error('Unknown method');return {ok:true,result:s.board(c)}}}
 let retired=0;const a=createAdapter(host,{onPrivacyLoss:()=>retired++});a.start();await a.boardSnapshot();host.connection.canAdmin=false;listener()
 assert.equal(retired,1);assert.equal(a.current(),false);a.stop()
}))
test('two cards: native session run/idle/finished/interrupt cannot close either; accepted card alone survives reload and reopen',async()=>setup(async(s,d)=>{
 const a=add(s,'First'),b=add(s,'Second');config(s);let observer
 const host={connection:{connected:true,canRead:true,canWrite:true,canAdmin:true},agents:{rows:[{id:'alpha'}]},sessions:{observe(_,cb){observer=cb;return{dispose(){}}}},request:async(m,p)=>{if(m==='workboard.cards.list')throw Error('Unknown method');return {ok:true,result:p.actionId==='board.mutate'?s.mutate(c,p.payload):s.board(c)}}}
 const adapter=createAdapter(host);adapter.start();await adapter.boardSnapshot()
 for(const [status,hasActiveRun] of [['running',true],['finished',false],['interrupted',false],['idle',false]]){
 observer({result:{sessions:[{agentId:'alpha',key:'fixture',status,hasActiveRun}],hasMore:false}});await adapter.ctx.rest('/state')
 assert.deepEqual(s.board(c).cards.map(c=>c.status),['todo','todo']);assert.deepEqual(s.brain(c).records,[])}
 await adapter.boardMutate({op:'move',id:a.id,status:'done',confirmed:true,evidence:'Accepted first only',revision:s.board(c).revision})
 const reopened=new BoardStore(d,()=>['alpha','beta']);mutate(reopened,{op:'move',id:a.id,status:'review'})
 assert.deepEqual(reopened.brain(c).records.map(r=>r.task),[a.id]);assert.deepEqual(reopened.board(c).cards[1],b);adapter.stop()
}))

test('existing schema-1 closures use history as of acceptance, not the current edit',()=>setup(s=>{
 const a=add(s,'Alpha milestone');end(s,a.id);mutate(s,{op:'edit',id:a.id,title:'Beta assignment',agentId:'beta'})
 const stored=JSON.parse(readFileSync(s.path,'utf8'));for(const h of stored.cards[0].history)delete h.accepted
 writeFileSync(s.path,JSON.stringify(stored));const result=config(s,{backfill:true,agents:['alpha']}).records
 assert.equal(result.length,1);assert.equal(result[0].agent,'alpha');assert.equal(result[0].title,'Alpha milestone')
}))
test('limited board view conceals restricted prerequisite IDs in fields and audit snapshots',()=>setup(s=>{
 const a=add(s,'Restricted prerequisite',{agentId:'alpha'}),b=add(s,'Allowed child',{agentId:'beta',dependencies:[a.id]})
 const limited={...c,allowsAgent:id=>id==='beta'},view=s.board(limited)
 assert.equal(view.cards.length,1);assert.deepEqual(view.cards[0].dependencies,[]);assert.equal(view.cards[0].hiddenDependency,true)
 assert.ok(!JSON.stringify(view).includes(a.id))
 assert.throws(()=>s.mutate(limited,{revision:view.revision,op:'edit',id:b.id,title:'Allowed child',agentId:'beta',dependencies:[]}),/full selection/)
 assert.deepEqual(s.board(c).cards.at(-1).dependencies,[a.id])
}))
