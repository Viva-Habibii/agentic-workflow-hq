import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtemp,rm,readFile,mkdir,writeFile,symlink} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {Store,exportNote} from '../src/store.mjs'
const fixture=async t=>{
 const dir=await mkdtemp(join(tmpdir(),'opencode-hq-test-'))
 t.after(()=>rm(dir,{recursive:true,force:true}))
 return {dir,store:new Store(join(dir,'hq'))}
}
async function moveReview(store,title='Run synthetic review'){
 let card=await store.act({op:'create',title,assignee:'reviewer',project:'synthetic'})
 for(const status of ['ready','running','review'])card=await store.act({op:'move',id:card.id,rev:card.rev,status})
 return card
}
test('stable IDs, assignment, conflict, history, and true durable closure',async t=>{
 const {store,dir}=await fixture(t)
 await store.settings({recording:true,readers:['ses_fixture'],rev:0})
 let card=await moveReview(store)
 const updated=await store.act({op:'edit',id:card.id,rev:card.rev,title:'Review rollout'})
 await assert.rejects(store.act({op:'edit',id:card.id,rev:card.rev,title:'Stale'}),/revision/i)
 await assert.rejects(store.act({op:'move',id:card.id,rev:updated.rev,status:'done'}),/close/i)
 const args={op:'close',settingsRev:1,id:card.id,rev:updated.rev,summary:'Tests and manual review agree',evidence:'Fixture QA report',confirmed:true}
 const outcomes=await Promise.allSettled([store.act(args),store.act(args)])
 assert.equal(outcomes.filter(x=>x.status==='fulfilled').length,1)
 const another=new Store(join(dir,'hq'));const state=await another.snapshot();card=state.cards[0]
 assert.equal(card.status,'done');assert.equal(card.history.length,6);assert.equal(state.notes.length,1)
 assert.match(await readFile(join(dir,'hq','notes',state.notes[0].file),'utf8'),new RegExp(card.id))
 const reopened=await another.act({op:'reopen',id:card.id,rev:card.rev,confirmed:true})
 assert.equal(reopened.status,'ready');assert.equal((await another.snapshot()).notes.length,1)
 assert.equal((await another.search('Tests','ses_fixture')).length,1)
 assert.equal((await another.search('Tests','ses_other')).length,0)
 await another.settings({recording:false,readers:[],rev:1})
 assert.equal((await another.search('Tests','ses_fixture')).length,0)
})
test('dependency blocking and cycle guard, no implicit closure or retroactive recording',async t=>{
 const {store}=await fixture(t)
 const parent=await moveReview(store,'First')
 let child=await store.act({op:'create',title:'Second',dependencies:[parent.id]})
 await assert.rejects(store.act({op:'edit',id:parent.id,rev:parent.rev,dependencies:[child.id]}),/cycle/i)
 await assert.rejects(store.act({op:'move',id:child.id,rev:child.rev,status:'ready'}),/dependency/i)
 await assert.rejects(store.act({op:'close',settingsRev:0,id:parent.id,rev:parent.rev,summary:'Done',confirmed:false}),/confirm/i)
 await store.act({op:'close',settingsRev:0,id:parent.id,rev:parent.rev,summary:'Done',evidence:'Review',confirmed:true})
 child=await store.act({op:'move',id:child.id,rev:child.rev,status:'ready'})
 assert.equal(child.status,'ready')
 await store.settings({recording:true,readers:[],rev:0})
 assert.equal((await store.snapshot()).notes.length,0)
})
test('selected Markdown is masked and inert; export is exclusive and consent checked',async t=>{
 const {dir,store}=await fixture(t)
 await store.settings({recording:true,readers:['ses_fixture'],rev:0})
 await assert.rejects(store.importNote({settingsRev:1,name:'sample.md',text:'a',confirmed:false}),/confirm/i)
 const imported=await store.importNote({settingsRev:1,name:'sample.md',text:'## question\n\n[[danger]]\nsecret=abcdefghijk',confirmed:true})
 const matches=await store.search('question','ses_fixture')
 assert.equal(matches.length,0)
 const state=await store.snapshot()
 assert.match(state.notes[0].markdown,/    \[\[danger\]\]/);assert.doesNotMatch(state.notes[0].markdown,/abcdefghijk/)
 const vault=join(dir,'Agentic Brain');await mkdir(vault)
 await exportNote(store,vault,imported.id,true,1)
 assert.match(await readFile(join(vault,imported.file),'utf8'),/question/)
 await assert.rejects(exportNote(store,vault,imported.id,true,1),/exist/i)
 await store.settings({recording:false,readers:[],rev:1})
 await assert.rejects(exportNote(store,vault,imported.id,true,1),/recording/i)
})
