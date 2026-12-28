'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {mask}=require('../src/board-store.cjs');

for(const label of ['PRIVATE KEY','RSA PRIVATE KEY','EC PRIVATE KEY','OPENSSH PRIVATE KEY']){
  const header='-----BEGIN '+label+'-----',footer='-----END '+label+'-----';
  const body='FICTIONAL-KEY-BODY';
  test('mask complete '+label+' without losing following ordinary text',()=>{
    assert.equal(mask('before\n'+header+'\n'+body+'\n'+footer+'\nafter'),'before\n[REDACTED KEY]\nafter');
  });
  test('mask '+label+' cut off before its footer',()=>{
    assert.equal(mask('before\n'+header+'\n'+body),'before\n[REDACTED KEY]');
  });
}

test('mask a double-quoted JSON password while preserving the neighboring field',()=>{
  assert.equal(mask('{"password": "FICTIONAL-JSON-PASSWORD", "project":"Fixture"}'),'{"password": "[REDACTED]", "project":"Fixture"}');
});
test('mask a JSON credential containing escaped quotes and backslashes',()=>{
  const fixture=JSON.stringify({client_secret:'DEMO prefix "quoted" \\ tail',target:'alpha'});
  assert.deepEqual(JSON.parse(mask(fixture)),{client_secret:'[REDACTED]',target:'alpha'});
});

const fs=require('node:fs/promises'),os=require('node:os'),path=require('node:path');
const {VaultGrants}=require('../src/vault.cjs');
const out='ahq-record-0123456789abcdef.md';
async function exportFixture(t,active=()=>true){
  const root=await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(),'ahq-vs-claude-')));
  t.after(()=>fs.rm(root,{recursive:true,force:true}));
  const dest=path.join(root,'Agentic Brain');
  await fs.mkdir(dest);
  const grants=new VaultGrants({pick:async()=>dest,active,approvedExport:async()=>true});
  const id=(await grants.requestFolder('export')).folder.id;
  return {dest,target:path.join(dest,out),write:(value)=>grants.writeText(id,out,value,{exclusive:true})};
}
test('vault export after grant revocation leaves no empty conflict and permits a later authorized retry',async t=>{
  let calls=0,arm=false;
  const {dest,target,write}=await exportFixture(t,()=>!arm||++calls<=2);
  arm=true;
  const revoked=await write('Complete fictional note');
  arm=false;
  const afterRevoke=await fs.readdir(dest);
  const retry=await write('Complete fictional note');
  assert.deepEqual(revoked,{ok:false,error:'not-granted'});
  assert.deepEqual({afterRevoke,retry},{afterRevoke:[],retry:{ok:true}});
  assert.equal(await fs.readFile(target,'utf8'),'Complete fictional note');
});
test('vault export after an interrupted write leaves no partial conflict and permits retry',async t=>{
  const {dest,target,write}=await exportFixture(t);
  const open=fs.open;
  let fail=true;
  t.mock.method(fs,'open',async (file,flags,mode)=>{
    const f=await open(file,flags,mode);
    if(fail&&flags==='wx')t.mock.method(f,'writeFile',async()=>{
      await f.write('FICTIONAL PARTIAL');
      throw Object.assign(Error('Synthetic write failure'),{code:'EIO'});
    });
    return f;
  });
  assert.equal((await write('Complete fictional note')).ok,false);
  fail=false;
  const afterFailure=await fs.readdir(dest),retry=await write('Complete fictional note');
  assert.deepEqual({afterFailure,retry},{afterFailure:[],retry:{ok:true}});
  assert.equal(await fs.readFile(target,'utf8'),'Complete fictional note');
});
test('vault export conflict keeps the independently existing file byte-identical',async t=>{
  const {dest,target,write}=await exportFixture(t);
  const original=Buffer.from('Original fixture\n');
  await fs.writeFile(target,original,{flag:'wx'});
  assert.deepEqual(await write('New fictional note'),{ok:false,error:'exists'});
  assert.deepEqual(await fs.readFile(target),original);
  assert.deepEqual(await fs.readdir(dest),[out]);
});

const {BoardStore}=require('../src/board-store.cjs');
const {spawn}=require('node:child_process');
const {once}=require('node:events');
const card={title:'Fictional recovery fixture'};
async function boardFixture(t){
  const dir=await fs.mkdtemp(path.join(os.tmpdir(),'ahq-vs-lock-'));
  t.after(()=>fs.rm(dir,{recursive:true,force:true}));
  return new BoardStore(dir);
}
test('a stopped writer blocks writes until explicit offline lock recovery, preserving the board',async t=>{
  const board=await boardFixture(t);
  const original=await board.create(card);
  const child=spawn(process.execPath,['-e',
    "require('node:fs').openSync(process.argv[1],'wx');console.log('created');setInterval(()=>{},1000);",
    board.lock],{windowsHide:true});
  const ended=once(child,'close');
  t.after(async()=>{if(child.exitCode===null&&child.signalCode===null)child.kill();await ended;});
  assert.equal(await Promise.race([once(child.stdout,'data').then(([chunk])=>String(chunk).trim()),ended.then(()=>null)]),'created');
  child.kill();
  await ended;
  const previous=await fs.readFile(board.file);
  const blocked=await board.create({title:'Must not commit while locked'}).then(()=>'',e=>e.message);
  assert.deepEqual(await fs.readFile(board.file),previous);
  assert.equal((await fs.lstat(board.lock)).isFile(),true);
  // An owner renames only the lock after confirming this fixture writer has stopped.
  await fs.rename(board.lock,board.lock+'.offline');
  const newCard=await board.create({title:'After confirmed recovery'});
  assert.deepEqual((await board.read()).cards.map(c=>c.id),[original.id,newCard.id]);
  assert.match(blocked,/Offline lock recovery/);
});
test('a live writer remains exclusive and its lock is not removed by a peer',async t=>{
  const board=await boardFixture(t);
  let entered,release;
  const ready=new Promise(resolve=>{entered=resolve;}),held=new Promise(resolve=>{release=resolve;});
  const active=board.locked(async()=>{entered();await held;});
  await ready;
  try{
    const peer=new BoardStore(board.folder);
    await assert.rejects(peer.create(card),/storage is busy/);
    assert.equal((await fs.lstat(board.lock)).isFile(),true);
  }finally{
    release();
    await active;
  }
  assert.equal((await board.create(card)).title,card.title);
});
