import test from "node:test";
import assert from "node:assert/strict";
import activate from "../src/main.mjs";
import { transition, initial, columns, markdown, projectAgents, agentDesk } from "../src/core.mjs";
const opts = { at:"2026-12-28T12:00:00Z", workspace:"demo" };
const go = (s,op,props={})=>transition(s,{op,revision:s.revision,...props},opts);
const first = () => go(initial(),"create",{title:"Ship HQ",description:"A summary",assignee:"Builder"});
const one = s=>s.cards[0].id;
const closes = (s,id=one(s))=>go(s,"close",{id,confirm:true,evidence:"Reviewed synthetic integration test"});
test("board creates stable ID, edits, assigns, moves, records audit; archive and restore",()=>{
  let s=first(), id=one(s);
  s=go(s,"edit",{id,title:"Ship reviewed HQ",description:"A new summary",assignee:"Reviewer"});
  for (const status of ["ready","running","blocked","review"]) s=go(s,"move",{id,status});
  assert.deepEqual(columns,["backlog","ready","running","blocked","review","done"]);
  assert.equal(s.cards[0].assignee,"Reviewer"); assert.equal(one(s),id);
  assert.equal(s.cards[0].history.length,6);
  s=go(s,"archive",{id}); assert.equal(s.cards[0].archived,true);
  s=go(s,"restore",{id}); assert.equal(s.cards[0].archived,false);
});
test("stale revisions and unconfirmed Done fail; no fabricated completion",()=>{
  const s=first(),id=one(s);
  assert.throws(()=>go(s,"move",{id,status:"done"}),/explicit/);
  assert.throws(()=>go(s,"close",{id,evidence:"report"}),/confirmation/);
  assert.throws(()=>transition(s,{op:"edit",id,revision:0,title:"lost"},opts),/changed/);
  assert.equal(s.records.length,0);
});
test("closure records atomically with opt in; reopen preserves prior immutable notes",()=>{
  let s=first(),id=one(s);s=go(s,"recording",{enabled:true,confirm:true});
  s=closes(s);const prior=structuredClone(s.records[0]);
  assert.equal(prior.card,id); assert.equal(s.cards[0].status,"done");
  assert.throws(()=>closes(s),/already/);
  s=go(s,"reopen",{id}); assert.equal(s.cards[0].status,"ready");
  s=closes(s);assert.equal(s.records.length,2);
  assert.deepEqual(s.records[0],prior);assert.notEqual(s.records[1].id,prior.id);
  assert.match(markdown(prior), /orca-hq-card: AHQ-0001/);
});
test("records no backfill after opting in and deletion requires explicit consent",()=>{
  let s=closes(first()); assert.equal(s.records.length,0);
  s=go(s,"recording",{enabled:true,confirm:true});assert.equal(s.records.length,0);
  assert.throws(()=>go(s,"wipe",{}),/confirmation/);
});
test("dependency cycles, missing dependencies and premature close are refused",()=>{
  let s=first();s=go(s,"create",{title:"Needs first",depends:["AHQ-0001"]});
  assert.throws(()=>go(s,"edit",{id:"AHQ-0001",title:"Ship",depends:["AHQ-0002"]}),/cycle/);
  assert.throws(()=>go(s,"edit",{id:"AHQ-0001",title:"Ship",depends:["AHQ-9999"]}),/not found/);
  assert.throws(()=>closes(s,"AHQ-0002"),/Complete prerequisite/);
  s=closes(s);s=closes(s,"AHQ-0002");assert.equal(s.cards[1].status,"done");
});
test("one explicit selected Markdown import; no active HTML, metadata syntax or common token leakage",()=>{
  let s=go(initial(),"recording",{enabled:true,confirm:true});
  const src="<script>alert(1)</script>\n[[remote]]\napi_key=abcd12345\n";
  assert.throws(()=>go(s,"import",{name:"sample.md",text:src}),/confirmation/);
  s=go(s,"import",{name:"sample.md",text:src,confirm:true});
  const out=markdown(s.records[0]);
  assert.match(out,/\n    <script>alert\(1\)<\/script>/); assert.match(out,/\n    \[\[remote\]\]/);
  assert.doesNotMatch(out,/abcd12345/);
  assert.throws(()=>go(s,"import",{name:"orca-hq-rec-2.md",text:out,confirm:true}),/generated/);
  assert.throws(()=>go(s,"import",{name:"../sample.md",text:src,confirm:true}),/selected/);
  assert.throws(()=>go(s,"import",{name:"sample.md",text:src,confirm:true}),/already copied/);
});
test("Orca done is observation only and token/account/terminal data are never mirrored",()=>{
  const a=projectAgents([{title:"Architect",state:"done",agent:"codex",sessionId:"s",task:{title:"private"},output:"secret"}]);
  assert.equal(a[0].status,"idle");assert.equal(a[0].observed,"done");
  const d=agentDesk(a[0]); assert.deepEqual(d.feed,[]); assert.equal(d.full,false);assert.equal(d.session,null);
  assert.doesNotMatch(JSON.stringify(d),/private|secret/);
});
function fixture(){
  let workspace="a",calls=[];const storage=new Map(),handlers=new Map();
  const host={has:()=>true,call:async(method,args)=>{
    calls.push(method);
    if(method==="workspace.readContext")return workspace?{workspaceId:workspace,displayName:"Synthetic"}:null;
    if(method==="storage.get")return {value:structuredClone(storage.get(args.key)??null)};
    if(method==="storage.set"){storage.set(args.key,structuredClone(args.value));return {ok:true};}
    throw new Error("Unexpected host method: "+method);
  }};
  activate({host,panels:{handle:(n,f)=>handlers.set(n,f),post:()=>{}}});
  return {ask:(input, context)=>handlers.get("hq.board")(input,context),use:id=>{workspace=id}, storage,calls};
}
test("actual worker serializes panel mutations, fences workspace/permission, persists record and isolates partitions",async()=>{
  const f=fixture();
  await f.ask({op:"create",workspace:"a",revision:0,title:"First"});
  const rival=await Promise.allSettled([f.ask({op:"create",workspace:"a",revision:1,title:"One"}),f.ask({op:"create",workspace:"a",revision:1,title:"Two"})]);
  assert.equal(rival.filter(o=>o.status==="fulfilled").length,1);
  f.use("b"); await assert.rejects(f.ask({op:"list",workspace:"a"}),/Workspace changed/);
  const b=await f.ask({op:"list",workspace:"b"});assert.deepEqual(b.cards,[]);
  f.use("a");const a=await f.ask({op:"list",workspace:"a"});assert.equal(a.cards.length,2);
  const stopped=new AbortController();stopped.abort();
  await assert.rejects(f.ask({op:"create",workspace:"a",revision:2,title:"Should not"}, {signal:stopped.signal}),/cancelled/);
  assert.deepEqual([...new Set(f.calls)],["workspace.readContext","storage.get","storage.set"]);
});
