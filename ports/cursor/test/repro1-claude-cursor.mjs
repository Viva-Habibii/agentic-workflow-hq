// Cursor-only fixture adaptation of Claude's all-port repro. No new runtime API.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {createRequire} from 'node:module';
const req=createRequire(import.meta.url), root=process.argv[2]??path.join(import.meta.dirname,'..');
const tmp=fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(),'hq-cursor-claude-repro-')));
const {openStore,boardCard}=req(path.join(path.resolve(root),'src/core.cjs'));
try{
  const s=openStore(path.join(tmp,'storage'),tmp);
  const BEGIN='-----BEGIN '+'PRIVATE KEY-----',END='-----END '+'PRIVATE KEY-----';
  const S={pem:BEGIN+'\nMIIFAKEFAKEBODY\n'+END,pemCut:BEGIN+'\nMIIFAKEFAKEBODY',bearer:'Bearer FAKEbearer123456789',json:'{"password": "FAKEjsonpw99"}',pat:'github_pat_FAKEFAKEFAKEFAKEFAKE1234',akia:'AKIAFAKEFAKEFAKE1234'};
  const probe={pem:'FAKEFAKEBODY',pemCut:'FAKEFAKEBODY',bearer:'FAKEbearer',json:'FAKEjsonpw',pat:'FAKEFAKEFAKE',akia:'AKIAFAKE'};
  const leaks=[];
  for(const [k,v] of Object.entries(S))if(s.addTask('t',{description:v}).description.includes(probe[k]))leaks.push(k);
  console.log('mask cursor       leaks:',leaks.join(',')||'-');
  let t=s.addTask('h');for(let i=0;i<85;i++)t=s.changeTask(t.id,{evidence:'n'+i});
  const created=t.history.some(e=>e.type==='created'),trimmed=boardCard(t).historyTrimmed===true;
  console.log('cursor history length',t.history.length,'has created event:',created,'reports trim:',trimmed);
  const lock=path.join(s.area,'owner-write.lock');fs.mkdirSync(lock);
  let guidance=false;
  try{s.addTask('blocked while lock exists')}catch(e){guidance=/Copy Owner Lock Path/.test(e.message);console.log('cursor locked:',e.message);}
  if(!fs.existsSync(lock))throw Error('Expected no automatic stale recovery');
  // Proven offline synthetic state: this fixture is the lock creator and is not writing.
  fs.renameSync(lock,lock+'.fixture-backup');
  const recovered=s.addTask('after offline recovery').title==='after offline recovery';
  console.log('cursor offline rename recovered:',recovered,'owner guidance:',guidance);
  if(leaks.length||!created||!trimmed||!guidance||!recovered)process.exitCode=1;
}finally{fs.rmSync(tmp,{recursive:true,force:true});}
