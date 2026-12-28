// OpenCode-only adaptation of Claude's repro2.mjs; call against a disposable checkout.
import {Store} from '../src/store.mjs'
import {mkdtemp,rm} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
const dir=await mkdtemp(join(tmpdir(),'opencode-claude-repro2-'))
try{
 const store=new Store(join(dir,'state'))
 let any=false
 for(const label of ['','RSA ','EC ','OPENSSH '])for(const complete of [true,false]){
  const k='-----BEGIN '+label+'PRIVATE '+'KEY-----\nFAKEBODY123'+(complete?'\n-----END '+label+'PRIVATE '+'KEY-----':'')
  const leaks=(await store.act({op:'create',title:'fixture',description:k})).description.includes('FAKEBODY')
  any ||= leaks
  console.log('header "'+label+'PRIVATE KEY" '+(complete?'complete':'cut off')+' leaks -> opencode',leaks)
 }
 if(any)process.exitCode=1
}finally{await rm(dir,{recursive:true,force:true})}
