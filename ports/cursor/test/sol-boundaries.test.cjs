'use strict';
// Sol independent, deterministic boundary regressions. Only disposable local data.
const test=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const { openStore,selectedEntry }=require('../src/core.cjs');
function fixture(t){
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'cursor-sol-boundary-'));
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  const workspace=path.join(dir,'workspace'),storage=path.join(dir,'store');fs.mkdirSync(workspace);
  const store=openStore(storage,workspace);store.setConsent('recording',true);
  return {dir,workspace,storage,store};
}
test('same selected source modified during actual file-open boundary is not copied',t=>{
  const {workspace,store}=fixture(t), source=path.join(workspace,'chosen.md');
  fs.writeFileSync(source,'Approved original contents');
  const approval={epoch:store.consent().recordingEpoch,entry:selectedEntry(source,false)};
  const original=fs.openSync;let fired=false,error;
  fs.openSync=function(p,...args){
    if(!fired&&p===source&&typeof args[0]==='number'){
      fired=true;fs.writeFileSync(source,'Replacement contents never approved');
    }
    return original.call(this,p,...args);
  };
  try{store.importNote(source,null,approval)}catch(e){error=e}finally{fs.openSync=original}
  assert.equal(fired,true,'fixture changed the source only at the approved read dispatch');
  assert.ok(error,'changed source must reject');
  assert.deepEqual(store.brain().imports,[]);
});
test('failed card commit leaves no uncommitted completion Markdown or Brain receipt',t=>{
  const {workspace,storage,store}=fixture(t);
  const card=store.addTask('A reviewable card',{project:'Sol fixture',assignee:'Reviewer'});
  const original=fs.renameSync;let fired=false;
  fs.renameSync=function(from,to){
    if(!fired&&String(to).endsWith(card.id+'.json')){
      fired=true;
      const e=Error('Simulated atomic card commit failure');e.code='EIO';throw e;
    }
    return original.call(this,from,to);
  };
  try{assert.throws(()=>store.complete(card.id,'Owner approved'),/Simulated/)}finally{fs.renameSync=original}
  assert.ok(fired);
  const reloaded=openStore(storage,workspace);
  assert.equal(reloaded.tasks()[0].status,'backlog');assert.equal(reloaded.brain().records.length,0);
  assert.deepEqual(fs.readdirSync(reloaded.completions),[],'No orphan or provisional note on unsuccessful close');
  const record=reloaded.complete(card.id,'Explicit accepted closure');
  assert.equal(reloaded.brain().records.length,1);
  assert.equal(reloaded.brain().records[0].id,record.id);
});

test('accepted close survives local Markdown write failure and reconciles one linked receipt on reload',t=>{
  const {workspace,storage,store}=fixture(t);
  const card=store.addTask('Durable owner closure',{project:'Sol fixture',assignee:'Reviewer'});
  const original=fs.writeFileSync;let hit=false;
  fs.writeFileSync=function(p,...args){
    if(!hit&&String(p).endsWith(card.id+'.md')){
      hit=true;const e=Error('Simulated local note failure');e.code='EIO';throw e;
    }
    return original.call(this,p,...args);
  };
  let result;
  try{result=store.complete(card.id,'Owner accepted evidence')}finally{fs.writeFileSync=original}
  assert.ok(hit);assert.equal(store.tasks()[0].status,'done');assert.equal(result.notePending,true);
  const reloaded=openStore(storage,workspace), data=reloaded.brain();
  assert.equal(data.records.length,1);assert.equal(data.records[0].id,result.id);assert.equal(data.localNotesPending,0);
  const md=fs.readFileSync(path.join(reloaded.completions,card.id+'.md'),'utf8');
  assert.match(md,/Owner accepted evidence/);
  const links=[...md.matchAll(/\[\[([^\]]+)\]\]/g)].map(x=>x[1]);
  assert.equal(links.length,2);for(const link of links)assert.ok(fs.existsSync(path.join(reloaded.completions,link+'.md')));
  assert.equal(reloaded.complete(card.id,'Do not recreate').id,result.id);
  assert.equal(reloaded.brain().records.length,1);assert.equal(fs.readdirSync(reloaded.completions).length,3);
});
test('failed reference record commit leaves no uncommitted imported Markdown',t=>{
  const {workspace,store}=fixture(t), source=path.join(workspace,'chosen.md');
  fs.writeFileSync(source,'Approved source');
  const original=fs.renameSync;let hit=false;
  fs.renameSync=function(from,to){
    if(!hit&&path.dirname(to)===path.join(store.area,'references')&&String(to).endsWith('.json')){
      hit=true;const e=Error('Simulated atomic reference failure');e.code='EIO';throw e;
    }
    return original.call(this,from,to);
  };
  try{assert.throws(()=>store.importNote(source),/Simulated/)}finally{fs.renameSync=original}
  assert.ok(hit);assert.deepEqual(store.brain().imports,[]);
  assert.deepEqual(fs.readdirSync(path.join(store.area,'references')),[]);
});
