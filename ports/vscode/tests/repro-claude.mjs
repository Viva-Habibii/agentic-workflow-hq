// VS Code-only adaptation of the Claude review repro.mjs. All inputs are fictional.
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import store from '../src/board-store.cjs';
import vault from '../src/vault.cjs';
const S={pem:'-----BEGIN PRIVATE KEY-----\nMIIFAKEFAKEBODY\n-----END PRIVATE KEY-----',
  pemCut:'-----BEGIN PRIVATE KEY-----\nMIIFAKEFAKEBODY',bearer:'Bearer FAKEbearer123456789',
  json:'{"password": "FAKEjsonpw99"}',pat:'github_pat_FAKEFAKEFAKEFAKEFAKE1234',akia:'AKIAFAKEFAKEFAKE1234'};
const probe={pem:'FAKEFAKEBODY',pemCut:'FAKEFAKEBODY',bearer:'FAKEbearer',json:'FAKEjsonpw',pat:'FAKEFAKEFAKE',akia:'AKIAFAKE'};
const leaks=Object.keys(S).filter(k=>store.mask(S[k]).includes(probe[k]));
console.log('mask vscode       leaks:',leaks.join(',')||'-');
assert.deepEqual(leaks,[]);
const root=await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(),'ahq-vs-review-repro-')));
try{
  const dest=path.join(root,'Agentic Brain');await fs.mkdir(dest);
  let calls=0,arm=false;
  const g=new vault.VaultGrants({pick:async()=>dest,active:()=>!arm||++calls<=2,approvedExport:async()=>true});
  const id=(await g.requestFolder('export')).folder.id,name='ahq-record-0123456789abcdef.md';
  arm=true;
  const first=await g.writeText(id,name,'FICTIONAL CONTENT',{exclusive:true});
  const filesAfterFirst=await fs.readdir(dest);arm=false;
  const retry=await g.writeText(id,name,'FICTIONAL CONTENT',{exclusive:true});
  console.log('vscode export',JSON.stringify({first,filesAfterFirst,retry}));
  assert.deepEqual({first,filesAfterFirst,retry},{first:{ok:false,error:'not-granted'},filesAfterFirst:[],retry:{ok:true}});
  const board=new store.BoardStore(path.join(root,'store'));await board.create({title:'Synthetic task'});
  await fs.writeFile(board.lock,'',{flag:'wx'}); // No live writer; emulates an abandoned lock.
  await assert.rejects(board.create({title:'Must not be committed'}),/Offline lock recovery/);
  await fs.rename(board.lock,board.lock+'.offline');
  assert.equal((await board.create({title:'After explicit recovery'})).title,'After explicit recovery');
  console.log('vscode lock: blocks until owner offline recovery, then writes resume');
}finally{await fs.rm(root,{recursive:true,force:true});}
