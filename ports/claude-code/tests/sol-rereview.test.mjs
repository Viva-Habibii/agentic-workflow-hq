import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {Store} from '../companion/store.mjs';
import {start} from '../companion/server.mjs';

function fixture(t){
  const home=fs.mkdtempSync(path.join(os.tmpdir(),'sol-claude-rereview-'));
  t.after(()=>fs.rmSync(home,{recursive:true,force:true}));
  const s=new Store(home,home);s.configure({observe:true,brain:true,titles:false});
  return {home,s};
}
test('post-mask expansion cannot silently truncate different selected note tails or owner summary evidence',t=>{
  const {s,home}=fixture(t);
  const prefix='token: x\n'.repeat(640),first=prefix+'tail-A',second=prefix+'tail-B';
  assert.ok(first.length<8000&&second.length<8000);
  for(const text of [first,second])assert.throws(()=>s.importNote({title:'selected.md',text,confirmed:true}),/8,000/);
  assert.equal(s.notes().length,0);
  assert.equal(s.accept({hook_event_name:'TaskCompleted',session_id:'sample',task_id:'1',cwd:home}),true);
  const p=s.pending()[0];
  assert.throws(()=>s.confirm({key:p.key,confirmed:true,title:'Verified',summary:first}),/8,000/);
  assert.equal(s.notes().length,0);
  assert.equal(s.pending().length,1);
  const good=s.importNote({title:'selected.md',text:'token: x\nfinal tail',confirmed:true});
  assert.match(s.download(good),/    token: \[redacted\]\n    final tail\n$/);
});
test('manual export requires the grant from the clicked view, including after off/on',async t=>{
  const {s}=fixture(t);const app=await start(s);
  t.after(()=>new Promise(r=>app.server.close(r)));
  const id=s.importNote({title:'picked.md',text:'Fictional reference',confirmed:true});
  const old=s.consent().brainEpoch;
  s.configure({observe:false,brain:false,titles:false});
  s.configure({observe:false,brain:true,titles:false});
  const get=grant=>fetch(app.base+'/api/note/'+id,{headers:{'X-AHQ-Session':app.secret,...(grant?{'X-AHQ-Brain-Grant':grant}:{})}});
  assert.equal((await get(old)).status,409);
  assert.equal((await get(null)).status,409);
  const current=await get(s.consent().brainEpoch);
  assert.equal(current.status,200);
  assert.match(await current.text(),/Fictional reference/);
});
test('a permission revocation during note snapshot assembly yields no private notes or pending grant',t=>{
  const {s}=fixture(t);
  s.importNote({title:'fixture.md',text:'Owner reference',confirmed:true});
  const read=s.notes.bind(s);
  s.notes=()=>{const notes=read();s.configure({observe:true,brain:false,titles:false});return notes};
  const result=s.brain();
  assert.equal(result.enabled,false);
  assert.equal(result.grant,null);
  assert.deepEqual(result.imports,[]);
  assert.deepEqual(result.records,[]);
  assert.deepEqual(result.pending,[]);
});
test('owner metadata snapshot drops rows when another companion revokes while assembling them',t=>{
  const {home,s}=fixture(t);
  const peer=new Store(home,home);
  s.accept({hook_event_name:'SubagentStart',session_id:'sample',agent_id:'actor',agent_type:'Builder',cwd:home});
  assert.equal(s.observed().length,1);
  const read=fs.readFileSync;
  try{
    fs.readFileSync=(file,...args)=>{
      const result=read(file,...args);
      if(typeof file==='string'&&path.dirname(file)===s.eventDir)peer.configure({observe:false,brain:true,titles:false});
      return result;
    };
    assert.deepEqual(s.observed(),[]);
  }finally{fs.readFileSync=read}
});
test('note publication and consent writes cannot interleave across companion processes',t=>{
  const {home,s}=fixture(t);
  const peer=new Store(home,home);
  const link=fs.linkSync;let conflict=false;
  try{
    fs.linkSync=(src,dest)=>{
      if(path.dirname(dest)===s.noteDir){
        try{peer.configure({observe:true,brain:false,titles:false})}
        catch(e){if(e.status===409)conflict=true;else throw e}
      }
      return link(src,dest);
    };
    s.importNote({title:'fixture.md',text:'Owner consented evidence',confirmed:true});
  }finally{fs.linkSync=link}
  assert.equal(conflict,true,'revocation must not report success before an already-authorized publication finishes');
  assert.equal(peer.consent().brain,true);
  peer.configure({observe:true,brain:false,titles:false});
  assert.deepEqual(s.notes(),[]);
});
test('capture and consent cannot publish a raw metadata file after successful revocation',t=>{
  const {home,s}=fixture(t),peer=new Store(home,home);
  const rename=fs.renameSync;let conflict=false;
  try{
    fs.renameSync=(src,dest)=>{
      if(path.dirname(dest)===s.eventDir){
        try{peer.configure({observe:false,brain:true,titles:false})}
        catch(e){if(e.status===409)conflict=true;else throw e}
      }
      return rename(src,dest);
    };
    assert.equal(s.accept({hook_event_name:'SessionStart',session_id:'nativesample',cwd:home}),true);
  }finally{fs.renameSync=rename}
  assert.equal(conflict,true);
  peer.configure({observe:false,brain:true,titles:false});
  assert.deepEqual(s.observed(),[]);
});
test('a local reopen cannot interleave between checking a closure and publishing its note',async t=>{
  const {s}=fixture(t);
  const {Board}=await import('../companion/board.mjs'),board=new Board(s),peer=new Board(s);
  board.mutate({revision:0,action:'create',title:'First task',description:'',depends:[]});
  const link=fs.linkSync;let conflict=false;
  try{
    fs.linkSync=(src,dest)=>{
      if(path.dirname(dest)===s.noteDir){
        try{peer.mutate({revision:2,action:'reopen',id:'HQ-1',reason:'Review'});}
        catch(e){if(/progress/i.test(e.message))conflict=true;else throw e}
      }
      return link(src,dest);
    };
    board.mutate({revision:1,action:'close',id:'HQ-1',evidence:'Reviewed fictional change.'});
  }finally{fs.linkSync=link}
  assert.equal(conflict,true);
  assert.equal(board.read().cards[0].status,'done');
  peer.mutate({revision:2,action:'reopen',id:'HQ-1',reason:'Review'});
  assert.equal(s.notes().length,1);
  assert.equal(board.brain().records[0].status,'ready');
});
