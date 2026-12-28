'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs/promises');
const path=require('node:path');
const os=require('node:os');
const {BoardStore,brainData,queryShared}=require('../src/board-store.cjs');
const {VaultGrants,names}=require('../src/vault.cjs');
function input(fields={}){return {title:'Synthetic build',description:'Synthetic work only.',project:'Fixture',assignee:'Reviewer',links:[],shared:false,...fields};}
function config(overrides={}){return {enabled:true,agents:['default'],readers:[],titles:true,summary:true,workspace:false,...overrides};}
async function temp(t){const p=await fs.mkdtemp(path.join(os.tmpdir(),'ahq-vs-test-'));t.after(()=>fs.rm(p,{recursive:true,force:true}));return p;}
test('local board persists card identities, assignments, links and all audit transitions',async t=>{
  const p=await temp(t), b=new BoardStore(p);
  let c=await b.create(input()),d=await b.create(input({title:'Follow-up'}));
  const id=c.id;
  c=await b.edit(c.id,c.rev,input({title:'Updated title',assignee:'Engineer',links:[d.id]}));
  for(const to of ['ready','running','blocked','review']){
    ({card:c}=await b.move(c.id,c.rev,to));
    assert.equal(c.status,to);
  }
  await assert.rejects(b.move(c.id,c.rev,'done'),/explicit/);
  ({card:c}=await b.move(c.id,c.rev,'done',true));
  assert.equal((await b.read()).records.length,0);
  ({card:c}=await b.move(c.id,c.rev,'archived'));
  ({card:c}=await b.move(c.id,c.rev,'ready'));
  const after=(await new BoardStore(p).read()).cards[0];
  assert.equal(after.id,id);assert.equal(after.assignee,'Engineer');assert.deepEqual(after.links,[d.id]);assert.equal(after.status,'ready');
  assert.deepEqual(after.history.map(e=>e.kind),['created','edited','moved','moved','moved','moved','owner-confirmed done','archived','reopened']);
  assert.deepEqual(after.history.map(e=>e.seq),[1,3,4,5,6,7,8,9,10]);
});
test('concurrent writer lock and optimistic card revision prevent stale overwrite and duplicate Done',async t=>{
  const p=await temp(t),a=new BoardStore(p),b=new BoardStore(p);
  await a.configure(config());
  const [c,d]=await Promise.all([a.create(input()),b.create(input({title:'Second'}))]);
  assert.notEqual(c.id,d.id);
  const result=await Promise.allSettled([a.move(c.id,c.rev,'done',true),b.move(c.id,c.rev,'done',true)]);
  assert.equal(result.filter(r=>r.status==='fulfilled').length,1);
  assert.match(result.find(r=>r.status==='rejected').reason.message,/changed/);
  const s=await b.read();assert.equal(s.cards.length,2);assert.equal(s.records.length,1);
});
test('invalid transitions, unknown links, and self links cannot modify board',async t=>{
  const b=new BoardStore(await temp(t)),c=await b.create(input());
  await assert.rejects(b.move(c.id,c.rev,'archived'),/explicit/);
  await assert.rejects(b.move(c.id,c.rev,'__proto__'),/Invalid/);
  await assert.rejects(b.edit(c.id,c.rev,input({links:[c.id]})),/Invalid linked/);
  await assert.rejects(b.edit(c.id,c.rev,input({links:['absent']})),/Invalid linked/);
  assert.deepEqual((await b.read()).cards,[c]);
});
test('reopen preserves proven past completion, second explicit close is a new receipt',async t=>{
  const p=await temp(t),b=new BoardStore(p);
  await b.configure(config());
  let c=await b.create(input({description:'api_key=abcdefghijklm123456\n![](https://secret.invalid/image.png)'}));
  const one=await b.move(c.id,c.rev,'done',true);c=one.card;
  assert.match(one.record.summary,/\[REDACTED\]/);assert.doesNotMatch(one.record.summary,/abcdefgh/);
  assert.ok((await fs.readFile(path.join(p,'brain',one.record.id+'.md'),'utf8')).includes('    ![](https://'));
  ({card:c}=await b.move(c.id,c.rev,'ready'));
  assert.equal(brainData(await b.read()).records[0].status,'ready');
  const two=await b.move(c.id,c.rev,'done',true);
  assert.notEqual(two.record.id,one.record.id);
  assert.equal(brainData(await b.read()).records.length,2);
});
test('Brain never backfills and only records opted-in content',async t=>{
  const b=new BoardStore(await temp(t));
  const old=await b.create(input());
  await b.move(old.id,old.rev,'done',true);
  await assert.rejects(b.configure(config({backfill:true})),/unavailable/);
  await b.configure(config({titles:false,summary:false}));
  let c=await b.create(input({title:'Do not share title',description:'Do not record this'}));
  await b.move(c.id,c.rev,'done',true);
  let s=await b.read();
  assert.equal(s.records.length,1);assert.equal(s.records[0].title,'');assert.equal(s.records[0].summary,'');
  await b.configure(config({enabled:false}));
  s=await b.read();assert.equal(s.records.length,1);assert.deepEqual(brainData(s).records,[]);
});
test('LM search and exact-ID read are bounded by workspace opt-in and current card share',async t=>{
  const b=new BoardStore(await temp(t));
  await b.configure(config({readers:['default']}));
  const a=await b.create(input({title:'Synthetic shared',shared:true})), c=await b.create(input({title:'Synthetic private'}));
  const r=(await b.move(a.id,a.rev,'done',true)).record, privateRecord=(await b.move(c.id,c.rev,'done',true)).record;
  assert.deepEqual(queryShared(await b.read(),'search',{query:'synthetic'}).map(v=>v.id),[r.id]);
  assert.equal(queryShared(await b.read(),'read',{id:privateRecord.id}),null);
  const latest=(await b.read()).cards[0];
  await b.edit(latest.id,latest.rev,input({title:'Synthetic shared',shared:false}));
  assert.equal(queryShared(await b.read(),'read',{id:r.id}),null);
  await b.configure(config({readers:[]}));
  assert.throws(()=>queryShared({brain:{enabled:true,readers:false}},'search',{query:'a'}),/not enabled/);
});
test('selected note import requires exact reviewed content; copied Markdown stays inert',async t=>{
  const p=await temp(t),b=new BoardStore(p);
  await b.configure(config({readers:['default']}));
  const proof={title:'Reference',text:'one\n\n![](https://fixture.invalid)\n<iframe>\npassword=letmein123'};
  await assert.rejects(b.importNote(proof,{confirmed:true,title:proof.title,text:'substituted',readers:[]}),/review/);
  const d=await b.importNote(proof,{confirmed:true,title:proof.title,text:proof.text,readers:[],related:null});
  assert.equal(d.imports.length,1);assert.match(d.imports[0].text,/\[REDACTED\]/);
  const md=await fs.readFile(path.join(p,'brain',d.imports[0].id+'.md'),'utf8');
  assert.ok(md.includes('    one\n    \n    ![]'));assert.ok(md.includes('\n    <iframe>'));
  assert.equal(queryShared(await b.read(),'read',{id:d.imports[0].id}),null);
});
test('vault chooser, exact read, single-use proof and traversal protection',async t=>{
  const p=await temp(t);await fs.mkdir(path.join(p,'notes'));await fs.writeFile(path.join(p,'notes','one.md'),'A safe selected reference');
  let live=true;const v=new VaultGrants({pick:async()=>p,active:()=>live,approvedExport:async()=>false});
  const g=(await v.requestFolder('import')).folder.id;
  assert.deepEqual(await v.readText(g,'notes/one.md'),{ok:true,text:'A safe selected reference'});
  assert.equal(v.takeProof().text,'A safe selected reference');assert.equal(v.takeProof(),null);
  for(const x of ['../one.md','notes\\one.md','/one.md','notes/.hidden.md','notes/one.md:ads','notes/CON.md','notes/one.md ','notes/a//b.md','notes/one.txt'])
    assert.equal((await v.readText(g,x)).ok,false,x);
  live=false;assert.deepEqual(v.folders(),[]);assert.equal((await v.readText(g,'notes/one.md')).ok,false);
});
test('Windows alternate names, absolute paths, and hidden path components fail closed',()=>{
  for(const v of ['NUL.md','COM¹.md','LPT2.md','a/.hidden/b.md','C:/x.md','a/AUX.foo.md','a/x.md.','./x.md','/x.md','x\\y.md','x.md:stream'])assert.throws(()=>names(v));
  assert.deepEqual(names('notes/One Example.md'),['notes','One Example.md']);
});
test('vault exports only recomputed authorized exact bytes in dedicated folder, exclusive and never overwrites',async t=>{
  const p=await temp(t);const dest=path.join(p,'Agentic Brain');await fs.mkdir(dest);
  const name='ahq-note-0123456789abcdef.md';let approved=true;
  const v=new VaultGrants({pick:async()=>p,active:()=>true,approvedExport:async(_,n,body)=>approved&&n===name&&(body===undefined||body==='expected')});
  const g=(await v.requestFolder('export')).folder.id,prefix='Agentic Brain/';
  assert.equal((await v.stat(g,'Agentic Brain')).isDirectory,true);
  assert.equal((await v.writeText(g,prefix+name,'other',{exclusive:true})).ok,false);
  assert.equal((await v.writeText(g,name,'expected',{exclusive:true})).ok,false);
  assert.equal((await v.writeText(g,prefix+name,'expected',{})).ok,false);
  assert.equal((await v.writeText(g,prefix+name,'expected',{exclusive:true})).ok,true);
  assert.equal((await v.writeText(g,prefix+name,'expected',{exclusive:true})).error,'exists');
  assert.equal(await fs.readFile(path.join(dest,name),'utf8'),'expected');
  approved=false;
  assert.equal((await v.readText(g,prefix+name)).ok,false);
  assert.equal(v.release(g),true);
  assert.equal((await v.writeText(g,prefix+name,'expected',{exclusive:true})).ok,false);
});
test('in-scope directory junction is not accepted by read or export broker',async t=>{
  const p=await temp(t);const real=path.join(p,'real');
  await fs.mkdir(real);await fs.writeFile(path.join(real,'one.md'),'not an approved actual path');
  await fs.symlink(real,path.join(p,'Agentic Brain'),'junction');
  const v=new VaultGrants({pick:async()=>p,active:()=>true,approvedExport:async()=>true});
  assert.equal((await v.requestFolder('export')).ok,false);
  const g=(await v.requestFolder('import')).folder.id;
  assert.equal((await v.readText(g,'Agentic Brain/one.md')).ok,false);
  await fs.symlink(real,path.join(p,'linked'),'junction');
  assert.equal((await v.readText(g,'linked/one.md')).ok,false);
});
