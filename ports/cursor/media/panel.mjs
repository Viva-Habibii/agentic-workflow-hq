import {mountOffice,brainGraph,brainLayout,brainFocusLayout,brainFilter,brainSort} from './office.mjs';
const api=acquireVsCodeApi(), main=document.getElementById('office'), page=document.getElementById('page');
const status=document.getElementById('status'), observer=document.getElementById('observe'), flight=new Map();
const views=new Set(['office','board','brain']);
const fail=e=>{status.textContent=String(e?.message||'HQ is unavailable.');status.hidden=false};
let id=0, seq=0, mounted=null, tab=null;
const storageApi={
  get(k,def){const all=api.getState()||{};return Object.hasOwn(all,k)?all[k]:def},
  set(k,v){api.setState({...api.getState(),[k]:v});if(k==='share-private')showPrivacy(v===true)}
};
function call(method,arg={}){
  return new Promise((resolve,reject)=>{
    const key=++id;
    const timer=setTimeout(()=>{flight.delete(key);reject(Error('The local HQ request timed out.'))},33000);
    flight.set(key,{resolve,reject,timer});
    api.postMessage({id:key,method,arg});
  });
}
function node(tag,text='',props={}){
  const n=document.createElement(tag);
  if(text)n.textContent=text;
  for(const [k,v] of Object.entries(props)){
    if(k==='on')n.addEventListener('click',v);
    else if(k==='class')n.className=v;
    else if(k==='disabled')n.disabled=!!v;
    else n.setAttribute(k,v);
  }
  return n;
}
function button(name,fn,props={}){
  return node('button',name,{type:'button',...props,on:()=>Promise.resolve().then(fn).catch(fail)});
}
function display(value){status.textContent=value||'';status.hidden=!value}
function showPrivacy(value){
  for(const n of document.querySelectorAll('nav button[data-tab]'))if(n.dataset.tab!=='office')n.disabled=value;
  observer.disabled=value;
  if(value){const dialog=document.getElementById('desk');if(dialog.open)dialog.close();if(tab!=='office')void go('office')}
}
async function desk(profile){
  if(storageApi.get('share-private',false)||tab!=='office')return;
  const generation=seq, p=await call('office/desk',{id:profile});
  if(generation!==seq||storageApi.get('share-private',false)||tab!=='office'||document.hidden)return;
  if(!p)return display('The local observation is unavailable or was revoked.');
  const msg={start:'This workspace reported a turn start. It is not a confirmed job.',done:'Cursor reported that a turn ended. No card was closed.',error:'Cursor reported a turn error. More detail is not collected.',aborted:'Cursor reported an aborted turn.',end:'Cursor reported a session end.'};
  document.getElementById('deskHeading').textContent=p.name;
  const info=document.getElementById('deskText');
  info.textContent=(msg[p.kind]||'No current signal.')+' Last signal: '+new Date(p.at).toLocaleTimeString()+'.';
  if(p.assignments?.length)info.append(node('p','Open assigned local cards: '+p.assignments.map(x=>x.title).join(', ')));
  info.append(node('p','Prompts, transcripts, model usage and model controls are not available in this port.'));
  document.getElementById('desk').showModal();
}
function attachOffice(){
  if(mounted)return;
  mounted=mountOffice(main,{
    storage:storageApi,port:{desk, tv:()=>display('Lounge visuals only. TV streams are not enabled in the Cursor edition.')},
    async rest(p){
      if(p!=='/state')throw Error('This host does not offer that capability.');
      const data=await call('office/state');
      observer.setAttribute('aria-pressed',String(data.observe===true));
      observer.textContent=data.observe?'Session observation on':'Session observation off';
      if(!data.observe&&!status.textContent)display('Observation is off. The office and arcade work without reading agent activity.');
      return data;
    }
  });
}
const prompts={
  title:'Title',description:'Description',project:'Project',assignee:'Assignee label',evidence:'Evidence or note'
};
function formCard(card,data){
  const d=node('dialog','',{'aria-label':card?'Edit card':'Create card'}),form=node('form'),fields={};
  form.append(node('h2',card?'Edit local card':'New local card'));
  for(const k of ['title','description','project','assignee','evidence']){
    const field=node(k==='description'||k==='evidence'?'textarea':'input','',{maxlength:{title:140,description:1800,project:70,assignee:70,evidence:800}[k],name:k});
    if(k==='title')field.required=true;
    field.value=card?.[k]||'';
    const label=node('label',prompts[k]);label.append(field);form.append(label);fields[k]=field;
  }
  if(card){
    const history=node('details');history.append(node('summary','Audit history — '+card.history.length+' entries'+(card.historyTrimmed?' (older changes trimmed)':'')));
    for(const e of [...card.history].reverse()){
      history.append(node('p',new Date(e.at).toLocaleString()+' · '+e.type+(e.from?' · '+(data.caption[e.from]||e.from)+' → '+(data.caption[e.to]||e.to):'')+(e.changes?.length?' · '+e.changes.join(', '):'')+(e.evidence?' · '+e.evidence:'')));
    }
    form.append(history);
  }
  const controls=node('div','',{class:'actions'});
  if(!card||card.status!=='done') controls.append(node('button',card?'Save changes':'Create card',{type:'submit'}));
  controls.append(button('Cancel',()=>d.close()));
  if(card?.status==='done'){
    for(const key of ['title','description','project','assignee','evidence'])fields[key].readOnly=true;
    controls.append(button('Reopen card',async()=>{await call('board/reopen',{id:card.id,revision:card.revision});d.close();await go('board')}));
  }
  form.append(controls);d.append(form);document.body.append(d);d.addEventListener('close',()=>d.remove(),{once:true});d.showModal();
  form.addEventListener('submit',e=>{e.preventDefault();const arg=Object.fromEntries(Object.entries(fields).map(([k,f])=>[k,f.value]));
    void call(card?'board/edit':'board/create',card?{id:card.id,revision:card.revision,...arg}:arg).then(()=>{d.close();return go('board')}).catch(fail)
  });
}
async function move(card,to){
  if(!views.has(tab)||tab!=='board')return;
  if(to==='done'){const closed=await call('board/close',{id:card.id,revision:card.revision});await go('board');if(closed?.notePending)display('Card closed. The linked local Markdown is pending; check Agentic Brain to retry.');return}
  if(card.status==='done'){const reopened=await call('board/reopen',{id:card.id,revision:card.revision});if(to!=='ready')await call('board/edit',{id:card.id,status:to,revision:reopened.revision});await go('board');return}
  await call('board/edit',{id:card.id,status:to,revision:card.revision});await go('board');
}
function board(data){
  const head=node('div','',{class:'sectionhead'});head.append(node('h1','Local Kanban'),button('New card',()=>formCard(null,data)),button('Refresh',()=>go('board')));
  const grid=node('div','',{class:'board'});
  for(const c of data.columns){
    const tasks=data.tasks.filter(t=>t.status===c), sec=node('section','',{class:'column','aria-label':data.caption[c]});
    sec.append(node('h2',data.caption[c]+' · '+tasks.length));
    sec.addEventListener('dragover',e=>{if(e.dataTransfer.types.includes('application/x-hq-card'))e.preventDefault()});
    sec.addEventListener('drop',e=>{e.preventDefault();const t=data.tasks.find(t=>t.id===e.dataTransfer.getData('application/x-hq-card'));if(t&&t.status!==c)void move(t,c).catch(fail)});
    for(const t of tasks){
      const art=node('article','',{class:'card',draggable:'true'});
      art.addEventListener('dragstart',e=>e.dataTransfer.setData('application/x-hq-card',t.id));
      art.append(button(t.title,()=>formCard(t,data),{class:'cardtitle'}),node('small',t.id+(t.project?' · '+t.project:'')),node('p',t.assignee||'Unassigned'));
      const select=node('select','',{'aria-label':'Move '+t.title});
      for(const to of data.columns)select.append(node('option',data.caption[to],{value:to}));
      select.value=t.status;
      select.addEventListener('change',()=>{const to=select.value;select.value=t.status;void move(t,to).catch(fail)});
      art.append(select);
      if(t.status!=='done')art.append(button('Close as done',()=>move(t,'done')));
      else art.append(button('Reopen',()=>move(t,'ready')));
      sec.append(art);
    }
    grid.append(sec);
  }
  page.replaceChildren(head,node('p','Independent workspace board. Cards move only by an owner action; an agent turn ending is not a task completion.',{class:'muted'}),grid);
}
const svgNS='http://www.w3.org/2000/svg';
function svg(tag,a={}){
  const n=document.createElementNS(svgNS,tag);for(const [k,v] of Object.entries(a))n.setAttribute(k,String(v));return n;
}
function brain(data){
  let related=null;
  const head=node('div','',{class:'sectionhead'});
  const recording=button(data.enabled?'Stop recording':'Enable recording',async()=>{await call('brain/record',{enabled:!data.enabled});await go('brain')});
  head.append(node('h1','Agentic Brain'),recording);
  if(data.enabled){
    head.append(button('Import one Markdown note',async()=>{const r=await call('brain/import',related?{related}:{});await go('brain');if(r)display(r.notePending?'Reference recorded; local Markdown was pending. Check Brain status. Original unchanged.':'Copied one selected note; original unchanged.')}),
      button('Export to Obsidian folder',async()=>{const r=await call('brain/export');if(r)display(r.written+' exported · '+r.existing+' already present · '+r.conflicts+' conflicts · '+r.remaining+' beyond this batch. Existing files were not overwritten.')}));
  }
  const summary=node('p',data.enabled?'Owner-confirmed work and selected references. Local workspace only. No agent or model receives these notes.':'Recording is off. Enable it to create linked Markdown on future explicit card closes. Earlier completions are not imported automatically.',{class:'muted'});
  if(!data.enabled){page.replaceChildren(head,summary);return}
  if(data.localNotesPending)summary.textContent+=' '+data.localNotesPending+' linked local Markdown receipt(s) pending. Existing files were not overwritten; reopen Brain to retry.';
  const graph=brainGraph(data), positions=brainLayout(graph,1000,640), search=node('input','',{type:'search',placeholder:'Search local notes and tasks','aria-label':'Search Brain'});
  const list=node('div','',{class:'results'}), details=node('aside','Select a node to see evidence.',{class:'detail'});
  const chart=svg('svg',{viewBox:'0 0 1000 640',role:'group','aria-label':'Linked local project graph'});
  const legend=node('div','',{class:'actions'}), grid=node('div','',{class:'braingrid'}), libs=node('aside','',{class:'library'});
  const colors={note:'#95ba9d',task:'#edc978',agent:'#9bb9ff',project:'#ead2a2',reference:'#db9ae4',folder:'#acbabc',artifact:'#cf8d91'};
  const sort=node('select','',{'aria-label':'Sort Brain results'});
  for(const [key,title] of [['recent','Recent'],['name','Name'],['group','Kind']])sort.append(node('option',title,{value:key}));
  libs.append(search,sort,list);
  legend.append(button('Overview',()=>{focus=null;draw()}),button('+',()=>{zoom=Math.min(2.3,zoom+0.2);draw()}),button('−',()=>{zoom=Math.max(1,zoom-0.2);draw()}));
  const canvas=node('section','',{class:'canvas'});canvas.append(legend,chart);grid.append(libs,canvas,details);
  page.replaceChildren(head,summary,grid);
  let focus=null,zoom=1;
  function select(n){
    const r=n.record;
    related=n.kind==='task' ? r?.task : null;
    details.replaceChildren(node('h2',n.title||n.label),node('p',n.provenance));
    if(r?.task){details.append(node('p','Card '+r.task),node('p','Assigned: '+r.agent),node('p',new Date(r.time*1000).toLocaleString()));if(r.summary)details.append(node('pre',r.summary))}
    if(r?.text)details.append(node('pre',r.text));
    if(n.kind==='project'){focus=n.id;draw()}
  }
  function draw(){
    const shown=focus?brainFocusLayout(graph,positions,focus):{positions,ids:new Set(positions.map(n=>n.id))};
    const match=brainFilter(graph,{query:search.value||''}), by=new Map(shown.positions.map(p=>[p.id,p]));
    const layer=svg('g',{transform:'translate('+(500-500*zoom)+' '+(320-320*zoom)+') scale('+zoom+')'});
    for(const e of graph.edges){
      const a=by.get(e.from),b=by.get(e.to);if(!a||!b)continue;
      const vis=shown.ids.has(a.id)&&shown.ids.has(b.id)&&(!search.value||match.nearby.has(a.id)&&match.nearby.has(b.id));
      layer.append(svg('line',{x1:a.x,x2:b.x,y1:a.y,y2:b.y,stroke:'#9fb3aa','stroke-opacity':vis?.55:.09}));
    }
    for(const p of shown.positions){
      const r=p.kind==='project'?15:8,color=colors[p.kind]||'#a5b8c5';
      const n=svg('g',{transform:'translate('+p.x+' '+p.y+')',tabindex:0,role:'button','aria-label':p.title||p.label,opacity:shown.ids.has(p.id)&&(match.nearby.has(p.id)||!search.value)?1:.13});
      const label=svg('text',{'text-anchor':'middle',y:r+14,fill:'#f2eacb','font-size':p.kind==='project'?13:10});label.textContent=(p.title||p.label).slice(0,26);
      n.append(svg('circle',{r:r+7,fill:color,opacity:.18}),svg('circle',{r,fill:color,stroke:'#202733','stroke-width':2}),label);
      n.addEventListener('click',()=>select(p));n.addEventListener('keydown',e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();select(p)}});
      layer.append(n);
    }
    chart.replaceChildren(layer);
    const rows=brainSort(positions.filter(p=>match.hits.has(p.id)),sort.value,graph).slice(0,80);
    list.replaceChildren(...(rows.length?rows.map(n=>button(n.title||n.label,()=>select(n))):[node('p','No linked local notes match.')]));
  }
  search.addEventListener('input',draw);sort.addEventListener('change',draw);draw();
}
async function go(next){
  if(!views.has(next))return;
  if(next!=='office'&&storageApi.get('share-private',false))return display('Exit screen-share privacy before opening private local notes or cards.');
  const mine=++seq;tab=next;display('');
  for(const n of document.querySelectorAll('nav button[data-tab]'))n.setAttribute('aria-current',String(n.dataset.tab===next));
  const d=document.getElementById('desk');if(d.open)d.close();
  if(next==='office'){
    main.hidden=false;page.hidden=true;page.replaceChildren();attachOffice();return;
  }
  mounted?.();mounted=null;main.hidden=true;page.hidden=false;page.replaceChildren(node('p','Loading local workspace…'));
  try{
    const data=await call(next+'/read');
    if(mine!==seq||document.hidden)return;
    if(next==='board')board(data);else brain(data);
  }catch(e){if(mine===seq)fail(e)}
}
window.addEventListener('message',event=>{
  const v=event.data;
  if(!v||typeof v!=='object')return;
  if(v.policyChanged===true){if(tab==='brain')void go('brain');else if(tab==='office'){const d=document.getElementById('desk');if(d.open)d.close()}return}
  if(views.has(v.tab)){void go(v.tab);return}
  const entry=flight.get(v.id);
  if(!entry||typeof v.ok!=='boolean')return;
  flight.delete(v.id);clearTimeout(entry.timer);if(v.ok)entry.resolve(v.result);else entry.reject(Error(v.error||'Local action rejected.'));
});
document.addEventListener('visibilitychange',()=>{
  if(document.hidden){seq++;for(const d of document.querySelectorAll('dialog[open]'))d.close();if(tab!=='office')page.replaceChildren()}
  else if(tab&&tab!=='office')void go(tab);
});
for(const n of document.querySelectorAll('nav button[data-tab]'))n.addEventListener('click',()=>void go(n.dataset.tab));
observer.addEventListener('click',()=>void call('office/observe').then(()=>go('office')).catch(fail));
document.getElementById('deskClose').addEventListener('click',()=>document.getElementById('desk').close());
showPrivacy(storageApi.get('share-private',false));
void go(document.body.dataset.tab||'office');
