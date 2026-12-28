// Claude review repro.mjs, scoped to this port. The published method names are unchanged.
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import assert from 'node:assert/strict';
import {Store,redact} from '../companion/store.mjs';
import {Board} from '../companion/board.mjs';
const BEGIN='-----BEGIN PRIVATE KEY-----', END='-----END PRIVATE KEY-----';
const S={pem:BEGIN+'\nMIIFAKEFAKEBODY\n'+END,pemCut:BEGIN+'\nMIIFAKEFAKEBODY',bearer:'Bearer FAKEbearer123456789',json:'{"password": "FAKEjsonpw99"}',pat:'github_pat_FAKEFAKEFAKEFAKEFAKE1234',akia:'AKIAFAKEFAKEFAKE1234'};
const probe={pem:'FAKEFAKEBODY',pemCut:'FAKEFAKEBODY',bearer:'FAKEbearer',json:'FAKEjsonpw',pat:'FAKEFAKEFAKE',akia:'AKIAFAKE'};
const leaks=Object.entries(S).filter(([key,value])=>redact(value).includes(probe[key])).map(([key])=>key);
console.log('mask claude-code  leaks:',leaks.join(',')||'-');
assert.deepEqual(leaks,[]);
function ccCase(label,between){
  const home=fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(),'ahqr-cc-')));
  try{
    const store=new Store(home,home),b=new Board(store);
    store.configure({observe:false,brain:true,titles:false});
    let board=b.mutate({revision:0,action:'create',title:'x',description:'',depends:[]});
    const id=board.cards[0].id,write=store.writeRecord;
    try{
      store.writeRecord=()=>{throw Error('simulated disk full')};
      board=b.mutate({revision:board.revision,action:'close',id,evidence:'done it'});
    }finally{store.writeRecord=write}
    const notice=!!board.brainNotice;
    between(store,b,board,id);
    const made=b.reconcile(),count=store.notes().length;
    console.log('claude-code',label,'notice:',notice,'notes after Sync:',count,'made',made);
    assert.equal(notice,true);
    assert.equal(count,1);
    assert.equal(b.reconcile(),0);
  }finally{fs.rmSync(home,{recursive:true,force:true})}
}
ccCase('control',()=>{});
ccCase('reopen-before-sync',(s,b,board,id)=>b.mutate({revision:board.revision,action:'reopen',id,reason:'again'}));
ccCase('title-switch-before-sync',s=>s.configure({observe:false,brain:true,titles:true}));
