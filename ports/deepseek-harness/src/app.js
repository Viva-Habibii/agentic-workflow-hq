const css = `
:host{display:block;min-height:100vh;color:#f8eedc;font:14px/1.45 system-ui;background:#101a1b;color-scheme:dark}
.hq-shell{min-height:100%;box-sizing:border-box;background:radial-gradient(ellipse at 15% 0%,#293635,#101a1b 64%);color:#f8eedc}
.hq-shell *, .hq-shell *::before,.hq-shell *::after{box-sizing:border-box}
.hq-nav{display:flex;flex-wrap:wrap;gap:9px;align-items:center;padding:12px 17px;border-bottom:1px solid #465957}
.hq-nav b{margin-right:auto;font-size:17px;letter-spacing:.02em}
.hq-shell button,.hq-shell select,.hq-shell input,.hq-shell textarea{font:inherit}
.hq-nav button,.hq-content button{background:#293b3b;color:#f8eedc;padding:6px 11px;border:1px solid #60716a;border-radius:7px;cursor:pointer}
.hq-nav button[aria-current=true],.hq-content button.primary{background:#edbf79;color:#161b1c;border-color:#f8d4a2;font-weight:650}
.hq-shell button:focus-visible,.hq-shell input:focus-visible,.hq-shell select:focus-visible,.hq-shell textarea:focus-visible{outline:2px solid #ffcc7e;outline-offset:2px}
.hq-content{padding:16px;min-width:0}
.hq-content h2{margin:0 0 8px}.hq-content h3{margin:0 0 5px}.hq-content p{margin:5px 0 11px}
.hq-muted{color:#c2cfca}.hq-notice{display:block;margin:0;padding:0 16px;min-height:22px;color:#ffe2a5}
.hq-board{display:grid;grid-auto-flow:column;grid-auto-columns:minmax(174px,1fr);gap:9px;overflow-x:auto;padding:8px 2px 14px}
.hq-lane{padding:10px;min-height:165px;background:#1b2d2e;border:1px solid #415959;border-radius:9px}
.hq-card{margin:8px 0 0;width:100%;text-align:left;overflow-wrap:anywhere}.hq-card small{display:block;color:#d6dccb}
.hq-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(220px,1fr));gap:8px}
.hq-content label{display:block;margin:7px 0}.hq-content input:not([type=checkbox]),.hq-content select,.hq-content textarea{display:block;width:100%;padding:6px 8px;background:#10191b;border:1px solid #647677;border-radius:6px;color:#f8eedc}
.hq-row{display:flex;gap:8px;align-items:center;flex-wrap:wrap}
.hq-cardform{background:#1b2d2e;border:1px solid #415959;border-radius:9px;padding:13px;margin-top:10px}
.hq-content pre{white-space:pre-wrap;overflow-wrap:anywhere;background:#102020;padding:12px;border-radius:7px;max-height:250px;overflow:auto}
.hq-graph{display:block;width:100%;height:220px;background:#101a1b;border:1px solid #415959;border-radius:9px;margin:8px 0}
.hq-graph [role=button]{cursor:pointer;outline:none}.hq-graph [role=button]:focus-visible circle{stroke:#fff;stroke-width:4}
.hq-content.office{padding:0;min-height:530px;position:relative}
.hq-office-stage{position:relative;min-height:530px;height:calc(100vh - 120px)}
.hq-content.office .ohq{min-height:530px;height:100%}
.hq-shell [hidden]{display:none}
`;
function node(tag,props={},...children) {
  const n=document.createElement(tag)
  for(const [k,v] of Object.entries(props)) {
    if(k.startsWith('on'))n.addEventListener(k.slice(2),v)
    else if(k==='checked'||k==='value')n[k]=v
    else n.setAttribute(k,String(v))
  }
  n.append(...children.flat().filter(Boolean));return n
}
function svg(tag,props={},content) {
  const n=document.createElementNS('http://www.w3.org/2000/svg',tag)
  for(const [k,v] of Object.entries(props))n.setAttribute(k,String(v))
  if(content!==undefined)n.textContent=content
  return n
}
function formField(label,tag='input',props={},choices=[]) {
  const input=node(tag,props,...choices.map(([value,text])=>node('option',{value},text)))
  if(tag==='select'&&props.value!==undefined)input.value=props.value
  return [node('label',{},label,input),input]
}
const click=(label,fn,kind='')=>node('button',{type:'button',class:kind,onclick:fn},label)
function download(name,text,type='text/markdown') {
  const url=URL.createObjectURL(new Blob([text],{type}))
  const a=node('a',{href:url,download:name});document.body.append(a);a.click();a.remove()
  setTimeout(()=>URL.revokeObjectURL(url),1000)
}
function graphRecords(notes) {
  const cards=new Map()
  for(const n of notes) {
    if(n.kind==='completion'&&!cards.has(n.card))cards.set(n.card,{id:n.card,label:n.card,kind:'card'})
  }
  return [...cards.values(),...notes.map(n=>({id:n.id,label:n.kind==='completion'?n.id:n.title,kind:n.kind,note:n}))].slice(0,44)
}
function drawGraph(notes,select) {
  const entries=graphRecords(notes)
  const graph=svg('svg',{class:'hq-graph',viewBox:'0 0 1000 240',role:'group','aria-label':'Brain card and note links'})
  if(!entries.length){graph.append(svg('text',{x:20,y:37,fill:'#d9e9dc'},'No records match'));return graph}
  let perRow=Math.min(11,entries.length)
  const pos=new Map(entries.map((n,i)=>[n.id,[54+(i%perRow)*(890/Math.max(1,perRow-1)),28+Math.floor(i/perRow)*58]]))
  for(const e of entries) if(e.note) {
    const a=pos.get(e.id)
    for(const id of [e.note.card,...(e.note.links??[]),...(e.note.references??[])]) {
      const b=pos.get(id)
      if(b)graph.appendChild(svg('line',{x1:a[0],y1:a[1],x2:b[0],y2:b[1],stroke:'#a89873','stroke-opacity':.52}))
    }
  }
  for(const e of entries){
    const [x,y]=pos.get(e.id)
    const g=svg('g',{role:'button',tabindex:0,'aria-label':e.label})
    g.append(svg('circle',{cx:x,cy:y,r:8,fill:e.kind==='card'?'#eac17e':e.kind==='reference'?'#9eddb9':'#8dbef0'}),
      svg('text',{x,y:y+23,'text-anchor':'middle',fill:'#f8eedc','font-size':12},e.label.slice(0,17)))
    const open=()=>select(e.note?.id||notes.find(n=>n.card===e.id)?.id)
    g.addEventListener('click',open)
    g.addEventListener('keydown',event=>{if(['Enter',' '].includes(event.key)){event.preventDefault();open()}})
    graph.append(g)
  }
  return graph
}

function mountApp(container,{namespace='native',idb=window.indexedDB}={}) {
  let dead=false, state, tab='Office', selected=null, noteId=null, filter='', hidden=false, draft=null, stopOffice=null, busy=false
  const shell=node('div',{class:'hq-shell'}), nav=node('nav',{class:'hq-nav','aria-label':'Agentic HQ views'})
  const status=node('output',{class:'hq-notice',role:'status'}), body=node('section',{class:'hq-content'})
  if(!allowedOrigin(window.location)){
    container.replaceChildren(node('p',{},'Agentic HQ is only enabled in the local DeepSeek Harness desktop or a loopback Web view.'))
    return ()=>container.replaceChildren()
  }
  const root=container.shadowRoot||container.attachShadow({mode:'open'})
  root.replaceChildren(node('style',{},css),shell)
  shell.append(nav,status,body)
  let ledger,channel,viewGeneration=0,selectionGeneration=0
  const resetSelection=()=>{selectionGeneration++;draft=null}
  const epoch=x=>x?.recordingEpoch??0
  try{ledger=openLedger(idb,namespace)}catch(e){status.textContent=e.message;return ()=>root.replaceChildren()}
  const tell=s=>{status.textContent=s}
  async function refresh() {
    const latest=await ledger.read()
    if(!dead&&(!state||latest.revision>=state.revision)){
      if(state&&epoch(latest)!==epoch(state)){resetSelection();noteId=null;filter=''}
      state=latest
    }
    return latest
  }
  function go(next){
    if(dead)return
    const generation=++viewGeneration
    tab=next;selected=null;noteId=null;resetSelection();filter=''
    if(next==='Agentic Brain'){
      stopOffice?.();stopOffice=null;body.replaceChildren()
      void refresh().then(()=>{if(!dead&&generation===viewGeneration)draw()},e=>tell(e.message))
      return
    }
    const version=state?.revision
    draw()
    void refresh().then(()=>{if(tab!=='Office'&&state?.revision!==version)draw()},e=>tell(e.message))
  }
  async function save(op,{clear=true}={}) {
    if(!state||dead||busy)return
    busy=true
    try{
      state=await ledger.dispatch({...op,expected:state.revision})
      if(dead)return
      if(clear)resetSelection()
      if(op.op==='recording'){noteId=null;filter='';channel?.postMessage('consent')}
      tell('Saved locally')
      draw()
    }catch(e){
      if(dead)return
      tell(e.message)
      if(e.message.includes('another view')){
        await refresh().catch(()=>{})
        draw()
      }
    }finally{busy=false}
  }
  // Broadcast invalidation only; the durable ledger is authoritative, never the message.
  const syncConsent=()=>{
    if(dead)return
    if(tab!=='Office')body.replaceChildren()
    void refresh().then(()=>{if(!dead&&tab!=='Office')draw()},e=>tell(e.message))
  }
  try{channel=new window.BroadcastChannel('dsh-agentic-hq-consent-'+namespace);channel.onmessage=event=>{if(event.data==='consent')syncConsent()}}catch{}
  const onFocus=()=>{
    if(dead||!['Agentic Brain','Kanban'].includes(tab))return
    const before=epoch(state)
    void refresh().then(()=>{if(!dead&&before!==epoch(state)&&tab!=='Office')draw()},e=>tell(e.message))
  }
  const onVisible=()=>{if(document.visibilityState==='visible')onFocus()}
  window.addEventListener('focus',onFocus)
  document.addEventListener('visibilitychange',onVisible)
  const scopeCards=()=>hidden?[]:state.cards
  function office(){
    body.className='hq-content office'
    const local=node('div',{},node('p',{class:'hq-muted',style:'padding:7px 14px;margin:0'},'Manual desks only. Labels do not represent DeepSeek session activity or token usage.'))
    const stage=node('div',{class:'hq-office-stage'})
    local.append(stage)
    body.append(local)
    const ctx={
      storage:{get:(k,f)=>state?.prefs?.[k]??f,set:(key,value)=>{
        if(!state||dead)return
        const expected=state.revision
        void ledger.dispatch({op:'prefs',key,value,expected}).then(latest=>{if(!dead&&latest.revision>=state.revision)state=latest},async()=>{
          try{
            await refresh()
            if(!dead)state=await ledger.dispatch({op:'prefs',key,value,expected:state.revision})
          }catch{if(!dead)tell('Could not save office preference')}
        })
      }},
      rest:async path=>{
        if(path!=='/state')throw Error('Only the local office state is available')
        const latest=await refresh()
        return {privacy:1,version:'1.0.0',now:Date.now()/1000,
          agents:hidden?[]:latest.agents.map(a=>({profile:a.id,name:a.name,status:a.status,activity:'Manual desk status',tokens:{input:0,output:0,calls:0},steps:null})),
          full:[],manage:[],today:{input:0,output:0,cached:0,calls:0,partial:true}}
      },
      localDesk:(id)=>{const a=!hidden&&state.agents.find(a=>a.id===id);if(a){go('Desks');tell(a.name+' — manually marked '+a.status+'. No DeepSeek transcript was read.');}},
      televisionBlocked:()=>tell('TV streaming is disabled in this independent port.')
    }
    stopOffice=mountOffice(stage,ctx)
  }
  function desks(){
    const [label,name]=formField('Desk label','input',{maxlength:64,placeholder:'Reviewer'})
    const rows=state.agents.map(a=>{
      const [sl,s]=formField(a.name,'select',{value:a.status},[['unknown','No manual status'],['working','Working'],['blocked','Needs help'],['idle','On break'],['away','Away']])
      s.addEventListener('change',()=>void save({op:'desk-status',id:a.id,status:s.value}))
      return sl
    })
    body.append(node('h2',{},'Desks'),node('p',{class:'hq-muted'},'Add your own desk labels and explicitly mark their visual status. This never starts or controls an agent.'),node('div',{class:'hq-grid'},rows),label,click('Add desk',()=>void save({op:'agent',name:name.value}),'primary'))
  }
  function board(){
    const c=state.cards.find(c=>c.id===selected)
    body.append(node('h2',{},'Local Kanban'),node('p',{class:'hq-muted'},'Independent owner-managed workflow. Assigning a label is not dispatch. Review → Done requires explicit evidence and confirmation.'))
    if(!c) {
      const [tf,title]=formField('Card title','input',{maxlength:180,placeholder:'Document the build'})
      const [af,assignee]=formField('Assignee label (optional)','input',{maxlength:64})
      body.append(node('div',{class:'hq-grid'},tf,af),click('Create card',()=>void save({op:'create',title:title.value,assignee:assignee.value}),'primary'))
    }
    const grid=node('div',{class:'hq-board','aria-label':'Eight Kanban lanes'})
    const visible=scopeCards()
    for(const [id,name] of LANES) {
      const cards=visible.filter(x=>x.lane===id)
      const col=node('section',{class:'hq-lane','aria-label':name},node('h3',{},name+' '+cards.length))
      for(const item of cards){
        const b=click(item.id+' · '+item.title,()=>{selected=item.id;draw()})
        b.className='hq-card';b.append(node('small',{},[item.assignee||'Unassigned',item.priority,item.depends.length?'Depends on '+item.depends.join(', '):''].filter(Boolean).join(' · ')))
        col.append(b)
      }
      grid.append(col)
    }
    body.append(grid)
    if(!c)return
    const action=(op,extra={})=>void save({op,id:c.id,cardRev:c.rev,...extra})
    const area=node('section',{class:'hq-cardform','aria-label':'Card details'},node('h3',{},c.id+' · '+c.title),click('Close details',()=>{selected=null;draw()}),
      node('p',{class:'hq-muted'},'Revision '+c.rev+' · '+(LANES.find(x=>x[0]===c.lane)?.[1]||c.lane)+' · '+(c.assignee||'Unassigned')))
    const editable=!['done','archived'].includes(c.lane)
    if(editable){
      const [tl,t]=formField('Title','input',{value:c.title,maxlength:180})
      const [al,a]=formField('Assignee label','input',{value:c.assignee,maxlength:64})
      const [pl,p]=formField('Priority','select',{value:c.priority},[['Low','Low'],['Normal','Normal'],['High','High'],['Urgent','Urgent']])
      const [dl,d]=formField('Dependencies, comma-separated card IDs','input',{value:c.depends.join(', ')})
      const [bl,b]=formField('Description','textarea',{value:c.body,maxlength:LIMIT.body,rows:3})
      area.append(node('div',{class:'hq-grid'},tl,al,pl,dl),bl,click('Save card',()=>action('edit',{title:t.value,assignee:a.value,priority:p.value,body:b.value,depends:d.value.split(',').map(s=>s.trim()).filter(Boolean)}),'primary'))
      const [ml,m]=formField('Open lane','select',{value:c.lane},LANES.slice(0,6))
      area.append(node('div',{class:'hq-row'},ml,click('Move card',()=>action('move',{lane:m.value}))))
      if(c.lane==='review'){
        const [el,e]=formField('Completion evidence','textarea',{rows:2,maxlength:LIMIT.body})
        const confirm=node('input',{type:'checkbox',id:'hq-confirm-close'})
        area.append(el,node('label',{for:'hq-confirm-close'},confirm,' I verified this work and intend to close the card.'),
          click('Close as Done',()=>action('close',{evidence:e.value,confirm:confirm.checked}),'primary'))
      }
      const refs=state.recording?state.notes.filter(n=>n.kind==='reference'&&!c.references.includes(n.id)):[]
      if(refs.length){
        const [rl,r]=formField('Selected reference to link','select',{},refs.map(n=>[n.id,n.title]))
        area.append(node('div',{class:'hq-row'},rl,click('Link reference',()=>action('link',{note:r.value}))))
      }
    }else{
      if(c.body)area.append(node('pre',{},c.body))
      area.append(click('Reopen to Backlog',()=>action('reopen')))
    }
    if(c.lane!=='archived')area.append(click('Archive card',()=>action('archive')))
    if(c.references.length)area.append(node('p',{},'Links: '+c.references.join(', ')))
    const audit=node('ol',{},c.history.map(h=>node('li',{},'r'+h.revision+' · '+h.action+' · '+h.at+(h.detail?' · '+h.detail:''))))
    area.append(node('details',{},node('summary',{},'Audit history ('+c.history.length+')'),audit))
    body.append(area)
  }
  async function selectImport(file){
    resetSelection()
    const seq=selectionGeneration, generation=viewGeneration, grant=epoch(state)
    const valid=()=>!dead&&!hidden&&tab==='Agentic Brain'&&state?.recording&&seq===selectionGeneration&&generation===viewGeneration&&grant===epoch(state)
    draw()
    if(!file || file.size>LIMIT.body*4 || !/\.md$/i.test(file.name))return tell('Choose one small .md file (max 8,000 characters).')
    try{
      await refresh();if(!valid())return
      const text=referenceText(await file.text())
      await refresh();if(!valid())return
      draft={name:file.name,body:text,recordingEpoch:grant};draw()
    }catch(e){if(valid())tell(e.message)}
  }
  async function exportNote(id) {
    const generation=viewGeneration, grant=epoch(state)
    try{
      const current=await refresh()
      if(dead||hidden||tab!=='Agentic Brain'||generation!==viewGeneration||grant!==epoch(current)||!current.recording)return tell('Brain is no longer available to export')
      const n=current.notes.find(x=>x.id===id)
      if(n)download(n.id+'.md',markdown(n))
    }catch(e){tell(e.message)}
  }
  function brain(){
    body.append(node('h2',{},'Agentic Brain'),node('p',{class:'hq-muted'},'Local owner-only records. No model can read them. Enable recording for future confirmed closures. Imported Markdown is stored and rendered as a masked literal copy.'))
    body.append(click(state.recording?'Stop recording':'Enable recording',()=>void save({op:'recording',value:!state.recording}),'primary'))
    if(!state.recording){body.append(node('p',{},'Recording is off. Existing notes are hidden and cannot be exported here until you enable it again. No backfill.'));return}
    const inp=node('input',{type:'file',accept:'.md,text/markdown','aria-label':'Pick one Markdown file'})
    inp.addEventListener('change',()=>void selectImport(inp.files?.[0]))
    body.append(node('label',{},'Import selected Markdown copy',inp))
    const reviewed=draft
    if(reviewed)body.append(node('section',{class:'hq-cardform'},node('h3',{},'Review selected copy: '+draft.name),node('pre',{},draft.body),
      click('Confirm import',()=>{if(draft===reviewed&&!hidden&&tab==='Agentic Brain'&&state.recording)void save({op:'reference',...reviewed,confirm:true})},'primary'),click('Cancel import',()=>{resetSelection();draw()})))
    const [ql,q]=formField('Search available notes','input',{type:'search',value:filter,maxlength:160})
    q.addEventListener('change',()=>{filter=q.value;draw()})
    body.append(ql,click('Search',()=>{filter=q.value;draw()}))
    const notes=[...state.notes].reverse().filter(n=>[n.id,n.title,n.assignee,n.evidence,n.body].join(' ').toLowerCase().includes(filter.toLowerCase()))
    const select=id=>{if(id){noteId=id;draw()}}
    body.append(drawGraph(notes,select),node('p',{class:'hq-muted'},notes.length+' matching notes. The graph shows up to 44 nodes; the list shows all matches.'),
      node('div',{class:'hq-grid'},notes.map(n=>click(n.id+' · '+n.title,()=>select(n.id)))))
    const n=notes.find(x=>x.id===noteId)
    if(n)body.append(node('section',{class:'hq-cardform'},node('h3',{},n.title),node('pre',{},markdown(n)),
      click('Download Markdown copy',()=>void exportNote(n.id),'primary'),
      node('p',{class:'hq-muted'},'Downloads only this note. Place it in an Obsidian vault manually if you choose.')))
  }
  function draw(){
    if(dead)return
    nav.replaceChildren(node('b',{},'Agentic Workflow HQ · DeepSeek Harness'))
    for(const view of ['Office','Kanban','Agentic Brain','Desks']){
      const b=click(view,()=>go(view));b.setAttribute('aria-current',String(view===tab));b.disabled=hidden&&view!=='Office';nav.append(b)
    }
    const privacy=click(hidden?'End screen share privacy':'Screen share privacy',()=>{
      hidden=!hidden;viewGeneration++;resetSelection();noteId=null;selected=null;tell('');tab='Office';draw()
    })
    privacy.setAttribute('aria-pressed',String(hidden));nav.append(privacy)
    stopOffice?.();stopOffice=null
    body.replaceChildren();body.className='hq-content'
    if(!state||hidden&&tab!=='Office')return
    if(tab==='Office'){office();return}
    if(tab==='Desks'){desks();return}
    if(tab==='Kanban'){board();return}
    if(tab==='Agentic Brain')brain()
  }
  void refresh().then(draw,e=>{tell(e.message)})
  return ()=>{dead=true;viewGeneration++;resetSelection();channel?.close();window.removeEventListener('focus',onFocus);document.removeEventListener('visibilitychange',onVisible);stopOffice?.();ledger.close();root.replaceChildren()}
}
