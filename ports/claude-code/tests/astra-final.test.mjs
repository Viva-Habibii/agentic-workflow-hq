import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';import path from 'node:path';import os from 'node:os';
import {Store} from '../companion/store.mjs';
import {Board} from '../companion/board.mjs';
test('an immediately accepted close survives a second-window reopen before the first action responds',t=>{
 const home=fs.mkdtempSync(path.join(os.tmpdir(),'astra-hq-closure-'));
 t.after(()=>fs.rmSync(home,{recursive:true,force:true}));
 const store=new Store(home,home);store.configure({observe:false,brain:true,titles:false});
 const board=new Board(store),peer=new Board(store);
 board.mutate({revision:0,action:'create',title:'First',description:'',depends:[]});
 board.mutate({revision:1,action:'create',title:'Second',description:'',depends:[]});
 const second=board.snapshot().cards[1];
 const remove=fs.unlinkSync;let reopened=false,once=false;
 try{
   fs.unlinkSync=(file,...args)=>{
     const result=remove(file,...args);
     // At the first release of the board write lock after closure is stored,
     // model a second owner window promptly reopening the accepted card.
     if(file===board.lock&&!once&&board.read().cards[0].status==='done'){
       once=true;peer.mutate({revision:3,action:'reopen',id:'HQ-1',reason:'Follow-up'});reopened=true;
     }
     return result;
   };
   board.mutate({revision:2,action:'close',id:'HQ-1',evidence:'Owner checked the task.'});
 }finally{fs.unlinkSync=remove}
 assert.equal(reopened,true);
 const fresh=new Board(new Store(home,home));
 assert.equal(fresh.snapshot().cards[0].status,'ready');
 assert.deepEqual(fresh.snapshot().cards[1],second);
 assert.equal(fresh.store.notes().length,1);
 assert.equal(fresh.store.notes()[0].task,'HQ-1');
 assert.equal(fresh.reconcile(),0);
});
