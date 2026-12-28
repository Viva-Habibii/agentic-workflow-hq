// OpenCode-only adaptation of Claude's repro.mjs; call against a disposable checkout.
import {Store} from '../src/store.mjs'
import {mkdtemp,mkdir,rm,rmdir} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
const dir=await mkdtemp(join(tmpdir(),'opencode-claude-repro-'))
try{
 const store=new Store(join(dir,'state'))
 const BEGIN='-----BEGIN '+'PRIVATE KEY-----', END='-----END '+'PRIVATE KEY-----'
 const S={pem:BEGIN+'\nMIIFAKEFAKEBODY\n'+END,pemCut:BEGIN+'\nMIIFAKEFAKEBODY',bearer:'Bearer FAKEbearer123456789',json:'{"password": "FAKEjsonpw99"}',pat:'github_pat_FAKEFAKEFAKEFAKEFAKE1234',akia:'AKIAFAKEFAKEFAKE1234'}
 const probe={pem:'FAKEFAKEBODY',pemCut:'FAKEFAKEBODY',bearer:'FAKEbearer',json:'FAKEjsonpw',pat:'FAKEFAKEFAKE',akia:'AKIAFAKE'}
 const leaks=[]
 for(const [k,v] of Object.entries(S))if((await store.act({op:'create',title:'fixture',description:v})).description.includes(probe[k]))leaks.push(k)
 console.log('mask opencode     leaks:',leaks.join(',')||'-')
 const lock=join(store.dir,'.write-lock');await mkdir(lock)
 let guidance=false
 try{await store.settings({recording:true,readers:[],rev:0})}catch(e){guidance=/offline write-lock recovery/i.test(e.message);console.log('opencode stale lock:',e.message)}
 // One known fixture writer, already stopped: this is the owner-confirmed offline step.
 await rmdir(lock)
 const recovered=(await store.settings({recording:true,readers:[],rev:0})).recording
 console.log('owner-confirmed offline recovery:',recovered)
 if(leaks.length||!guidance||!recovered)process.exitCode=1
}finally{await rm(dir,{recursive:true,force:true})}
