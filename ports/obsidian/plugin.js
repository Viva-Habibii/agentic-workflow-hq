'use strict';
const {Plugin,ItemView,Notice}=require('obsidian');
const C=require('./core');
const V=require('./vault');
const officeRuntime=require('./office');
const VIEW='agentic-workflow-hq-obsidian';
const PLACEHOLDER=Object.freeze({input:0,output:0,cached:0,calls:0});
class Store {
  constructor(plugin,data){this.plugin=plugin;this.value=C.openState(data);this.tail=Promise.resolve();}
  apply(action){
    const next=this.tail.then(async()=>{
      if(this.plugin.closed)throw Error('Agentic HQ is closed.');
      const draft=C.transact(this.value,action);
      await this.plugin.saveData(draft);this.value=draft;return draft;
    });
    this.tail=next.catch(()=>{});return next;
  }
}
class Headquarters extends Plugin {
  async onload(){
    this.closed=false;this.officeOwners=new WeakMap();
    this.store=new Store(this,await this.loadData());
    this.registerView(VIEW,leaf=>new HQView(leaf,this));
    const open=()=>void this.activate().catch(e=>new Notice(e.message));
    this.addRibbonIcon('layout-dashboard','Open Agentic Workflow Headquarters',open);
    this.addCommand({id:'open',name:'Open Agentic Workflow Headquarters',callback:open});
  }
  async activate(){
    const w=this.app.workspace, current=w.getLeavesOfType(VIEW)[0];
    const leaf=current||w.getLeaf('tab');
    if(!current)await leaf.setViewState({type:VIEW,active:true});
    await w.revealLeaf(leaf);
  }
  onunload(){
    this.closed=true;
    for(const leaf of this.app.workspace.getLeavesOfType(VIEW))if(leaf.view instanceof HQView)void leaf.view.onClose();
  }
  syncViews(skip,force=false){
    for(const leaf of this.app.workspace.getLeavesOfType(VIEW)){
      const v=leaf.view;if(v instanceof HQView&&v!==skip&&v.isOpen){
        // Do not replace an in-progress edit with an older copy. Card revision fences its Save.
        if(force||this.store.value.settings.prefs['share-private']||v.private) v.render();
        else if(v.tab==='brain')v.render();
      }
    }
  }
}
class HQView extends ItemView {
  constructor(leaf,plugin){super(leaf);this.p=plugin;this.tab='office';this.cardId=null;this.isOpen=false;this.epoch=0;this.graphZoom=1;this.search='';}
  getViewType(){return VIEW}
  getDisplayText(){return 'Agentic Workflow Headquarters'}
  getIcon(){return 'layout-dashboard'}
  get state(){return this.p.store.value}
  get doc(){return this.contentEl.ownerDocument}
  get win(){return this.doc.defaultView}
  get private(){return this.state.settings.prefs['share-private']===true}
  async onOpen(){this.isOpen=true;this.render();}
  async onClose(){this.isOpen=false;this.clear();this.contentEl.replaceChildren();}
  clear(){
    this.epoch++;this.preview=null;this.runtime=null;
    if(this.cleanup){this.cleanup();this.cleanup=null}
    if(this.ownsOffice){this.p.officeOwners.delete(this.doc);this.ownsOffice=false;}
  }
  el(tag,attrs={},...children){
    const n=this.doc.createElement(tag);
    for(const [k,v] of Object.entries(attrs)){
      if(v===null||v===undefined||v===false)continue;
      if(k==='class')n.className=v;
      else if(k==='text')n.textContent=v;
      else if(k.startsWith('on'))n.addEventListener(k.slice(2),v);
      else n.setAttribute(k,v===true?'':v);
    }
    n.append(...children.flat().filter(x=>x!==null&&x!==undefined&&x!==false));return n;
  }
  button(text,action,attrs={}){return this.el('button',{type:'button',onclick:action,...attrs},text)}
  say(message){if(this.isOpen&&this.notice)this.notice.textContent=message;}
  go(tab, id=null){this.tab=tab;this.cardId=id;this.render();}
  run(action){
    const epoch=this.epoch;
    return this.p.store.apply(action).then(()=>{
      if(this.isOpen&&epoch===this.epoch)this.render();
      this.p.syncViews(this,action.type==='pref'&&action.key==='share-private');return true;
    },e=>{if(epoch===this.epoch)this.say(e.message);return false});
  }
  render(){
    if(!this.isOpen||this.p.closed)return;
    this.clear();
    const e=this.el.bind(this);
    this.root=e('main',{class:'ahqo','data-tab':this.tab},e('h1',{},'Agentic Workflow Headquarters'),
      e('p',{class:'ahqo-lede'},'Obsidian desktop • Local board • No autonomous agent dispatch or provider calls'));
    this.notice=e('p',{class:'ahqo-status',role:'status','aria-live':'polite'});
    const tabs=[['office','Office'],['board','Kanban'],['brain','Agentic Brain'],['insights','Workflow insights'],['team','Team']];
    this.root.append(e('nav',{'aria-label':'Agentic HQ tabs'},
      tabs.map(([id,label])=>this.button(label,()=>this.go(id),{'aria-pressed':String(this.tab===id),disabled:this.private&&id!=='office'})),
      this.button(this.private?'Exit screen privacy':'Screen privacy',()=>this.setPrivate(!this.private),{'aria-pressed':String(this.private)})));
    this.root.append(this.notice);
    this.body=e('div',{class:'ahqo-surface'});this.root.append(this.body);this.contentEl.replaceChildren(this.root);
    if(this.private&&this.tab!=='office'){this.tab='office';return this.render();}
    if(this.tab==='office')this.renderOffice();
    else if(this.tab==='board')this.renderBoard();
    else if(this.tab==='team')this.renderTeam();
    else if(this.tab==='brain')this.renderBrain();
    else this.renderInsights();
  }
  async setPrivate(value){
    // Remove visible private material before the asynchronous storage call finishes.
    if(value){this.clear();this.body.replaceChildren();this.tab='office';}
    if(!await this.run({type:'pref',key:'share-private',value}))this.render();
  }
  personName(id){return this.state.people.find(p=>p.id===id)?.name||'Unassigned';}
  renderOffice(){
    const e=this.el.bind(this);
    this.body.append(e('p',{},this.private?'Private names, assignments and note tabs are hidden in Agentic HQ only.':
      'People are labels you add in Team. Desk activity is inferred only from your manual board statuses, not agent telemetry.'));
    if(this.p.officeOwners.has(this.doc)){this.body.append(e('p',{},'This window already has an HQ office. Return to that tab or close it first.'));return;}
    this.p.officeOwners.set(this.doc,true);this.ownsOffice=true;
    const stage=e('section',{class:'ahqo-office','aria-label':'Animated local office'});this.body.append(stage);
    const host={state:{},notify:({message})=>this.say(message)};
    const runtime=officeRuntime(this.doc,this.win,host);this.runtime=runtime;
    this.cleanup=runtime.mountOffice(stage,{
      localOnly:true,notice:message=>this.say(message),onShare:value=>void this.setPrivate(value),
      openDesk:id=>this.desk(id),
      storage:{get:(key,dflt)=>this.state.settings.prefs[key]??dflt,set:(key,value)=>{
        // Office preferences are cosmetic. The renderer updates immediately and the store persists them.
        if(!['office-tour-v1','office-camera-yaw-v1','office-visual-quality-v1','arcade-sound','ping-pong-tips'].includes(key))return;
        void this.p.store.apply({type:'pref',key,value}).catch(e=>this.say(e.message));
      }},
      rest:async route=>{if(route!=='/state'||this.p.closed||!this.isOpen)throw Error('Unsupported Obsidian office route.');
        const s=this.state;
        return {privacy:1, version:'1.0.0',now:Date.now()/1000,manage:[],full:[],today:{...PLACEHOLDER,partial:false},
          agents:s.people.map(person=>{
            const cards=s.cards.filter(c=>person.id===c.assignee);
            const blocked=cards.some(c=>c.status==='blocked'),running=cards.some(c=>c.status==='running');
            return {name:person.name,profile:person.id,status:blocked?'blocked':running?'working':person.break?'idle':'away',
              activity:running?'Manually marked Running':'',tokens:{...PLACEHOLDER}};
          })};
      }
    });
  }
  desk(id){
    if(this.private)return;
    const person=this.state.people.find(x=>x.id===id);if(!person)return;
    const e=this.el.bind(this),cards=this.state.cards.filter(c=>c.assignee===id&&C.active.includes(c.status));
    this.clear();
    this.body.replaceChildren(e('h2',{},person.name+' · Local desk'),e('p',{},'These are local board assignments. Agent sessions, tokens, and machine control are unavailable.'),
      this.button('Back to office',()=>this.go('office')),
      cards.length?e('ul',{},cards.map(c=>e('li',{},this.button(c.title,()=>this.go('board',c.id)),' · '+C.statuses[c.status]))):e('p',{},'No active assignments.'));
  }
  renderTeam(){
    const e=this.el.bind(this),name=e('input',{placeholder:'Role or team label',maxlength:42,'aria-label':'Team label'});
    const add=e('form',{onsubmit:event=>{event.preventDefault();void this.run({type:'person',name:name.value});}},name,e('button',{type:'submit'},'Add label'));
    this.body.append(e('h2',{},'Team labels'),e('p',{},'Assign people or roles you name. This does not create, observe, or contact an agent.'),add,
      e('ul',{},this.state.people.map(p=>e('li',{},p.name,' ', this.button(p.break?'End manual break':'Mark on break',()=>this.run({type:'break',id:p.id}),{'aria-pressed':String(!!p.break)})))));
  }
  renderBoard(){
    const e=this.el.bind(this), s=this.state;
    this.body.append(e('h2',{},'Local Kanban'),e('p',{},'Assignments and state changes are performed by you. Closing a card needs completion evidence; an agent turn never closes it.'),
      this.button('Create a card',()=>this.edit(null)),this.button(this.includeArchive?'Hide archived':'Show archived',()=>{this.includeArchive=!this.includeArchive;this.render()}));
    const query=e('input',{type:'search',placeholder:'Search cards by title, ID or project','aria-label':'Search Kanban cards'});this.body.append(query);
    const row=e('div',{class:'ahqo-board','aria-label':'Kanban columns'});
    this.body.append(row);
    const fill=()=>{
      const q=query.value.trim().toLowerCase();
      row.replaceChildren(...Object.entries(C.statuses).filter(([id])=>id!=='archived'||this.includeArchive).map(([id,title])=>{
        const list=s.cards.filter(c=>c.status===id&&(!q||[c.title,c.id,c.project].some(v=>v.toLowerCase().includes(q))))
          .sort((a,b)=>b.priority-a.priority||a.created.localeCompare(b.created));
        const col=e('section',{class:'ahqo-column','aria-label':title},e('h3',{},title+' · '+list.length));
        for(const c of list){
          const b=this.button(c.title,()=>this.openCard(c.id),{class:'ahqo-card-button'});
          const tile=e('article',{class:'ahqo-card',draggable:C.active.includes(c.status)?'true':null},b,
            e('small',{},[c.project,this.personName(c.assignee),'Priority '+c.priority].filter(Boolean).join(' · ')),e('small',{},c.id));
          tile.addEventListener('dragstart',event=>{this.dragCard={id:c.id,rev:c.rev};event.dataTransfer?.setData('text/plain','HQ card');});
          tile.addEventListener('dragend',()=>{this.dragCard=null;});col.append(tile);
        }
        if(C.active.includes(id)) {
          col.addEventListener('dragover',event=>{if(this.dragCard)event.preventDefault();});
          col.addEventListener('drop',event=>{if(!this.dragCard)return;event.preventDefault();const {id:card,rev}=this.dragCard;this.dragCard=null;
            if(id==='blocked'){this.openCard(card);this.say('Enter a blocking reason in the card before marking it Blocked.');return;}
            void this.run({type:'move',id:card,rev,to:id});});
        }
        return col;
      }));
    };
    query.addEventListener('input',fill);fill();
    if(this.cardId&&s.cards.some(c=>c.id===this.cardId))this.openCard(this.cardId);
  }
  openCard(id){
    const c=this.state.cards.find(x=>x.id===id);if(!c||this.private)return;
    this.cardId=id;const e=this.el.bind(this),s=this.state;
    const p=e('section',{class:'ahqo-card-panel','aria-label':'Selected card'},e('h3',{},c.title),
      e('p',{},c.id+' · '+C.statuses[c.status]+' · '+this.personName(c.assignee)),
      e('p',{class:'ahqo-body-text'},c.body||'No description.'),
      e('p',{},c.depends.length?'Depends on: '+c.depends.join(', '):'No prerequisites.'));
    const prev=this.body.querySelector('.ahqo-card-panel');if(prev)prev.replaceWith(p);else this.body.prepend(p);
    p.append(this.button('Back to board',()=>{this.cardId=null;this.render()}));
    const edit=C.active.includes(c.status);
    if(edit){
      const move=e('select',{'aria-label':'Move card to'},C.active.filter(x=>x!==c.status).map(x=>e('option',{value:x},C.statuses[x])));
      const reason=e('input',{placeholder:'Reason (required for Blocked)',maxlength:800,'aria-label':'Transition reason'});
      const evidence=e('textarea',{placeholder:'What finished? Add observed evidence or a manual receipt.',maxlength:1800,'aria-label':'Completion evidence'});
      const confirm=e('input',{type:'checkbox'});
      p.append(e('div',{class:'ahqo-row'},this.button('Edit card',()=>this.edit(c)),move,reason,this.button('Move card',()=>this.run({type:'move',id,rev:c.rev,to:move.value,reason:reason.value}))),
        e('div',{class:'ahqo-box'},e('strong',{},'Close as Done'), evidence,e('label',{},confirm,' I confirm this task is complete.'),
        this.button('Close card as Done',()=>this.run({type:'close',id,rev:c.rev,evidence:evidence.value,confirm:confirm.checked}))));
    }else{
      p.append(this.button('Reopen card',()=>this.run({type:'reopen',id,rev:c.rev})));
      if(c.status==='done')p.append(this.button('Archive card',()=>this.run({type:'archive',id,rev:c.rev})));
    }
    const comment=e('input',{placeholder:'Add note to history',maxlength:1200,'aria-label':'Card comment'});
    p.append(e('div',{class:'ahqo-row'},comment,this.button('Add comment',()=>this.run({type:'comment',id,rev:c.rev,text:comment.value}))),
      e('details',{open:true},e('summary',{},'History and evidence'),e('ol',{},
        C.historical(s,id).slice().reverse().map(x=>e('li',{},x.time+' · '+x.event+' · owner'+(x.from?' · '+x.from+' → '+x.to:''),
          x.reason?e('p',{},x.reason):null,x.evidence?e('p',{},x.evidence):null)))));
    p.querySelector('button')?.focus();
  }
  edit(c){
    const e=this.el.bind(this), s=this.state, title=e('input',{value:c?.title||'',maxlength:140,required:true}),
      body=e('textarea',{maxlength:4000},c?.body||''),project=e('input',{value:c?.project||'',maxlength:80}),
      assignee=e('select',{},e('option',{value:''},'Unassigned'),s.people.map(p=>e('option',{value:p.id,selected:p.id===c?.assignee},p.name))),
      priority=e('input',{type:'number',min:0,max:5,value:c?.priority||0}),depends=e('input',{placeholder:'Comma-separated card IDs',value:c?.depends.join(', ')||''});
    const label=(name,control)=>e('label',{},name,control);
    const form=e('form',{class:'ahqo-edit','aria-label':c?'Edit card':'New Kanban card',onsubmit:event=>{
      event.preventDefault();void this.run({type:c?'edit':'new',id:c?.id,rev:c?.rev,title:title.value,body:body.value,
        project:project.value,assignee:assignee.value,priority:Number(priority.value),depends:depends.value.split(',').map(x=>x.trim()).filter(Boolean)});
    }},e('h3',{},c?'Edit card':'New card in Triage'),label('Title',title),label('Description',body),label('Project',project),
    label('Assignee',assignee),label('Priority',priority),label('Prerequisite IDs',depends),e('button',{type:'submit'},c?'Save card':'Create card'),
    this.button('Cancel',()=>this.render()));
    const old=this.body.querySelector('.ahqo-card-panel, .ahqo-edit');if(old)old.replaceWith(form);else this.body.prepend(form);
    title.focus();
  }
  renderInsights(){
    const e=this.el.bind(this),s=this.state, live=s.cards.filter(c=>C.active.includes(c.status));
    const needs=live.filter(c=>c.status==='blocked'||C.unresolved(s,c).length),unassigned=live.filter(c=>c.status==='ready'&&!c.assignee);
    const cards=(list)=>list.length?e('ul',{},list.map(c=>e('li',{},this.button(c.title,()=>this.go('board',c.id)),' · '+C.statuses[c.status]))):e('p',{},'None');
    this.body.append(e('h2',{},'Workflow insights'),e('p',{},'Facts from this local board only. No worker-eligibility, token, or release claims.'),
      e('h3',{},'Status breakdown'),e('ul',{},Object.entries(C.statuses).map(([k,v])=>e('li',{},v+': '+s.cards.filter(x=>x.status===k).length))),
      e('h3',{},'Blocked or waiting on prerequisites'),cards(needs),
      e('h3',{},'Ready and unassigned'),cards(unassigned),e('h3',{},'In review'),cards(live.filter(c=>c.status==='review')));
  }
  async selectScope(root,rev){
    const epoch=this.epoch;
    try{const permitted=await V.chooseReadScope(this.p.app.vault,root);
      if(this.epoch===epoch&&!this.private)await this.run({type:'readScope',root:permitted,expected:rev});
    }catch(e){if(this.epoch===epoch)this.say(e.message);}
  }
  async enableExport(rev){
    const epoch=this.epoch;
    try{await V.enableOutput(this.p.app.vault);if(this.epoch===epoch&&!this.private)await this.run({type:'exportScope',enabled:true,expected:rev});}
    catch(e){if(this.epoch===epoch)this.say(e.message);}
  }
  async previewNote(relative, panel){
    const s=this.state,epoch=this.epoch;
    const valid=()=>this.isOpen&&!this.private&&this.tab==='brain'&&epoch===this.epoch&&this.state.rev===s.rev;
    this.preview=null;panel.replaceChildren();
    if(!s.settings.record||!s.settings.importRoot)return this.say('Enable recording and confirm a read folder first.');
    try{
      const picked=await V.readSelected(this.p.app.vault,s.settings.importRoot,relative,valid);
      if(!valid())return;
      const e=this.el.bind(this),copy={title:C.mask(picked.title),...C.prepareNote(picked.text)};
      this.preview=copy;
      const check=e('input',{type:'checkbox'}), target=e('select',{'aria-label':'Optional related card'},e('option',{value:''},'No card link'),
        s.cards.slice(-100).map(c=>e('option',{value:c.id},c.title)));
      panel.append(e('p',{},(copy.truncated?'Partial copy: '+copy.text.length+' of '+copy.maskedLength+' masked characters will be saved. ':'')+'Masked local copy preview. No original changes. Review for secrets before saving.'),e('pre',{},copy.text),
        target,e('label',{},check,' Save only this masked copy.'),
        this.button('Import selected copy',()=>{if(valid()&&this.preview===copy)void this.run({type:'importCopy',expected:s.rev,confirm:check.checked,title:copy.title,text:picked.text,related:target.value});else this.say('Review the note again under current permissions.');}),
        this.button('Discard preview',()=>{this.preview=null;panel.replaceChildren();}));
    }catch(e){if(this.epoch===epoch)this.say(e.message);}
  }
  async exportNotes(){
    if(this.private||this.p.exportBusy)return;
    const epoch=this.epoch;
    const allowed=()=>this.isOpen&&!this.p.closed&&!this.private&&this.tab==='brain'&&epoch===this.epoch&&this.state.settings.record&&this.state.settings.export;
    if(!allowed())return;
    this.p.exportBusy=true;
    let written=0, conflict=0;
    try{
      const anchor=this.exportCursor||'';
      for(const f of C.exportsFor(this.state,anchor)){
        const match=()=>allowed()&&C.exportsFor(this.state,anchor).some(x=>x.name===f.name&&x.text===f.text);
        if(!match())break;
        const result=await V.writeExclusive(this.p.app.vault,f,match);
        this.exportCursor=f.name;
        if(result.conflict){conflict++;continue;}
        written++;if(!this.p.closed)await this.p.store.apply({type:'receipt',name:f.name});
      }
      if(allowed())this.say('Exported '+written+' new files; '+conflict+' existing files retained unchanged.'+(conflict?' Use Export pending notes again to continue past conflicts.':''));
    }catch(e){if(epoch===this.epoch)this.say('Export stopped after '+written+' files. '+e.message);}
    finally{this.p.exportBusy=false;}
  }
  renderBrain(){
    const e=this.el.bind(this),s=this.state,a=s.settings;
    this.body.append(e('h2',{},'Agentic Brain'),e('p',{},'Owner-confirmed card completions become linked Markdown in the plugin store. No prior history is imported; no note or chat is scanned; no AI endpoint is exposed.'));
    const titles=e('input',{type:'checkbox',checked:a.titles}),summaries=e('input',{type:'checkbox',checked:a.summaries});
    this.body.append(e('section',{class:'ahqo-box'},
      e('label',{},titles,' Include masked card titles in new records'),e('label',{},summaries,' Include masked completion evidence in new records'),
      this.button(a.record?'Save recording options':'Enable Brain recording',()=>this.run({type:'recording',expected:s.rev,record:true,titles:titles.checked,summaries:summaries.checked})),
      a.record?this.button('Stop recording and hide local records',()=>this.run({type:'recording',expected:s.rev,record:false})):null,
      e('p',{},a.record?'Recording on. This view can contain private data.':'Recording off. Existing local and exported copies are retained; no new records are generated.')));
    if(!a.record)return;
    const folder=e('input',{value:a.importRoot,placeholder:'Exact visible folder path','aria-label':'Selected note read folder'});
    const filename=e('input',{placeholder:'Exact filename inside that folder.md','aria-label':'Selected note filename'}), panel=e('div',{class:'ahqo-preview'});
    this.body.append(e('section',{class:'ahqo-box'},e('h3',{},'Read one selected note'),e('p',{},'Folder scope only allows an exact owner-selected filename. Linked paths and generated Agentic Brain folders are rejected.'),
      folder,this.button('Confirm read folder',()=>this.selectScope(folder.value,s.rev)),
      a.importRoot?this.button('Revoke note folder',()=>this.run({type:'readScope',root:'',expected:s.rev})):null,
      a.importRoot?e('div',{class:'ahqo-row'},filename,this.button('Read this note',()=>this.previewNote(filename.value,panel))):null,panel),
      e('section',{class:'ahqo-box'},e('h3',{},'Export new Markdown'),e('p',{},'Opt in to the existing top-level Agentic Brain folder. Export is manual and never overwrites an existing file. Exported copies remain after permission is removed.'),
      a.export?this.button('Revoke export',()=>this.run({type:'exportScope',enabled:false,expected:s.rev})):
        this.button('Allow export to Agentic Brain',()=>this.enableExport(s.rev)),
      a.export?this.button('Export pending notes',()=>this.exportNotes()):null));
    this.drawBrain(C.brainSnapshot(s));
  }
  drawBrain(data){
    const e=this.el.bind(this), runtime=officeRuntime(this.doc,this.win,{}),graph=runtime.brainGraph(data);
    const query=e('input',{type:'search',placeholder:'Search records by card ID, project or content','aria-label':'Brain search'});
    const area=e('div',{class:'ahqo-brain-results'}),details=e('div',{class:'ahqo-brain-detail','aria-live':'polite'});
    this.body.append(e('section',{class:'ahqo-box'},e('h3',{},'Knowledge map and records'),query,area,details));
    const make=(tag,attrs={},txt)=>{const n=this.doc.createElementNS('http://www.w3.org/2000/svg',tag);for(const [k,v]of Object.entries(attrs))n.setAttribute(k,v);if(txt)n.textContent=txt;return n;};
    const show=(n)=>{const r=n.record; details.replaceChildren(e('h4',{},n.title||n.label),
      r?.task?this.button('Open card '+r.task,()=>this.go('board',r.task)):null,
      r?.related?this.button('Open related card',()=>this.go('board',r.related)):null,
      e('p',{},n.kind==='agent'?'Owner-assigned label, not a verified agent run.':r?.source||'Local evidence linkage.'),
      r?.markdown?e('pre',{},r.markdown):null);};
    let projectId=null;
    const fill=()=>{
      const q=query.value.trim().toLowerCase();
      const matches=graph.nodes.filter(n=>!q||[n.label,n.title,n.record?.markdown].some(v=>String(v||'').toLowerCase().includes(q)));
      const chosen=new Set(matches.map(n=>n.id));
      const subset={nodes:matches,edges:graph.edges.filter(x=>chosen.has(x.from)&&chosen.has(x.to))};
      const base=runtime.brainLayout(subset), focus=projectId?runtime.brainFocusLayout(subset,base,projectId):null;
      const nodes=focus?.ids.size?focus.positions:base;const by=new Map(nodes.map(n=>[n.id,n]));
      const zoom=this.graphZoom,w=1000/zoom,h=640/zoom;
      const svg=make('svg',{viewBox:[(1000-w)/2,(640-h)/2,w,h].join(' '),class:'ahqo-graph','aria-label':'Linked evidence graph'});
      for(const x of subset.edges){const a=by.get(x.from),b=by.get(x.to);svg.append(make('line',{x1:a.x,y1:a.y,x2:b.x,y2:b.y,stroke:'#657a70',opacity:focus?.ids.size&&!(focus.ids.has(a.id)&&focus.ids.has(b.id))?.23:.75}));}
      for(const n of nodes){
        const g=make('g',{transform:'translate('+n.x+' '+n.y+')',opacity:focus?.ids.size&&!focus.ids.has(n.id)?.32:1});
        const colors={project:'#86a89a',task:'#d1b574',note:'#e2ded1',agent:'#74b9ae',reference:'#bf9bb6'};
        g.append(make('title',{},n.title||n.label),make('circle',{r:n.kind==='project'?23:10,fill:colors[n.kind]||'#8895a2'}));
        if(n.kind==='project'||matches.length<20)g.append(make('text',{y:n.kind==='project'?38:23,'text-anchor':'middle',fill:'#f2eadb','font-size':12},String(n.title||n.label).slice(0,26)));
        g.addEventListener('click',()=>{if(n.kind==='project'){projectId=n.id;fill();}show(n);});svg.append(g);
      }
      area.replaceChildren(e('div',{class:'ahqo-row'},this.button('Zoom in',()=>{this.graphZoom=Math.min(2.5,this.graphZoom+.25);fill()}),
        this.button('Zoom out',()=>{this.graphZoom=Math.max(1,this.graphZoom-.25);fill()}),this.button('Reset map',()=>{projectId=null;this.graphZoom=1;fill()})),
        matches.length?svg:e('p',{},'No matching records. Close a real local card with recording on, or import one selected note.'),
        e('ul',{class:'ahqo-record-list','aria-label':'Evidence and graph nodes'},matches.filter(n=>n.kind==='project'||n.kind==='note'||n.kind==='reference').map(n=>
          e('li',{},this.button(n.title||n.label,()=>{if(n.kind==='project'){projectId=n.id;fill();}show(n);})))));
    };
    query.addEventListener('input',()=>{projectId=null;fill();});fill();
  }
}
module.exports=Headquarters;
module.exports.HQView=HQView;
module.exports.Store=Store;
