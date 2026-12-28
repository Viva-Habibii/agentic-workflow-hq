import {rpc,onEvent,h} from './bridge.mjs';
const root=document.getElementById('app');
const main=h('main',{class:'board-shell'});
const columns=h('div',{class:'board-columns','aria-label':'Kanban columns'});
const status=h('p',{class:'board-status',role:'status'},'Loading local board…');
const dialog=h('dialog',{class:'board-dialog','aria-label':'Edit Kanban card'});
const heading=h('h1',{},'Agentic HQ Kanban');
const brain=h('span',{class:'board-badge'});
const add=h('button',{type:'button',onclick:()=>edit(null)},'New card');
const refreshButton=h('button',{type:'button',onclick:()=>void refresh()},'Refresh');
const office=h('button',{type:'button',onclick:()=>void rpc('native','office').catch(fail)},'Open office');
const privacy=h('button',{type:'button','aria-pressed':'false',onclick:()=>{shared=!shared;privacy.setAttribute('aria-pressed',String(shared));if(shared&&dialog.open)dialog.close();render();}},'Share privacy');
main.append(h('header',{class:'board-header'},h('div',{},heading,h('p',{},'Local workspace · no cloud board, provider calls, or automatic dispatch.')),
  h('div',{class:'board-controls'},brain,office,refreshButton,privacy,add)),status,columns,dialog);
root.replaceChildren(main);
let board=null,shared=false,busy=false,needsRefresh=false,restore=null;
function fail(e){status.textContent=e?.message||'Local action unavailable.';}
async function refresh(){
  if(busy){needsRefresh=true;return;}
  try{
    board=await rpc('board','get');
    render();
  }catch(e){fail(e);}
}
async function change(op,value){
  if(busy||shared)return false;
  busy=true;status.textContent='Saving confirmed local change…';
  try{
    const result=await rpc('board',op,value);
    if(result.cancelled){status.textContent='No changes made.';return false;}
    board=result;render();
    return true;
  }catch(e){fail(e);return false;}
  finally{busy=false;if(needsRefresh){needsRefresh=false;void refresh();}}
}
function moves(c){
  const open=['todo','ready','running','blocked','review'];
  const statusSelect=h('select',{'aria-label':'Move '+c.title});
  statusSelect.append(h('option',{value:''},'Move to…'),...open.filter(x=>x!==c.status).map(x=>h('option',{value:x},board.columns[x])));
  statusSelect.addEventListener('change',async()=>{
    const to=statusSelect.value;statusSelect.value='';
    if(to)await change('move',{id:c.id,rev:c.rev,to});
  });
  const button=(title,to)=>h('button',{type:'button',onclick:()=>void change('move',{id:c.id,rev:c.rev,to})},title);
  if(c.status==='archived')return [button('Reopen','ready')];
  if(c.status==='done')return [button('Reopen','ready'),button('Archive','archived')];
  return [statusSelect,button('Mark Done','done')];
}
function card(c,i){
  if(shared)return h('article',{class:'board-card'},h('strong',{},'Card '+(i+1)));
  const inspect=h('button',{type:'button',onclick:e=>edit(c,e.currentTarget)},'Edit / history');
  return h('article',{class:'board-card','data-card':c.id},
    h('h3',{},c.title),
    c.project&&h('p',{class:'board-meta'},c.project),
    h('p',{class:'board-meta'},c.assignee?'Assigned to '+c.assignee:'Unassigned'),
    c.description&&h('p',{class:'board-descr'},c.description),
    h('div',{class:'board-card-actions'},inspect,...moves(c)));
}
function render(){
  if(!board)return;
  add.disabled=shared;
  brain.textContent='Brain recording '+(board.recording?'on':'off');
  status.textContent=shared?'Share privacy on for this board view only.':board.cards.length+' local cards. Done requires your confirmation.';
  columns.replaceChildren(...Object.entries(board.columns).map(([k,v])=>{
    const found=board.cards.filter(x=>x.status===k);
    return h('section',{class:'board-column','aria-label':v,'data-column':k},h('h2',{},v,h('span',{},String(found.length))),
      ...(found.length?found.map(card):[h('p',{class:'board-empty'},'No cards')]));
  }));
}
const field=(label,node)=>h('label',{class:'board-field'},h('span',{},label),node);
function edit(c,ref){
  if(shared||!board)return;
  restore=ref||add;
  const title=h('input',{type:'text',maxlength:120,required:true,'aria-label':'Task title',value:c?.title||''});
  const desc=h('textarea',{maxlength:3000,rows:4,'aria-label':'Description'},c?.description||'');
  const project=h('input',{type:'text',maxlength:80,'aria-label':'Project',value:c?.project||''});
  const assignee=h('input',{type:'text',maxlength:80,'aria-label':'Assignee',value:c?.assignee||''});
  const share=h('input',{type:'checkbox',checked:c?.shared===true});
  const choice=board.cards.filter(x=>x.id!==c?.id).map(x=>[x.id,h('input',{type:'checkbox',checked:c?.links.includes(x.id)})]);
  const linked=h('details',{},h('summary',{},'Link other cards'+(c?.links.length?' ('+c.links.length+')':'')),
    ...choice.map(([id,input])=>field(board.cards.find(x=>x.id===id).title,input)));
  const history=c&&h('details',{},h('summary',{},'Audit history ('+c.history.length+')'),h('ol',{},...c.history.slice().reverse().map(e=>h('li',{},new Date(e.time).toLocaleString()+' · #'+e.seq+' · '+e.kind+(e.to?' → '+board.columns[e.to]:'')+(e.fields?.length?' ('+e.fields.join(', ')+')':'')))));
  const save=h('button',{type:'submit'},c?'Save changes':'Create card');
  const error=h('p',{role:'status',class:'board-status'});
  const form=h('form',{onsubmit:async e=>{
    e.preventDefault();save.disabled=true;
    const fields={title:title.value,description:desc.value,project:project.value,assignee:assignee.value,shared:share.checked,links:choice.filter(([,x])=>x.checked).map(([id])=>id)};
    if(await change(c?'edit':'create',c?{id:c.id,rev:c.rev,fields}:fields))dialog.close();
    else error.textContent=status.textContent;
    save.disabled=false;
  }},h('h2',{},c?'Edit card':'New card'),c&&h('p',{class:'board-meta'},'Card ID: '+c.id),field('Title',title),field('Description',desc),field('Project',project),
  field('Assignee (label only; does not start an agent)',assignee),field('Allow future recorded candidate to be found by Brain model tools',share),linked,history,
  error,h('div',{class:'board-card-actions'},h('button',{type:'button',onclick:()=>dialog.close()},'Cancel'),save));
  dialog.replaceChildren(form);
  dialog.showModal();title.focus();
}
dialog.addEventListener('close',()=>{dialog.replaceChildren();(restore?.isConnected?restore:add)?.focus();restore=null;});
onEvent('board.changed',()=>void refresh());
void refresh();
