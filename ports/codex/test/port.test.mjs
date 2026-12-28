import test from "node:test";
import assert from "node:assert/strict";
import * as fs from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { addRecord, changeSettings, desks, ingest, initStore, markdown, modelRead, modelSearch, readStore, shareRecord, ttlMs } from "../src/store.mjs";
import { boardView, mutateBoard } from "../src/board.mjs";
import { startOffice } from "../src/office-http.mjs";
import { officeSource } from "../src/office-source.mjs";

const fixture=async t=>{
  const cleanup=await fs.mkdtemp(path.join(tmpdir(),"agentic-hq-codex-test-")), parent=await fs.realpath(cleanup);
  const work=path.join(parent,"fake-workspace"), root=path.join(parent,"hq-data");await fs.mkdir(work);
  await initStore(root,work,"Fictional Workbench");
  t.after(()=>fs.rm(cleanup,{recursive:true,force:true}));
  return {work,root,parent};
};
const event=(work,kind,extra={})=>({cwd:work,session_id:"fixture_session",hook_event_name:kind,...extra});
const sub=(entry,args,root)=>{
  const proc=spawn(process.execPath,[fileURLToPath(new URL("../"+entry,import.meta.url)),...args],{env:{...process.env,AGENTIC_HQ_CODEX_STORE:root},stdio:"pipe",windowsHide:true});
  let stdout="",stderr="";
  proc.stdout.setEncoding("utf8").on("data",s=>stdout+=s);
  proc.stderr.setEncoding("utf8").on("data",s=>stderr+=s);
  return {proc,done:async()=>{const [code]=await once(proc,"close");return {code,stdout,stderr};}};
};
const makeCard=async (root,title="Synthetic card",extra={})=>(await mutateBoard(root,{action:"create",title,body:"Made-up description",assignee:"Owner-entered label",...extra})).card;
const move=async (root,c,status,extra={})=>(await mutateBoard(root,{action:"move",id:c.id,revision:c.revision,status,...extra})).card;
const edit=async (root,c,extra={})=>(await mutateBoard(root,{...c,...extra,action:"edit"})).card;
async function runCard(root,c){for(const status of ["todo","ready","running"])c=await move(root,c,status);return c;}

test("portable Codex plugin manifest resolves local stdio entrypoint, assets and skills",async()=>{
  const read=async f=>JSON.parse(await fs.readFile(new URL("../"+f,import.meta.url),"utf8"));
  const [plugin,mcp]=await Promise.all([read("plugin.json"),read("mcp.json")]);
  assert.equal(plugin.name,"agentic-workflow-hq-codex");
  const entry=mcp.mcpServers[plugin.name];assert.equal(entry.type,"stdio");assert.equal(entry.command,"node");
  for(const p of [entry.args[0].slice(15),plugin.extensions["com.openai"].interface.logo.slice(2),"skills/hq-codex/SKILL.md"]) await fs.stat(new URL("../"+p,import.meta.url));
  assert.equal(plugin.extensions["com.openai"].hooks,undefined);
});
test("vendor-derived office imports without Hermes, React or document and retains pure game logic",async()=>{
  const src=officeSource();
  assert.ok(src.length>4_000_000);
  assert.doesNotMatch(src,/from '@hermes|from 'react/);
  const js=await import("data:text/javascript;base64,"+Buffer.from(src).toString("base64"));
  assert.equal(typeof js.mountOffice,"function");
  const pin=js.newPinball();js.pinLaunch(pin);for(let i=0;i<180;i++)js.stepPinball(pin,1/60);
  assert.ok(pin.time>0);assert.equal(js.newMatch(2).level,2);assert.equal(js.visualQuality("low"),"low");
});
test("hook defaults off and refuses a different workspace and nested directory",async t=>{
  const {work, root, parent}=await fixture(t);
  assert.equal(await ingest(root,event(work,"UserPromptSubmit")),false);
  await changeSettings(root,{tracking:true});
  assert.equal(await ingest(root,event(parent,"UserPromptSubmit")),false);
  const child=path.join(work,"outside-opt-in");await fs.mkdir(child);
  assert.equal(await ingest(root,event(child,"UserPromptSubmit")),false);
  assert.equal(await ingest(root,event(work,"UserPromptSubmit")),true);
  assert.equal(desks(await readStore(root))[0].status,"working");
});
test("actual hook stdin stores only allowlisted lifecycle metadata and no transcript",async t=>{
  const {work,root,parent}=await fixture(t);
  await changeSettings(root,{tracking:true});
  const transcript=path.join(parent,"private-sample.jsonl");
  await fs.writeFile(transcript,"NEVER_READ_THIS_FAKE_TRANSCRIPT");
  const p=sub("hooks/record.mjs",[],root), done=p.done();
  p.proc.stdin.end(JSON.stringify(event(work,"PermissionRequest",{transcript_path:transcript,prompt:"DISCARD_PROMPT",tool_input:{command:"DISCARD_COMMAND"},session_id:"DISCARD_RAW_SESSION_ID"})));
  const exit=await done;
  assert.equal(exit.code,0);assert.deepEqual(JSON.parse(exit.stdout),{});
  const state=await fs.readFile(path.join(root,"state.json"),"utf8");
  assert.doesNotMatch(state,/private-sample|NEVER_READ|DISCARD/);
  assert.equal(desks(JSON.parse(state))[0].status,"blocked");
});
test("same-session progress, stale decay and stop are not task completion",async t=>{
  const {work,root}=await fixture(t);const now=Date.now();
  await changeSettings(root,{tracking:true,recording:true});
  await ingest(root,event(work,"UserPromptSubmit",{turn_id:"turn_a"}),now);
  await ingest(root,event(work,"UserPromptSubmit",{turn_id:"turn_b"}),now+100);
  assert.equal(await ingest(root,event(work,"Stop",{turn_id:"turn_a"}),now+150),false);
  assert.equal(desks(await readStore(root),now+200)[0].status,"working");
  assert.equal(desks(await readStore(root),now+100+ttlMs+1)[0].status,"unknown");
  await ingest(root,event(work,"Stop",{turn_id:"turn_b"}),now+200);
  assert.equal(await ingest(root,event(work,"PostToolUse",{turn_id:"turn_b"}),now+220),false);
  const d=await readStore(root);assert.equal(desks(d,now+220)[0].status,"idle");assert.deepEqual(d.records,[]);
  await changeSettings(root,{tracking:false});assert.deepEqual(desks(await readStore(root)),[]);
});
test("subagents have separately observed desks without reading names or raw IDs",async t=>{
  const {work,root}=await fixture(t);await changeSettings(root,{tracking:true});
  assert.equal(await ingest(root,event(work,"SubagentStart")),false);
  await ingest(root,event(work,"UserPromptSubmit"));await ingest(root,event(work,"SubagentStart",{agent_id:"agent_probe",agent_type:"private fake role"}));
  const d=await readStore(root), rows=desks(d);assert.equal(rows.length,2);assert.ok(rows.some(x=>x.name.startsWith("Subagent ")));
  assert.doesNotMatch(JSON.stringify(d.desks),/agent_probe|private fake role|fixture_session/);
});
test("record creation is explicitly confirmed, bounded and literal",async t=>{
  const {root}=await fixture(t);
  await assert.rejects(addRecord(root,{kind:"reference",title:"Test",text:"Not approved"}),/confirmation/);
  await assert.rejects(addRecord(root,{confirmed:true,kind:"reference",title:"Test",text:"x".repeat(16001)}),/16,000/);
  const r=await addRecord(root,{confirmed:true,kind:"reference",title:"![[title]]",text:"First\n\n![[embed]]\n<img src='https://example.test'>\nAuthorization: Bearer fake123456"});
  assert.equal(r.shared,false);
  const content=await fs.readFile(path.join(root,"notes","ahq-codex-"+r.id+".md"),"utf8");
  assert.equal(content,markdown(r));assert.match(content,/\n    First\n    \n    !\[\[embed\]\]/);
  assert.match(content,/\n    <img/);assert.doesNotMatch(content,/fake123456/);
});
test("MCP requires global and per-record grants, and revocation rereads store",async t=>{
  const {root}=await fixture(t);
  const one=await addRecord(root,{confirmed:true,kind:"reference",title:"Fixture",text:"Owner-picked phrase"});
  const p=sub("src/mcp.mjs",[],root), done=p.done();
  p.proc.stdin.write(JSON.stringify({jsonrpc:"2.0",id:1,method:"initialize",params:{protocolVersion:"2025-11-25"}})+"\n");
  p.proc.stdin.write(JSON.stringify({jsonrpc:"2.0",id:2,method:"tools/list"})+"\n");
  p.proc.stdin.write(JSON.stringify({jsonrpc:"2.0",id:3,method:"tools/call",params:{name:"hq_note",arguments:{id:one.id}}})+"\n");
  p.proc.stdin.write(JSON.stringify({jsonrpc:"2.0",id:4,method:"resources/read",params:{uri:"ui://agentic-hq-codex/overview.html"}})+"\n");
  p.proc.stdin.end();
  const out=await done;assert.equal(out.code,0);assert.equal(out.stderr,"");
  const [i,l,n,w]=out.stdout.trim().split("\n").map(JSON.parse);assert.equal(i.result.protocolVersion,"2025-11-25");
  assert.equal(l.result.tools[0]._meta.ui.resourceUri,"ui://agentic-hq-codex/overview.html");
  assert.deepEqual(n.result.structuredContent,{available:false});assert.match(w.result.contents[0].mimeType,/profile=mcp-app/);
  await changeSettings(root,{modelNotes:true});
  assert.equal(modelRead(await readStore(root),one.id).available,false);
  await shareRecord(root,one.id,true);
  assert.equal(modelSearch(await readStore(root),"picked").results[0].id,one.id);
  const m=sub("src/mcp.mjs",[],root), mdone=m.done();m.proc.stdin.end(JSON.stringify({jsonrpc:"2.0",id:5,method:"tools/call",params:{name:"hq_note",arguments:{id:one.id}}})+"\n");
  assert.equal(JSON.parse((await mdone).stdout).result.structuredContent.text,"Owner-picked phrase");
  await shareRecord(root,one.id,false);assert.equal(modelRead(await readStore(root),one.id).available,false);
});
test("board create creates stable ID/revision; edit, notes, stale overwrite and missing status gate",async t=>{
  const {root}=await fixture(t);const initial=await makeCard(root);
  assert.equal(initial.status,"triage");assert.equal(initial.revision,1);
  const changed=await edit(root,initial,{title:"Adjusted",assignee:"Changed assignee"});
  assert.equal(changed.id,initial.id);assert.equal(changed.revision,2);
  assert.equal(changed.history.at(-1).assignment,"Changed assignee");
  await assert.rejects(edit(root,initial,{title:"Stale"}),/changed in another view/);
  await assert.rejects(move(root,changed,"scheduled"),/schedule date/i);
  const note=await mutateBoard(root,{action:"note",id:changed.id,revision:changed.revision,note:"Fixture evidence"});
  assert.equal(note.card.history.at(-1).note,"Fixture evidence");
  assert.equal(boardView(await readStore(root)).columns.length,9);
});
test("board dependencies gate Ready and Running, prevent cycles and active-parent reopen",async t=>{
  const {root}=await fixture(t);
  let parent=await makeCard(root,"Parent");let child=await makeCard(root,"Child",{dependencies:[parent.id]});
  await assert.rejects(edit(root,parent,{dependencies:[child.id]}),/create a cycle/);
  child=await move(root,child,"todo");await assert.rejects(move(root,child,"ready"),/dependency/);
  parent=await runCard(root,parent);parent=await move(root,parent,"done",{confirmed:true,note:"Verified by fixture owner"});
  child=await move(root,child,"ready");await assert.rejects(move(root,parent,"todo"),/active dependent/);
  child=await move(root,child,"running");assert.equal(child.status,"running");
});
test("real close records linked Markdown once, retry is rejected, reopening preserves history",async t=>{
  const {root}=await fixture(t);await changeSettings(root,{recording:true});
  let c=await runCard(root,await makeCard(root,"Close me"));c=await move(root,c,"blocked",{note:"Review needed"});
  await assert.rejects(move(root,c,"done",{confirmed:true,note:"Not allowed"}),/unblocked first/);
  c=await move(root,c,"ready");c=await move(root,c,"running");c=await move(root,c,"review");
  const before=c;
  await assert.rejects(move(root,before,"done",{note:"Evidence"}),/confirmation/);
  c=await move(root,before,"done",{confirmed:true,note:"First synthetic completion evidence"});
  await assert.rejects(move(root,before,"done",{confirmed:true,note:"Duplicate"}),/changed in another view/);
  let d=await readStore(root);const one=d.records[0];assert.equal(d.records.length,1);assert.equal(one.card,c.id);
  assert.equal(c.history.at(-1).record,one.id);assert.equal(c.history.at(-1).id,one.closedEvent);
  const content=await fs.readFile(path.join(root,"notes","ahq-codex-"+one.id+".md"),"utf8");
  assert.match(content,new RegExp("kanban_card: "+c.id));assert.match(content,/closure_cycle: 1/);
  c=await move(root,c,"todo");c=await move(root,c,"ready");c=await move(root,c,"running");
  c=await move(root,c,"done",{confirmed:true,note:"Second closure after reopen"});
  d=await readStore(root);assert.equal(d.records.length,2);assert.equal(d.records[1].cycle,2);
  assert.equal(await fs.readFile(path.join(root,"notes","ahq-codex-"+one.id+".md"),"utf8"),content);
});
test("recording off keeps genuine card close history but creates no Brain note",async t=>{
  const {root}=await fixture(t);let card=await runCard(root,await makeCard(root));
  card=await move(root,card,"done",{confirmed:true,note:"Explicit local evidence"});
  const d=await readStore(root);assert.equal(d.records.length,0);assert.equal(card.history.at(-1).type,"owner-closed");
  assert.deepEqual(await fs.readdir(path.join(root,"notes")),[]);
});
test("real loopback HTTP serves office, enforces private capability, and mutates board",async t=>{
  const {root}=await fixture(t);
  const {server,token,url}=await startOffice({root,demo:true});
  t.after(()=>new Promise(resolve=>{server.close(resolve);server.closeAllConnections();}));
  const auth={"X-HQ-Owner":token}, api=(p,opts={})=>fetch(url+p,opts);
  assert.equal((await api("/")).status,200);assert.match(await (await api("/")).text(),/Local|local companion/);
  const native=await api("/office.mjs");assert.equal(native.status,200);assert.ok((await native.text()).includes("Office TV"));
  assert.equal((await api("/api/owner")).status,401);
  assert.equal((await api("/api/owner",{headers:{...auth,Origin:"https://untrusted.example"}})).status,403);
  const req={method:"POST",headers:{...auth,"Content-Type":"application/json"},body:JSON.stringify({action:"create",title:"HTTP fixture"})};
  assert.equal((await api("/api/board",req)).status,403);
  const created=await api("/api/board",{...req,headers:{...req.headers,Origin:url}});
  assert.equal(created.status,200);assert.equal((await created.json()).card.title,"HTTP fixture");
  const snapshot=await (await api("/api/owner",{headers:auth})).json();
  assert.equal(snapshot.demo,true);assert.equal(snapshot.board.cards.length,1);
  assert.equal(Object.hasOwn(snapshot,"workspace"),false);
});

test("concurrent closure from two windows writes exactly one transition and one Markdown file",async t=>{
  const {root}=await fixture(t);await changeSettings(root,{recording:true});const c=await runCard(root,await makeCard(root,"Concurrent close"));
  const closed=await Promise.allSettled([move(root,c,"done",{confirmed:true,note:"Confirmed evidence A"}),move(root,c,"done",{confirmed:true,note:"Confirmed evidence B"})]);
  assert.equal(closed.filter(x=>x.status==="fulfilled").length,1);
  assert.match(closed.find(x=>x.status==="rejected").reason.message,/changed in another view/);
  const store=await readStore(root);
  assert.equal(store.records.length,1);
  assert.equal(store.cards[c.id].history.filter(x=>x.type==="owner-closed").length,1);
  assert.equal((await fs.readdir(path.join(root,"notes"))).length,1);
});
