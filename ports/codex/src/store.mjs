import * as fs from "node:fs/promises";
import { constants as F } from "node:fs";
import { randomUUID, createHash } from "node:crypto";
import { homedir } from "node:os";
import path from "node:path";

export const sourceCommit = "dffacc52ad63c8ddf6c2a31952c5d909ebe8cf56";
export const defaultRoot = () => process.env.AGENTIC_HQ_CODEX_STORE || path.join(homedir(), "Agentic-HQ-Codex");
export const statuses = Object.freeze({
  SessionStart: ["unknown", "Session observed; no activity inferred"],
  UserPromptSubmit: ["working", "Codex received a request"],
  PreToolUse: ["working", "A Codex tool is starting"],
  PostToolUse: ["working", "A Codex tool returned"],
  PermissionRequest: ["blocked", "Codex requested a decision"],
  Stop: ["idle", "Codex ended a turn; task completion is not inferred"],
  Interrupt: ["unknown", "Codex turn interrupted"],
  SessionEnd: ["away", "Codex session ended"],
  SubagentStart: ["working", "Codex reported a subagent starting"],
  SubagentStop: ["idle", "Codex reported a subagent ending; task completion is not inferred"],
});
export const ttlMs = 15 * 60_000;
const maxPersistBytes = 4 * 1024 * 1024;
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
const own = (x, k) => Object.hasOwn(x, k);
const isRecordId = v => typeof v === "string" && /^[0-9a-f-]{36}$/.test(v);
const eventId = v => typeof v === "string" && /^[A-Za-z0-9_-]{1,160}$/.test(v);
const hash = v => createHash("sha256").update(v).digest("hex").slice(0, 24);
const normalize = p => process.platform === "win32" ? path.normalize(p).toLowerCase() : path.normalize(p);
const samePath = (a,b) => normalize(a) === normalize(b);
export const newData = () => ({version:1, workspace:null, label:null, tracking:false, modelSummary:false, modelNotes:false, recording:false, cards:{}, desks:{}, records:[]});
export class SafeError extends Error {}

export function mask(v) {
  if (typeof v !== "string") return "";
  return v.replace(/\r\n?/g,"\n").replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f\u202a-\u202e\u2066-\u2069]/gu,"")
    .replace(/-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?(?:-----END [A-Z ]*PRIVATE KEY-----|$)/g,"[redacted private key]")
    .replace(/\b(?:sk-(?:proj-)?[A-Za-z0-9_-]{12,}|gh[pousr]_[A-Za-z0-9_-]{12,}|github_pat_[A-Za-z0-9_-]{12,}|AKIA[A-Z0-9]{16}|xox[bpars]-[A-Za-z0-9-]{12,})\b/g,"[redacted token]")
    .replace(/("(?:api[_ -]?key|access[_ -]?token|secret|password|authorization)"\s*:\s*)"(?:\\[\s\S]|[^"\\])*"/gi,'$1"[redacted]"')
    .replace(/(\b(?:api[_ -]?key|access[_ -]?token|secret|password|authorization)\s*[:=]\s*)[^\n]{1,1024}/gi,"$1[redacted]")
    .replace(/\bBearer\s+[A-Za-z0-9._~+/-]{8,}={0,2}\b/gi,"Bearer [redacted]");
}
const line = (v, n) => mask(v).replace(/\n/g," ").trim().slice(0,n);
const stateFile = root => path.join(root,"state.json");
export async function plainDir(dir) {
  const stat = await fs.lstat(dir), real = await fs.realpath(dir);
  if (!stat.isDirectory() || stat.isSymbolicLink() || !samePath(dir,real)) throw new SafeError("Storage location must be a direct directory, not an alias.");
  return real;
}
async function plainFile(file, max) {
  const stat = await fs.lstat(file);
  if (!stat.isFile() || stat.isSymbolicLink() || stat.nlink !== 1 || stat.size > max || !samePath(file,await fs.realpath(file))) throw new SafeError("Local data file is not a supported direct regular file.");
  const h = await fs.open(file, F.O_RDONLY | (F.O_NOFOLLOW || 0));
  try { const f=await h.stat(); if(!f.isFile()||f.nlink!==1||f.size>max) throw new SafeError("Local file is invalid or too large."); return (await h.readFile()).toString("utf8"); }
  finally { await h.close(); }
}
export async function readHere(root) {
  const d=JSON.parse(await plainFile(stateFile(root),maxPersistBytes));
  if(d?.version!==1||!d.desks||Array.isArray(d.desks)||!Array.isArray(d.records)) throw new SafeError("Unsupported local HQ store.");
  return d;
}
export async function readStore(root=defaultRoot()) {
  try { return await readHere(await plainDir(path.resolve(root))); } catch(e) { if(e.code==="ENOENT") return null; throw e; }
}
export async function save(root,d) {
  const body=JSON.stringify(d);
  if(Buffer.byteLength(body)>maxPersistBytes) throw new SafeError("Local store is full. Archive selected records before adding more.");
  const temporary=path.join(root,".write-"+randomUUID()+".tmp");
  try { await fs.writeFile(temporary,body+"\n",{flag:"wx",mode:0o600}); await fs.rename(temporary,stateFile(root)); }
  finally { await fs.rm(temporary,{force:true}).catch(()=>{}); }
}
export async function locked(root,action) {
  const checked=await plainDir(path.resolve(root));
  const lock=path.join(checked,".write-lock");
  for(let i=0;;i++){
    try { await fs.mkdir(lock,{mode:0o700}); break; }
    catch(e) { if(e.code!=="EEXIST") throw e; if(i>=12) throw new SafeError("Local store is busy. Try again; no concurrent write was forced. If a writer stopped unexpectedly, see README: stop all writers before owner lock recovery."); await wait(30+Math.floor(Math.random()*20)); }
  }
  try { return await action(checked); }
  finally { await fs.rmdir(lock); }
}
export async function initStore(root,workspace,label) {
  root=path.resolve(root);
  const work=await fs.realpath(path.resolve(workspace));
  if(!(await fs.stat(work)).isDirectory()) throw new SafeError("Choose an existing workspace folder.");
  const value=line(label,64);
  if(!value) throw new SafeError("Choose a public-safe workspace label.");
  await fs.mkdir(root,{mode:0o700}); // Deliberately fails instead of overwriting an existing store.
  await plainDir(root);
  await fs.mkdir(path.join(root,"notes"),{mode:0o700});
  const d={...newData(),workspace:work,label:value};
  await fs.writeFile(stateFile(root),JSON.stringify(d)+"\n",{mode:0o600,flag:"wx"});
  return d;
}
export async function changeSettings(root,patch) {
  return locked(root,async dir=>{
    const d=await readHere(dir);
    for(const k of ["tracking","modelSummary","modelNotes","recording"]) {
      if(own(patch,k)&&typeof patch[k]==="boolean") d[k]=patch[k];
    }
    if(!d.tracking) d.desks={}; // no stale past activity after opt-out
    await save(dir,d);
    return ownerView(d);
  });
}
export async function ingest(root,event,now=Date.now()) {
  if(!event||!own(statuses,event.hook_event_name)||!eventId(event.session_id)||typeof event.cwd!=="string"||!path.isAbsolute(event.cwd)) return false;
  // Do not read transcript_path, prompt, tool input/output, agent names, or any other payload.
  let pre;
  try { pre=await readStore(root); } catch(e) { if(e instanceof SafeError) return false; throw e; }
  if(!pre?.tracking) return false;
  let incoming; try { incoming=await fs.realpath(event.cwd); } catch { return false; }
  if(!samePath(pre.workspace,incoming)) return false;
  const kind=event.hook_event_name;
  const sub=kind==="SubagentStart"||kind==="SubagentStop";
  if(sub&&!eventId(event.agent_id)) return false;
  const id=hash(event.session_id+(sub?":"+event.agent_id:""));
  const turn=eventId(event.turn_id)?hash(event.turn_id):null;
  return locked(root,async dir=>{
    const d=await readHere(dir);
    if(!d.tracking||!samePath(d.workspace,incoming)) return false;
    const previous=d.desks[id], [status,activity]=statuses[kind];
    if(previous?.turn&&turn&&previous.turn!==turn&&["Stop","Interrupt","PreToolUse","PostToolUse","PermissionRequest"].includes(kind)) return false;
    if(previous&&["Stop","Interrupt","SessionEnd"].includes(previous.kind)&&["PreToolUse","PostToolUse","PermissionRequest"].includes(kind)&&(!turn||turn===previous.turn)) return false;
    const display=previous?.name||(sub?"Subagent ":"Session ")+id.slice(0,5).toUpperCase();
    const entries=Object.entries(d.desks).filter(([k])=>k!==id).sort((a,b)=>b[1].at-a[1].at).slice(0,31);
    d.desks=Object.fromEntries([[id,{id,name:display,status,activity,kind,at:now,turn:turn||previous?.turn||null}],...entries]);
    await save(dir,d);
    return true;
  });
}
export function desks(d,now=Date.now()) {
  return d?.tracking ? Object.values(d.desks).filter(x=>eventId(x.id)&&Number.isFinite(x.at)).sort((a,b)=>a.name.localeCompare(b.name)).map(x=>{
    const stale=x.at>now+5000||now-x.at>ttlMs;
    return {id:x.id,name:x.name,status:stale?"unknown":x.status,activity:stale?"No recent trusted Codex event":x.activity,at:x.at,kind:stale?null:x.kind};
  }) : [];
}
export function markdown(r) {
  const related=r.related?"\nRelated confirmed record: [[ahq-codex-"+r.related+"]]\n":"";
  return "---\nschema: agentic-hq-codex-v1\nkind: "+r.kind+"\nrecord_id: "+r.id+(r.card?"\nkanban_card: "+r.card+"\nclosure_cycle: "+r.cycle+"\nclosure_event: "+r.closedEvent:"")+"\nrecorded_at: "+new Date(r.at).toISOString()+"\n---\n\n# "+(r.kind==="completion"?"Owner-confirmed completion":"Owner-selected reference")+"\n"+related+"\n    "+r.title+"\n\n"+r.text.split("\n").map(x=>"    "+x).join("\n")+"\n";
}
export async function addRecord(root,input) {
  if(input.confirmed!==true||!["completion","reference"].includes(input.kind)) throw new SafeError("Explicit owner confirmation required.");
  if(typeof input.title!=="string"||input.title.length>140||typeof input.text!=="string"||input.text.length>16000) throw new SafeError("Use a title up to 140 and text up to 16,000 characters.");
  const title=line(input.title,140), text=mask(input.text).trim();
  if(text.length>8000) throw new SafeError("Masked note exceeds 8,000 characters. Choose a shorter excerpt; no copy was saved.");
  if(!title||!text) throw new SafeError("Title and content are required.");
  return locked(root,async dir=>{
    const d=await readHere(dir);
    if(d.records.length>=180) throw new SafeError("Local record cap reached. No previous notes were changed.");
    const related=isRecordId(input.related)&&d.records.some(x=>x.id===input.related&&x.kind==="completion")?input.related:null;
    if(input.related&&!related) throw new SafeError("Link only to an existing owner-confirmed completion.");
    const task=input.kind==="completion" ? line(input.task,80):null;
    if(input.kind==="completion"&&(!task||d.records.some(r=>r.kind==="completion"&&r.task===task&&!r.card))) throw new SafeError("Enter a new explicit work ID. That ID may already exist.");
    const agent=input.kind==="completion"&&eventId(input.desk)&&own(d.desks,input.desk)&&d.tracking?d.desks[input.desk].name:null;
    const r={id:randomUUID(),kind:input.kind,title,text,related,task,agent,project:d.label,at:Date.now(),shared:false};
    const dirNotes=await plainDir(path.join(dir,"notes"));
    const dest=path.join(dirNotes,"ahq-codex-"+r.id+".md");
    await fs.writeFile(dest,markdown(r),{mode:0o600,flag:"wx"});
    d.records.push(r);
    try { await save(dir,d); } catch(e) { await fs.rm(dest,{force:true}).catch(()=>{}); throw e; }
    return r;
  });
}
export async function shareRecord(root,id,shared) {
  if(!isRecordId(id)||typeof shared!=="boolean") throw new SafeError("Invalid record grant.");
  return locked(root,async dir=>{
    const d=await readHere(dir), r=d.records.find(x=>x.id===id);
    if(!r) throw new SafeError("Record unavailable.");
    r.shared=shared;
    await save(dir,d);
    return {id,shared};
  });
}
export function ownerView(d) {
  return d?{configured:true,label:d.label,tracking:d.tracking===true,modelSummary:d.modelSummary===true,modelNotes:d.modelNotes===true,recording:d.recording===true,desks:desks(d),records:d.records.slice().reverse()}:
    {configured:false,tracking:false,modelSummary:false,modelNotes:false,desks:[],records:[]};
}
export function modelOverview(d) {
  if(!d?.modelSummary) return {available:false,message:"Local owner has not approved model-visible activity summaries."};
  const rows=desks(d);
  return {available:true,tracking:d.tracking===true,desks:rows.map(({name,status,activity})=>({name,status,activity})),message:"Trusted hook signals only. No transcript, provider quota, or task completion inferred."};
}
export function modelSearch(d,query) {
  if(!d?.modelNotes) return {available:false,results:[]};
  const q=typeof query==="string"?query.trim().toLowerCase().slice(0,140):"";
  if(!q) return {available:true,results:[]};
  return {available:true,results:d.records.filter(r=>r.shared&&(r.title+" "+r.text).toLowerCase().includes(q)).slice(-10).reverse().map(({id,title,kind})=>({id,title,kind}))};
}
export function modelRead(d,id) {
  const r=d?.modelNotes&&isRecordId(id)&&d.records.find(r=>r.id===id&&r.shared);
  return r?{available:true,id:r.id,title:r.title,text:r.text,kind:r.kind,provenance:r.kind==="completion"?"Explicit owner confirmation":"Owner-selected copy"}:{available:false};
}
