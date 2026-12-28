import test from 'node:test'
import assert from 'node:assert/strict'
import {spawn} from 'node:child_process'
import {once} from 'node:events'
import {lstat,mkdtemp,readFile,rm,rmdir,mkdir} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {Store,exportNote} from '../src/store.mjs'

async function fixture(t){
 const dir=await mkdtemp(join(tmpdir(),'opencode-claude-synthetic-'))
 t.after(()=>rm(dir,{recursive:true,force:true}))
 return {dir,store:new Store(join(dir,'state'))}
}
const body='MIIFAKEPEMBODYNOTAREALKEY'
for(const label of ['PRIVATE KEY','RSA PRIVATE KEY','EC PRIVATE KEY','OPENSSH PRIVATE KEY']){
 for(const complete of [true,false]){
  test('PEM: '+label+' '+(complete?'complete':'cut off'),async t=>{
   const {dir,store}=await fixture(t)
   await store.settings({recording:true,readers:['ses_synthetic'],rev:0})
   const text='Keep this heading\r\n-----BEGIN '+label+'-----\r\n'+body+
    (complete?'\r\n-----END '+label+'-----\r\nKeep this suffix':'')
   const imported=await store.importNote({name:'fixture.md',text,confirmed:true,settingsRev:1,share:true})
   const persisted=await readFile(join(store.dir,'board.json'),'utf8')
   const generated=await readFile(join(store.dir,'notes',imported.file),'utf8')
   const shared=(await store.search('fixture','ses_synthetic',1))[0].text
   const vault=join(dir,'Agentic Brain');await mkdir(vault)
   await exportNote(store,vault,imported.id,true,1)
   const exported=await readFile(join(vault,imported.file),'utf8')
   for(const output of [imported.text,persisted,generated,shared,exported]){
    assert.ok(!output.includes(body),'private-key body must not leave the masking path')
    assert.match(output,/\[redacted\]/)
    assert.match(output,/Keep this heading/)
    if(complete)assert.match(output,/Keep this suffix/)
   }
  })
 }
}
for(const [label,input,needle] of [
 ['bare Bearer','Bearer FAKEbearer123456789','FAKEbearer'],
 ['single-character bearer','Bearer X','Bearer X'],
 ['fine-grained GitHub PAT','github_pat_FAKEFAKEFAKEFAKEFAKE1234','github_pat_FAKE'],
 ['AWS identifier','AKIAFAKEFAKEFAKE1234','AKIAFAKE'],
 ['JSON password','{"password": "FAKEjsonpw99", "keep": "ordinary value"}','FAKEjsonpw99'],
 ['escaped JSON password',JSON.stringify({password:'FAKE JSON "quoted" tail',keep:'ordinary value'}),'FAKE JSON'],
]){
 test('secret: '+label,async t=>{
  const {dir,store}=await fixture(t)
  const card=await store.act({op:'create',title:'synthetic',description:input})
  assert.ok(!card.description.includes(needle),'secret must not survive')
  assert.match(card.description,/\[redacted\]/)
  if(label.includes('JSON'))assert.deepEqual(JSON.parse(card.description),{password:'[redacted]',keep:'ordinary value'})
  assert.ok(!(await readFile(join(store.dir,'board.json'),'utf8')).includes(needle))
 })
}

test('stale lock: actual killed fixture writer, no live override, documented offline recovery',{timeout:18000},async t=>{
 const {store}=await fixture(t)
 await store.act({op:'create',title:'first synthetic card'})
 const lock=join(store.dir,'.write-lock'), mod=new URL('../src/store.mjs',import.meta.url).href
 const child=spawn(process.execPath,['--input-type=module','-e',
  'const {Store}=await import(process.argv[1]);await new Store(process.argv[2]).locked(()=>new Promise(()=>{console.log("held");setInterval(()=>{},1000)}))',
  mod,store.dir],{stdio:['ignore','pipe','inherit'],windowsHide:true})
 const exited=once(child,'exit')
 try{
  const [output]=await Promise.race([once(child.stdout,'data'),exited.then(()=>{throw Error('Fixture writer exited early')})])
  assert.match(String(output),/held/)
  await assert.rejects(store.act({op:'create',title:'not while live'}),/Board busy/)
  assert.ok((await lstat(lock)).isDirectory())
  assert.equal((await store.snapshot()).cards.length,1)
 }finally{child.kill('SIGKILL');await exited}
 await assert.rejects(store.act({op:'create',title:'not before owner check'}),/offline write-lock recovery/i)
 assert.ok((await lstat(lock)).isDirectory())
 assert.equal((await store.snapshot()).cards.length,1)
 // All writers to this unique fixture are now known stopped; simulate only the documented owner step.
 await rmdir(lock)
 await store.act({op:'create',title:'after offline recovery'})
 assert.equal((await store.snapshot()).cards.length,2)
})
