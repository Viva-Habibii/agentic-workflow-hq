import test from "node:test";
import assert from "node:assert/strict";
import {mask} from "../src/store.mjs";

for (const kind of ["PRIVATE KEY","RSA PRIVATE KEY","EC PRIVATE KEY","OPENSSH PRIVATE KEY"]) {
  for (const complete of [true,false]) test("mask " + kind + (complete ? " (complete)" : " (cut off)"),()=>{
    const input="Owner prefix\r\n-----BEGIN "+kind+"-----\r\nSYNTHETICKEYBODY123"+(complete?"\r\n-----END "+kind+"-----\r\nOwner suffix":"");
    assert.equal(mask(input),"Owner prefix\n[redacted private key]"+(complete?"\nOwner suffix":""));
  });
}

test("mask JSON password while preserving other fields and handling escaped quotes",()=>{
  const input=JSON.stringify({password:'FICTIONAL"password\\value',project:"fictional label"});
  assert.deepEqual(JSON.parse(mask(input)),{password:"[redacted]",project:"fictional label"});
});

import * as fs from "node:fs/promises";
import path from "node:path";
import {tmpdir} from "node:os";
import {spawnSync} from "node:child_process";
import {initStore, changeSettings, locked, readStore} from "../src/store.mjs";

async function fixture(t) {
  const workspace=await fs.realpath(await fs.mkdtemp(path.join(tmpdir(),"ahq-codex-claude-review-")));
  t.after(()=>fs.rm(workspace,{recursive:true,force:true,maxRetries:3}));
  const root=path.join(workspace,"synthetic-store");
  await initStore(root,workspace,"Fictional workspace");
  return root;
}

test("abandoned writer gives a safe owner recovery path without clearing the lock",async t=>{
  const root=await fixture(t), lock=path.join(root,".write-lock");
  const importer=JSON.stringify(new URL("../src/store.mjs",import.meta.url).href);
  const child=spawnSync(process.execPath,["--input-type=module","-e",
    "import {locked} from "+importer+"; await locked(process.argv[1],()=>process.exit(0));",root],{encoding:"utf8",timeout:3000,windowsHide:true});
  assert.equal(child.status,0,child.stderr||child.error?.message);
  assert.ok((await fs.lstat(lock)).isDirectory());
  await assert.rejects(changeSettings(root,{recording:true}),/no concurrent write was forced.*README.*stop all writers/i);
  assert.equal((await readStore(root)).recording,false);
  assert.deepEqual(await fs.readdir(lock),[]);
  // Only this fictional writer could use the fixture, and its exit is confirmed.
  await fs.rmdir(lock);
  assert.equal((await changeSettings(root,{recording:true})).recording,true);
});

test("a verified live writer cannot be bypassed",async t=>{
  const root=await fixture(t);
  let markEntered,markRelease;
  const entered=new Promise(resolve=>markEntered=resolve), release=new Promise(resolve=>markRelease=resolve);
  const writer=locked(root,async()=>{markEntered();await release;});
  try {
    await entered;
    await assert.rejects(changeSettings(root,{recording:true}),/busy/i);
    assert.equal((await readStore(root)).recording,false);
  } finally {markRelease();await writer;}
  assert.equal((await changeSettings(root,{recording:true})).recording,true);
});

import mutableFs from "node:fs/promises";
import {syncBuiltinESMExports} from "node:module";
import {mutateBoard} from "../src/board.mjs";

async function closable(root) {
  await changeSettings(root,{recording:true});
  let {card}=await mutateBoard(root,{action:"create",title:"Fictional work",assignee:"Fictional owner"});
  for(const status of ["todo","ready","running","review"]) {
    ({card}=await mutateBoard(root,{action:"move",id:card.id,revision:card.revision,status}));
  }
  return {action:"move",id:card.id,revision:card.revision,status:"done",confirmed:true,note:"Verified synthetic work."};
}

test("no completion Markdown exists at a failed state commit boundary",async t=>{
  const root=await fixture(t), request=await closable(root);
  const notes=path.join(root,"notes"), realRename=mutableFs.rename;
  let notesBeforeCommit, statusBeforeCommit;
  const intercept=t.mock.method(mutableFs,"rename",async (from,to)=>{
    if(to!==path.join(root,"state.json"))return realRename(from,to);
    notesBeforeCommit=await fs.readdir(notes);
    statusBeforeCommit=(await readStore(root)).cards[request.id].status;
    throw Object.assign(new Error("Simulated synthetic commit failure"),{code:"EIO"});
  });
  syncBuiltinESMExports();
  try {await assert.rejects(mutateBoard(root,request),{code:"EIO"});}
  finally {intercept.mock.restore();syncBuiltinESMExports();}
  assert.equal(statusBeforeCommit,"review");
  assert.deepEqual(notesBeforeCommit,[]);
  const residual=await readStore(root);
  assert.equal(residual.cards[request.id].status,"review");
  assert.deepEqual(residual.records,[]);
  assert.deepEqual(await fs.readdir(notes),[]);
});

test("a failed completion note write leaves a recoverable accepted receipt and displays a notice",async t=>{
  const root=await fixture(t), request=await closable(root);
  const notes=path.join(root,"notes");
  await fs.rename(notes,path.join(root,"temporarily-unavailable-notes"));
  const accepted=await mutateBoard(root,request);
  assert.equal(accepted.card.status,"done");
  assert.match(accepted.notice,/card closed.*download/i);
  const final=await readStore(root);
  assert.equal(final.cards[request.id].status,"done");
  assert.deepEqual(final.records.map(x=>[x.id,x.card,x.text]),[[accepted.record,request.id,request.note]]);
  assert.equal(final.cards[request.id].history.at(-1).record,accepted.record);
  await assert.rejects(mutateBoard(root,request),/card changed/i);
});
