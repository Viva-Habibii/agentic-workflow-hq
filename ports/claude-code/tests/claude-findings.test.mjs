import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {redact,Store} from '../companion/store.mjs';
import {Board} from '../companion/board.mjs';

function fixture(t){
  const home=fs.mkdtempSync(path.join(os.tmpdir(),'cc-claude-findings-'));
  t.after(()=>fs.rmSync(home,{recursive:true,force:true}));
  const store=new Store(home,home);
  store.configure({observe:false,brain:true,titles:false});
  return {home,store,board:new Board(store)};
}
for(const type of ['','RSA ','EC ','OPENSSH ']){
  test('1: redacts complete and truncated '+type+'PRIVATE KEY in import and download',t=>{
    const {store}=fixture(t);
    for(const complete of [true,false]){
      const pem='Before\n-----BEGIN '+type+'PRIVATE KEY-----\nFAKEPEMFIXTURE123\nmore123'
        +(complete?'\n-----END '+type+'PRIVATE KEY-----\nAfter':'');
      const masked=redact(pem);
      const id=store.importNote({title:(complete?'Complete':'Truncated')+'.md',text:pem,confirmed:true});
      const note=store.notes().find(n=>n.id===id);
      assert.match(masked,/Before\n\[redacted\]/,(complete?'complete':'cut-off')+' private key');
      assert.doesNotMatch(note.text,/FAKEPEMFIXTURE123|more123/);
      assert.doesNotMatch(store.download(id),/FAKEPEMFIXTURE123|more123/);
      if(complete)assert.match(note.text,/\nAfter$/,'unrelated text after the end marker must survive');
    }
  });
}
test('2: masks JSON password values without removing neighboring fields',t=>{
  const {store}=fixture(t);
  const secret='FAKEjsonpw99\\"more';
  const text=JSON.stringify({password:secret,safe:'fixture text remains'});
  const id=store.importNote({title:'json.md',text,confirmed:true});
  assert.deepEqual(JSON.parse(store.notes().find(n=>n.id===id).text),{password:'[redacted]',safe:'fixture text remains'});
  assert.doesNotMatch(store.download(id),/FAKEjsonpw99/);
});

function createAndFailClose(store,board){
  const created=board.mutate({revision:0,action:'create',title:'Original task',description:'',depends:[]});
  const write=store.writeRecord;
  let saved;
  try{
    store.writeRecord=()=>{throw Error('fictional disk full')};
    saved=board.mutate({revision:created.revision,action:'close',id:'HQ-1',evidence:'First fictional proof.'});
  }finally{store.writeRecord=write}
  assert.equal(saved.cards[0].status,'done','owner close commits before note materializes');
  assert.match(saved.brainNotice,/Use Sync/);
  assert.equal(store.notes().length,0);
  return saved;
}
test('3a: failed publication survives reopen and has exactly one receipt after repeated Sync',t=>{
  const {home,store,board}=fixture(t);
  const saved=createAndFailClose(store,board);
  const peer=new Board(new Store(home,home));
  const reopen=peer.mutate({revision:saved.revision,action:'reopen',id:'HQ-1',reason:'More work'});
  assert.equal(reopen.cards[0].status,'ready');
  assert.equal(store.notes().length+peer.reconcile(),1);
  assert.equal(peer.reconcile(),0);
  assert.match(store.notes()[0].summary,/First fictional proof/);
  assert.equal(peer.brain().records[0].status,'ready');
  peer.mutate({revision:reopen.revision,action:'close',id:'HQ-1',evidence:'Second fictional proof.'});
  assert.equal(new Set(store.notes().map(n=>n.id)).size,2);
});
test('3b: titles preference does not invalidate a local receipt accepted under uninterrupted recording',t=>{
  const {home,store,board}=fixture(t);
  createAndFailClose(store,board);
  const old=store.consent().brainEpoch;
  store.configure({observe:false,brain:true,titles:true});
  assert.notEqual(store.consent().brainEpoch,old,'sensitive native/title/preview scope still rotates');
  const peer=new Board(new Store(home,home));
  assert.equal(peer.reconcile(),1);
  assert.equal(peer.reconcile(),0);
  assert.match(store.notes()[0].summary,/First fictional proof/);
});
test('3c: actual recording revocation explicitly announces cancelled pending local receipts and never revives them',async t=>{
  const {store,board}=fixture(t);
  const saved=createAndFailClose(store,board);
  const {start}=await import('../companion/server.mjs');
  const app=await start(store);
  t.after(()=>new Promise(r=>app.server.close(r)));
  const response=await fetch(app.base+'/api/config',{method:'POST',headers:{'X-AHQ-Session':app.secret,'Content-Type':'application/json'},
    body:JSON.stringify({revision:store.consent().revision,observe:false,brain:false,titles:false})});
  assert.equal(response.status,200);
  assert.match((await response.json()).brainNotice,/1 pending local completion note.*cancelled/i);
  assert.equal(board.reconcile(),0);
  store.configure({observe:false,brain:true,titles:false});
  assert.equal(board.reconcile(),0);
  assert.equal(store.notes().length,0);
  assert.equal(board.snapshot().cards[0].status,'done');
  assert.equal(board.snapshot().revision,saved.revision);
});

for(const kind of ['consent','board']){
  test('7: explicit recovery refuses live '+kind+' writer, then recovers identical lock after exit',async t=>{
    const {home,store,board}=fixture(t);
    const {spawn,spawnSync}=await import('node:child_process');
    const {once}=await import('node:events');
    const storeUrl=new URL('../companion/store.mjs',import.meta.url).href;
    const boardUrl=new URL('../companion/board.mjs',import.meta.url).href;
    const script=[
      "import fs from 'node:fs';",
      "import {Store} from "+JSON.stringify(storeUrl)+";",
      "import {Board} from "+JSON.stringify(boardUrl)+";",
      "const s=new Store("+JSON.stringify(home)+","+JSON.stringify(home)+");",
      "const b=new Board(s);",
      "fs.renameSync=()=>{fs.writeSync(1,'LOCKED\\n');Atomics.wait(new Int32Array(new SharedArrayBuffer(4)),0,0,30000);throw Error('fixture timed out')};",
      kind==='consent'?"s.configure({observe:true,brain:true,titles:false});":
        "b.mutate({revision:0,action:'create',title:'Uncommitted',description:'',depends:[]});"
    ].join('\n');
    const child=spawn(process.execPath,['--input-type=module','-e',script],{stdio:['ignore','pipe','pipe'],windowsHide:true});
    const exited=once(child,'exit');
    const invoke=()=>kind==='consent'?store.configure({observe:true,brain:true,titles:false}):
      board.mutate({revision:0,action:'create',title:'After recovery',description:'',depends:[]});
    const lock=kind==='consent'?path.join(store.root,'consent.lock'):board.lock;
    const cli=new URL('../companion/cli.mjs',import.meta.url);
    const {fileURLToPath}=await import('node:url');
    const recover=(confirm=true)=>spawnSync(process.execPath,[fileURLToPath(cli),'recover-lock','--data',home,'--project',home,'--lock',kind,
      ...(confirm?['--confirm']:[])],{encoding:'utf8',windowsHide:true});
    let live,missingConfirm,bytes;
    try{
      const [ready]=await Promise.race([once(child.stdout,'data'),exited.then(()=>{throw Error('writer exited early')})]);
      assert.match(String(ready),/^LOCKED/);
      bytes=fs.readFileSync(lock,'utf8');
      assert.throws(invoke,/progress/,'competing ordinary write must refuse');
      live=recover();
      assert.equal(fs.readFileSync(lock,'utf8'),bytes,'live lock was modified');
    }finally{
      if(child.exitCode===null&&child.signalCode===null)child.kill('SIGKILL');
      await exited;
    }
    assert.throws(invoke,/progress/,'verified old failure: dead writer still blocks ordinary writes');
    missingConfirm=recover(false);
    assert.notEqual(missingConfirm.status,0);
    assert.equal(fs.readFileSync(lock,'utf8'),bytes,'lock changed without owner confirmation');
    const dead=recover();
    assert.equal(dead.status,0,dead.stderr);
    assert.match(dead.stdout,/Recovered/i);
    assert.notEqual(live.status,0);
    assert.match(live.stderr,/alive|still running|cannot verify/i);
    const result=invoke();
    assert.equal(kind==='consent'?result.observe:result.cards[0].title,kind==='consent'?true:'After recovery');
  });
}
