import test from "node:test";
import assert from "node:assert/strict";
import * as fs from "node:fs/promises";
import path from "node:path";
import {tmpdir} from "node:os";
import {fileURLToPath} from "node:url";
import {spawn} from "node:child_process";
import {initStore, readStore, addRecord, markdown} from "../src/store.mjs";
import {mutateBoard} from "../src/board.mjs";

async function sandbox(t) {
  const p=await fs.realpath(await fs.mkdtemp(path.join(tmpdir(),"ahq-codex-astra-")));
  t.after(()=>fs.rm(p,{recursive:true,force:true,maxRetries:3,retryDelay:50}));return p;
}
test("README demo command serves seeded board and correctly linked note without loading real stores", {timeout:18000}, async t=>{
  const tmp=await sandbox(t);
  const child=spawn(process.execPath,[fileURLToPath(new URL("../src/cli.mjs",import.meta.url)),"demo"],{env:{...process.env,TEMP:tmp,TMP:tmp,TMPDIR:tmp,AGENTIC_HQ_CODEX_STORE:path.join(tmp,"forbidden-default")},stdio:["ignore","pipe","pipe"],windowsHide:true});
  let text="",errors="",timer;
  child.stderr.on("data",x=>errors+=x);
  const finished=new Promise((r,j)=>{child.once("error",j);child.once("close",r);});
  try {
    const addr=await new Promise((resolve,reject)=>{
      timer=setTimeout(()=>reject(Error("Timed out starting isolated demo")),8000);
      child.stdout.on("data",b=>{text+=b;const match=/Open privately: (http:\/\/127\.0\.0\.1:\d+\/#([a-f0-9]{64}))/.exec(text);if(match)resolve(match);});
      finished.then(code=>reject(Error("Demo stopped before ready ("+code+"): "+errors)),reject);
    });
    const res=await fetch(new URL("/api/owner",addr[1]),{headers:{"x-hq-owner":addr[2]},signal:AbortSignal.timeout(5000)});
    assert.equal(res.status,200);
    const view=await res.json();assert.equal(view.demo,true);assert.equal(view.board.cards.length,5);
    const done=view.records.find(x=>x.kind==="completion"),ref=view.records.find(x=>x.kind==="reference");
    assert.equal(ref.related,done.id);assert.notEqual(done.id,done.card);
  } finally {clearTimeout(timer);if(child.exitCode===null&&child.signalCode===null)child.kill();await finished;}
  await assert.rejects(fs.stat(path.join(tmp,"forbidden-default")),{code:"ENOENT"});
});
test("an open dependency cannot be introduced into an active review and closed as fulfilled",async t=>{
  const p=await sandbox(t),root=path.join(p,"data");
  await initStore(root,p,"Fixture");const make=async(title)=>(await mutateBoard(root,{action:"create",title,assignee:"Fictional reviewer"})).card;
  let card=await make("Delivery"),dep=await make("Unfinished prerequisite");
  for(const status of ["todo","ready","running","review"])card=(await mutateBoard(root,{action:"move",id:card.id,revision:card.revision,status})).card;
  await assert.rejects(mutateBoard(root,{...card,action:"edit",dependencies:[dep.id]}),/dependency/i);
  const data=await readStore(root);assert.deepEqual(data.cards[card.id].dependencies,[]);assert.equal(data.cards[card.id].revision,card.revision);
});
test("an over-limit masked reference is explicitly refused instead of saving an incomplete copy",async t=>{
  const p=await sandbox(t),root=path.join(p,"data");
  await initStore(root,p,"Fixture");
  const text="a".repeat(8000)+"\nExpected last line.";
  await assert.rejects(addRecord(root,{confirmed:true,kind:"reference",title:"Long note",text}),/8,000/);
  assert.equal((await readStore(root)).records.length,0);assert.deepEqual(await fs.readdir(path.join(root,"notes")),[]);
  const accepted=await addRecord(root,{confirmed:true,kind:"reference",title:"Fits",text:"b".repeat(7993)+"ENDHERE"});
  assert.ok(markdown(accepted).endsWith("ENDHERE\n"));assert.equal(accepted.text.length,8000);
});
