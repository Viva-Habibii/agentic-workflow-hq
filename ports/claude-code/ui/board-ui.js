const columns=[['ready','Ready'],['running','Running'],['review','Review'],['blocked','Blocked'],['done','Done']];
const label=Object.fromEntries(columns);
export function dom(tag,attrs={},...children){
  const n=document.createElement(tag);
  for(const [k,v] of Object.entries(attrs)){
    if(k.startsWith('on')&&typeof v==='function')n.addEventListener(k.slice(2),v);
    else if(k==='checked'||k==='disabled')n[k]=Boolean(v);
    else if(k==='value')n.value=v;
    else if(v!==null&&v!==undefined)n.setAttribute(k,String(v));
  }
  for(const item of children.flat(Infinity))if(item!==null&&item!==undefined)n.append(item instanceof Node?item:document.createTextNode(String(item)));
  return n;
}
export const button=(title,fn)=>dom('button',{type:'button',onclick:fn},title);
export const field=(label,input)=>dom('label',{},label,input);
export const checkbox=(label,checked=false)=>{const control=dom('input',{type:'checkbox',checked});return [control,dom('label',{class:'check'},control,label)]};
const dependencies=v=>v.split(',').map(s=>s.trim().toUpperCase()).filter(Boolean);
export async function openKanban({api,dialog,valid}){
  if(!valid())return;
  dialog.replaceChildren(dom('header',{},dom('h2',{},'Kanban · local Claude HQ board'),button('Close',()=>dialog.close())),dom('p',{},'Loading board…'));
  if(!dialog.open)dialog.showModal();
  const body=dialog.lastElementChild;
  let state,selected='',busy=false;
  const notice=dom('p',{class:'hq-status',role:'status'});
  async function commit(action){
    if(busy||!valid()||!dialog.open)return;
    busy=true;notice.textContent='Saving…';
    try{
      state=await api('/board',{revision:state.revision,...action});
      if(!valid()||!dialog.open)return;
      if(action.action==='create')selected=state.cards.at(-1)?.id||'';
      render();
      notice.textContent=state.brainNotice||'Saved';
    }catch(e){
      if(!valid()||!dialog.open)return;
      notice.textContent=e.message;
    }finally{busy=false}
  }
  const editor=(card)=>{
    const title=dom('input',{maxlength:160,value:card.title});
    const desc=dom('textarea',{maxlength:2000,rows:3},card.description);
    const deps=dom('input',{value:card.depends.join(', '),placeholder:'Example: HQ-1, HQ-2'});
    const select=dom('select',{'aria-label':'Assign observed actor'},dom('option',{value:''},'Unassigned'),
      state.agents.map(a=>dom('option',{value:a.id},a.label+' · '+a.status)),
      card.assignee&&!state.agents.some(a=>a.id===card.assignee.id)?dom('option',{value:card.assignee.id,disabled:true},card.assignee.label+' (not currently observed)'):null);
    select.value=card.assignee?.id||'';
    const reason=dom('textarea',{rows:3,maxlength:2000,placeholder:card.status==='done'?'Why reopen this card?':'Completion evidence or optional movement reason'});
    const actions=activeActions(card,reason);
    const history=dom('ol',{class:'hq-log'},card.history.map(e=>dom('li',{},
      dom('strong',{},'#'+e.seq+' '+e.action+' · '+new Date(e.at).toLocaleString()),
      dom('div',{},e.from||e.to?(e.from||'Start')+' → '+(e.to||'Unassigned'):''),
      e.evidence||e.reason?dom('p',{},e.evidence||e.reason):null,
      e.previous&&e.next?dom('details',{},dom('summary',{},'Edit details'),dom('pre',{class:'hq-note-preview'},JSON.stringify({previous:e.previous,next:e.next},null,2))):null)));
    return dom('div',{class:'hq-edit-grid'},dom('section',{},dom('h3',{},card.id+' · '+label[card.status]),
      field('Card title',title),field('Description',desc),field('Prerequisites (comma-separated card IDs)',deps),
      card.status==='done'?dom('p',{},'Reopen to change title, description, dependencies or assignment.'):button('Save changes',()=>commit({action:'edit',id:card.id,title:title.value,description:desc.value,depends:dependencies(deps.value)})),
      field('Assignee',select),card.status==='done'?null:button('Assign',()=>commit({action:'assign',id:card.id,agent:select.value||null})),
      field(card.status==='done'?'Reopen reason':'Closure evidence / move reason',reason),dom('div',{class:'hq-controls'},actions)),
      dom('section',{},dom('h3',{},'Card history'),history));
  };
  function activeActions(card,reason){
    if(card.status==='done')return [button('Reopen to Ready',()=>commit({action:'reopen',id:card.id,reason:reason.value}))];
    return [
      ...columns.filter(([k])=>k!=='done'&&k!==card.status).map(([k,text])=>button('Move to '+text,()=>commit({action:'move',id:card.id,to:k,reason:reason.value}))),
      button('Close with evidence',()=>commit({action:'close',id:card.id,evidence:reason.value}))
    ];
  }
  function render(){
    const title=dom('input',{maxlength:160,placeholder:'New card title'});
    const desc=dom('textarea',{maxlength:2000,rows:2,placeholder:'Optional description'});
    const deps=dom('input',{placeholder:'Optional prerequisite IDs'});
    const card=state.cards.find(row=>row.id===selected);
    body.replaceWith(panel());
    function panel(){
      const old=dialog.querySelector('.hq-board-body');
      const next=dom('div',{class:'hq-board-body'},dom('p',{},'Actions affect this independent local board only. No native Claude task or worker is changed.'),notice,
        button('Refresh board',()=>reload()),
        dom('details',{class:'hq-create'},dom('summary',{},'Create a card'),field('Title',title),field('Description',desc),field('Prerequisite IDs',deps),button('Create card',()=>commit({action:'create',title:title.value,description:desc.value,depends:dependencies(deps.value)}))),
        dom('div',{class:'hq-columns'},columns.map(([key,title])=>dom('section',{class:'hq-column','aria-label':title},dom('h3',{},title),
          state.cards.filter(c=>c.status===key).map(c=>dom('button',{type:'button','aria-pressed':c.id===selected,onclick:()=>{selected=c.id;render()}},c.id+' · '+c.title,dom('small',{},c.assignee?' · '+c.assignee.label:'')))))),
        card?editor(card):dom('p',{},'Select a card to edit, assign, review evidence or reopen.'));
      if(old){old.replaceWith(next);return document.createTextNode('')}
      return next;
    }
  }
  async function reload(){
    try{
      const next=await api('/board');
      if(!valid()||!dialog.open)return;
      state=next;render();notice.textContent='Board at revision '+state.revision;
    }catch(e){if(valid()&&dialog.open){const target=dialog.querySelector('.hq-status')||body;target.textContent=e.message}}
  }
  await reload();
}
