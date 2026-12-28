// Codex-only extraction of the Claude review's repro.mjs. No host/real store involved.
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import {mask,initStore,changeSettings,readStore} from "../src/store.mjs";
import assert from "node:assert/strict";

const BEGIN="-----BEGIN PRIVATE KEY-----", END="-----END PRIVATE KEY-----";
const S={pem:BEGIN+"\nMIIFAKEFAKEBODY\n"+END,pemCut:BEGIN+"\nMIIFAKEFAKEBODY",bearer:"Bearer FAKEbearer123456789",json:'{"password": "FAKEjsonpw99"}',pat:"github_pat_FAKEFAKEFAKEFAKEFAKE1234",akia:"AKIAFAKEFAKEFAKE1234"};
const probe={pem:"FAKEFAKEBODY",pemCut:"FAKEFAKEBODY",bearer:"FAKEbearer",json:"FAKEjsonpw",pat:"FAKEFAKEFAKE",akia:"AKIAFAKE"};
const leaks=Object.entries(S).filter(([name,input])=>mask(input).includes(probe[name])).map(([name])=>name);
console.log("mask codex        leaks:",leaks.join(",")||"-");
const tmp=await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(),"ahq-codex-repro-")));
try {
  const root=path.join(tmp,"synthetic-store"), lock=path.join(root,".write-lock");
  await initStore(root,tmp,"Fictional workspace");
  await fs.mkdir(lock);
  await assert.rejects(changeSettings(root,{recording:true}),error=>{
    console.log("codex stale lock:",error.message);
    return /README.*stop all writers/i.test(error.message);
  });
  assert.equal((await readStore(root)).recording,false);
  // No writer owns the synthetic test marker; do not do this against a running store.
  await fs.rmdir(lock);
  assert.equal((await changeSettings(root,{recording:true})).recording,true);
  console.log("codex synthetic offline recovery: ok");
} finally {await fs.rm(tmp,{recursive:true,force:true,maxRetries:3});}
assert.deepEqual(leaks,[]);
