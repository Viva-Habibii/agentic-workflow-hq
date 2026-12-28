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
  for(const label of ['','RSA ','EC ','OPENSSH ']){
    for(const complete of [true,false]){
      const k='-----BEGIN '+label+'PRIVATE KEY-----\nFAKEBODY123'+(complete?'\n-----END '+label+'PRIVATE KEY-----':'');
      const leak=s.addTask('t',{description:k}).description.includes('FAKEBODY');
      console.log('header "'+label+'PRIVATE KEY" '+(complete?'complete':'truncated')+' leaks -> cursor',leak);
      if(leak)process.exitCode=1;
    }
  }
}finally{fs.rmSync(tmp,{recursive:true,force:true});}
