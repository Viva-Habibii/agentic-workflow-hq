export const columns=Object.freeze(["backlog","ready","running","blocked","review","done"]);
const active=new Set(["ready","running","review","done"]);
const maxSnapshot=180*1024;
const finite=(v,lo,hi)=>Number.isSafeInteger(v)&&v>=lo&&v<=hi;
function fail(message,code="invalid_params"){throw Object.assign(new Error(message),{code});}
function str(v,n,required=false,keepLayout=false){
  if(v==null&&!required)return "";
  if(typeof v!=="string"||v.length>n)fail("Invalid or oversized text.");
  const s=v.replace(/\r\n?/g,"\n").replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g,"");
  if(required&&!s.trim())fail("Text is required.");
  return keepLayout?s:s.trim();
}
export const mask=t=>String(t)
  // A private key without its matching end marker is sensitive through the end of the input.
  .replace(/-----BEGIN ([^-\r\n]*PRIVATE KEY)-----[\s\S]*?(?:-----END \1-----|$)/g,"[redacted private key]")
  .replace(/\b(?:sk-(?:proj-)?[A-Za-z0-9_-]{12,}|gh[pousr]_[A-Za-z0-9_]{12,}|github_pat_[A-Za-z0-9_]{12,}|AKIA[A-Z0-9]{16})\b/g,"[redacted token]")
  .replace(/\b(Bearer\s+)[A-Za-z0-9._~+/-]{8,}/gi,"$1[redacted token]")
  .replace(/\b(api[ _-]?key|password|client[ _-]?secret|access[ _-]?token)(["']?\s*[:=]\s*)("(?:\\[\s\S]|[^"\\])*(?:"|\\?$)|'(?:\\[\s\S]|[^'\\])*(?:'|\\?$)|[^\s"',;]+)/gi,(_m,key,sep,v)=>
    key+sep+(v[0]==='"'?'"[redacted]"':v[0]==="'"?"'[redacted]'":"[redacted]"));
function field(value,limit,required=false){
  const safe=mask(str(value,limit,required));
  if(safe.length>limit)fail("Masked field exceeds its retained-content limit.");
  return safe;
}
const idPart=n=>String(n).padStart(4,"0");
const get=(s,id)=>{const c=s.cards.find(c=>c.id===id);if(!c)fail("Card not found.");return c;};
const dataSize=v=>new TextEncoder().encode(JSON.stringify(v)).length;
export const initial=()=>({schema:1,revision:0,nextCard:1,nextRecord:1,recording:false,cards:[],records:[]});
export function snapshot(value){
  if(value===null)return initial();
  if(!value||value.schema!==1||!finite(value.revision,0,1e9)||!finite(value.nextCard,1,1e9)||!finite(value.nextRecord,1,1e9)||typeof value.recording!=="boolean"||!Array.isArray(value.cards)||!Array.isArray(value.records)||dataSize(value)>maxSnapshot)
    fail("Unknown or invalid saved board. No data was replaced.");
  return structuredClone(value);
}
function dependencies(s, input, cardId) {
  if(!Array.isArray(input)||input.length>16||input.some(x=>typeof x!=="string"||!/^AHQ-\d{4,9}$/.test(x)))fail("Select up to 16 valid prerequisite card IDs.");
  const ids=[...new Set(input)];
  const visited=new Set();
  function visit(id){
    if(id===cardId)fail("Dependency cycle is not allowed.");
    if(visited.has(id))return;
    visited.add(id);const c=get(s,id);for(const d of c.depends)visit(d);
  }
  for(const id of ids)visit(id);
  return ids;
}
function prerequisites(s,c){
  if(c.depends.some(id=>get(s,id).status!=="done"))fail("Complete prerequisite cards first.");
}
function record(s,v){
  if(s.records.length>=120||s.nextRecord>=1e9)fail("Brain limit reached. Export and clear records before continuing.");
  const id="REC-"+idPart(s.nextRecord++);
  s.records.push({id,...v});
}
function history(c, at, kind, detail){
  if(c.history.length>=300)fail("Card audit limit reached; this action was not applied.");
  c.history.push({at,kind,detail});
}
export function transition(saved,p,{at=new Date().toISOString(),workspace=""}={}){
  const s=snapshot(saved);
  if(!p||p.revision!==s.revision)fail("The board changed. Refresh and try again.","conflict");
  switch(p.op){
    case "create": {
      if(s.cards.length>=180||s.nextCard>=1e9)fail("Workspace board limit reached.");
      const id="AHQ-"+idPart(s.nextCard++);
      const c={id,title:field(p.title,160,true),description:field(p.description,3000),assignee:field(p.assignee,120),depends:dependencies(s,p.depends??[],id),status:"backlog",archived:false,created:at,updated:at,history:[]};
      s.cards.push(c);history(c,at,"created","Backlog");
      break;
    }
    case "edit": {
      const c=get(s,p.id);
      if(c.archived||c.status==="done")fail("Restore or reopen the card before editing.");
      const before={title:c.title,description:c.description,assignee:c.assignee,depends:c.depends};
      c.title=field(p.title,160,true);c.description=field(p.description,3000);c.assignee=field(p.assignee,120);c.depends=dependencies(s,p.depends??[],c.id);
      const after={title:c.title,description:c.description,assignee:c.assignee,depends:c.depends};
      if(JSON.stringify(before)===JSON.stringify(after))return s;
      if(active.has(c.status))prerequisites(s,c);
      history(c,at,"edited",{before:{...before,title:mask(before.title),description:mask(before.description),assignee:mask(before.assignee)},after});c.updated=at;
      break;
    }
    case "move": {
      const c=get(s,p.id);
      if(c.archived||c.status==="done")fail("Restore or reopen this card first.");
      if(p.status==="done")fail("Use explicit completion with evidence.");
      if(!columns.includes(p.status))fail("Unknown status.");
      if(active.has(p.status))prerequisites(s,c);
      if(c.status===p.status)return s;
      history(c,at,"moved",{from:c.status,to:p.status});c.status=p.status;c.updated=at;
      break;
    }
    case "close": {
      const c=get(s,p.id);
      if(c.archived||c.status==="done")fail("Card is archived or already done.");
      if(p.confirm!==true)fail("Completion confirmation is required.");
      const evidence=field(p.evidence,3000,true);prerequisites(s,c);
      history(c,at,"owner-confirmed completion",{from:c.status,to:"done",evidence});
      c.status="done";c.updated=at;
      if(s.recording)record(s,{kind:"completion",at,workspace,card:c.id,title:mask(c.title),assignee:mask(c.assignee),depends:c.depends.slice(),body:mask(evidence)});
      break;
    }
    case "reopen": {
      const c=get(s,p.id);
      if(c.archived||c.status!=="done")fail("Only an active Done card can be reopened.");
      // A reopened prerequisite may invalidate downstream readiness. Never reopen a
      // prerequisite beneath active work: the owner first needs to reset dependants.
      const downstream = s.cards.filter(row => !row.archived && active.has(row.status) && row.depends.includes(c.id));
      if(downstream.length)fail("Move dependent cards out of Ready, Running, Review or Done before reopening this prerequisite.");
      const to=c.depends.some(id=>get(s,id).status!=="done")?"blocked":"ready";
      history(c,at,"reopened",{from:"done",to});c.status=to;c.updated=at;
      break;
    }
    case "archive": case "restore": {
      const c=get(s,p.id), on=p.op==="archive";
      if(c.archived===on)return s;
      if(!on&&active.has(c.status))prerequisites(s,c);
      if(on&&c.status!=="done"&&s.cards.some(r=>!r.archived&&r.depends.includes(c.id)))fail("This card is an unfinished prerequisite for an active card.");
      c.archived=on; c.updated=at;history(c,at,on?"archived":"restored",c.status);
      break;
    }
    case "recording":
      if(p.confirm!==true||typeof p.enabled!=="boolean")fail("Recording confirmation is required.");
      if(p.enabled===s.recording)return s;
      s.recording=p.enabled;break;
    case "import": {
      if(!s.recording)fail("Enable Brain recording before importing selected notes.");
      if(p.confirm!==true)fail("Explicit selected-note confirmation is required.");
      if(typeof p.name!=="string"||!/^[^\\/:*?"<>|\u0000-\u001f]{1,120}\.md$/i.test(p.name)||p.name.startsWith("."))fail("Choose one selected Markdown file.");
      if(/^orca-hq-rec-/i.test(p.name))fail("HQ-generated exports cannot be re-imported.");
      const body=mask(str(p.text,16000,true,true));
      if(body.length>8000)fail("Selected note exceeds the 8,000 character retained-content limit.");
      if(s.records.some(r=>r.kind==="selected"&&r.title===mask(p.name)&&r.body===body))fail("This selected note is already copied.");
      const card=p.related?get(s,p.related).id:null;
      record(s,{kind:"selected",at,workspace,card,title:mask(p.name),assignee:"",depends:[],body});
      break;
    }
    case "wipe":
      if(p.confirm!==true)fail("Clear confirmation is required.");
      s.records=[];s.recording=false;
      break;
    default: fail("Unsupported board action.");
  }
  s.revision++;
  if(dataSize(s)>maxSnapshot)fail("Workspace storage quota reached; no changes were made.");
  return s;
}
export function view(s){
  const {revision,recording,cards}=s;
  return {revision,recording,cards,records:recording?s.records:[]};
}
const literal=text=>String(text??"").split("\n").map(l=>"    "+l).join("\n");
export function markdown(r){
  // IDs and relationship metadata are generated, not taken from note text.
  const card=typeof r.card==="string"&&/^AHQ-\d{4,9}$/.test(r.card)?r.card:"";
  const id=/^REC-\d{4,9}$/.test(r.id)?r.id:"unknown";
  const at=/^\d{4}-\d{2}-\d{2}T[\d:.]+Z$/.test(r.at)?r.at:"";
  const related=Array.isArray(r.depends)?r.depends.filter(x=>/^AHQ-\d{4,9}$/.test(x)):[];
  return ["---","type: orca-hq-brain","record: "+id, ...(card?["orca-hq-card: "+card]:[]),
    "captured-at: "+at,"---","",
    r.kind==="completion"?"# Owner-confirmed completion":"# Owner-selected Markdown copy","",
    "Title:","",literal(r.title),"",...(r.assignee?["Assigned label (not an agent execution claim):","",literal(r.assignee),""]:[]),
    ...(related.length?["Prerequisite task IDs: "+related.join(", "),""]:[]),
    r.kind==="completion"?"Owner evidence:":"Literal copied content:","",literal(r.body),""].join("\n");
}
const observe={working:"working",blocked:"blocked",waiting:"blocked",done:"idle"};
const atomText=(x,n)=>typeof x==="string"?x.replace(/[\u0000-\u001f\u007f]/g," ").slice(0,n).trim():"";
function agentKey(a,i){
  const key=atomText(a.sessionId,180)||atomText(a.terminalId,180)||("row-"+i+"-"+atomText(a.title,80));
  let h=2166136261;
  for(const c of key)h=Math.imul(h^c.charCodeAt(0),16777619);
  return "orca-"+(h>>>0).toString(36);
}
export function projectAgents(rows){
  if(!Array.isArray(rows))return [];
  const out=[], seen=new Set();
  for(const a of rows.slice(0,24)){
    if(!a||!Object.hasOwn(observe,a.state))continue;
    const profile=agentKey(a,out.length);
    if(seen.has(profile)) continue;
    seen.add(profile);
    out.push({profile,name:atomText(a.title,70)||atomText(a.agent,48)||"Orca agent",kind:atomText(a.agent,48),
      status:observe[a.state],observed:a.state,activity:"",steps:null,tokens:{input:0,output:0,cached:0,calls:0}});
  }
  return out;
}
export function agentDesk(a,now=Date.now()/1000){
  return {privacy:1,version:"1.0.0",now,full:false,agent:a,session:null,sessions:[],feed:[],todos:[],problems:[],
    chain:{cards:[],branches:false,more:false},rounds:{items:[],total:0},
    note:"Orca metadata only: "+a.observed+". No transcript, terminal output or task payload is read."};
}
