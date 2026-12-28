'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs/promises'),os=require('node:os'),path=require('node:path');
const {fixture}=require('./mock-host.cjs');
const {BoardStore}=require('../src/board-store.cjs');
const {VaultGrants}=require('../src/vault.cjs');
const cfg={enabled:true,agents:['default'],readers:['default'],titles:true,summary:true};
const card={title:'Fixture',description:'one',project:'P',assignee:'A',shared:false};
async function setup(t,opts={}) {
  const root=await fs.mkdtemp(path.join(os.tmpdir(),'ahq-review-')),dest=path.join(root,'Agentic Brain');
  t.after(()=>fs.rm(root,{recursive:true,force:true}));await fs.mkdir(dest);
  const x=fixture(root,path.resolve(__dirname,'..'),{selectedFolder:root,...opts});
  t.after(()=>x.runtime.dispose());
  await x.runtime.open('office');await x.runtime.open('board');
  const settings=body=>x.send('office','rest','/agentic-brain/settings',{method:'POST',body});
  await settings(cfg);
  const getGrant=async kind=>(await x.send('office','files','requestFolder',kind)).folder.id;
  const start=async()=>{const g=await getGrant('export');x.confirmations.push('Export new files');assert.equal(await x.send('office','native','beginExport',g),true);return g;};
  return {x,root,dest,settings,start,getGrant};
}
test('review: cross-window consent change while validating export stops queued file',async t=>{
  let peer;
  const {x,root,dest,start}=await setup(t,{exporter:async()=>{await peer.configure({...cfg,enabled:false});return true;}});
  const [id]=await fs.readdir(path.join(root,'vscode-workspaces'));peer=new BoardStore(path.join(root,'vscode-workspaces',id));
  const g=await start(),name='ahq-note-0123456789abcdef.md';
  const put=await x.send('office','files','writeText',g,'Agentic Brain/'+name,'fixture',{exclusive:true});
  assert.equal(put.ok,false);assert.deepEqual(await fs.readdir(dest),[]);
});
test('review: replacing the selected directory invalidates its grant without reading or writing the replacement',async t=>{
  const {root,dest}=await setup(t);const v=new VaultGrants({pick:async()=>root,active:()=>true,approvedExport:async()=>true});
  const g=(await v.requestFolder('export')).folder.id;
  await fs.rename(dest,dest+'-original');await fs.mkdir(dest);
  assert.equal((await v.writeText(g,'Agentic Brain/ahq-note-0123456789abcdef.md','fixture',{exclusive:true})).ok,false);
  assert.deepEqual(await fs.readdir(dest),[]);
});
test('review: export authorization applies to eligible later batches, not absolute position 1-80',async t=>{
  const {x,root,start}=await setup(t);const [id]=await fs.readdir(path.join(root,'vscode-workspaces'));
  const b=new BoardStore(path.join(root,'vscode-workspaces',id));
  for(let i=0;i<41;i++){const c=await b.create({...card,title:'Card '+i});await b.move(c.id,c.rev,'done',true);}
  const {brainExportFiles}=await import('../media/office.mjs');const all=brainExportFiles(await x.send('office','rest','/agentic-brain'));assert.ok(all.length>80);
  const f=all[80],g=await start();
  assert.equal((await x.send('office','files','writeText',g,'Agentic Brain/'+f.name,f.text,{exclusive:true})).ok,true);
});
test('review: a preview made before a recording off/on cycle cannot be imported afterward',async t=>{
  const {x,root,settings,getGrant}=await setup(t);await fs.writeFile(path.join(root,'sample.md'),'test data');
  const g=await getGrant('import');assert.equal((await x.send('office','files','readText',g,'sample.md')).ok,true);
  await settings({...cfg,enabled:false});await settings(cfg);
  await assert.rejects(x.send('office','rest','/agentic-brain/import',{method:'POST',body:{title:'sample',text:'test data',readers:[],confirmed:true}}));
  assert.deepEqual((await x.send('office','rest','/agentic-brain')).imports,[]);
});
test('review: editable description is represented in card audit',async t=>{
  const {x}=await setup(t);const c=(await x.send('board','board','create',card)).cards[0];
  const changed=(await x.send('board','board','edit',{id:c.id,rev:c.rev,fields:{...card,description:'two'}})).cards[0];
  assert.deepEqual(changed.history.at(-1).fields,['description']);
});
test('review: a successfully reviewed 12000-character reference retains its tail',async t=>{
  const {x,root,getGrant}=await setup(t);const text='a'.repeat(11990)+'ENDMARKER';
  await fs.writeFile(path.join(root,'big.md'),text);const g=await getGrant('import');
  assert.equal((await x.send('office','files','readText',g,'big.md')).text,text);
  const brain=await x.send('office','rest','/agentic-brain/import',{method:'POST',body:{confirmed:true,title:'big',text,readers:[]}});
  assert.equal(brain.imports[0].text.endsWith('ENDMARKER'),true);
});

test('review: native status bar can appear on first workspace startup without first running a command',()=>{
  const manifest=require('../package.json');assert.ok(manifest.activationEvents.includes('onStartupFinished'));
});

test('review: exported card dependency reports actual local board, not a native host receipt',async()=>{
 const {brainExportFiles}=await import('../media/office.mjs');const records=['a','b'].map((task,i)=>({task,id:'rec-'+i,agent:'Fixture',project:'Test',event:i,time:100,status:'done'}));
 const link=brainExportFiles({records,links:[['a','b']],imports:[]}).find(f=>f.name.startsWith('ahq-link-'));
 assert.ok(link);assert.match(link.text,/Source: local HQ Kanban card links/);assert.doesNotMatch(link.text,/native task_links|Native Kanban/i);
});
