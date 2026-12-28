'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'), os=require('node:os'), path=require('node:path');
const {spawnSync}=require('node:child_process');
const {openStore,boardCard}=require('../src/core.cjs');
function fixture(t){
  const dir=fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(),'hq-cursor-claude-')));
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  const ws=path.join(dir,'fixture-workspace'),data=path.join(dir,'fixture-storage');
  fs.mkdirSync(ws);
  return {dir,ws,data,store:openStore(data,ws)};
}
for(const type of ['PRIVATE KEY','RSA PRIVATE KEY','EC PRIVATE KEY','OPENSSH PRIVATE KEY']){
  for(const complete of [true,false]) test('finding 1: '+type+' '+(complete?'complete':'cut off')+' is masked in all Cursor note paths',t=>{
    const {dir,store}=fixture(t);
    const fakeBody='CURSORFICTIONALKEYBODY123';
    const value='Before\n-----BEGIN '+type+'-----\n'+fakeBody+
      (complete?'\n-----END '+type+'-----\nAfter':'');
    store.setConsent('recording',true);
    const task=store.addTask('Synthetic task',{description:value,evidence:value});
    store.complete(task.id,value);
    const file=path.join(dir,'Synthetic Reference.md');
    fs.writeFileSync(file,value);
    const reference=store.importNote(file,task.id);
    const exported=path.join(dir,'Agentic Brain');fs.mkdirSync(exported);
    assert.equal(store.exportNotes(exported).written,3);
    const persisted=JSON.stringify({tasks:store.tasks(),brain:store.brain(),reference});
    const md=[...fs.readdirSync(exported)].map(f=>fs.readFileSync(path.join(exported,f),'utf8')).join('\n');
    const local=[store.completions,path.join(store.area,'references')]
      .flatMap(d=>fs.readdirSync(d).filter(n=>n.endsWith('.md')).map(n=>fs.readFileSync(path.join(d,n),'utf8'))).join('\n');
    for(const result of [persisted,md,local]){
      assert.doesNotMatch(result,/CURSORFICTIONALKEYBODY|-----BEGIN /);
      assert.match(result,/\[masked\]/);
      if(complete)assert.match(result,/After/);
    }
    assert.equal(fs.readFileSync(file,'utf8'),value);
  });
}
test('finding 2: fictional quoted JSON password including escaped chars is masked before receipt creation',t=>{
  const {store}=fixture(t);
  store.setConsent('recording',true);
  const fake=JSON.stringify({password:'FAKEjsonpw99 "FAKEinnerQuote" \\FAKEinnerSlash',other:'harmless'});
  const task=store.addTask('Fixture',{description:fake,evidence:fake});
  const receipt=store.complete(task.id,fake);
  for(const v of [task.description,task.history[0].evidence,receipt.summary]){
    assert.doesNotMatch(v,/FAKEjsonpw|FAKEinner/);
    assert.deepEqual(JSON.parse(v),{password:'[masked]',other:'harmless'});
  }
});
test('finding 6: 85 updates preserve creation and disclose bounded history; legacy trimmed history is also disclosed',t=>{
  const {store,data,ws}=fixture(t);
  let task=store.addTask('History anchor');
  for(let i=0;i<85;i++)task=store.changeTask(task.id,{evidence:'fixture update '+i});
  const restored=openStore(data,ws), current=restored.tasks()[0];
  assert.equal(current.history.length,80);
  assert.equal(current.history[0].type,'created');
  assert.equal(current.history.at(-1).evidence,'fixture update 84');
  assert.equal(boardCard(current).historyTrimmed,true);
  const closed=restored.complete(task.id,'still operable');
  assert.equal(closed.status,'done');
  assert.equal(restored.reopen(task.id,'still operable').history[0].type,'created');
  const p=path.join(store.area,'cards',task.id+'.json'), old=JSON.parse(fs.readFileSync(p,'utf8'));
  delete old.historyTrimmed;old.history=old.history.slice(1);
  fs.writeFileSync(p,JSON.stringify(old));
  assert.equal(boardCard(restored.tasks()[0]).historyTrimmed,true);
});
test('finding 7: interrupted writer stays fail-closed, points to owner recovery, and resumes only after offline rename',t=>{
  const {store,data,ws}=fixture(t),lock=path.join(store.area,'owner-write.lock');
  const core=path.resolve(__dirname,'../src/core.cjs');
  const child=spawnSync(process.execPath,['-e',[
    'const fs=require("node:fs");',
    'const store=require('+JSON.stringify(core)+').openStore('+JSON.stringify(data)+','+JSON.stringify(ws)+');',
    'fs.renameSync=()=>process.exit(19);',
    'store.addTask("uncommitted synthetic task");'
  ].join('')],{encoding:'utf8'});
  assert.equal(child.status,19,child.stderr);
  assert.ok(fs.statSync(lock).isDirectory());
  assert.equal(store.tasks().length,0);
  assert.throws(()=>store.addTask('still blocked'),/Another HQ.*Copy Owner Lock Path/);
  assert.ok(fs.statSync(lock).isDirectory());
  // The disposable writer is verified exited. Emulate the documented owner's
  // offline rename; application code must never remove an uncertain lock.
  fs.renameSync(lock,lock+'.stale-test');
  assert.equal(store.addTask('resumed offline fixture').title,'resumed offline fixture');
  assert.ok(fs.statSync(lock+'.stale-test').isDirectory());
  assert.equal(fs.existsSync(lock),false);
});
test('finding 7 control: a contender never takes over while a live writer holds the lock',t=>{
  const {store,data,ws}=fixture(t),peer=openStore(data,ws),lock=path.join(store.area,'owner-write.lock');
  const rename=fs.renameSync;
  let checked=false;
  fs.renameSync=function(...args){
    try{
      assert.ok(fs.statSync(lock).isDirectory());
      assert.throws(()=>peer.addTask('second concurrent writer'),/Another HQ/);
      assert.ok(fs.statSync(lock).isDirectory());
      checked=true;
    }finally{fs.renameSync=rename;}
    return rename.apply(this,args);
  };
  try{store.addTask('live writer');}finally{fs.renameSync=rename;}
  assert.equal(checked,true);
  assert.deepEqual(store.tasks().map(t=>t.title),['live writer']);
});

test('finding 7: owner lock diagnostic needs copy confirmation and never modifies a live lock',async t=>{
  const {store,ws,data}=fixture(t),lock=path.join(store.area,'owner-write.lock');
  // Reuse the synthetic owner scope and a lock that the fixture continues to hold.
  const global=path.join(data,'extension-global'),storage=path.join(global,'workspaces-v1');
  const active=openStore(storage,ws),activeLock=path.join(active.area,'owner-write.lock');
  fs.mkdirSync(activeLock);
  const commands=new Map(),copied=[],warnings=[],prompts=[];
  let allowCopy=false;
  const v={
    env:{clipboard:{async writeText(value){copied.push(value);}}},
    workspace:{isTrusted:true,workspaceFolders:[{uri:{scheme:'file',fsPath:ws}}],onDidChangeWorkspaceFolders:()=>({dispose(){}})},
    commands:{registerCommand:(name,fn)=>{commands.set(name,fn);return {dispose(){}}}},
    window:{
      showWarningMessage(m){warnings.push(m);},
      showInformationMessage(m,opts,button){prompts.push({m,opts,button});return allowCopy?button:undefined;}
    }
  };
  const context={globalStorageUri:{fsPath:global},subscriptions:[]};
  require('../src/extension.cjs').inject(v,context);
  t.after(()=>context.subscriptions.slice().reverse().forEach(x=>x.dispose()));
  const ask=commands.get('agenticHqCursor.ownerLockPath');
  assert.equal(typeof ask,'function');
  await ask();assert.deepEqual(copied,[]);assert.equal(prompts.at(-1).button,'Copy path');
  assert.match(prompts.at(-1).opts.detail,/Never rename a live lock/);
  allowCopy=true;
  await ask();assert.deepEqual(copied,[activeLock]);assert.ok(fs.statSync(activeLock).isDirectory());
  fs.writeFileSync(path.join(activeLock,'unexpected-fixture.txt'),'do not change');
  await ask();assert.equal(copied.length,1);assert.match(warnings.at(-1),/not an empty HQ lock folder/);
  assert.equal(fs.readFileSync(path.join(activeLock,'unexpected-fixture.txt'),'utf8'),'do not change');
  assert.equal(fs.existsSync(lock),false);
});

test('assigned Bearer and complex JSON never persist or export synthetic marker tails',t=>{
 const d=fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(),'hq-cursor-astra-narrow-')));
 t.after(()=>fs.rmSync(d,{recursive:true,force:true}));
 const ws=path.join(d,'w'),data=path.join(d,'data');fs.mkdirSync(ws);
 const s=openStore(data,ws);s.setConsent('recording',true);
 const bearer='token: Bearer FAKEbearer123456789\nkeep text';
 const obj={password:'FAKE start, FAKE space "FAKE quote" \\FAKE slash',normal:'public sibling'};
 const json=JSON.stringify(obj);
 const a=s.addTask('Synthetic',{description:bearer+'\n'+json,evidence:bearer+'\n'+json});
 s.complete(a.id,bearer+'\n'+json);
 const f=path.join(d,'ref.md');fs.writeFileSync(f,bearer+'\n'+json);s.importNote(f,a.id);
 const out=path.join(d,'Agentic Brain');fs.mkdirSync(out);s.exportNotes(out);
 const gather=x=>fs.readdirSync(x).flatMap(n=>{let p=path.join(x,n);return fs.statSync(p).isDirectory()?gather(p):[fs.readFileSync(p,'utf8')]});
 const persisted=gather(s.area).join('\n')+'\n'+gather(out).join('\n');
 assert.doesNotMatch(persisted,/FAKEbearer|FAKE start|FAKE space|FAKE quote|FAKE slash/);
 assert.match(persisted,/public sibling/);assert.match(persisted,/keep text/);
 assert.deepEqual(JSON.parse(s.tasks()[0].description.split('\n').at(-1)),{password:'[masked]',normal:'public sibling'});
});
