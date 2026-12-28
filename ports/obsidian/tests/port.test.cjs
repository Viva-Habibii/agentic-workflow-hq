'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const os=require('node:os');
const fs=require('node:fs/promises');
const path=require('node:path');
const C=require('../core');
const Module=require('node:module');
class TFile{constructor(path){this.path=path;}}
class TFolder{constructor(path){this.path=path;}}
class ItemView{}
class Plugin{}
class Notice{}
const old=Module._load;
Module._load=function(id,...rest){if(id==='obsidian')return {TFile,TFolder,ItemView,Plugin,Notice};return old.call(this,id,...rest)};
let V,HQ;
try{V=require('../vault');HQ=require('../main');}finally{Module._load=old;}
const act=(state,a)=>C.transact(state,a);
const make=(state,a={})=>act(state,{type:'new',title:'Build',...a});
const last=(s)=>s.cards.at(-1);
const mutate=(s,a)=>act(s,{id:last(s).id,rev:last(s).rev,...a});
const on=(s)=>act(s,{type:'recording',expected:s.rev,record:true,titles:true,summaries:true});
const close=(s,extra={})=>mutate(s,{type:'close',confirm:true,evidence:'work signed off',...extra});

test('real board starts empty; create, assign, move, review, close, reopen, archive, audit',()=>{
  let s=C.fresh();
  assert.equal(s.cards.length,0);assert.equal(Object.keys(C.statuses).length,8);
  s=act(s,{type:'person',name:'Reviewer'});s=make(s,{assignee:s.people[0].id,project:'Fictional'});
  const id=last(s).id;
  assert.match(id,/^hq-[a-f0-9-]{36}$/);
  assert.equal(last(s).status,'triage');
  for(const to of ['todo','ready','running','review'])s=mutate(s,{type:'move',to});
  assert.throws(()=>mutate(s,{type:'move',to:'done'}),/terminal/);
  assert.throws(()=>close(s,{confirm:false}),/Confirm/);
  assert.throws(()=>close(s,{evidence:''}),/must/);
  s=close(s);assert.equal(last(s).status,'done');assert.equal(s.records.length,0);
  s=mutate(s,{type:'reopen'});assert.equal(last(s).id,id);
  s=close(s);s=mutate(s,{type:'archive'});assert.equal(last(s).status,'archived');
  assert.deepEqual(C.historical(s,id).map(x=>x.event),['created','moved','moved','moved','moved','closed','reopened','closed','archived']);
});
test('stale revisions, assignment and missing block evidence cannot mutate',()=>{
  const s=make(C.fresh());
  assert.throws(()=>mutate(s,{type:'move',to:'running'}),/Assign/);
  assert.throws(()=>mutate(s,{type:'move',to:'blocked'}),/reason/);
  assert.throws(()=>mutate(s,{type:'edit',rev:0,title:'Changed'}),/changed/);
  assert.throws(()=>mutate(s,{type:'edit',title:'Changed',assignee:'not-a-person'}),/Unknown/);
  assert.equal(last(s).rev,1);
});
test('linked prerequisites block execution or completion and reject cycles',()=>{
  let s=make(C.fresh(),{title:'Parent'});const p=last(s);
  s=make(s,{title:'Child',depends:[p.id]});const child=last(s);
  assert.throws(()=>mutate(s,{type:'move',to:'ready'}),/prerequisite/);
  assert.throws(()=>close(s),/prerequisite/);
  assert.throws(()=>mutate(s,{id:p.id,rev:p.rev,type:'edit',title:'Parent',depends:[child.id]}),/cycle/);
  s=mutate(s,{id:p.id,rev:p.rev,type:'close',confirm:true,evidence:'completed parent'});
  s=mutate(s,{type:'move',to:'ready'});
  s=mutate(s,{id:p.id,rev:p.rev+1,type:'reopen'});
  assert.equal(last(s).status,'todo');assert.equal(s.history.at(-1).event,'dependency_wait');
});
test('manual break is reversible and does not fabricate telemetry',()=>{
  let s=act(C.fresh(),{type:'person',name:'Operator'});
  s=act(s,{type:'break',id:s.people[0].id});assert.equal(s.people[0].break,true);
  s=act(s,{type:'break',id:s.people[0].id});assert.equal(s.people[0].break,false);
});
test('Brain has no backfill, snapshots mask text and distinguish closures',()=>{
  let s=close(make(C.fresh(),{title:'old'}));s=on(s);
  assert.equal(s.records.length,0);
  s=make(s,{title:'Private owner test@example.test',project:'Project'});s=close(s,{evidence:'password=xyz\n![[remote]]'});
  assert.equal(s.records.length,1);assert.equal(s.records[0].agent,'Unassigned');
  const note=s.records[0].markdown;
  assert.match(note,/owner-confirmed/);assert.match(note,/password=\[masked\]\n    !\[\[remote\]\]/);assert.doesNotMatch(note,/test@example/);
  assert.throws(()=>close(s),/active/);
  s=mutate(s,{type:'reopen'});s=close(s);
  assert.notEqual(s.records[0].id,s.records[1].id);
  assert.equal(JSON.parse(JSON.stringify(s)).records.length,2);
  s=act(s,{type:'recording',expected:s.rev,record:false});
  assert.deepEqual(C.brainSnapshot(s),{records:[],imports:[],links:[]});assert.equal(s.records.length,2);
});
test('selected copy needs current consent, hides active Markdown, and has an actual card link',()=>{
  let s=make(on(C.fresh()));s=act(s,{type:'readScope',expected:s.rev,root:'Project Notes'});
  const note={type:'importCopy',expected:s.rev,confirm:true,title:'Note',text:'Second line\n<script>test</script>\n![[embed]]',related:last(s).id};
  assert.throws(()=>act(s,{...note,confirm:false}),/Review/);
  assert.throws(()=>act(s,{...note,expected:s.rev-1}),/Review/);
  s=act(s,note);assert.equal(s.imports[0].related,last(s).id);
  assert.match(s.imports[0].markdown,/\n    <script>test<\/script>\n    !\[\[embed\]\]/);
  assert.deepEqual(C.exportsFor(s),[]);
  s=act(s,{type:'exportScope',expected:s.rev,enabled:true});
  const file=C.exportsFor(s)[0];assert.match(file.name,/^ref-.*\.md$/);
  s=act(s,{type:'receipt',name:file.name});assert.deepEqual(C.exportsFor(s),[]);
});
test('generated Markdown links only real earlier completion records',()=>{
  let s=make(on(C.fresh()),{title:'Prerequisite'});
  s=close(s);const parent=last(s).id, link=s.records[0].id;
  s=close(make(s,{depends:[parent],title:'Follow-up'}));
  assert.ok(s.records[1].markdown.includes('[[Agentic Brain/'+link+'|Linked completion]]'));
  s=act(s,{type:'readScope',expected:s.rev,root:'Notes'});
  s=act(s,{type:'importCopy',expected:s.rev,confirm:true,title:'Selected',text:'[[outside]]',related:parent});
  assert.ok(s.imports[0].markdown.includes('[[Agentic Brain/'+link+'|Linked completion]]'));
  assert.ok(s.imports[0].markdown.includes('    [[outside]]'));
});
test('path validation rejects hidden traversal, absolutes, reserved devices and export tree',()=>{
  for(const p of ['../foo.md','Other/../note.md','.obsidian/x.md','C:/foo.md','/etc/foo.md','x/NUL.txt.md','dir\\foo.md','a//b.md','settings.json'])
    assert.throws(()=>C.notePath(p,true),Error,p);
  const s=on(C.fresh());assert.throws(()=>act(s,{type:'readScope',expected:s.rev,root:'x/Agentic Brain'}),/Generated/);
  assert.equal(C.notePath('Project Notes/review.v2.md',true),'Project Notes/review.v2.md');
});
test('state storage refuses unknown schema, serializes writes and keeps last saved copy on failure',async()=>{
  assert.throws(()=>new HQ.Store({},{}),/format/);
  const saved=[];
  const p={closed:false,saveData:async d=>{if(d.cards.some(c=>c.title==='throw'))throw Error('disk unavailable');saved.push(structuredClone(d));}};
  const store=new HQ.Store(p,null);
  await Promise.all([store.apply({type:'new',title:'One'}),store.apply({type:'new',title:'Two'})]);
  assert.deepEqual(saved.map(s=>s.cards.length),[1,2]);
  await assert.rejects(store.apply({type:'new',title:'throw'}),/disk unavailable/);
  assert.equal(store.value.cards.length,2);assert.deepEqual(store.value,new HQ.Store(p,saved[1]).value);
});
test('packaged entry registers actual native ItemView factory and command',async()=>{
  const p=new HQ();let factory, command, viewType, revealed, opened, count=0;
  const leaf={setViewState:async state=>{opened=state;},name:'fixture tab'};
  p.loadData=async()=>null;p.registerView=(type,f)=>{viewType=type;factory=f};
  p.addRibbonIcon=()=>{};p.addCommand=x=>{command=x;};
  p.app={workspace:{getLeavesOfType:()=>count++===0?[]:[leaf],getLeaf:where=>{assert.equal(where,'tab');return leaf},revealLeaf:async x=>{revealed=x;}}};
  await p.onload();await p.activate();assert.equal(opened.type,viewType);assert.equal(revealed,leaf);
  assert.ok(factory(leaf) instanceof ItemView);assert.equal(typeof command.callback,'function');
});
async function vault(t){
  // Windows Temp and macOS /var can resolve to aliased spellings: use canonical fixture root.
  const dir=await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(),'hq-ob-fixture-')));
  t.after(()=>fs.rm(dir,{recursive:true,force:true}));
  for(const n of ['Notes','Private','Agentic Brain'])await fs.mkdir(path.join(dir,n));
  const f='Notes/example.md';
  await fs.writeFile(path.join(dir,f),'Hello fictional board\n\n![[private]]');
  await fs.writeFile(path.join(dir,'Private','hidden.md'),'Do not read.');
  const objects=new Map([['Notes',new TFolder('Notes')],['Agentic Brain',new TFolder('Agentic Brain')],[f,new TFile(f)]]);
  const seen=[];return {dir,seen,objects,api:{adapter:{getBasePath:()=>dir},
      getAbstractFileByPath:p=>objects.get(p),read:async(file)=>{seen.push(file.path);return fs.readFile(path.join(dir,file.path),'utf8');}}};
}
test('actual temporary vault files: exact selected note only, never changed',async t=>{
  const v=await vault(t);
  const scope=await V.chooseReadScope(v.api,'Notes');
  assert.equal(scope,'Notes');
  await assert.rejects(V.readSelected(v.api,scope,'../Private/hidden.md',()=>true),/visible exact/);
  await assert.rejects(V.readSelected(v.api,scope,'./example.md',()=>true),/visible exact/);
  const note=await V.readSelected(v.api,scope,'example.md',()=>true);
  assert.equal(note.title,'example');assert.deepEqual(v.seen,['Notes/example.md']);
  assert.equal(await fs.readFile(path.join(v.dir,'Notes','example.md'),'utf8'),note.text);
});
test('real temp directory alias is rejected before read and cannot enable output',async t=>{
  const v=await vault(t);
  await fs.symlink(path.join(v.dir,'Private'),path.join(v.dir,'Notes','Alias'),process.platform==='win32'?'junction':'dir');
  v.objects.set('Notes/Alias',new TFolder('Notes/Alias'));v.objects.set('Notes/Alias/hidden.md',new TFile('Notes/Alias/hidden.md'));
  await assert.rejects(V.chooseReadScope(v.api,'Notes/Alias'),/Linked/);
  await assert.rejects(V.readSelected(v.api,'Notes','Alias/hidden.md',()=>true),/Linked/);
  assert.equal(v.seen.length,0);
  await fs.rmdir(path.join(v.dir,'Agentic Brain'));
  await fs.symlink(path.join(v.dir,'Private'),path.join(v.dir,'Agentic Brain'),process.platform==='win32'?'junction':'dir');
  await assert.rejects(V.enableOutput(v.api),/Linked/);
});
test('actual exclusive creation, filename fence and revoked permit preserve originals',async t=>{
  const v=await vault(t);
  await V.enableOutput(v.api);
  const f={name:'hq-abc-1.md',text:'created with consent'};
  await assert.rejects(V.writeExclusive(v.api,f,()=>false),/permission/);
  await assert.rejects(V.writeExclusive(v.api,{...f,name:'../Notes/example.md'},()=>true),/Invalid/);
  assert.equal((await V.writeExclusive(v.api,f,()=>true)).ok,true);
  assert.equal((await V.writeExclusive(v.api,{...f,text:'overwrite'},()=>true)).conflict,true);
  assert.equal(await fs.readFile(path.join(v.dir,'Agentic Brain',f.name),'utf8'),f.text);
});

test('Astra: a Blocked card awaiting a prerequisite still accepts a description edit',()=>{
  let s=make(on(C.fresh()),{title:'Source'});const prerequisite=last(s).id;
  s=make(s,{title:'Waiting',depends:[prerequisite]});s=mutate(s,{type:'move',to:'blocked',reason:'Waiting for source'});
  s=mutate(s,{type:'edit',title:'Waiting clarified',body:'New description',depends:[prerequisite]});
  assert.equal(last(s).status,'blocked');assert.equal(last(s).body,'New description');
  assert.throws(()=>close(s),/prerequisite/);
});
test('Astra: scoped read rechecks the current owner choice at the native dispatch boundary',async t=>{
  const v=await vault(t);let permitted=true;
  const orig=v.api.getAbstractFileByPath;
  v.api.getAbstractFileByPath=(p)=>{const f=orig(p);permitted=false;return f;};
  await assert.rejects(V.readSelected(v.api,'Notes','example.md',()=>permitted),/permission|scope/i);
  assert.deepEqual(v.seen,[]);
});
test('Astra: long selected-note confirmation records truncation and disclosed lengths',()=>{
  let s=on(C.fresh());s=act(s,{type:'readScope',root:'Notes',expected:s.rev});
  const x='a'.repeat(8200);s=act(s,{type:'importCopy',expected:s.rev,confirm:true,title:'Long note',text:x});
  const r=s.imports[0];assert.equal(r.text.length,8000);assert.equal(r.truncated,true);assert.equal(r.maskedLength,8200);
  assert.match(r.markdown,/8,?000 of 8,?200/);
});
test('Astra: every valid bounded reference with many short lines fits its own export format',async t=>{
  const v=await vault(t);let s=on(C.fresh());s=act(s,{type:'readScope',root:'Notes',expected:s.rev});
  s=act(s,{type:'importCopy',expected:s.rev,confirm:true,title:'Line log',text:('x\n').repeat(3999)+'z'});s=act(s,{type:'exportScope',expected:s.rev,enabled:true});
  const f=C.exportsFor(s)[0];assert.ok(f.text.length>18000);
  assert.deepEqual(await V.writeExclusive(v.api,f,()=>true),{ok:true});
  assert.equal(await fs.readFile(path.join(v.dir,'Agentic Brain',f.name),'utf8'),f.text);
});
test('Astra: completion is owner-only and reload/edit/reopen preserve unrelated cards and closure notes',()=>{
  let s=on(C.fresh());s=make(s,{title:'Unrelated'});const original=structuredClone(s.cards[0]);
  s=act(s,{type:'person',name:'Designer'});s=make(s,{title:'Task',assignee:s.people[0].id,project:'Demo'});
  s=mutate(s,{type:'edit',title:'Edited task',assignee:s.people[0].id,project:'Demo'});
  s=act(s,{type:'break',id:s.people[0].id});assert.equal(s.records.length,0);
  assert.throws(()=>act(s,{type:'turn-ended'}),/Unknown action/);
  s=close(s);const card=last(s).id; s=C.openState(JSON.parse(JSON.stringify(s)));
  assert.equal(s.records.length,1);assert.equal(s.records[0].task,card);
  s=mutate(s,{type:'reopen'});assert.equal(s.records.length,1);assert.deepEqual(s.cards[0],original);
});

test('Astra: later generated notes remain reachable if first 80 filenames are conflicts',()=>{
  let s=on(C.fresh());
  for(let i=0;i<81;i++)s=close(make(s,{title:'Fixture '+i}));
  s=act(s,{type:'exportScope',expected:s.rev,enabled:true});
  const first=C.exportsFor(s), next=C.exportsFor(s,first.at(-1).name);
  assert.equal(first.length,80);assert.equal(next[0].name,s.records[80].id+'.md');
  assert.equal(new Set(next.map(f=>f.name)).size,next.length);
});


for(const type of ['PRIVATE KEY','RSA PRIVATE KEY','EC PRIVATE KEY','OPENSSH PRIVATE KEY']){
  for(const complete of [true,false]){
    test('Claude 1: '+type+(complete?' complete':' truncated')+' is masked in both Brain paths',()=>{
      const key='-----BEGIN '+type+'-----\nFICTIONAL_KEY_BODY_ONLY\n'+(complete?'-----END '+type+'-----\nSafe suffix.':'');
      const text='Safe prefix.\n'+key;
      const safe='Safe prefix.\n[masked]'+(complete?'\nSafe suffix.':'');
      let s=close(make(on(C.fresh())),{evidence:text});
      assert.equal(s.records[0].summary,safe);
      assert.doesNotMatch(s.records[0].markdown,/FICTIONAL_KEY_BODY_ONLY|BEGIN .*PRIVATE KEY/);
      s=act(s,{type:'readScope',root:'Notes',expected:s.rev});
      s=act(s,{type:'importCopy',expected:s.rev,confirm:true,title:'Synthetic reference',text});
      assert.equal(s.imports[0].text,safe);
      assert.doesNotMatch(s.imports[0].markdown,/FICTIONAL_KEY_BODY_ONLY|BEGIN .*PRIVATE KEY/);
    });
  }
}


for (const [label,input,safe] of [
  ['one-character bare Bearer token','Bearer x','Bearer [masked]'],
  ['bare Bearer token','Note: Bearer FAKEbearer123456789, saved.','Note: Bearer [masked], saved.'],
  ['one-character JSON password','{"password": "x"}','{"password": "[masked]"}'],
  ['JSON password with whitespace and escaped quote',JSON.stringify({PASSWORD:'fictional with "quotes" and \\ slashes',scope:'sample'},null,2),'{\n  "PASSWORD": "[masked]",\n  "scope": "sample"\n}']
]){
  test('Claude 2: masks '+label,()=>{
    assert.equal(C.prepareNote(input).text,safe);
    const s=close(make(on(C.fresh())),{evidence:input});
    assert.equal(s.records[0].summary,safe);
  });
}


test('Claude 5: a partial disk write leaves no destination and the next export succeeds',async t=>{
  const v=await vault(t),folder=path.join(v.dir,'Agentic Brain');
  const note={name:'hq-claude-fixture-1.md',text:'Complete fictional note.'};
  const filename=path.join(folder,note.name);
  const realOpen=fs.open;
  const patched=t.mock.method(fs,'open',async (...args)=>{
    const h=await realOpen(...args);
    t.mock.method(h,'writeFile',async ()=>{
      await h.write('PARTIAL');
      throw Object.assign(Error('synthetic partial disk write'),{code:'EIO'});
    });
    return h;
  });
  await assert.rejects(V.writeExclusive(v.api,note,()=>true),/synthetic partial disk write/);
  patched.mock.restore();
  await assert.rejects(fs.stat(filename),{code:'ENOENT'});
  assert.deepEqual(await fs.readdir(folder),[]);
  assert.deepEqual(await V.writeExclusive(v.api,note,()=>true),{ok:true});
  assert.equal(await fs.readFile(filename,'utf8'),note.text);
});

test('Claude 5: a destination created during a staged write is never overwritten or removed',async t=>{
  const v=await vault(t),folder=path.join(v.dir,'Agentic Brain');
  const note={name:'hq-claude-fixture-2.md',text:'Complete fictional note.'};
  const filename=path.join(folder,note.name),realOpen=fs.open;
  t.mock.method(fs,'open',async (...args)=>{
    const h=await realOpen(...args),write=h.writeFile.bind(h);
    t.mock.method(h,'writeFile',async (...values)=>{
      if(args[0]!==filename)await fs.writeFile(filename,'existing independent note',{flag:'wx'});
      return write(...values);
    });
    return h;
  });
  const result=await V.writeExclusive(v.api,note,()=>true);
  assert.deepEqual(result,{ok:false,conflict:true});
  assert.equal(await fs.readFile(filename,'utf8'),'existing independent note');
  assert.deepEqual(await fs.readdir(folder),[note.name]);
});

test('Claude 5: revocation before publication leaves no file after staging',async t=>{
  const v=await vault(t),folder=path.join(v.dir,'Agentic Brain');
  let permission=true;
  const note={name:'hq-claude-fixture-3.md',text:'Complete fictional note.'};
  const realOpen=fs.open;
  t.mock.method(fs,'open',async (...args)=>{
    const h=await realOpen(...args),write=h.writeFile.bind(h);
    t.mock.method(h,'writeFile',async (...values)=>{
      const result=await write(...values);
      permission=false;
      return result;
    });
    return h;
  });
  await assert.rejects(V.writeExclusive(v.api,note,()=>permission),/permission/);
  assert.deepEqual(await fs.readdir(folder),[]);
});
