import {mountOffice,brainGraph,brainLayout} from '/office.js'
const get=id=>document.getElementById(id), main=get('main'), dialog=get('dialog'), status=get('status'), privacy=get('private')
let token=location.hash.slice(1)
if(/^[a-f0-9]{64}$/.test(token)){sessionStorage.setItem('hq-owner',token);history.replaceState(null,'','/')}
else token=sessionStorage.getItem('hq-owner')||''
let current='Office', generation=0, dispose=null
const el=(tag,props={},...kids)=>{const n=document.createElement(tag);for(const [k,v] of Object.entries(props)){if(k==='on')for(const [event,fn] of Object.entries(v))n.addEventListener(event,fn);else if(k==='checked'||k==='disabled'||k==='value'||k==='selected')n[k]=v;else if(v!=null)n.setAttribute(k,v)} n.append(...kids.flat().filter(v=>v!==null&&v!==false&&v!==undefined));return n}
const control=(label,fn,props={})=>el('button',{type:'button',...props,on:{click:fn}},label)
function notify(text,error=false){status.textContent=text;status.classList.toggle('error',error)}
async function api(path,data){
 if(privacy.checked||document.hidden)throw Error('Screen sharing privacy is on or this window is hidden')
 if(!/^[a-f0-9]{64}$/.test(token))throw Error('Open the owner link printed by the local HQ launcher')
 const opts={headers:{Authorization:'Bearer '+token},cache:'no-store'}
 if(data!==undefined){opts.method='POST';opts.headers['Content-Type']='application/json';opts.body=JSON.stringify(data)}
 const r=await fetch('/api'+path,opts)
 const result=await r.json()
 if(!r.ok)throw Error(result.error||'Request failed')
 return result
}
function action(fn){
 const since=generation
 return async(e)=>{
  const button=e?.currentTarget
  if(button?.disabled)return
  if(button?.tagName==='BUTTON')button.disabled=true
  try{await fn()}catch(error){if(since===generation&&!privacy.checked&&!document.hidden)notify(error.message,true)}
  finally{if(button?.isConnected&&button?.tagName==='BUTTON')button.disabled=false}
 }
}
function openDialog(title,content){
 if(dialog.open)dialog.close()
 dialog.replaceChildren(el('h2',{},title),content,control('Cancel',()=>dialog.close()))
 dialog.showModal()
}
function label(text,node){return el('label',{},text,node)}
function select(values,value,attrs={}){
 const n=el('select',attrs,...values.map(([key,caption])=>el('option',{value:key},caption)))
 if(value!=null)n.value=value
 return n
}
const laneNames={backlog:'Backlog',ready:'Ready',running:'Running',blocked:'Blocked',review:'Review',done:'Done',archived:'Archived'}
const allowed={backlog:['ready','blocked'],ready:['backlog','running','blocked'],running:['ready','blocked','review'],blocked:['backlog','ready','running'],review:['ready','running','blocked']}
function shortId(id){return id.slice(0,8)}
function office(){
 const wrap=el('div',{class:'office-root'})
 main.replaceChildren(el('p',{class:'hint'},'Assignments animate from the local board. They are not proof of a running OpenCode session. No prompts or transcripts are read.'),wrap)
 const ctx={rest:(path,opts)=>api(path,opts?.body),storage:{get:(k,d)=>{try{return JSON.parse(localStorage.getItem('hq-ui-'+k))??d}catch{return d}},set:(k,v)=>localStorage.setItem('hq-ui-'+k,JSON.stringify(v))}}
 dispose=mountOffice(wrap,ctx)
}
function entry(c,s){
 const title=el('input',{value:c?.title||'',maxlength:160,required:''})
 const description=el('textarea',{maxlength:4000},c?.description||'')
 const assignee=el('input',{value:c?.assignee||'',maxlength:100})
 const project=el('input',{value:c?.project||'',maxlength:120})
 const deps=el('select',{multiple:'',size:4},s.board.filter(x=>x.id!==c?.id).map(x=>el('option',{value:x.id,selected:!!c?.dependencies.includes(x.id)},shortId(x.id)+' · '+x.title)))
 const form=el('form',{},label('Title',title),label('Description',description),label('Assignee',assignee),label('Project',project),label('Prerequisites (optional)',deps),el('button',{type:'submit'},c?'Save card':'Create card'))
 const since=generation
 form.addEventListener('submit',async e=>{
  e.preventDefault()
  const save=form.querySelector('button[type="submit"]')
  if(save.disabled)return
  save.disabled=true
  try {
   await api('/card',{op:c?'edit':'create',id:c?.id,rev:c?.rev,title:title.value,description:description.value,assignee:assignee.value,project:project.value,dependencies:[...deps.selectedOptions].map(x=>x.value)})
   if(since!==generation)return
   dialog.close();await show('Kanban');notify(c?'Card updated.':'Card created.')
  }catch(err){if(since===generation)notify(err.message,true)}finally{save.disabled=false}
 })
 openDialog(c?'Edit card '+shortId(c.id):'New Kanban card',form)
}
function confirmChange(c,op,settingsRev){
 const summary=el('textarea',{maxlength:1500}),evidence=el('textarea',{maxlength:1500})
 const checkbox=el('input',{type:'checkbox'}),close=op==='close'
 const title=close?'Confirm Done':op==='reopen'?'Reopen card':'Archive card'
 const since=generation
 const save=control(title,action(async()=>{
  await api('/card',{op,id:c.id,rev:c.rev,settingsRev,confirmed:checkbox.checked,summary:summary.value,evidence:evidence.value})
  if(since!==generation)return
  dialog.close();await show('Kanban');notify(close?'Card closed. Agentic Brain records it only if recording is enabled.':'Card '+(op==='reopen'?'reopened.':'archived.'))
 }),{disabled:true})
 checkbox.addEventListener('change',()=>save.disabled=!checkbox.checked)
 openDialog(title+' · '+shortId(c.id),el('div',{class:'fields'},close?[label('Completion summary',summary),label('Evidence or verified outcome',evidence)]:null,label('I explicitly confirm this card action',checkbox),save))
}
function detail(c,s){
 const target=select((allowed[c.status]||[]).map(k=>[k,laneNames[k]]),null,{'aria-label':'Move card to'})
 const since=generation
 const move=control('Move card',action(async()=>{
  await api('/card',{op:'move',id:c.id,rev:c.rev,status:target.value})
  if(since!==generation)return
  dialog.close();await show('Kanban');notify('Card moved.')
 }),{disabled:!(allowed[c.status]||[]).length})
 const deps=c.dependencies.map(dep=>s.board.find(x=>x.id===dep)).filter(Boolean)
 const list=el('div',{class:'fields'},el('strong',{},c.title),el('div',{class:'hint'},c.id+' · revision '+c.rev),el('p',{},c.description||'No description'),el('p',{},(c.assignee||'Unassigned')+' · '+(c.project||'No project')),el('p',{},'Prerequisites: '+(deps.map(x=>shortId(x.id)+' '+x.title+' ('+laneNames[x.status]+')').join(', ')||'None')),el('div',{class:'row'},['done','archived'].includes(c.status)?null:control('Edit card',()=>entry(c,s)),allowed[c.status]?.length?target:null,allowed[c.status]?.length?move:null,c.status==='review'?control('Close as Done',()=>confirmChange(c,'close',s.settings.revision)):null,['done','archived'].includes(c.status)?control('Reopen',()=>confirmChange(c,'reopen')):null,c.status==='done'?control('Archive',()=>confirmChange(c,'archive')):null),
  c.evidence?el('pre',{},c.summary+'\nEvidence: '+c.evidence):null,
  el('details',{},el('summary',{},'Audit history'),el('ol',{},c.history.map(a=>el('li',{},a.time+' · owner '+a.event+' · '+(laneNames[a.from]||'new')+' → '+laneNames[a.to],a.evidence?el('p',{},a.evidence):null)))))
 openDialog('Card details',list)
}
function board(s){
 const counts=s.board.reduce((a,c)=>(a[c.status]=(a[c.status]||0)+1,a),{})
 const stopped=s.board.filter(c=>!['done','archived'].includes(c.status)&&c.dependencies.some(id=>!s.board.some(d=>d.id===id&&['done','archived'].includes(d.status))))
 main.replaceChildren(el('div',{class:'overview'},el('div',{},el('h1',{},'Kanban'),el('p',{class:'hint'},'Local owner-managed cards. OpenCode session turns never close cards.')),control('New card',()=>entry(null,s))),
  el('div',{class:'row',role:'status'},el('span',{class:'stat'},(counts.running||0)+' running'),el('span',{class:'stat'},(counts.review||0)+' in review'),el('span',{class:'stat'},stopped.length+' with unfinished prerequisites')),
  el('div',{class:'board'},s.lanes.map(k=>el('section',{class:'lane','aria-label':laneNames[k]},el('h3',{},laneNames[k]+' · '+(counts[k]||0)),s.board.filter(c=>c.status===k).map(c=>control([el('strong',{},c.title),el('small',{},shortId(c.id)+' · '+(c.assignee||'Unassigned'))],()=>detail(c,s),{class:'card',draggable:'true'})))).map((n,i)=>{
   const lane=s.lanes[i]
   for(const btn of n.querySelectorAll('.card'))btn.addEventListener('dragstart',e=>{
    const card=s.board.find(c=>c.status===lane&&btn.querySelector('small').textContent.startsWith(shortId(c.id)+' ·'))
    if(card)e.dataTransfer.setData('text/plain',card.id)
   })
   n.addEventListener('dragover',e=>{if(['ready','running','blocked','review','backlog'].includes(lane))e.preventDefault()})
   n.addEventListener('drop',async e=>{
    e.preventDefault()
    const card=s.board.find(c=>c.id===e.dataTransfer.getData('text/plain'))
    if(!card||!allowed[card.status]?.includes(lane))return notify('This move requires a different next column or an explicit card action.',true)
    const since=generation
    try{await api('/card',{op:'move',id:card.id,rev:card.rev,status:lane});if(since===generation)await show('Kanban')}
    catch(err){if(since===generation)notify(err.message,true)}
   })
   return n
  })))
}
const ns='http://www.w3.org/2000/svg'
function svg(tag,attrs={},body){const n=document.createElementNS(ns,tag);for(const [k,v] of Object.entries(attrs))n.setAttribute(k,String(v));if(body)n.textContent=body;return n}
function drawGraph(notes,boardData,pick){
 const graph=brainGraph({records:notes.filter(n=>n.kind==='completion').map(n=>({...n,agent:n.agent||'Unassigned',status:'done',provenance:'owner-confirmed local Kanban completion'})),
 imports:notes.filter(n=>n.kind==='reference').map(n=>({...n,related:n.task})),
 links:boardData.flatMap(c=>c.dependencies.map(id=>[c.id,id]))})
 const map=new Map(brainLayout(graph,1000,400).map(p=>[p.id,p]))
 const stage=svg('svg',{viewBox:'0 0 1000 400',class:'graph',role:'img','aria-label':'Agentic Brain linked note graph'})
 for(const link of graph.edges){const a=map.get(link.from),b=map.get(link.to);if(a&&b)stage.append(svg('line',{x1:a.x,y1:a.y,x2:b.x,y2:b.y}))}
 for(const n of graph.nodes){
  const p=map.get(n.id);if(!p)continue
  const selected=n.record?.id, m=svg('g',selected?{tabindex:0,role:'button','aria-label':n.title||n.label}:{})
  m.append(svg('circle',{cx:p.x,cy:p.y,r:7,fill:n.kind==='note'||n.kind==='reference'?'#efbe76':'#82cdb2'}),svg('text',{x:p.x+8,y:p.y-9},String(n.title||n.label).slice(0,25)))
  if(selected){m.addEventListener('click',()=>pick(selected));m.addEventListener('keydown',e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();pick(selected)}})}
  stage.append(m)
 }
 return stage
}
function notesUI(s){
 const since=generation
 const search=el('input',{type:'search',placeholder:'Search local notes','aria-label':'Search notes'}), file=el('input',{type:'file',accept:'.md,text/markdown'})
 const related=select([['','No linked card'],...s.board.map(c=>[c.id,shortId(c.id)+' · '+c.title])],'',{'aria-label':'Related task'})
 const share=el('input',{type:'checkbox'}), confirmed=el('input',{type:'checkbox'}), records=el('div',{}), info=el('article',{class:'pane'})
 const view=n=>{
  info.replaceChildren(el('h3',{},n.title),el('p',{class:'hint'},(n.kind==='completion'?'Owner-confirmed Kanban close':'Selected reference')+(n.task?' · task '+n.task:'')),el('pre',{},n.markdown),
   s.vault?control('Export this Markdown',action(async()=>{
    if(!confirm('Create this Markdown file in the scoped Agentic Brain folder? Existing files are never replaced.'))return
    const r=await api('/export',{id:n.id,confirmed:true,settingsRev:s.settings.revision});if(since===generation)notify('Exported '+r.file)
   })):el('p',{class:'hint'},'Optional export requires an explicit dedicated folder at launch.'))
 }
 function items(){const q=search.value.trim().toLowerCase();const found=s.notes.filter(n=>(n.title+' '+n.text).toLowerCase().includes(q)).slice().reverse();records.replaceChildren(...found.slice(0,100).map(n=>control(n.title,()=>view(n))),el('p',{class:'hint'},found.length+' matches'+(found.length>100?' · latest 100 shown':'')))}
 search.addEventListener('input',items);items()
 const importButton=control('Copy selected note',action(async()=>{
  const selected=file.files[0]
  if(!selected||selected.size>64000||!confirmed.checked)throw Error('Select one Markdown file and confirm the copy.')
  const text=await selected.text();if(since!==generation)return
  await api('/import',{name:selected.name,text,task:related.value,share:share.checked,confirmed:true,settingsRev:s.settings.revision})
  if(since===generation){await show('Agentic Brain');notify('Selected reference copied. The original is unchanged.')}
 }))
 const graphData=s.notes.slice(-24)
 main.replaceChildren(el('h1',{},'Agentic Brain'),el('p',{class:'hint'},'Only owner-confirmed closes after opt-in become durable, linked notes. No provider calls.'),
  ...(!s.settings.recording?[el('div',{class:'pane'},'Recording is off. Existing notes are hidden.',control('Recording settings',()=>show('Settings')))]:[
   graphData.length?drawGraph(graphData,s.board,id=>{const n=s.notes.find(x=>x.id===id);if(n)view(n)}):el('p',{},'No recorded notes yet.'),
   graphData.length?el('p',{class:'hint'},'Graph shows the latest '+graphData.length+' notes and their known connections.'):null,
   el('div',{class:'notes'},el('section',{class:'pane'},search,records),info),
   el('details',{class:'pane'},el('summary',{},'Copy a selected Obsidian Markdown note'),el('div',{class:'fields'},label('Choose one .md file',file),label('Link to a card',related),label('Allow this copy in searches for explicitly authorized sessions',share),label('I confirm this local, masked copy',confirmed),importButton))]))
}
function settings(s){
 const recording=el('input',{type:'checkbox',checked:s.settings.recording}),readers=el('textarea',{'aria-label':'Allowed OpenCode session IDs',maxlength:4000},s.settings.readers.join('\n'))
 const since=generation
 main.replaceChildren(el('h1',{},'Settings'),el('p',{class:'hint'},'Recording and model-visible note searching are independently consent-gated. No past closures are backfilled.'),
  el('div',{class:'pane fields'},label('Record future owner-confirmed closures',recording),label('Explicitly permitted OpenCode session IDs, one per line',readers),
  control('Save settings',action(async()=>{
   await api('/settings',{recording:recording.checked,readers:readers.value.split('\n').map(x=>x.trim()).filter(Boolean),rev:s.settings.revision})
   if(since===generation){await show('Settings');notify('Recording and reader settings saved.')}
  }))),
  el('div',{class:'pane'},el('h2',{},'Metadata observation'),el('p',{class:'hint'},'The standalone board does not observe live sessions. The optional OpenCode server integration can show explicitly named session metadata only.'),s.observed.map(a=>el('p',{},a.name+' · '+a.status))),
  el('div',{class:'pane'},el('h2',{},'Optional Obsidian export'),el('p',{},s.vault?'A dedicated export folder is scoped for this launch.':'Not connected. Launch with an explicitly chosen existing Agentic Brain folder to enable exclusive export.')),
  s.warnings?.length?el('div',{class:'pane'},...s.warnings.map(w=>el('p',{},w)),control('Restore missing local Markdown files',action(async()=>{await api('/restore',{confirmed:true,settingsRev:s.settings.revision});if(since===generation)await show('Settings')}))):null)
}
function clear(){generation++;dispose?.();dispose=null;if(dialog.open)dialog.close();dialog.replaceChildren();main.replaceChildren()}
async function show(page){
 current=page;clear();notify('')
 const mine=generation
 get('nav').replaceChildren(...['Office','Kanban','Agentic Brain','Settings'].map(n=>control(n,()=>show(n),{'aria-current':n===page?'page':null})))
 if(privacy.checked||document.hidden){main.append(el('p',{},'Private content hidden.'));return}
 try{
  const s=await api('/owner')
  if(mine!==generation||privacy.checked||document.hidden)return
  if(page==='Office')office();else if(page==='Kanban')board(s);else if(page==='Agentic Brain')notesUI(s);else settings(s)
 }catch(err){if(mine===generation)notify(err.message,true)}
}
privacy.addEventListener('change',()=>show(current))
document.addEventListener('visibilitychange',()=>show(current))
window.addEventListener('hq:board',()=>show('Kanban'))
window.addEventListener('pagehide',clear)
void show('Office')
