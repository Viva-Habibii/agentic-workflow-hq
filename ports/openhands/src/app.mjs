import { LANES, applyBoard, visibleNotes, noteMarkdown, cardMarkdown, mask, brainEpoch, selectedMarkdown } from './core.mjs';
import { storageScope, openBoardDB, readNativeTicket, readConversation } from './host.mjs';

const APP_PAGE='headquarters';
const styles = [
'.ahq-openhands{--bg:#151816;--panel:#202622;--muted:#b6c4ba;--gold:#ffda9c;--edge:#435749;color:#f6f4ea;background:var(--bg);min-height:560px;border:1px solid var(--edge);border-radius:14px;font:14px system-ui,sans-serif;padding:14px;overflow:hidden}',
'.ahq-openhands .ah-head{display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;margin-bottom:12px}',
'.ahq-openhands .ah-title{font-size:22px;letter-spacing:-.025em;margin:0}.ahq-openhands .ah-sub,.ahq-openhands .ah-muted{color:var(--muted);line-height:1.5}.ahq-openhands .ah-sub{margin:3px 0}',
'.ahq-openhands .ah-tabs,.ahq-openhands .ah-row{display:flex;gap:8px;flex-wrap:wrap;align-items:center}.ahq-openhands .ah-body[hidden]{display:none}',
'.ahq-openhands .ah-btn,.ahq-openhands .ah-field{font:inherit;color:inherit;background:#26332a;border:1px solid #597062;border-radius:8px;padding:6px 10px}.ahq-openhands .ah-btn{cursor:pointer}.ahq-openhands .ah-btn:hover{background:#36483a}.ahq-openhands .ah-btn[aria-pressed=true]{color:#20211a;background:#f4cb83;border-color:#f4cb83;font-weight:650}.ahq-openhands .ah-btn:disabled{opacity:.48;cursor:default}',
'.ahq-openhands .ah-btn:focus-visible,.ahq-openhands .ah-field:focus-visible,.ahq-openhands summary:focus-visible{outline:2px solid #ffdc9f;outline-offset:2px}',
'.ahq-openhands .ah-section{border:1px solid var(--edge);border-radius:12px;background:var(--panel);padding:12px;margin:10px 0}.ahq-openhands .ah-section h3{margin:0 0 8px}.ahq-openhands .ah-label{display:flex;flex-direction:column;gap:4px;color:var(--muted);margin:8px 0}.ahq-openhands .ah-field{width:100%;min-width:0;box-sizing:border-box}.ahq-openhands .ah-check{display:flex;gap:8px;align-items:start;margin:9px 0}',
'.ahq-openhands .ah-scroll{overflow:auto;padding:3px 0 8px}.ahq-openhands .ah-board{display:grid;grid-template-columns:repeat(7,minmax(156px,1fr));gap:9px;min-width:1130px}.ahq-openhands .ah-lane{min-height:150px;background:#1c2820;border:1px solid var(--edge);border-top:3px solid var(--gold);border-radius:9px;padding:8px}.ahq-openhands .ah-lane[data-status=blocked]{border-top-color:#f496a0}.ahq-openhands .ah-lane[data-status=running]{border-top-color:#98dca5}.ahq-openhands .ah-lane[data-status=done]{border-top-color:#81cbf3}.ahq-openhands .ah-lane h3{font-size:14px;margin:0 0 8px}.ahq-openhands .ah-card{text-align:left;width:100%;margin:3px 0;padding:8px;overflow-wrap:anywhere}.ahq-openhands .ah-card small{display:block;color:#c0d0c4;margin-top:4px}.ahq-openhands .ah-card[aria-pressed=true] small{color:#352a18}',
'.ahq-openhands .ah-two{display:grid;grid-template-columns:minmax(0,1.2fr) minmax(0,1fr);gap:12px}.ahq-openhands .ah-detail{overflow-wrap:anywhere}.ahq-openhands .ah-pre{white-space:pre-wrap;max-height:320px;overflow:auto;background:#141a16;padding:8px;border-radius:8px}',
'.ahq-openhands .ah-office{height:clamp(550px,70vh,820px);isolation:isolate;position:relative;overflow:hidden;border-radius:12px}.ahq-openhands .ah-office .ohq{height:100%;min-height:0}.ahq-openhands .ah-graph{width:100%;height:auto;min-height:190px;display:block}.ahq-openhands .ah-graph text{fill:#f7e9c5;font:13px system-ui}.ahq-openhands .ah-note-list{max-height:240px;overflow:auto}.ahq-openhands .ah-status{min-height:1.3em;color:var(--gold);margin:6px 0}',
'@media(max-width:680px){.ahq-openhands .ah-two{grid-template-columns:1fr}.ahq-openhands{padding:9px}}',
'@media(prefers-reduced-motion:reduce){.ahq-openhands *{scroll-behavior:auto!important}}',
].join('\n');

function ah(tag,attrs={},...children){
  const n=document.createElement(tag);
  for(const [key,value] of Object.entries(attrs)){
    if(value===null||value===false||value===undefined)continue;
    if(key.startsWith('on'))n.addEventListener(key.slice(2),value);
    else if(key==='class')n.className=value;
    else if(key==='value'||key==='checked'||key==='disabled'||key==='selected')n[key]=value;
    else n.setAttribute(key,value===true?'':String(value));
  }
  n.append(...children.filter(x=>x!=null).map(x=>typeof x==='string'||typeof x==='number'?document.createTextNode(String(x)):x));
  return n;
}
const para=(txt)=>ah('p',{class:'ah-muted'},txt);
const btn=(title,callback,attrs={})=>ah('button',{class:'ah-btn',type:'button',onclick:callback,...attrs},title);
const wrap=(...parts)=>ah('div',{class:'ah-section'},...parts);
const formField=(label,el)=>ah('label',{class:'ah-label'},label,el);
const input=(name,value='',max=120)=>ah('input',{class:'ah-field',name,value,maxlength:max});
const check=(title)=>{const control=ah('input',{type:'checkbox'});return [control,ah('label',{class:'ah-check'},control,title)]};
const choice=(items,value)=>ah('select',{class:'ah-field'},...items.map(([v,name])=>ah('option',{value:v,selected:v===value},name)));
const area=(name,value='',max=4000)=>{const n=ah('textarea',{class:'ah-field',name,maxlength:max,rows:3});n.value=value;return n};
const report=(e)=>String(e?.message||'Action failed.').slice(0,190);
const opt=(n)=>String(n??'').slice(0,120);

export function activate(host){
  if(host?.apiVersion!=='1'||typeof host.registerPage!=='function')throw new Error('Agentic HQ requires OpenHands Canvas Host API 1.');
  const disposers=new Set();
  const unregister=host.registerPage(APP_PAGE,props=>{
    let dispose=mountHQ(host,props);
    const close=()=>{disposers.delete(close);dispose?.();dispose=null};
    disposers.add(close);return close;
  });
  return ()=>{for(const dispose of [...disposers])dispose();unregister?.()};
}

function mountHQ(host,{container,path}={}){
  const root=ah('section',{class:'ahq-openhands','aria-label':'Agentic Workflow HQ'});
  const style=ah('style',{},styles);
  const nav=ah('nav',{class:'ah-tabs','aria-label':'Headquarters sections'});
  const status=ah('p',{class:'ah-status',role:'status','aria-live':'polite'},'Opening backend-scoped local storage…');
  const pane=ah('div',{class:'ah-body'});
  root.append(style,ah('header',{class:'ah-head'},ah('div',{},ah('h2',{class:'ah-title'},'Agentic Workflow Headquarters'),
    ah('p',{class:'ah-sub'},'OpenHands Agent Canvas · local work, verified observations')),nav),status,pane);
  container.append(root);

  let scope,db,b,dead=false,channel,readGen=0,busy=false,officeDispose,selected='',memoryId='',editing=false;
  let selectedNative=null,selectedNote=null,query='',observed=new Map(),active='office';
  let share=false,dragged=null,viewGen=0,storageUnsafe=false,refreshAfterWrite=false,brainPending=false;
  const routes={office:'Office',board:'Kanban',brain:'Agentic Brain',connections:'OpenHands links'};
  const route=String(path||'').replace(/^\/+|\/+$/g,'');
  if(Object.hasOwn(routes,route))active=route;
  else if(route){pane.replaceChildren(para('Unknown HQ route. Use the Headquarters sidebar address.'));status.textContent='Page not found.';return ()=>root.remove()}
  const say=(t)=>{if(!dead)status.textContent=t};
  try{scope=storageScope(host.backend)}catch(e){say(report(e));return ()=>root.remove()}
  const request=(x)=>host.agentServer.request(x);
  const requests=typeof host.agentServer?.request==='function';
  const setBusy=(value)=>{busy=value;pane.toggleAttribute('aria-busy',value);};
  const prefs={
    get(k,fallback){try{return JSON.parse(localStorage.getItem(scope+'|ahq.openhands.pref|'+k)??'null')??fallback}catch{return fallback}},
    set(k,v){try{localStorage.setItem(scope+'|ahq.openhands.pref|'+k,JSON.stringify(v))}catch{}}
  };
  function localAgent(id,row){return {profile:id,name:row.alias,status:row.status,activity:row.label,tokens:{input:0,output:0,cached:0,calls:0},steps:null}}
  function officeData(x){
    const agents=share?[]:[...observed].map(([id,row])=>localAgent(id,row));
    const now=Math.floor(Date.now()/1000);
    if(x==='/state')return {privacy:1,version:'1.0.0',now,agents,full:[],manage:[],today:{input:0,output:0,cached:0,calls:0,partial:true}};
    const match=/^\/desk\/([a-f0-9-]+)$/i.exec(x), agent=agents.find(a=>a.profile===match?.[1]);
    if(!agent)throw new Error('Unknown agent');
    return {privacy:1,now,agent,session:null,sessions:[],note:agent.activity,todos:[],progress:{sections:[]},attention:{rows:[]},
      chain:{cards:[],branches:false,more:false},feed:[],problems:[],rounds:{items:[],total:0},full:false};
  }
  function showTab(tab){
    if(!b||storageUnsafe||(share&&tab!=='office'))return;
    active=tab; editing=false; selectedNote=null; selectedNative=null; viewGen++;
    // Opening or reopening Brain is a new view authorization decision. Never paint
    // its previous snapshot while a peer-window recording change may be pending.
    brainPending=tab==='brain';render();if(brainPending)void reread();
  }
  function bar(){
    nav.replaceChildren(...Object.entries(routes).map(([id,label])=>btn(label,()=>showTab(id),{'aria-pressed':String(active===id),disabled:share&&id!=='office'})),
      btn(share?'Show private HQ':'Hide HQ data',()=>{
        share=!share;officeDispose?.();officeDispose=null;observed.clear();selected='';memoryId='';if(share)active='office';showTab(active);
      },{'aria-pressed':String(share)}));
  }
  function render(){
    if(dead||!b)return;
    bar();
    if(storageUnsafe){pane.replaceChildren(para('Local storage cannot be verified. Reopen HQ; no new actions are permitted.'));return}
    if(active==='office'&&officeDispose)return;
    officeDispose?.();officeDispose=null;pane.replaceChildren();
    if(active==='brain'&&brainPending){pane.append(para('Checking current recording permission...'));return}
    if(active==='office'){
      const scene=ah('div',{class:'ah-office'});
      pane.append(para(share?'HQ privacy view: local board, Brain and observed conversations are hidden.' :
        'Animated office. Use OpenHands links to observe a specific conversation; no transcript, token totals or task completion is inferred.'),scene);
      try{officeDispose=office.mountOffice(scene,{storage:prefs,rest:async p=>officeData(p)})}
      catch{scene.replaceChildren(para('The office renderer could not start. The local board and Agentic Brain are separate tabs.'))}
    }else if(active==='board')renderBoard();
    else if(active==='brain')renderBrain();
    else renderConnections();
  }
  async function reread(external=false){
    if(!db||dead)return;
    if(external&&active==='brain'&&b){brainPending=true;selectedNote=null;selectedNative=null;viewGen++;render()}
    const serial=++readGen;
    try{
      const next=await db.read();
      if(dead||serial!==readGen)return;if(busy){refreshAfterWrite=true;return}
      const changed=!b||next.revision!==b.revision,beforeBrainCheck=active==='brain'&&brainPending;b=next;
      if(beforeBrainCheck)brainPending=false;
      if(changed||beforeBrainCheck||!nav.children.length){
        if(external){selectedNote=null;selectedNative=null;editing=false;viewGen++}
        render();
      }
    }catch(e){if(!dead&&serial===readGen){say(report(e));storageUnsafe=true;viewGen++;render()}}
  }
  async function change(action,after){
    if(dead||share||busy||!db||storageUnsafe)return false;
    setBusy(true);++readGen;
    try{
      const next=await db.change(current=>applyBoard(current,action));
      if(dead)return false;b=next;selectedNote=null;
      channel?.postMessage('changed');after?.(next);say('Saved in this browser for the selected backend.');render();return true;
    }catch(e){if(!dead)say(report(e));return false}
    finally{setBusy(false);if(refreshAfterWrite||brainPending){refreshAfterWrite=false;void reread(true)}}
  }
  function saveFile(filename,content){
    const href=URL.createObjectURL(new Blob([content],{type:'text/markdown'}));
    try{const a=ah('a',{href,download:filename});root.append(a);a.click();a.remove()}
    finally{URL.revokeObjectURL(href)}
  }
  function renderBoard(){
    pane.append(para('HQ-owned Kanban. Moving or assigning a card does not start an OpenHands run. Only explicitly confirmed completion records work in Brain.'));
    const refresh=btn('Refresh board',()=>void reread(true));
    pane.append(ah('div',{class:'ah-row'},btn(editing?'Cancel new card':'New card',()=>{editing=!editing;selected='';render()}),refresh));
    if(editing)pane.append(editor(null));
    const lanes=b.cards;
    const grid=ah('div',{class:'ah-board'});
    for(const [id,label] of LANES){
      const cards=lanes.filter(c=>c.status===id);
      const col=ah('section',{class:'ah-lane','data-status':id,'aria-label':label},ah('h3',{},label+' · '+cards.length));
      if(['backlog','ready','running','review','blocked'].includes(id)){
        col.addEventListener('dragover',e=>{if(dragged)e.preventDefault()});
        col.addEventListener('drop',e=>{if(!dragged)return;e.preventDefault();const row=dragged;dragged=null;void change({type:'move',id:row.id,revision:row.revision,status:id})});
      }
      for(const c of cards){
        const node=ah('button',{type:'button',class:'ah-btn ah-card','data-card':c.id,'aria-pressed':String(selected===c.id),
          draggable:['done','archived'].includes(c.status)?'false':'true',onclick:()=>{selected=c.id;editing=false;render()}},
          c.title,ah('small',{},c.id+' · '+(c.assignee||'Unassigned')+' · '+c.priority));
        node.addEventListener('dragstart',e=>{dragged=c;e.dataTransfer?.setData('text/plain',c.id)});
        node.addEventListener('dragend',()=>{dragged=null});col.append(node);
      }
      if(!cards.length)col.append(para('No cards.'));grid.append(col);
    }
    pane.append(ah('div',{class:'ah-scroll',tabindex:'0','aria-label':'Scrollable Kanban columns'},grid));
    const c=b.cards.find(x=>x.id===selected);if(c)pane.append(detailCard(c));
  }
  function editor(c){
    const title=input('card-title',c?.title||''),project=input('card-project',c?.project||'',90),assignee=input('card-assignee',c?.assignee||'',80),
      desc=area('card-description',c?.description||''),deps=input('card-dependencies',c?.dependencies.join(', ')||'',400),priority=choice(['low','normal','high','urgent'].map(x=>[x,x]),c?.priority||'normal');
    const form=ah('form',{class:'ah-section',onsubmit:e=>{e.preventDefault();const fields={title:title.value,project:project.value,assignee:assignee.value,
      description:desc.value,dependencies:deps.value.split(',').map(x=>x.trim()).filter(Boolean),priority:priority.value};
      void change(c?{type:'edit',id:c.id,revision:c.revision,...fields}:{type:'create',...fields},next=>{editing=false;selected=c?.id||next.cards.at(-1)?.id||''})}},
      ah('h3',{},c?'Edit card':'New Kanban card'),ah('div',{class:'ah-two'},formField('Title',title),formField('Project',project),formField('Assignee',assignee),formField('Priority',priority)),
      formField('Description',desc),formField('Depends on: existing HQ card IDs separated by commas',deps),
      ah('button',{class:'ah-btn',type:'submit'},c?'Save card':'Create card'));
    title.required=true;return form;
  }
  function detailCard(c){
    const detail=wrap(ah('h3',{},c.title),para(c.id+' · revision '+c.revision+' · '+c.status));
    if(!['done','archived'].includes(c.status)) {
      detail.append(ah('details',{},ah('summary',{},'Edit card fields'),editor(c)));
      const lane=choice(LANES.slice(0,5),c.status),why=input('move-reason','',500);lane.name='destination-lane';
      const move=wrap(ah('h3',{},'Move card'),ah('div',{class:'ah-two'},formField('Destination column',lane),formField('Movement note (optional)',why)),
        btn('Move card',()=>void change({type:'move',id:c.id,revision:c.revision,status:lane.value,reason:why.value})));
      const reason=area('completion-evidence','',2000),[agree,caption]=check('I verified the outcome represented by this card.');
      detail.append(ah('div',{class:'ah-two'},move,wrap(ah('h3',{},'Confirm completion'),formField('Evidence or outcome',reason),caption,
        btn('Close as Done',()=>void change({type:'close',id:c.id,revision:c.revision,evidence:reason.value,confirmed:agree.checked})))));
    }else{
      detail.append(ah('div',{class:'ah-row'},btn('Reopen card',()=>void change({type:'reopen',id:c.id,revision:c.revision})),
        c.status==='done'?btn('Archive card',()=>void change({type:'archive',id:c.id,revision:c.revision})):null));
    }
    const comment=input('history-comment','',1000);detail.append(ah('div',{class:'ah-two'},
      wrap(formField('Add an audit note',comment),btn('Add note',()=>void change({type:'comment',id:c.id,revision:c.revision,text:comment.value}))),
      wrap(ah('h3',{},'Card history'),ah('ol',{},...c.history.slice(-12).reverse().map(h=>ah('li',{},h.action+' · '+h.status+' · '+h.at+(h.note?' · '+h.note:'')))))));
    return detail;
  }
  function graphNote(n){
    const svgNS='http://www.w3.org/2000/svg',node=(t,attrs={},txt='')=>{const x=document.createElementNS(svgNS,t);for(const [k,v]of Object.entries(attrs))x.setAttribute(k,v);if(txt)x.textContent=txt;return x};
    const svg=node('svg',{class:'ah-graph',viewBox:'0 0 420 190',role:'img','aria-label':'Links for selected note'});
    const items=[{x:210,y:48,r:26,label:'Brain note'},{x:68,y:126,r:17,label:n.cardId||n.nativeKey||'Selected note'},
      ...(n.project?[{x:354,y:126,r:17,label:n.project}]:[]),...(n.assignee?[{x:210,y:140,r:13,label:n.assignee}]:[])];
    for(const item of items.slice(1))svg.append(node('line',{x1:210,y1:48,x2:item.x,y2:item.y,stroke:'#8dbf94','stroke-width':2}));
    for(const item of items){svg.append(node('circle',{cx:item.x,cy:item.y,r:item.r,fill:'#504329',stroke:'#f0ca7c','stroke-width':2}),
      node('text',{x:item.x,y:item.y+item.r+16,'text-anchor':'middle'},opt(item.label).slice(0,25)))}
    return svg;
  }
  async function exportNote(id,epoch){
    const serial=viewGen;
    try{
      const latest=await db.read();
      if(dead||share||serial!==viewGen||active!=='brain'||!b.recording||epoch!==brainEpoch(latest))return;
      const note=visibleNotes(latest).find(n=>n.id===id);
      if(!note){say('Recording is off or this note is no longer available. No export.');b=latest;render();return}
      saveFile(note.id+'.md',noteMarkdown(note));
      const c=latest.cards.find(x=>x.id===note.cardId);
      if(c)say('Note download requested. Download the linked card separately to preserve the Obsidian link.');
      else say('Note download requested. No vault file was changed.');
    }catch(e){say(report(e))}
  }
  function renderBrain(){
    const epoch=brainEpoch(b);
    const heading=wrap(ah('h3',{},'Agentic Brain · browser-local'),
      para('Nothing is captured until you opt in. Only explicit local closures or an observed native Verified transition produce completion notes. No existing history is backfilled. No agent or external service can retrieve these copies through this app.'));
    if(!b.recording){
      const [agree,caption]=check('Store future completion titles and evidence in this browser. Redaction is best effort.');
      heading.append(caption,btn('Enable Brain recording',()=>void change({type:'recording',enabled:true,confirmed:agree.checked,consentEpoch:epoch})));pane.append(heading);
      return;
    }
    heading.append(btn('Stop Brain recording',()=>void change({type:'recording',enabled:false,consentEpoch:epoch},()=>{memoryId='';query=''})));
    pane.append(heading,para('Manual Markdown downloads for Obsidian. No folder enumeration, automatic exports, direct vault writes or imports of whole vaults. Stopping hides local copies; existing downloaded files stay under your control.'));
    const search=input('brain-search',query),notesList=ah('div',{class:'ah-note-list'}),detail=wrap();
    let noteRead=0;
    const toggle=()=>{query=search.value;checkedDraw()};search.addEventListener('input',toggle);
    function checkedDraw(){
      if(dead||share||busy||storageUnsafe||active!=='brain')return;
      const view=viewGen,serial=++noteRead;
      // A list/search/detail interaction can reveal data not on the preceding screen.
      // Recheck the current local authorization instead of trusting the render snapshot.
      notesList.replaceChildren(para('Checking current recording permission...'));detail.replaceChildren();
      void db.read().then(latest=>{
        if(dead||share||view!==viewGen||serial!==noteRead||active!=='brain'||!notesList.isConnected)return;
        b=latest;
        if(!latest.recording||epoch!==brainEpoch(latest)){memoryId='';query='';selectedNote=null;viewGen++;render();return}
        drawNotes();
      }).catch(e=>{if(!dead&&view===viewGen&&serial===noteRead&&notesList.isConnected){storageUnsafe=true;viewGen++;say(report(e));render()}});
    }
    function drawNotes(){
      const notes=visibleNotes(b,query).slice().reverse(),n=notes.find(x=>x.id===memoryId);
      notesList.replaceChildren(...notes.map(row=>btn(row.title,()=>{memoryId=row.id;checkedDraw()},{'aria-pressed':String(memoryId===row.id)})));
      if(!notes.length)notesList.append(para('No matching notes.'));
      detail.replaceChildren(...(n?[ah('h3',{},n.title),para(n.provenance+' · '+(n.current?'current':'earlier closure / reopened')+' · '+n.at),
        graphNote(n),ah('pre',{class:'ah-pre'},n.body),btn('Download note Markdown',()=>void exportNote(n.id,epoch)),
        n.cardId&&b.cards.some(c=>c.id===n.cardId)?btn('Download linked card Markdown',async()=>{
          const serial=viewGen;
          try{const current=await db.read();if(dead||share||serial!==viewGen||active!=='brain'||epoch!==brainEpoch(current)||!visibleNotes(current).some(x=>x.id===n.id))return;
            const card=current.cards.find(c=>c.id===n.cardId);if(card)saveFile(card.id+'.md',cardMarkdown(card));
          }catch(e){say(report(e))}
        }):null]:[para('Choose a note to view its evidence and links.')]).filter(Boolean));
    }
    pane.append(ah('div',{class:'ah-two'},wrap(formField('Search saved notes',search),notesList),detail));drawNotes();
    const file=ah('input',{type:'file',accept:'.md,text/markdown',class:'ah-field'}), preview=ah('div'), pick=choice([['','No card'],...b.cards.map(c=>[c.id,c.id+' · '+c.title])],'');
    file.addEventListener('change',async()=>{
      const generation=viewGen;
      selectedNote=null;preview.replaceChildren();
      const item=file.files?.[0];if(!item)return;
      if(!/\.md$/i.test(item.name)||item.size>64000){say('Choose one Markdown file up to 64,000 bytes.');return}
      try{
        const text=await item.text();
        if(dead||share||generation!==viewGen||file.files?.[0]!==item)return;
        const body=selectedMarkdown(text);
        selectedNote={name:item.name,text,consentEpoch:epoch};const [accept,agree]=check('Import this masked copy only. Do not modify the original.');
        preview.append(ah('pre',{class:'ah-pre'},body),agree,
          btn('Import selected note copy',()=>{const chosen=selectedNote;if(chosen)void change({type:'reference',...chosen,cardId:pick.value,confirmed:accept.checked})}));
      }catch(e){if(!dead&&generation===viewGen&&!share&&file.files?.[0]===item)say(report(e))}
    });
    pane.append(wrap(ah('h3',{},'Import one selected Obsidian note'),formField('Choose one Markdown file',file),formField('Link to a local card (optional)',pick),preview));
  }
  function renderConnections(){
    const epoch=brainEpoch(b);
    pane.append(para('Explicit, bounded read-only OpenHands connections. No automatic agent dispatch, transcript reads, file scans or background requests.'));
    if(!requests){pane.append(para('This host does not expose the Agent Server request adapter. The local board remains available.'));return}
    const cid=input('conversation-uuid','',36),alias=input('office-alias','',36);
    const w=input('kanban-manager-workspace','',12),t=input('kanban-manager-ticket','',12),observation=ah('div');
    async function run(operation,done){
      if(dead||share||busy)return;
      const serial=viewGen;setBusy(true);
      try{const result=await operation(()=>!dead&&!share&&serial===viewGen);if(!dead&&!share&&serial===viewGen)done(result)}
      catch{if(!dead&&serial===viewGen)say('OpenHands did not return the selected supported entry. Check IDs, backend and version. No write occurred.')}
      finally{setBusy(false);if(refreshAfterWrite||brainPending){refreshAfterWrite=false;void reread(true)}}
    }
    const list=ah('ul',{},...([...observed.values()].map(x=>ah('li',{},x.alias+' · '+x.label))));
    pane.append(wrap(ah('h3',{},'Observe one conversation'),para('Enter a known conversation UUID. HQ reads one metadata response, keeps only its status in this view and never infers task completion from run completion. Refresh explicitly.'),
      ah('div',{class:'ah-two'},formField('OpenHands conversation UUID',cid),formField('Local desk label (optional)',alias)),
      ah('div',{class:'ah-row'},btn('Read conversation status',()=>{
        const id=cid.value.trim(),name=mask(alias.value).trim().slice(0,36);
        void run(()=>readConversation(request,id),result=>{
          if(!observed.has(result.id)&&observed.size>=16){say('Clear observed desks before adding more (limit 16).');return}
          observed.set(result.id,{...result,alias:name||('Conversation '+result.id.slice(0,8))});say(result.label);render();
        });
      }),btn('Clear observed desks',()=>{observed.clear();render();say('Observed status cleared from this view.')})),list));
    pane.append(wrap(ah('h3',{},'Observe one native Kanban Manager ticket'),para('Optional beta companion. Read only the exact selected ticket. Finished is not Verified. A first observation establishes a baseline, not a completion. HQ does not modify that board.'),
      ah('div',{class:'ah-two'},formField('Kanban Manager workspace ID',w),formField('Kanban Manager ticket ID',t)),
      btn('Read selected native ticket',()=>{
        const ids={workspace:w.value.trim(),ticket:t.value.trim()};
        selectedNative=null;observation.replaceChildren();
        void run(valid=>readNativeTicket(request,ids,valid),result=>{
          selectedNative=result;
          observation.append(para((mask(result.title)||result.ticket)+' · '+result.status+' · revision '+result.rev),
            btn('Accept selected observation',()=>{const value=selectedNative;if(!value)return;
              const serial=viewGen;void run(valid=>readNativeTicket(request,value,valid),fresh=>{
                if(fresh.rev!==value.rev||fresh.status!==value.status){selectedNative=null;observation.replaceChildren(para('Ticket changed. Read it again before accepting.'));return}
                queueMicrotask(()=>{if(!dead&&!share&&serial===viewGen&&selectedNative===value)void change({type:'native',observation:fresh,confirmed:true,consentEpoch:epoch},()=>{selectedNative=null})});
              });
            }));
          say('Read-only ticket observation ready. Verify before accepting it.');
        });
      }),observation,ah('ul',{},...b.observations.slice(-10).reverse().map(x=>ah('li',{},x.title+' · '+x.status+' · rev '+x.rev)))));
  }
  try{channel=new BroadcastChannel('ahq-openhands:'+scope);channel.onmessage=()=>void reread(true)}catch{}
  const focus=()=>void reread(true);window.addEventListener('focus',focus);
  void openBoardDB(globalThis.indexedDB,scope).then(async opened=>{
    if(dead){opened.close();return}db=opened;await reread();if(b)say('Local HQ storage is ready.');
  }).catch(e=>say(report(e)));
  return ()=>{
    if(dead)return;
    dead=true;viewGen++;readGen++;selectedNote=null;selectedNative=null;observed.clear();
    officeDispose?.();channel?.close();db?.close();window.removeEventListener('focus',focus);root.remove();
  };
}
