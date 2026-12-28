import { mountOffice, brainLayout } from "/office.mjs";
const $=s=>document.querySelector(s), nav=[...document.querySelectorAll("[data-view]")], room=$("#room"), owner=$("#owner"), message=$("#notice");
let token=location.hash.slice(1),route="office",stop=null,epoch=0,store=null,editing=null,creating=false,selected=null,query="",filter="all",copy=null;
if(/^[a-f0-9]{64}$/.test(token)){
  try{sessionStorage.setItem("ahq-owner-session",token);}catch{}
  history.replaceState(null,"",location.pathname);
}else try{token=sessionStorage.getItem("ahq-owner-session")??"";}catch{}
const pref=Object.create(null);
let sharing=false,mutating=false,dropTarget=null;
const titleCase=s=>s==="todo"?"To do":s.charAt(0).toUpperCase()+s.slice(1);
const put=(n,...xs)=>{for(const x of xs.flat(Infinity))if(x!==undefined&&x!==null&&x!==false)n.append(x instanceof Node?x:document.createTextNode(String(x)));return n;};
function h(tag,attrs={},...xs){const n=document.createElement(tag);for(const [k,v] of Object.entries(attrs)){if(k.startsWith("on"))n.addEventListener(k.slice(2),v);else if(k==="class")n.className=v;else if(["disabled","checked","selected","hidden","multiple","required","readOnly"].includes(k))n[k]=Boolean(v);else if(v!==undefined&&v!==null)n.setAttribute(k,String(v));}return put(n,...xs);}
const button=(name,fn,options={})=>h("button",{type:"button",onclick:fn,...options},name);
const hint=text=>h("p",{class:"muted"},text);
function say(text=""){message.hidden=!text;message.textContent=text;}
async function api(path,body){
  const r=await fetch("/api"+path,{cache:"no-store",credentials:"omit",method:body===undefined?"GET":"POST",headers:{"X-HQ-Owner":token,...(body===undefined?{}:{"Content-Type":"application/json"})},body:body===undefined?undefined:JSON.stringify(body)});
  const x=await r.json();
  if(!r.ok)throw Error(x.error||"Local request failed.");
  return x;
}
const storage={get:(key,fallback)=>key==="share-private"?sharing:(pref[key]??fallback),set:(key,v)=>{pref[key]=v;if(key==="share-private")setPrivacy(v===true,true);}};
function clearPane(){store=null;copy=null;owner.replaceChildren();}
function setPrivacy(on,fromOffice=false){
  if(sharing===on)return;
  sharing=on;
  $("#privacy").setAttribute("aria-pressed",String(on));
  for(const b of nav)b.disabled=on&&b.dataset.view!=="office";
  if(on){clearPane();say("Screen-share privacy is on for this HQ window. Other apps and downloaded notes are not covered.");}
  else say();
  if(!fromOffice)void go("office");
}
$("#privacy").addEventListener("click",()=>setPrivacy(!sharing));
async function refresh(expected=epoch){
  const x=await api("/owner");
  if(expected!==epoch||sharing)return false;
  store=x;$("#mode").textContent=x.demo?"Codex · fictional demo":"Codex · local companion";
  $("#mode").classList.toggle("demo",x.demo);
  return true;
}
for(const n of nav)n.addEventListener("click",()=>void go(n.dataset.view));
async function go(view){
  if(sharing&&view!=="office")return;
  route=view;const active=++epoch;
  for(const n of nav)n.setAttribute("aria-pressed",String(n.dataset.view===view));
  stop?.();stop=null;
  clearPane();room.hidden=view!=="office";owner.hidden=view==="office";
  if(view==="office"){
    stop=mountOffice(room,{rest:(where,options={})=>api(where,options.method==="POST"?options.body:undefined),storage});
    if(!sharing)try{await refresh(active);}catch(e){say(e.message);}
  }else{
    owner.replaceChildren(h("p",{class:"muted"},"Loading local data…"));
    try{if(await refresh(active))paint();}
    catch(e){if(active===epoch)owner.replaceChildren(h("p",{class:"empty"},e.message));}
  }
}
function paint(){
  if(sharing||!store)return;
  if(!store.configured){owner.replaceChildren(h("p",{class:"empty"},"No local store. Start the fictional demo or initialize an explicitly selected folder."));return;}
  if(route==="board")board();
  if(route==="brain")brain();
  if(route==="settings")settings();
}
async function action(path,body){
  const active=epoch;if(sharing||mutating)return false;mutating=true;const buttons=owner.querySelectorAll("button");buttons.forEach(b=>b.disabled=true);
  try{const result=await api(path,body);if(active!==epoch||sharing)return false;await refresh(active);if(active!==epoch||sharing)return false;say(result.notice);paint();return result;}
  catch(e){if(active===epoch&&!sharing)say(e.message);return false;}
  finally{mutating=false;if(active===epoch&&!sharing)buttons.forEach(b=>b.disabled=false);}
}
const heading=(title,others=[])=>h("div",{class:"bar"},h("h1",{},title),button("Refresh",async()=>{try{await refresh();paint();}catch(e){say(e.message);}}),others);
const field=(name,input)=>h("label",{},name,input);
function board(){
  const b=store.board;
  if(editing&&!b.cards.some(c=>c.id===editing))editing=null;
  const lanes=h("div",{class:"columns"},b.columns.map(status=>{
    const cards=b.cards.filter(c=>c.status===status);
    return h("section",{class:"lane",ondragover:e=>{if(e.dataTransfer?.types.includes("application/x-ahq-local-card")){e.preventDefault();e.dataTransfer.dropEffect="move";}},ondrop:async e=>{e.preventDefault();let moved;try{moved=JSON.parse(e.dataTransfer.getData("application/x-ahq-local-card"));}catch{return;}const c=b.cards.find(c=>c.id===moved?.id&&c.revision===moved.revision);if(!c||!c.next.includes(status))return say("That lane transition is unavailable. Refresh if the card changed.");if(["blocked","done"].includes(status)){editing=c.id;creating=false;dropTarget=status;board();$("#card-detail")?.scrollIntoView({block:"nearest"});return say("Add the required evidence before confirming this move.");}await action("/board",{action:"move",id:c.id,revision:c.revision,status});}},h("h2",{},titleCase(status),h("span",{},cards.length)),cards.map(c=>
      button(h("span",{},h("b",{},c.title),h("small",{},c.assignee||"Unassigned"),h("small",{},c.id.slice(0,8))),
        ()=>{creating=false;editing=c.id;board();$("#card-detail")?.scrollIntoView({block:"nearest"});},{class:"card "+status,"aria-pressed":c.id===editing,draggable:"true",ondragstart:e=>{e.dataTransfer.effectAllowed="move";e.dataTransfer.setData("application/x-ahq-local-card",JSON.stringify({id:c.id,revision:c.revision}));}})));
  }));
  const card=b.cards.find(c=>c.id===editing);
  owner.replaceChildren(heading("Local Kanban",button("New card",()=>{creating=true;editing=null;board();$("#card-detail")?.scrollIntoView({block:"nearest"});},{class:"primary"})),
    h("p",{class:"info"},"Owner-managed workflow. Moving a card to Running records a manual start, not a Codex dispatch. Closing a card ",b.recording?"creates a linked Brain record.":"records board history only; Brain recording is off."),
    h("div",{class:"columnWrap"},lanes),creating||card?cardDetail(card,b):hint("Select a card to review evidence, dependencies and history."));
}
function cardDetail(card,b){
  const title=h("input",{name:"title",value:card?.title||"",maxlength:140,required:true}),description=h("textarea",{name:"description",maxlength:4000},card?.body||""),
    assignment=h("input",{name:"assignee",value:card?.assignee||"",maxlength:96,list:"observed-desks"}), due=h("input",{name:"due",type:"date",value:card?.due||""}),
    deps=h("select",{multiple:true,"aria-label":"Depends on"},b.cards.filter(c=>c.id!==card?.id).map(c=>h("option",{value:c.id,selected:card?.dependencies.includes(c.id)},c.title+" · "+c.id.slice(0,8)))),
    observed=h("datalist",{id:"observed-desks"},store.desks.map(d=>h("option",{value:d.name})));
  const form=h("form",{class:"formGrid",onsubmit:async e=>{e.preventDefault();const req={action:card?"edit":"create",title:title.value,body:description.value,assignee:assignment.value,due:due.value,dependencies:[...deps.selectedOptions].map(x=>x.value)};if(card)Object.assign(req,{id:card.id,revision:card.revision});
    const result=await action("/board",req);if(result){if(!card){creating=false;editing=result.card.id;}board();}
  }},field("Card title",title),field("Owner assignment (manual label)",assignment),field("Schedule date (manual)",due),field("Dependencies",deps),
    h("label",{class:"span"},"Description",description),observed,h("div",{class:"span row"},h("button",{type:"submit",class:"primary"},card?"Save changes":"Create card"),button("Cancel",()=>{creating=false;editing=null;board();})));
  const controls=[];
  if(card){
    controls.push(h("p",{class:"muted"},"Card ",h("code",{},card.id)," · ",titleCase(card.status)," · revision ",card.revision));
    if(card.unmet.length)controls.push(h("p",{class:"info"},"Open dependencies: ",card.unmet.map(id=>b.cards.find(c=>c.id===id)?.title||id).join(", ")));
    const move=h("select",{"aria-label":"Move card to"},card.next.map(s=>h("option",{value:s,selected:s===dropTarget},titleCase(s))));
    dropTarget=null;
    const evidence=h("textarea",{maxlength:2000,"aria-label":"Blocker or completion evidence",placeholder:"Write a blocker reason, completion evidence, or owner note…"});
    controls.push(h("div",{class:"panel"},h("h3",{},"Status and evidence"),field("Move card to",move),field("Evidence",evidence),h("div",{class:"row"},
      button("Move card",async()=>{const status=move.value;if(status==="done"&&!window.confirm("Confirm this work really completed. This records an owner-confirmed event, not a server worker receipt."))return;await action("/board",{action:"move",id:card.id,revision:card.revision,status,note:evidence.value,confirmed:status==="done"});}),
      button("Add evidence note",()=>action("/board",{action:"note",id:card.id,revision:card.revision,note:evidence.value})))));
    controls.push(h("h3",{},"Card history"),h("ol",{class:"history"},[...card.history].reverse().map(e=>h("li",{},h("b",{},e.type),e.into?" · "+titleCase(e.into):"",e.note?" · "+e.note:"",e.record?button("Open Brain record",()=>{selected=e.record;void go("brain");}):null,h("div",{class:"muted"},new Date(e.time).toLocaleString())))));
  }
  return h("section",{class:"panel",id:"card-detail"},h("h2",{},card?card.title:"Create a card"),card&&["archived","done"].includes(card.status)?hint("Reopen this card to edit its current fields. Prior closure evidence is preserved."):form,controls);
}
function graph(records){
  const nodes=[],edges=[],map=new Map();
  const add=(id,kind,label,cluster,record)=>{if(!map.has(id)){const node={id,kind,label,cluster,record};nodes.push(node);map.set(id,node);}return id;};
  for(const r of records.slice(0,48)){
    const hub=add("project:"+r.project,"project",r.project,"project:"+r.project);
    if(r.kind==="completion"){
      const card=add("card:"+r.task,"task","Card "+r.task.slice(0,8),hub,r);
      const note=add("note:"+r.id,"note",r.title,hub,r);
      if(!edges.some(e=>e.from===card&&e.to===hub))edges.push({from:card,to:hub});
      edges.push({from:card,to:note});
      if(r.agent){const a=add("assignee:"+r.agent,"agent",r.agent,hub);if(!edges.some(e=>e.from===card&&e.to===a))edges.push({from:card,to:a});}
    }else{
      const note=add("note:"+r.id,"reference",r.title,hub,r);
      edges.push({from:note,to:hub});
      if(r.related&&map.has("note:"+r.related))edges.push({from:note,to:"note:"+r.related});
    }
  }
  for(const r of records.slice(0,48))if(r.kind==="reference"&&r.related&&map.has("note:"+r.related)&&!edges.some(e=>e.from==="note:"+r.id&&e.to==="note:"+r.related))edges.push({from:"note:"+r.id,to:"note:"+r.related});
  return {nodes,edges};
}
function graphPanel(records){
  if(!records.length)return h("p",{class:"empty"},"No matching records to map.");
  const g=graph(records), positions=brainLayout(g,960,460), by=new Map(positions.map(n=>[n.id,n]));
  const svg=(tag,attrs)=>{const n=document.createElementNS("http://www.w3.org/2000/svg",tag);for(const [k,v] of Object.entries(attrs))n.setAttribute(k,v);return n;};
  const map=svg("svg",{class:"graph",viewBox:"0 0 960 460",role:"group","aria-label":"Local Agentic Brain record graph"});
  for(const edge of g.edges){
    const a=by.get(edge.from),b=by.get(edge.to);map.append(svg("line",{x1:a.x,y1:a.y,x2:b.x,y2:b.y,stroke:"#83aa92","stroke-opacity":.44}));
  }
  for(const n of positions){
    const out=svg("g",{transform:"translate("+n.x+","+n.y+")",...(n.record?{role:"button",tabindex:0,"aria-label":n.label}:{})});
    out.append(svg("circle",{r:n.kind==="project"?20:n.kind==="task"?10:8,fill:({project:"#dac086",task:"#afcfae",agent:"#80a8ae",note:"#f0c784",reference:"#afadc9"})[n.kind],stroke:n.record?.id===selected?"#fff":"#263d2c","stroke-width":2}));
    const tip=svg("title",{});tip.textContent=n.label;out.append(tip);
    if(n.kind==="project"||n.record?.id===selected){const label=svg("text",{y:32,"text-anchor":"middle"});label.textContent=n.label.slice(0,30);out.append(label);}
    if(n.record){const choose=()=>{selected=n.record.id;brain();};out.addEventListener("click",choose);out.addEventListener("keydown",e=>{if(e.key==="Enter"||e.key===" "){e.preventDefault();choose();}});}
    map.append(out);
  }
  return map;
}
function brain(){
  const all=store.records, r=all.find(x=>x.id===selected);
  const list=h("div",{class:"list","aria-label":"Local matches"}), map=h("div",{});
  const find=h("input",{type:"search",value:query,placeholder:"Search title or note text","aria-label":"Search Agentic Brain",oninput:e=>{query=e.target.value;update();}});
  const select=h("select",{"aria-label":"Record type",onchange:e=>{filter=e.target.value;update();}},["all","completion","reference"].map(v=>h("option",{value:v,selected:filter===v},v==="all"?"All records":titleCase(v))));
  function update(){
    const q=query.trim().toLowerCase(), hits=all.filter(x=>(filter==="all"||x.kind===filter)&&(!q||(x.title+" "+x.text+" "+(x.task||"")).toLowerCase().includes(q)));
    list.replaceChildren(...(hits.length?hits.map(x=>button(x.title+" · "+x.kind,()=>{selected=x.id;brain();},{"aria-pressed":selected===x.id})):[hint("No matching local records.")]));
    map.replaceChildren(graphPanel(hits));if(hits.length>48)map.append(hint("Graph shows at most 48 recent matching records; the complete results remain in the list."));
  }
  const right=h("div",{},field("Search records",find),field("Filter",select),list);
  if(r){
    right.append(h("section",{class:"panel"},h("h2",{},r.title),hint(r.kind==="completion"?(r.provenance||"Owner-entered completion"):"Owner-selected Markdown copy"),
      r.card?h("p",{},"Card ",h("code",{},r.card)," · closure ",r.cycle):null,
      r.agent?hint("Owner-entered assignment: "+r.agent):null,h("p",{class:"excerpt"},r.text),
      h("div",{class:"row"},button("Download Markdown",()=>void download(r.id)),button(r.shared?"Revoke model grant":"Grant this note to model tools",()=>{
        if(!r.shared&&!window.confirm("Allow model tools to retrieve this masked copy only while the global Model notes setting is also on? Already returned text cannot be recalled."))return;
        void action("/grant",{id:r.id,shared:!r.shared});
      }))));
  }
  update();
  owner.replaceChildren(heading("Agentic Brain"),h("p",{class:"info"},all.length+" local records. Completion provenance is owner-confirmed local Kanban, never inferred from a Codex turn. Optional Obsidian transfer is manual and does not modify originals."),
    h("div",{class:"brain-grid"},map,right),referenceForm(all));
}
function referenceForm(records){
  const file=h("input",{type:"file",accept:".md,text/markdown","aria-label":"Select one Markdown file"}),
    label=h("input",{value:copy?.title||"",maxlength:140,required:true}), preview=h("textarea",{readOnly:true,"aria-label":"Selected note preview"},copy?.text||""),
    related=h("select",{"aria-label":"Link to a completion"},h("option",{value:""},"No link"),records.filter(r=>r.kind==="completion").map(r=>h("option",{value:r.id},r.title))),
    confirm=h("input",{type:"checkbox",required:true});
  file.addEventListener("change",async()=>{
    const f=file.files[0], active=epoch;
    if(!f||!f.name.toLowerCase().endsWith(".md")||f.size>64_000){say("Choose one Markdown file no larger than 64 KB.");return;}
    const text=await f.text();
    if(active!==epoch||sharing)return;
    if(!text.trim()||text.length>16000){say("The selected note is empty or exceeds 16,000 characters.");return;}
    copy={title:f.name.slice(0,-3),text};brain();
  });
  const form=copy?h("form",{onsubmit:async e=>{
    e.preventDefault();
    if(!copy||!confirm.checked)return;
    if(await action("/reference",{title:label.value,text:copy.text,related:related.value||null,confirmed:true})){copy=null;brain();}
  }},field("Title",label),field("Unmasked local preview (never sent to a model)",preview),field("Related completion (optional)",related),
  h("label",{class:"check"},confirm,"Save a masked local copy (up to 8,000 characters after masking; longer notes are refused, not cut). Original Markdown is never modified."),h("button",{type:"submit",class:"primary"},"Import selected copy"),
  button("Cancel preview",()=>{copy=null;brain();})):null;
  return h("section",{class:"panel"},h("h2",{},"Optional Obsidian transfer"),hint("Pick one Markdown file or put a downloaded record into your own vault. No vault scan, permanent folder grant, automatic exporting or overwrite is supplied by Codex."),file,form);
}
async function download(id){
  try{const active=epoch,{filename,markdown}=await api("/export/"+id);if(active!==epoch||sharing)return;const url=URL.createObjectURL(new Blob([markdown],{type:"text/markdown;charset=utf-8"})),a=h("a",{href:url,download:filename});document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);}
  catch(e){say(e.message);}
}
function settings(){
  const choices=[
    ["tracking","Observe explicitly scoped Codex lifecycle metadata","Requires reviewed local Codex hooks; stopping clears the desk list."],
    ["recording","Record local Kanban closures to Agentic Brain","Applies to future explicit owner closures only. Existing records remain local."],
    ["modelSummary","Allow the MCP overview to see status summaries","The connected model may receive fake-named session status and generic event descriptions, not transcripts."],
    ["modelNotes","Allow model tools to retrieve individually granted notes","Each note also needs its own explicit grant. Revocation blocks future retrieval but cannot recall previous output."]
  ];
  owner.replaceChildren(heading("Local settings"),h("p",{class:"info"},"Selected workspace label: ",store.label,". Its filesystem path is not sent to MCP or displayed here."),
    h("form",{class:"panel",onsubmit:e=>{e.preventDefault();const form=new FormData(e.currentTarget);void action("/settings",Object.fromEntries(choices.map(([k])=>[k,form.has(k)])));}},choices.map(([k,label,detail])=>h("label",{class:"check"},h("input",{type:"checkbox",name:k,checked:store[k]}),h("span",{},label,h("br"),h("small",{},detail)))),h("button",{type:"submit",class:"primary"},"Save explicit choices")),
    h("section",{class:"panel"},h("h2",{},"Host boundaries"),hint("No permanent Codex sidebar, native Stop, token billing, provider limits, auth changes, transcript tailing, agent creation, worker dispatch or automatic vault access. Use Codex for its native controls.")));
}
addEventListener("pagehide",()=>{stop?.();stop=null;clearPane();});
void go("office");
