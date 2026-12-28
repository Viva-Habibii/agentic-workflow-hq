'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {spawnSync}=require('node:child_process');
const {scope,inject,buildHookPlugin,state}=require('../src/extension.cjs');
const {openStore}=require('../src/core.cjs');
const root=path.join(__dirname,'..');
function fixture(t){
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'cursor-hq-host-'));
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  const work=path.join(dir,'work'),storage=path.join(dir,'global'),other=path.join(dir,'other');
  fs.mkdirSync(work);fs.mkdirSync(other);
  const global=path.join(storage,'workspaces-v1');
  const context={extensionPath:root,extensionUri:{},globalStorageUri:{fsPath:storage},subscriptions:[]};
  return {work,other,global,context,store:openStore(global,work)};
}
test('runtime scope is exactly one trusted, local workspace',t=>{
  const {work,other}=fixture(t), vscode={env:{},workspace:{isTrusted:true,workspaceFolders:[{uri:{scheme:'file',fsPath:work}}]}};
  assert.equal(scope(vscode),work);
  vscode.env.remoteName='ssh-remote';assert.equal(scope(vscode),null);
  vscode.env.remoteName=undefined;vscode.workspace.isTrusted=false;assert.equal(scope(vscode),null);
  vscode.workspace.isTrusted=true;vscode.workspace.workspaceFolders.push({uri:{scheme:'file',fsPath:other}});assert.equal(scope(vscode),null);
});
test('real packaged Cursor hook process saves scoped receipts only after explicit consent',t=>{
  const {work,other,global,context,store}=fixture(t);
  const plugin=path.join(buildHookPlugin(context,global,store),'agentic-hq-cursor-observation');
  const manifest=JSON.parse(fs.readFileSync(path.join(plugin,'.cursor-plugin','plugin.json'),'utf8'));
  const hooks=JSON.parse(fs.readFileSync(path.join(plugin,'hooks','hooks.json'),'utf8'));
  assert.equal(manifest.name,'agentic-hq-cursor-observation');
  assert.deepEqual(Object.keys(hooks.hooks),['beforeSubmitPrompt','stop']);
  const send=(rootPath,name,status,large=false)=>spawnSync(process.execPath,[path.join(plugin,'hook.cjs'),...(name==='beforeSubmitPrompt'?['--before']:[])],
    {encoding:'utf8',input:JSON.stringify({workspace_roots:[rootPath],hook_event_name:name,conversation_id:'native-shape-fixture',generation_id:'turn-1',status,prompt:large?'Z'.repeat(72000):'PRIVATE DO NOT RECORD'})});
  const first=send(work,'beforeSubmitPrompt');
  assert.equal(first.stdout.trim(),'{"continue":true}');assert.equal(first.status,0);
  assert.deepEqual(store.activity(),[]);
  store.setConsent('observe',true);
  assert.equal(send(other,'beforeSubmitPrompt').stdout.trim(),'{"continue":true}');
  assert.equal(send(work,'beforeSubmitPrompt','',true).stdout.trim(),'{"continue":true}');
  assert.deepEqual(store.activity(),[]);
  assert.equal(send(work,'beforeSubmitPrompt').stdout.trim(),'{"continue":true}');
  assert.equal(state(store).agents[0].status,'working');
  assert.equal(send(work,'stop','completed').stdout.trim(),'{}');
  assert.equal(state(store).agents[0].status,'idle');assert.deepEqual(store.brain().records,[]);
  const raw=fs.readdirSync(store.events).map(f=>fs.readFileSync(path.join(store.events,f),'utf8')).join('');
  assert.doesNotMatch(raw,/PRIVATE|native-shape-fixture|turn-1|prompt/);
});
test('entry point rejects unknown methods and direct done edit; explicit close requires native approval',async t=>{
  const {work,context,store}=fixture(t);
  const messages=[], callbacks=new Map();let confirm=false,nativePrompt=0;
  const panel={visible:true,webview:{cspSource:'mock-media',asWebviewUri:x=>x,postMessage:m=>{messages.push(m);return true},onDidReceiveMessage:fn=>{callbacks.set('rpc',fn);return {dispose(){}}}},onDidDispose:()=>({dispose(){}}),dispose(){this.visible=false},reveal(){}};
  const vscode={commands:{registerCommand:(name,fn)=>{callbacks.set(name,fn);return {dispose(){}}}}, workspace:{isTrusted:true,workspaceFolders:[{uri:{scheme:'file',fsPath:work}}],onDidChangeWorkspaceFolders:()=>({dispose(){}})},env:{},ViewColumn:{Active:1},Uri:{joinPath:(_uri,...p)=>p.join('/')},
    window:{createWebviewPanel:()=>panel,showWarningMessage:()=>{},showInformationMessage:()=>{nativePrompt++;return confirm?'Close as done':undefined}}};
  inject(vscode,context);t.after(()=>context.subscriptions.slice().reverse().forEach(x=>x.dispose()));
  await callbacks.get('agenticHqCursor.open')();
  assert.match(panel.webview.html,/connect-src 'none'/);assert.match(panel.webview.html,/frame-src 'none'/);
  const rpc=callbacks.get('rpc');
  await rpc({id:1,method:'filesystem/raw',arg:{path:work}});
  assert.equal(messages.length,0);
  await rpc({id:2,method:'board/create',arg:{title:'Entry-point test'}});
  const task=messages.at(-1).result;
  await rpc({id:3,method:'board/edit',arg:{id:task.id,status:'done'}});
  assert.equal(messages.at(-1).ok,false);
  await rpc({id:4,method:'board/close',arg:{id:task.id,evidence:'Fixture evidence'}});
  assert.equal(nativePrompt,1);assert.equal(store.tasks()[0].status,'backlog');
  confirm=true;store.setConsent('recording',true);
  await rpc({id:5,method:'board/close',arg:{id:task.id,evidence:'Fixture evidence'}});
  assert.equal(nativePrompt,2);assert.equal(store.tasks()[0].status,'done');
  assert.equal(store.brain().records[0].summary,'Fixture evidence');
  panel.visible=false;
  await rpc({id:6,method:'brain/read',arg:{}});
  assert.equal(messages.at(-1).id,5);
});
test('pinned renderer exports playable deterministic game engines and linked graph primitives',async ()=>{
  const m=await import('../media/office.mjs'),pin=m.newPinball(),pong=m.newMatch(2);
  assert.ok(pin.ready);const pre=pin.y;m.pinLaunch(pin);
  for(let i=0;i<90;i++)m.stepPinball(pin,1/120);
  assert.ok(Number.isFinite(pin.x)&&Number.isFinite(pin.y));
  assert.notEqual(pin.y,pre);
  m.windUp(pong);
  for(let i=0;i<60;i++)m.rally(pong,1/120,()=>0.37);
  assert.ok(pong.loaded>0);
  m.letGo(pong);assert.equal(pong.down,false);
  const g=m.brainGraph({port:true,records:[{id:'receipt',task:'card',agent:'Reviewer',project:'Project',title:'Verified'}]});
  assert.equal(g.nodes.find(n=>n.kind==='task').provenance,'local HQ board card');
  assert.equal(g.nodes.length,4);assert.equal(g.edges.length,3);
});

function reviewHost(t,options={}){
  const f=fixture(t),callbacks={},out=[];
  const panel={visible:true,webview:{cspSource:'fixture',asWebviewUri:x=>x,onDidReceiveMessage:cb=>(callbacks.rpc=cb,{dispose(){}}),postMessage:m=>out.push(m)},onDidDispose:()=>({dispose(){}}),dispose(){this.visible=false},reveal(){}};
  const v={commands:{registerCommand:(n,fn)=>(callbacks[n]=fn,{dispose(){}})},env:{},workspace:{isTrusted:true,workspaceFolders:[{uri:{scheme:'file',fsPath:f.work}}],onDidChangeWorkspaceFolders:()=>({dispose(){}})},ViewColumn:{Active:1},Uri:{joinPath:(_,n)=>n},window:{createWebviewPanel:()=>panel,showOpenDialog:async()=>[{scheme:'file',fsPath:options.file}],showInformationMessage:async(...args)=>{if(options.prompt)options.prompt(f);return args.at(-1)}}};
  const i=inject(v,f.context);let n=0;t.after(()=>{f.context.subscriptions.filter(x=>x.dispose).reverse().forEach(x=>x.dispose())});
  return {...f,async start(){await i.open('brain')},async rpc(method,arg={}){const id=++n;await callbacks.rpc({id,method,arg:JSON.parse(JSON.stringify(arg))});const response=out.find(m=>m.id===id);assert.ok(response,'expected an RPC response');return response}};
}
test('create card retains the evidence entered in the new-card form',async t=>{
  const h=reviewHost(t);await h.start();
  const x=await h.rpc('board/create',{title:'Original',evidence:'Requested by fixture owner'});
  assert.equal(x.result.history[0].evidence,'Requested by fixture owner');
});
test('board responses do not carry retained Brain receipt payloads after recording stops',async t=>{
  const h=reviewHost(t);await h.start();h.store.setConsent('recording',true);
  const c=h.store.addTask('Before rename');h.store.complete(c.id,'First outcome');h.store.reopen(c.id);h.store.changeTask(c.id,{title:'After rename'});h.store.setConsent('recording',false);
  const [row]=(await h.rpc('board/read')).result.tasks;
  assert.equal(row.title,'After rename');assert.equal(row.captures,undefined);assert.equal(row.lastClose,undefined);
  assert.equal((await h.rpc('board/edit',{id:c.id,project:'HQ'})).result.captures,undefined);
});
test('old native close confirmation cannot close a reopened cycle',async t=>{
  const opt={},h=reviewHost(t,opt);await h.start();h.store.setConsent('recording',true);const c=h.store.addTask('Cycle');
  opt.prompt=()=>{h.store.complete(c.id,'Another window');h.store.reopen(c.id)};
  const out=await h.rpc('board/close',{id:c.id});
  assert.notEqual(out.ok,true);assert.equal(h.store.tasks()[0].status,'ready');assert.equal(h.store.brain().records.length,1);
});
for(const action of ['import','export'])test('pending '+action+' confirmation expires when recording is stopped and restarted',async t=>{
  const opt={},h=reviewHost(t,opt);await h.start();h.store.setConsent('recording',true);
  const c=h.store.addTask('Example');h.store.complete(c.id,'Finished');
  opt.file=path.join(h.work,action==='import'?'chosen.md':'Agentic Brain');
  if(action==='import')fs.writeFileSync(opt.file,'# Example');else fs.mkdirSync(opt.file);
  opt.prompt=()=>{h.store.setConsent('recording',false);h.store.setConsent('recording',true)};
  await h.rpc('brain/'+action);
  if(action==='import')assert.equal(h.store.brain().imports.length,0);else assert.deepEqual(fs.readdirSync(opt.file),[]);
});
test('export confirmation binds to folder selected before the native prompt',async t=>{
  const opt={},h=reviewHost(t,opt);await h.start();h.store.setConsent('recording',true);const c=h.store.addTask('Only original folder authorized');h.store.complete(c.id,'OK');
  opt.file=path.join(h.work,'Agentic Brain');fs.mkdirSync(opt.file);
  opt.prompt=()=>{fs.renameSync(opt.file,opt.file+'-old');fs.mkdirSync(opt.file)};
  await h.rpc('brain/export');assert.deepEqual(fs.readdirSync(opt.file),[]);
});

test('project focus expands the selected local project, not just its hub',async()=>{
  const {brainGraph,brainLayout,brainFocusLayout}=await import('../media/office.mjs');
  const graph=brainGraph({port:true,records:[{id:'r1',task:'t1',title:'Real task',agent:'A',project:'One'},{id:'r2',task:'t2',title:'Other task',agent:'B',project:'Two'}]});
  const {ids}=brainFocusLayout(graph,brainLayout(graph),'project:One');
  assert.deepEqual([...ids].sort(),['project:One','task:t1','agent:A','note:r1'].sort());
});
test('a network-share file URI is not a local workspace',()=>{
  const v={env:{},workspace:{isTrusted:true,workspaceFolders:[{uri:{scheme:'file',authority:'fixture-machine',fsPath:'\\\\fixture-machine\\folder'}}]}};
  assert.equal(scope(v),null);
});
test('editing a selected source during import confirmation does not copy the replacement contents',async t=>{
  const opt={},h=reviewHost(t,opt);await h.start();h.store.setConsent('recording',true);
  opt.file=path.join(h.work,'selected.md');fs.writeFileSync(opt.file,'Original version');
  opt.prompt=()=>{fs.writeFileSync(opt.file,'Replacement contents not selected')};
  await h.rpc('brain/import');assert.deepEqual(h.store.brain().imports,[]);
});
test('stale board editor cannot overwrite a second owner edit',async t=>{
  const h=reviewHost(t);await h.start();const old=(await h.rpc('board/create',{title:'Old title'})).result;
  h.store.changeTask(old.id,{title:'Someone else updated'});
  const result=await h.rpc('board/edit',{id:old.id,revision:old.revision,title:'Stale draft'});
  assert.equal(result.ok,false);assert.equal(h.store.tasks()[0].title,'Someone else updated');
});

test('another window stopping recording invalidates the displayed Brain without polling',async t=>{
  const f=fixture(t);const updates=[];let p;
  const dispose=()=>({dispose(){}});
  const vscode={commands:{registerCommand:dispose},env:{},workspace:{isTrusted:true,workspaceFolders:[{uri:{scheme:'file',fsPath:f.work}}],onDidChangeWorkspaceFolders:dispose},ViewColumn:{Active:1},Uri:{joinPath:(_,n)=>n},window:{createWebviewPanel:()=>p}};
  p={visible:true,webview:{cspSource:'fixture',asWebviewUri:x=>x,postMessage:m=>{updates.push(m);return Promise.resolve(true)},onDidReceiveMessage:dispose},onDidDispose:dispose,dispose(){this.visible=false}};
  const x=inject(vscode,f.context);t.after(()=>f.context.subscriptions.slice().reverse().forEach(o=>o.dispose()));
  f.store.setConsent('recording',true);await x.open('brain');
  f.store.setConsent('recording',false);
  const until=Date.now()+1500;while(!updates.some(m=>m.policyChanged)&&Date.now()<until)await new Promise(r=>setTimeout(r,15));
  assert.ok(updates.some(m=>m.policyChanged),'visible panel must discard previous memory view when consent changes');
});

test('two-card lifecycle: ordinary finished and interrupted turns never complete cards; explicit closure persists once',async t=>{
  const h=reviewHost(t);await h.start();
  const {acceptHook}=require('../src/core.cjs');
  h.store.setConsent('observe',true);h.store.setConsent('recording',true);
  const a=(await h.rpc('board/create',{title:'First',assignee:'Reviewer'})).result;
  const b=(await h.rpc('board/create',{title:'Second',assignee:'Reviewer'})).result;
  for(const [generation_id,status] of [['turn1','completed'],['turn2','aborted']]){
    const common={generation_id,workspace_roots:[h.work],conversation_id:'ordinary-session'};
    assert.equal(acceptHook(h.store,{...common,hook_event_name:'beforeSubmitPrompt'}),true);
    assert.equal(acceptHook(h.store,{...common,hook_event_name:'stop',status}),true);
  }
  assert.equal(h.store.tasks().every(t=>t.status==='backlog'),true);assert.equal(h.store.brain().records.length,0);
  assert.equal((await h.rpc('board/close',{id:a.id,revision:a.revision,evidence:'Explicit owner decision'})).ok,true);
  const restored=openStore(h.global,h.work);
  assert.deepEqual(restored.brain().records.map(r=>r.task),[a.id]);
  const closed=(await h.rpc('board/read')).result.tasks.find(t=>t.id===a.id);
  await h.rpc('board/reopen',{id:a.id,revision:closed.revision});
  assert.deepEqual(restored.tasks().find(t=>t.id===a.id).history.map(e=>e.type),['created','closed','reopened']);
  assert.deepEqual(restored.tasks().find(t=>t.id===b.id).history.map(e=>e.type),['created']);
  assert.equal(restored.tasks().find(t=>t.id===b.id).status,'backlog');assert.equal(restored.brain().records.length,1);
});

test('host reports a committed card close with pending local Markdown and Brain recovers it',async t=>{
  const h=reviewHost(t);await h.start();h.store.setConsent('recording',true);
  const card=(await h.rpc('board/create',{title:'Accepted native confirmation'})).result;
  const write=fs.writeFileSync;let hit=false,closed;
  fs.writeFileSync=function(p,...args){
    if(!hit&&String(p).endsWith(card.id+'.md')){
      hit=true;throw Object.assign(Error('Simulated local note failure'),{code:'EIO'});
    }
    return write.call(this,p,...args);
  };
  try{closed=await h.rpc('board/close',{id:card.id,revision:card.revision,evidence:'Accepted evidence'})}
  finally{fs.writeFileSync=write}
  assert.ok(hit);assert.equal(closed.ok,true);assert.equal(closed.result.status,'done');assert.equal(closed.result.notePending,true);
  const data=(await h.rpc('brain/read')).result;
  assert.equal(data.records.length,1);assert.equal(data.records[0].task,card.id);assert.equal(data.localNotesPending,0);
  assert.match(fs.readFileSync(path.join(h.store.completions,card.id+'.md'),'utf8'),/Accepted evidence/);
});
