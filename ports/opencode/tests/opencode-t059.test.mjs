import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtemp,readFile,rm} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {Store} from '../src/store.mjs'

const body='FICTIONAL_T059_PEM_BODY_NOT_A_KEY'
async function persistedDescription(t,description){
 const root=await mkdtemp(join(tmpdir(),'opencode-t059-'))
 t.after(()=>rm(root,{recursive:true,force:true}))
 const store=new Store(join(root,'state'))
 const created=await store.act({op:'create',title:'Synthetic T-059 fixture',description})
 const raw=await readFile(join(store.dir,'board.json'),'utf8')
 assert.ok(!raw.includes(body),'fictional private-key body must not be persisted')
 return JSON.parse(raw).cards.find(card=>card.id===created.id).description
}

for(const label of ['PRIVATE KEY','RSA PRIVATE KEY','EC PRIVATE KEY','OPENSSH PRIVATE KEY',
 'ENCRYPTED PRIVATE KEY','DSA PRIVATE KEY','FUTURE-ALGORITHM TYPE PRIVATE KEY']){
 for(const complete of [true,false]){
  test('T-059 persists redacted '+label+' ('+(complete?'complete':'cut off')+')',async t=>{
   const input='Keep heading\r\n-----BEGIN '+label+'-----\r\n'+body+
    (complete?'\r\n-----END '+label+'-----\r\nKeep suffix':'\r\nFictional remaining body')
   assert.equal(await persistedDescription(t,input),'Keep heading\n[redacted]'+
    (complete?'\nKeep suffix':''))
  })
 }
}

test('T-059 does not stop at a different private-key END label',async t=>{
 const input='Keep heading\n-----BEGIN DSA PRIVATE KEY-----\n'+body+
  '\n-----END EC PRIVATE KEY-----\nFictional remaining body\n'
 assert.equal(await persistedDescription(t,input),'Keep heading\n[redacted]')
})
