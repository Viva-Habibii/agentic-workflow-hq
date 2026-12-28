import { mountOffice, brainLayout } from "./office.mjs";
import { columns, projectAgents, agentDesk, markdown } from "./core.mjs";
import { connectOffice } from "./bridge.mjs";

const $=s=>document.querySelector(s), content=$("#content"), info=$("#notice"), host=globalThis.orca;
const headings={backlog:"Backlog",ready:"Ready",running:"Running",blocked:"Blocked",review:"Review",done:"Done"};
const N=(tag,attrs={},...children)=>{
  const e=document.createElement(tag);
  for(const [k,v] of Object.entries(attrs)){
    if(k.startsWith("on"))e.addEventListener(k.slice(2),v);
    else if(k==="class")e.className=v;
    else if(k==="value")e.value=v;
    else if(k==="checked"||k==="disabled")e[k]=Boolean(v);
    else if(v!=null)e.setAttribute(k,String(v));
  }
  e.append(...children.flat().filter(x=>x!=null&&x!==false));
  return e;
};
const btn=(text,action,opts={})=>N("button",{type:"button",onclick:action,...opts},text);
const label=(title,e)=>N("label",{},title,e);
function status(text){info.textContent=text;}
let tab="office", workspace=null, workspaceLabel="", scopeToken=0, contextSeq=0, agentSeq=0, requestSeq=0;
let frameStop=null, redrawOffice=null, agents=[], model=null, busy=false, currentCard=null, selectedRecord=null;
let draft=false, pending=null, query="", graphZoom=1, showArchive=false, visibilityClosed=false;
let shared=false, fileSeq=0,refreshAfterWrite=false;
function shareNow(){try{return shared||window.localStorage.getItem(key+"share-private")==="true";}catch{return shared;}}
const key="orca-hq-pref-v1:";
try{shared=window.localStorage.getItem(key+"share-private")==="true";}catch{}
const prefs={get(k,fallback){
  if(k==="share-private")return shared;
  if(!/^(arcade-sound|office-tour-v1|ping-pong-tips|orbital-best|office-visual-quality-v1|office-camera-yaw-v1|tv-link)$/.test(k))return fallback;
  try {const v=window.localStorage.getItem(key+k);return v===null?fallback:JSON.parse(v);} catch{return fallback;}
},set(k,v){
  if(k==="share-private"){shared=v===true;updateTabs();}
  if(k==="share-private"||/^(arcade-sound|office-tour-v1|ping-pong-tips|orbital-best|office-visual-quality-v1|office-camera-yaw-v1|tv-link)$/.test(k))
    try{window.localStorage.setItem(key+k,JSON.stringify(v));}catch{}
}};
function hostHas(name){return host?.host?.has?.(name)===true;}
function updateTabs(){
  $("#workspace").textContent=shared?" · Private workspace":workspace?" · "+workspaceLabel:" · No workspace selected";
  if(shared)status("Screen share privacy on. Office labels are anonymous; the board and Brain are hidden.");
  document.querySelectorAll("[data-tab]").forEach(b=>{
    b.disabled=b.dataset.tab!=="office"&&shared;
    b.setAttribute("aria-pressed",String(b.dataset.tab===tab));
  });
}
function cleanView(){
  frameStop?.(); frameStop=null;
  content.replaceChildren();
}
function stashClear(){
  query="";graphZoom=1;showArchive=false;fileSeq++;refreshAfterWrite=false;model=null;currentCard=null;selectedRecord=null;pending=null;draft=false;busy=false;
}
// A different window can have already set the shared preference before its
// storage notification reaches this panel. Check observed permission at action
// and response boundaries, not only the event handler.
function retireIfShared(){
  if(!shareNow())return false;
  if(!shared||tab!=="office"){
    shared=true;stashClear();cleanView();open("office");updateTabs();
  }
  return true;
}
function rpc(input,ws){
  if(!hostHas("plugin.request"))throw new Error("Orca's approved HQ worker is unavailable.");
  return host.host.call("plugin.request",{name:"hq.board",input:{...input,workspace:ws},timeoutMs:5000})
    .then(result=>{
      if(!result?.output||!Number.isSafeInteger(result.output.revision))throw new Error("Invalid board reply.");
      return result.output;
    });
}
async function readBoard(redraw=true){
  if(retireIfShared()||!workspace||document.hidden||tab==="office"||busy)return;
  const token=scopeToken, serial=++requestSeq, ws=workspace;
  try{
    const next=await rpc({op:"list"},ws);
    if(token!==scopeToken||serial!==requestSeq||tab==="office"||document.hidden||busy)return;
    if(retireIfShared())return;
    if(model&&next.revision<model.revision)return;
    if(model&&model.revision!==next.revision&&(draft||pending)){draft=false;pending=null;fileSeq++;}
    model=next;deselectMissing();
    if(redraw&&!draft&&!pending)renderPrivate();
  }catch(e){
    if(token!==scopeToken||serial!==requestSeq)return;
    model=null;selectedRecord=null;pending=null;draft=false;renderPrivate();
    status("Board unavailable: "+String(e?.message||"check Orca approval.").slice(0,180));
  }
}
async function change(op, fields={}, success="Saved."){
  if(retireIfShared()||!model||!workspace||busy||document.hidden||tab==="office")return;
  const serial=++requestSeq, token=scopeToken, ws=workspace, old=model.revision;
  busy=true;
  content.setAttribute("aria-busy","true");
  try{
    const next=await rpc({op,...fields,revision:old},ws);
    if(token!==scopeToken||serial!==requestSeq||tab==="office"||document.hidden)return;
    if(retireIfShared())return;
    model=next;deselectMissing();draft=false;pending=null;renderPrivate();status(success);
  }catch(e){
    if(token!==scopeToken||serial!==requestSeq)return;
    status(String(e?.message||"Orca did not save the change.").slice(0,220)+" Refresh before retrying a conflict.");
  }finally{
    if(token===scopeToken&&serial===requestSeq){busy=false;content.removeAttribute("aria-busy");if(refreshAfterWrite){refreshAfterWrite=false;readBoard();}}
  }
}
function deselectMissing(){
  if(currentCard&&!model?.cards.some(c=>c.id===currentCard))currentCard=null;
  if(selectedRecord&&!model?.records.some(r=>r.id===selectedRecord))selectedRecord=null;
}
function freshAgents(){
  const seq=++agentSeq, token=scopeToken;
  if(!workspace||document.hidden||!hostHas("agents.list")){agents=[];return;}
  // Do not merge an unscoped event: it can belong to another workspace or terminal.
  host.host.call("agents.list",host.api?.major===1&&host.api.minor>=10?{workspaceId:workspace}:{}).then(async r=>{
    const check=await host.host.call("workspace.readContext",{});
    if(seq!==agentSeq||token!==scopeToken||check?.workspaceId!==workspace||document.hidden)return;
    if(!shared&&shareNow()){retireIfShared();return;}
    agents=projectAgents(r?.agents);redrawOffice?.();
    if(tab==="office")status(shared?"Screen share privacy on.":"Orca status only · "+agents.length+" observed · no transcripts or inferred task completion.");
  }).catch(()=>{if(seq===agentSeq&&token===scopeToken){agents=[];redrawOffice?.();if(tab==="office")status("Agent status unavailable. Check Orca approval.");}});
}
function showOffice(){
  const mount=N("div",{id:"office-root"});content.replaceChildren(mount);
  frameStop=mountOffice(mount,{storage:prefs,onRoster:fn=>{redrawOffice=fn;return ()=>{if(redrawOffice===fn)redrawOffice=null;};},rest:async route=>{
    if(route==="/state")return {version:"1.0.0",privacy:1,statusOnly:true,now:Date.now()/1000,
      agents:agents.slice(),manage:[],full:[],today:{input:0,output:0,partial:true}};
    if(route.startsWith("/desk/")){
      if(shared||document.hidden)throw new Error("Unknown agent");
      const row=agents.find(a=>a.profile===decodeURIComponent(route.split("?")[0].slice(6)));
      if(!row)throw new Error("Unknown agent");
      return agentDesk(row);
    }
    throw new Error("This operation is not available in Orca.");
  },os:{openExternal:url=>{
    // TV is the only source. Explicit click invokes the native host dialog.
    const target=new URL(url);
    if(target.protocol!=="https:"||shared||!workspace||!host?.shell?.openExternal)return;
    if(!["www.youtube.com","policies.google.com","www.tradingview.com","www.bloomberg.com","finance.yahoo.com","www.nbcnews.com","abcnews.go.com","news.sky.com","www.aljazeera.com","www.dw.com","www.cnbc.com","www.cnn.com"].includes(target.hostname))return;
    Promise.resolve(host.shell.openExternal(url)).then(r=>{if(r?.opened===false)status("External page was not opened.");}).catch(()=>status("External viewing is unavailable."));
  }}});
}
function open(next){
  if(!["office","board","brain"].includes(next)||document.hidden||(next!=="office"&&retireIfShared()))return;
  if(next===tab&&next==="office"&&frameStop)return;
  scopeToken++;requestSeq++;agentSeq++;busy=false;content.removeAttribute("aria-busy");pending=null;draft=false;model=null;
  tab=next;cleanView();updateTabs();
  if(next==="office"){showOffice();freshAgents();}
  else{
    status(workspace?"Local Orca HQ only. Card assignment never dispatches an agent.":"Open an Orca workspace to use Kanban and Brain.");
    renderPrivate();readBoard();
  }
}
function renderPrivate(){
  if(tab==="office")return;
  if(document.hidden){content.replaceChildren();return;}
  if(retireIfShared())return;
  if(!model){content.replaceChildren(N("p",{class:"empty"},workspace?"Loading workspace data…":"Choose an Orca workspace."));return;}
  if(tab==="board")renderBoard();else renderBrain();
}
function cardForm(c){
  const name=N("input",{required:"",maxlength:"160",value:c?.title||"",name:"title"});
  const details=N("textarea",{maxlength:"3000",rows:"3",name:"description"},c?.description||"");
  const who=N("input",{maxlength:"120",value:c?.assignee||"",name:"assignee"});
  const deps=N("input",{maxlength:"300",value:c?.depends.join(", ")||"",name:"depends"});
  const form=N("form",{onsubmit:e=>{
    e.preventDefault();
    change(c?"edit":"create",{id:c?.id,title:name.value,description:details.value,assignee:who.value,
      depends:deps.value.trim()?deps.value.split(",").map(v=>v.trim()):[]},c?"Card updated.":"Card created in Backlog.");
  },oninput:()=>{draft=true;}},N("h3",{},c?"Edit card":"New card"),
    label("Title",name),label("Description",details),label("Assignee or role (label only)",who),
    label("Prerequisite card IDs, comma separated",deps),
    N("div",{class:"controls"},N("button",{type:"submit"},c?"Save card":"Create card"),
      btn("Cancel",()=>{draft=false;currentCard=null;renderPrivate();})));
  return form;
}
function detail(c){
  const box=N("section",{class:"drawer","aria-label":"Card details"},
    N("div",{class:"row"},N("h2",{},c.id+" · "+c.title),btn("Close details",()=>{currentCard=null;draft=false;renderPrivate();})),
    N("p",{},c.assignee?"Assigned label: "+c.assignee:"Unassigned"),
    c.description&&N("p",{class:"literal"},c.description),
    c.depends.length&&N("p",{},"Prerequisites: "+c.depends.join(", ")));
  if(c.archived)box.append(btn("Restore card",()=>change("restore",{id:c.id},"Card restored.")));
  else if(c.status==="done")box.append(btn("Reopen",()=>change("reopen",{id:c.id},"Card reopened; existing evidence kept.")));
  else {
    const move=N("select",{"aria-label":"Move card to"},...columns.filter(k=>k!=="done").map(k=>N("option",{value:k},headings[k])));move.value=c.status;
    const evidence=N("textarea",{maxlength:"3000",rows:"3",required:"",name:"evidence","aria-label":"Completion evidence"});
    const confirmed=N("input",{type:"checkbox",required:"","aria-label":"Confirm Task Done"});
    box.append(N("div",{class:"controls"},btn("Edit",()=>{draft=true;box.replaceChildren(cardForm(c));}),move,
      btn("Move card",()=>change("move",{id:c.id,status:move.value},"Card moved."))),
      N("form",{class:"done-form",oninput:()=>{draft=true;},onsubmit:e=>{
        e.preventDefault();
        change("close",{id:c.id,evidence:evidence.value,confirm:confirmed.checked},"Done recorded. Brain captures it only if recording is enabled.");
      }},label("Completion evidence",evidence),label("I confirm this card is complete",confirmed),
        N("button",{type:"submit"},"Mark Done")));
  }
  if(!c.archived)box.append(btn("Archive",()=>change("archive",{id:c.id},"Card archived.")));
  box.append(N("details",{},N("summary",{},"Audit history ("+c.history.length+")"),
    N("ol",{},...c.history.slice().reverse().map(h=>N("li",{},h.at+" · "+h.kind, N("pre",{},typeof h.detail==="string"?h.detail:JSON.stringify(h.detail,null,2)))))));
  return box;
}
function renderBoard(){
  const title=N("div",{class:"heading"},N("h1",{},"Workspace Kanban"),
    N("p",{},"Independent HQ board. Orca agent status is read-only and never marks a card Done."));
  const toolbar=N("div",{class:"controls"},btn("New card",()=>{
      currentCard=null;draft=true;const f=cardForm();drawer.replaceChildren(f);f.querySelector("input").focus();
    }),btn("Refresh board",()=>{pending=null;draft=false;readBoard();}),btn(showArchive?"Hide archived":"Show archived",()=>{showArchive=!showArchive;draft=false;renderPrivate();}));
  const board=N("section",{class:"board","aria-label":"Kanban columns"});
  const drawer=N("div",{id:"card-detail"});
  const card=c=>{
    const b=btn(c.id+" · "+c.title,()=>{currentCard=c.id;draft=false;drawer.replaceChildren(detail(c));}, {class:"card","data-card":c.id,draggable:c.status!=="done"&&!c.archived});
    b.append(N("small",{},c.assignee||"Unassigned"));
    b.addEventListener("dragstart",e=>{e.dataTransfer?.setData("application/x-orca-hq-card",c.id);});
    return b;
  };
  for(const k of columns){
    const cards=model.cards.filter(c=>!c.archived&&c.status===k);
    const lane=N("section",{class:"lane","data-lane":k,ondragover:e=>{if(k!=="done"&&e.dataTransfer?.types.includes("application/x-orca-hq-card"))e.preventDefault();},
      ondrop:e=>{e.preventDefault();if(k==="done")return;const id=e.dataTransfer?.getData("application/x-orca-hq-card");if(id)change("move",{id,status:k},"Card moved.");}},
      N("h2",{},headings[k]+" ("+cards.length+")"),...cards.map(card));
    board.append(lane);
  }
  const active=model.cards.find(c=>c.id===currentCard);if(active)drawer.append(detail(active));
  content.replaceChildren(title,toolbar,board,...(showArchive?[N("section",{class:"archives"},N("h2",{},"Archived"),...model.cards.filter(c=>c.archived).map(card))]:[]),drawer);
}
function graph(rows){
  const nodes=new Map(),edges=[];
  const add=(id,title,kind)=>{if(!nodes.has(id))nodes.set(id,{id,title,kind,label:title,cluster:"project:workspace"});};
  add("project:workspace","This Orca workspace","project");
  for(const r of rows.slice(-40)){
    const rid="note:"+r.id;
    add(rid,r.kind==="completion"?r.id:r.title,r.kind==="completion"?"note":"reference");
    if(r.card){
      const cid="task:"+r.card;add(cid,r.card,"task");
      edges.push({from:"project:workspace",to:cid,kind:"board"},{from:cid,to:rid,kind:r.kind==="selected"?"owner linked copy":"completion record"});
    }else edges.push({from:"project:workspace",to:rid,kind:"selected copy"});
  }
  for(const r of rows.slice(-40))for(const d of r.depends||[]){
    if(nodes.has("task:"+d)&&nodes.has("task:"+r.card))edges.push({from:"task:"+r.card,to:"task:"+d,kind:"prerequisite"});
  }
  const data={nodes:[...nodes.values()],edges};
  const at=new Map(brainLayout(data,820,380).map(n=>[n.id,n]));
  const S=(tag,attrs={})=>{
    const e=document.createElementNS("http://www.w3.org/2000/svg",tag);
    for(const [k,v] of Object.entries(attrs))e.setAttribute(k,String(v));return e;
  };
  const z=graphZoom,w=820/z,h=380/z;
  const svg=S("svg",{viewBox:((820-w)/2)+" "+((380-h)/2)+" "+w+" "+h,role:"group","aria-label":"Workspace Brain evidence graph",class:"brain-graph"});
  for(const e of edges){
    const a=at.get(e.from),b=at.get(e.to);
    if(a&&b)svg.append(S("line",{x1:a.x,y1:a.y,x2:b.x,y2:b.y,stroke:"#9d816d","stroke-opacity":".55"}));
  }
  for(const n of nodes.values()){
    const a=at.get(n.id);if(!a)continue;
    const g=S("g",{transform:"translate("+a.x+","+a.y+")"});
    g.append(S("circle",{r:n.kind==="project"?11:7,fill:{project:"#d7ad69",task:"#83bc9d",note:"#b4aaea",reference:"#75c9d2"}[n.kind],stroke:"#191412","stroke-width":2}));
    const text=S("text",{x:11,y:4,fill:"#eae2d0","font-size":12});text.textContent=n.title.slice(0,28);g.append(text);
    if(n.id.startsWith("note:")){
      const pick=()=>{selectedRecord=n.id.slice(5);renderPrivate();content.querySelector("#brain-evidence")?.focus();};
      g.setAttribute("role","button");g.setAttribute("aria-label","Open "+n.title);g.setAttribute("tabindex","0");
      g.addEventListener("click",pick);g.addEventListener("keydown",e=>{if(e.key==="Enter"||e.key===" "){e.preventDefault();pick();}});
    }
    svg.append(g);
  }
  return svg;
}
function recordDetail(r){
  const out=N("section",{class:"drawer",id:"brain-evidence",tabindex:"-1"},N("h2",{},r.id+" · "+r.title),
    N("p",{},r.kind==="completion"?"Owner-confirmed task completion · "+r.card:"Explicit one-file Markdown copy"+(r.card?" · linked to "+r.card:"")),
    N("p",{},r.at),N("pre",{},markdown(r)));
  if(hostHas("files.saveAs")&&host?.files?.saveAs){
    out.append(btn("Save Markdown copy",async()=>{
      if(retireIfShared())return;
      const ws=workspace,token=scopeToken,revision=model?.revision,serial=requestSeq;
      const valid=()=>ws&&ws===workspace&&token===scopeToken&&serial===requestSeq&&!busy&&!shareNow()&&!document.hidden&&tab==="brain"&&selectedRecord===r.id&&model?.revision===revision&&model?.recording===true;
      if(!valid())return;
      try{
        // Panel broadcasts can be delayed. Validate the selected revision against the worker
        // at the user's click; do not offer stale bytes to the native dialog.
        const fresh=await rpc({op:"list"},ws),record=fresh.records.find(x=>x.id===r.id);
        if(!valid()||!fresh.recording||fresh.revision!==revision||!record){
          if(token===scopeToken){pending=null;draft=false;await readBoard();status("Board or consent changed. Select the current record to save.");}return;
        }
        if(!navigator.userActivation?.isActive){status("The save gesture expired. Click Save Markdown copy again.");return;}
        await Promise.resolve(host.files.saveAs({suggestedName:"orca-hq-rec-"+r.id.slice(4)+"-"+r.at.replace(/\D/g,"").slice(0,17)+".md",mimeType:"text/markdown",data:markdown(record)}))
        .then(x=>{if(ws===workspace)status(x?.status==="saved"?"Markdown copy saved via Orca.":"No Markdown copy saved.");})
        .catch(()=>{if(ws===workspace)status("Copy not saved. Native Save As is unavailable.");});
      }catch{if(token===scopeToken){pending=null;draft=false;await readBoard();status("Current workspace or consent could not be verified. Nothing saved.");}}
    }));
  }else out.append(N("p",{},"Native Save As is unavailable in this surface."));
  return out;
}
function importUI(){
  const pick=N("input",{type:"file",accept:".md,text/markdown","aria-label":"Choose one Markdown file"});
  const preview=N("div",{class:"preview"});
  pick.addEventListener("change",async()=>{
    const f=pick.files?.[0];pick.value="";pending=null;preview.replaceChildren();
    if(!f)return;
    const token=scopeToken,selection=++fileSeq,revision=model?.revision;
    if(!/\.md$/i.test(f.name)||f.size>64000){status("Choose one Markdown file under 64 KB.");return;}
    try{
      const text=await f.text();
      if(token!==scopeToken||selection!==fileSeq||model?.revision!==revision||tab!=="brain"||shareNow()||document.hidden||!model?.recording)return;
      if(text.length>16000||text.includes("\u0000")){status("Selected note is too large or not text.");return;}
      // Draft contents are never rendered or saved before explicit confirmation.
      pending={name:f.name,text};draft=true;
      const related=N("select",{"aria-label":"Optional linked card"},N("option",{value:""},"No linked card"),
        ...model.cards.filter(c=>!c.archived).map(c=>N("option",{value:c.id},c.id+" · "+c.title)));
      preview.append(label("Optional related HQ card",related),N("p",{},"Copy "+f.name+" into this workstation’s Brain? Original untouched. The copy is local and may include personal text."),
        btn("Confirm selected note copy",()=>{if(pending&&model?.revision===revision&&selection===fileSeq)change("import",{...pending,related:related.value,confirm:true},"Selected note copied as inert text.");}),
        btn("Cancel",()=>{pending=null;draft=false;preview.replaceChildren();}));
    }catch{status("The selected file could not be read.");}
  });
  return N("details",{},N("summary",{},"Import one selected Markdown note"),N("p",{},"Choose a Markdown file from any folder, including your vault. No vault scanning, folder grants or background export."),pick,preview);
}
function renderBrain(){
  const h=N("div",{class:"heading"},N("h1",{},"Agentic Brain"),N("p",{},"Workspace-local evidence. Orca’s agent status does not trigger recording."));
  const controls=N("div",{class:"controls"},btn(model.recording?"Stop recording":"Enable recording",
    ()=>change("recording",{enabled:!model.recording,confirm:true},model.recording?"Recording stopped; copies hidden.":"Recording on for future local Done actions. No backfill.")),
    btn("Refresh Brain",()=>{pending=null;draft=false;readBoard();}));
  const clear=N("details",{},N("summary",{},"Remove saved Brain copies"),N("p",{},"This clears only HQ Brain copies and turns recording off. Kanban and files saved outside HQ remain untouched."),
    btn("Clear all Brain copies",()=>change("wipe",{confirm:true},"HQ Brain copies cleared.")));
  if(!model.recording){content.replaceChildren(h,controls,N("p",{class:"empty"},"Recording is off. No copies or evidence are shown."),clear);return;}
  const find=N("input",{type:"search",value:query,placeholder:"Search notes, cards or evidence","aria-label":"Search Brain"});
  const list=N("div",{class:"records","aria-label":"Brain records"});
  const found=()=>model.records.filter(r=>[r.title,r.card,r.assignee,r.body,r.id].some(v=>String(v||"").toLowerCase().includes(query.toLowerCase())));
  function results(){
    const rows=found().slice().reverse();
    list.replaceChildren(...(rows.length?rows.map(r=>btn(r.id+" · "+r.title,()=>{selectedRecord=r.id;renderPrivate();}, {class:"record","aria-pressed":selectedRecord===r.id})): [N("p",{},"No matching records.")]));
  }
  find.addEventListener("input",()=>{query=find.value;results();});
  results();
  const zoom=delta=>{graphZoom=Math.max(1,Math.min(2,graphZoom+delta));renderBrain();};
  const focus=model.records.find(r=>r.id===selectedRecord);
  content.replaceChildren(h,controls,importUI(),N("div",{class:"controls"},find,btn("Zoom in",()=>zoom(.25)),btn("Zoom out",()=>zoom(-.25))),graph(model.records),list,focus&&recordDetail(focus),clear);
}
async function context(forceClear=false){
  const seq=++contextSeq;
  if(forceClear){scopeToken++;agentSeq++;requestSeq++;agents=[];stashClear();if(tab==="office")cleanView();else renderPrivate();}
  try{
    if(!hostHas("workspace.readContext"))throw new Error("Workspace access not approved.");
    const data=await host.host.call("workspace.readContext",{});
    if(seq!==contextSeq||document.hidden)return;
    const next=typeof data?.workspaceId==="string"&&data.workspaceId?data.workspaceId:null;
    if(next!==workspace){
      scopeToken++;agentSeq++;requestSeq++;agents=[];stashClear();
      workspace=next;workspaceLabel=String(data?.displayName||"Current workspace").slice(0,100);updateTabs();
      if(tab==="office"){cleanView();showOffice();}else renderPrivate();
    }
    if(tab==="office"){if(!frameStop)showOffice();freshAgents();}
    else if(workspace)readBoard();
    if(!workspace)status("Open an Orca workspace first.");
  }catch(e){
    if(seq!==contextSeq)return;
    workspace=null;workspaceLabel="";agents=[];stashClear();updateTabs();if(tab!=="office")renderPrivate();else if(!frameStop)showOffice();
    status(String(e?.message||"Orca workspace unavailable."));
  }
}
const disposers=[];
for(const b of document.querySelectorAll("[data-tab]"))b.addEventListener("click",()=>open(b.dataset.tab));
connectOffice(open,status);updateTabs();
if(host){
  // Opening an editor surface does not require reading its document contents.
  const listen=(name,fn)=>{const x=host.on?.(name,fn);if(x?.dispose)disposers.push(()=>x.dispose());};
  listen("workspace.changed", data=>{
    if(data&&data.workspaceId===workspace){if(tab==="office")freshAgents();return;}
    context(true);
  });
  listen("agent.status.changed",()=>{if(tab==="office")freshAgents();});
  const p=host.plugin?.on?.("hq.changed",()=>{
    if(tab==="office"||document.hidden)return;
    fileSeq++;
    if(busy){refreshAfterWrite=true;return;}
    if(tab==="brain"){
      pending=null;draft=false;model=null;selectedRecord=null;content.replaceChildren();
    }
    readBoard();
  });
  if(p?.dispose)disposers.push(()=>p.dispose());
  showOffice();context();
  window.addEventListener("storage",e=>{
    if(e.key!==key+"share-private"&&e.key!==null)return;
    let next=false;try{next=window.localStorage.getItem(key+"share-private")==="true";}catch{return;}
    if(next===shared)return;
    shared=next;stashClear();cleanView();open("office");updateTabs();
  });
  document.addEventListener("visibilitychange",()=>{
    if(document.hidden){
      visibilityClosed=true;scopeToken++;agentSeq++;requestSeq++;contextSeq++;agents=[];stashClear();cleanView();
    }else if(visibilityClosed){
      visibilityClosed=false;if(tab==="office")showOffice();else renderPrivate();context();
    }
  });
  window.addEventListener("pagehide",()=>{scopeToken++;contextSeq++;agentSeq++;requestSeq++;cleanView();for(const dispose of disposers)dispose();},{once:true});
}else status("Open in Orca Desktop to use this plugin. No simulated tasks or data are loaded here.");
