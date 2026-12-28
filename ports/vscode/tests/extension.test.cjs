'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs/promises');
const os=require('node:os');
const path=require('node:path');
const {fixture}=require('./mock-host.cjs');
async function backend(t,opts){
  const p=await fs.mkdtemp(path.join(os.tmpdir(),'ahq-vs-host-test-'));
  const x=fixture(p,path.resolve(__dirname,'..'),opts);
  t.after(async()=>{x.runtime.dispose();await fs.rm(p,{recursive:true,force:true});});
  await x.host.commands.executeCommand('agenticHqVs.open');
  await x.host.commands.executeCommand('agenticHqVs.board');
  return x;
}
const card={title:'Synthetic project task',description:'Fixture note content',assignee:'Builder',project:'Fixture',links:[],shared:true};
const cfg={enabled:true,agents:['default'],readers:['default'],titles:true,summary:true,workspace:false};
const toolSearch='agentic_hq_vscode_brain_search', toolRead='agentic_hq_vscode_brain_read';

test('native extension entry point registers distinct office, board, and read tools without live credentials',async t=>{
  const x=await backend(t);
  assert.equal(x.panels.size,2);
  assert.ok(x.panels.get('office').webview.html.includes('office-entry.mjs'));
  assert.ok(x.panels.get('board').webview.html.includes('board.mjs'));
  assert.ok(x.panels.get('office').webview.html.includes("connect-src 'none'"));
  assert.ok(x.panels.get('office').webview.html.includes("frame-src 'none'"));
  assert.equal(x.toolMap.size,2);
  const c=(await x.send('office','init')).capabilities;
  assert.equal(c.local,true);assert.equal(c.agentTelemetry,false);assert.equal(c.autoExport,false);
  assert.deepEqual((await x.send('office','rest','/state')).agents,[]);
  await assert.rejects(x.send('office','rest','https://external.invalid'),/unavailable/);
  await assert.rejects(x.send('office','native','unknown-command'),/Unsupported/);
  await x.send('office','native','runTask');
  assert.ok(x.nativeCommands.includes('workbench.action.tasks.runTask'));
});
test('actual command and board router require explicit close confirmation and retain audit',async t=>{
  const x=await backend(t);
  await x.send('office','rest','/agentic-brain/settings',{method:'POST',body:cfg});
  const create=await x.send('board','board','create',card);
  let c=create.cards[0];
  assert.equal(c.status,'todo');
  const no=await x.send('board','board','move',{id:c.id,rev:c.rev,to:'done'});
  assert.equal(no.cancelled,true);
  assert.equal((await x.send('office','rest','/agentic-brain')).records.length,0);
  x.confirmations.push('Mark Done');
  c=(await x.send('board','board','move',{id:c.id,rev:c.rev,to:'done'})).cards[0];
  assert.equal(c.status,'done');assert.equal(c.history.at(-1).kind,'owner-confirmed done');
  const brain=await x.send('office','rest','/agentic-brain');
  assert.equal(brain.records.length,1);assert.equal(brain.records[0].task,c.id);
  assert.equal(brain.records[0].agent,card.assignee);
  assert.equal(brain.records[0].provenance,'owner-confirmed local HQ Kanban completion');
  c=(await x.send('board','board','move',{id:c.id,rev:c.rev,to:'ready'})).cards[0];
  assert.equal(c.status,'ready');
  assert.equal((await x.send('office','rest','/agentic-brain')).records[0].status,'ready');
});
test('VS Code task lifecycle produces real scoped desk activity, never changes board completion',async t=>{
  const x=await backend(t);
  const e={task:{name:'Observed Local Task',scope:{uri:x.f}}},other={task:{name:'Other project',scope:{uri:{toString:()=>'file://different'}}}};
  await x.send('office','rest','/agentic-brain/settings',{method:'POST',body:cfg});
  await x.start.emit({execution:e});await x.start.emit({execution:other});
  const before=await x.send('office','rest','/state');
  assert.equal(before.agents.length,1);assert.equal(before.agents[0].source,'vscode-task');assert.equal(before.agents[0].status,'working');
  const id=before.agents[0].profile;
  await x.processEnd.emit({execution:e,exitCode:0});await x.end.emit({execution:e});
  const after=await x.send('office','rest','/state');
  assert.equal(after.agents[0].status,'idle');
  const desk=await x.send('office','rest','/desk/'+id);
  assert.ok(desk.details.some(s=>s.includes('exit code: 0')));
  assert.equal((await x.send('office','rest','/agentic-brain')).records.length,0);
});
test('Brain native language-model tools require current opt-in, scope, explicit per-call approval and current sharing',async t=>{
  const x=await backend(t),search=x.toolMap.get(toolSearch),read=x.toolMap.get(toolRead);
  const call=async(tool,input,token={})=>(await tool.invoke({input},token)).content[0].value;
  assert.match(await call(search,{query:'fixture'}),/off/);
  await x.send('office','rest','/agentic-brain/settings',{method:'POST',body:cfg});
  const c=(await x.send('board','board','create',card)).cards[0];
  x.confirmations.push('Mark Done');
  const done=(await x.send('board','board','move',{id:c.id,rev:c.rev,to:'done'})).cards[0];
  const r=(await x.send('office','rest','/agentic-brain')).records[0];
  assert.match(await call(search,{query:'fixture'}),/No .*shared/);
  x.confirmations.push('Allow once');
  assert.equal(JSON.parse(await call(search,{query:'fixture'})).result[0].id,r.id);
  x.confirmations.push('Allow once');
  assert.match(JSON.parse(await call(read,{id:r.id})).result.text,/Fixture note/);
  await x.send('board','board','edit',{id:done.id,rev:done.rev,fields:{...card,shared:false}});
  x.confirmations.push('Allow once');
  assert.equal(JSON.parse(await call(read,{id:r.id})).result,null);
  x.host.workspace.isTrusted=false;
  assert.match(await call(search,{query:'fixture'}),/trusted/);
  await assert.rejects(x.send('board','board','get'),/Workspace access changed/);
});
test('a recording revocation while model modal is open prevents any tool data from being returned',async t=>{
  const x=await backend(t);
  await x.send('office','rest','/agentic-brain/settings',{method:'POST',body:cfg});
  x.confirmations.push(async()=>{await x.send('office','rest','/agentic-brain/settings',{method:'POST',body:{...cfg,enabled:false}});return 'Allow once';});
  const r=await x.toolMap.get(toolSearch).invoke({input:{query:'fixture'}},{});
  assert.match(r.content[0].value,/consent changed|no longer authorized/);
});
test('untrusted, non-file, multi-root, and remote workspaces fail closed',async t=>{
  const x=await backend(t);
  const bad=[()=>{x.host.workspace.isTrusted=false;},()=>{x.host.workspace.isTrusted=true;x.host.env.remoteName='wsl';},()=>{delete x.host.env.remoteName;x.host.workspace.workspaceFolders.push({uri:x.f});},()=>{x.host.workspace.workspaceFolders.pop();x.host.workspace.workspaceFolders[0].uri={scheme:'other'};}];
  for(const set of bad){set();await assert.rejects(x.send('office','rest','/state'),/Workspace access changed/);}
});

test('native folder broker binds a reviewed note to its original path and scopes writes to one current permission',async t=>{
  const dir=await fs.mkdtemp(path.join(os.tmpdir(),'ahq-vs-vault-host-'));
  t.after(()=>fs.rm(dir,{recursive:true,force:true}));
  const dst=path.join(dir,'Agentic Brain');
  await fs.mkdir(dst);
  await fs.writeFile(path.join(dir,'selected.md'),'Fixture note\n\n![](https://fixture.invalid/never-load)');
  const x=await backend(t,{selectedFolder:dir});
  await x.send('office','rest','/agentic-brain/settings',{method:'POST',body:cfg});
  const gin=(await x.send('office','files','requestFolder','import')).folder;
  const selected=await x.send('office','files','readText',gin.id,'selected.md');
  await assert.rejects(x.send('office','rest','/agentic-brain/import',{method:'POST',body:{confirmed:true,title:'selected',text:'changed',readers:[]}}),/review/);
  await x.send('office','files','readText',gin.id,'selected.md');
  const imported=await x.send('office','rest','/agentic-brain/import',{method:'POST',body:{confirmed:true,title:'selected',text:selected.text,readers:['default'],related:null}});
  assert.equal(imported.imports.length,1);
  const {brainExportFiles}=await import('../media/office.mjs');
  const f=brainExportFiles(imported)[0],gout=(await x.send('office','files','requestFolder','export')).folder;
  const put=(v)=>x.send('office','files','writeText',gout.id,'Agentic Brain/'+f.name,v,{exclusive:true});
  assert.equal((await put(f.text)).ok,false);
  x.confirmations.push('Export new files');
  assert.equal(await x.send('office','native','beginExport',gout.id),true);
  assert.equal((await put('forged data')).ok,false);
  assert.equal((await put(f.text)).ok,true);
  assert.equal((await put(f.text)).error,'exists');
  assert.match(await fs.readFile(path.join(dst,f.name),'utf8'),/    !\[\]/);
  assert.equal(await fs.readFile(path.join(dir,'selected.md'),'utf8'),selected.text);
  await x.send('office','rest','/agentic-brain/settings',{method:'POST',body:{...cfg,enabled:false}});
  assert.equal((await put(f.text)).ok,false);
});
test('a permission epoch changed in another window cannot revive an already-open model modal',async t=>{
  const x=await backend(t);
  await x.send('office','rest','/agentic-brain/settings',{method:'POST',body:cfg});
  x.confirmations.push(async()=>{
    await x.send('office','rest','/agentic-brain/settings',{method:'POST',body:{...cfg,enabled:false}});
    await x.send('office','rest','/agentic-brain/settings',{method:'POST',body:cfg});
    return 'Allow once';
  });
  const r=await x.toolMap.get(toolSearch).invoke({input:{query:'fixture'}},{});
  assert.match(r.content[0].value,/consent changed/);
});
