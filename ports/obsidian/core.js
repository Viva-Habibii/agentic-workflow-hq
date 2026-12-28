'use strict';
const { randomUUID } = require('node:crypto');
const statuses = Object.freeze({triage:'Triage',todo:'Todo',ready:'Ready',running:'Running',review:'Review',blocked:'Blocked',done:'Done',archived:'Archived'});
const active = ['triage','todo','ready','running','review','blocked'];
const cardsMax = 500, historyMax = 3000, recordMax = 500, importMax = 100;
function err(s) { throw new Error(s); }
function plain(s, max, label, required=false) {
  if (typeof s !== 'string') err(label+' must be text.');
  const v=s.replace(/\r\n?/g,'\n').replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g,'').trim();
  if ((required&&!v)||v.length>max) err(label+' must '+(required?'have 1–':'have no more than ')+max+' characters.');
  return v;
}
function mask(s) {
  return s.replace(/-----BEGIN ((?:[A-Z0-9]+ )*PRIVATE KEY)-----[\s\S]*?(?:-----END \1-----|$)/gi,'[masked]')
    .replace(/("(?:api[-_ ]?key|password|secret|authorization|token)"\s*:\s*)"(?:\\[\s\S]|[^"\\])*"/gi,'$1"[masked]"')
    .replace(/(\bBearer[ \t]+)[A-Za-z0-9._~+\/-]+=*/gi,'$1[masked]')
    .replace(/(?:(?:sk-(?:proj-)?|ghp_|github_pat_|xox[baprs]-)[a-z0-9_-]{12,}|(?:AKIA|ASIA)[A-Z0-9]{16}|[\w.+-]+@[\w.-]+\.[a-z]{2,})/gi,'[masked]')
    .replace(/((?:api[-_ ]?key|password|secret|authorization|token)\s*[:=]\s*)(?:Bearer\s+)?[^\s,;]+/gi,'$1[masked]');
}
function prepareNote(text) {
  if(typeof text!=='string'||!text.trim()||text.length>16000)err('The selected note is empty or exceeds 16,000 characters.');
  const cleaned=mask(text.replace(/\r\n?/g,'\n').replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g,''));
  if(!cleaned.trim())err('The selected note has no visible text.');
  let visible=cleaned.slice(0,8000);
  // Avoid storing half of a character when the copy boundary splits a surrogate pair.
  if(visible.length<cleaned.length&&/[\uD800-\uDBFF]$/.test(visible))visible=visible.slice(0,-1);
  return {text:visible,maskedLength:cleaned.length,truncated:visible.length<cleaned.length};
}
function notePath(s, file=false) {
  const p=plain(s,300,file?'Note path':'Folder path',true);
  const parts=p.split('/');
  if (parts.some(x=>!x||/^[.\s]|[.\s]$|[\\:<>|?*"~]/.test(x))||parts.some(x=>/^(?:CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9])(?:\.|$)/i.test(x))) err('Use a visible exact vault-relative path with forward slashes.');
  if(file&&!/\.md$/i.test(p)) err('Select one Markdown file, not a folder.');
  return p;
}
function fresh(){return {format:1,rev:0,cards:[],history:[],people:[],records:[],imports:[],settings:{record:false, titles:false, summaries:false, importRoot:'', export:false, prefs:{}},receipts:[]};}
function openState(raw){
  if(raw===null||raw===undefined)return fresh();
  if(raw.format!==1||!Number.isSafeInteger(raw.rev)||!raw.settings||typeof raw.settings!=='object'
    ||['cards','history','people','records','imports','receipts'].some(k=>!Array.isArray(raw[k])))err('Agentic HQ data format unreadable; not overwriting it.');
  return raw;
}
function card(state,id){const c=state.cards.find(x=>x.id===id);if(!c)err('Card not found.');return c;}
function revision(c, rev){if(c.rev!==rev)err('This card changed. Reopen it before saving.');}
function unresolved(state,c){return c.depends.filter(id=>card(state,id).status!=='done'&&!card(state,id).completedAt);}
function historical(state,c){return state.history.filter(e=>e.card===c);}
function transact(state, action, idgen=randomUUID, now=()=>new Date().toISOString()){
  const d=structuredClone(state), t=now();
  const record=(c,event,detail={})=>{
    if(d.history.length>=historyMax)err('Board history limit reached; no change saved.');
    d.history.push({id:idgen(),card:c.id,revision:c.rev,event,time:t,source:'owner',...detail});
  };
  const change=(c,event,detail)=>{c.rev++;c.updated=t;record(c,event,detail)};
  function assign(v){if(!v)return null;if(!d.people.some(p=>p.id===v))err('Unknown assignee.');return v;}
  function deps(v, self){
    if(!Array.isArray(v)||v.length>20||new Set(v).size!==v.length)err('Use up to 20 distinct card IDs.');
    const pending=v.slice(),seen=new Set();
    while(pending.length){const id=pending.pop();if(id===self)err('Dependencies would form a cycle.');if(seen.has(id))continue;seen.add(id);pending.push(...card(d,id).depends);}
    return v.slice();
  }
  function fields(a,self){
    return {title:plain(a.title,140,'Title',true), body:plain(a.body??'',4000,'Description'),
      project:plain(a.project??'',80,'Project'),assignee:assign(a.assignee),depends:deps(a.depends??[],self),
      priority:Number.isInteger(a.priority)&&a.priority>=0&&a.priority<=5?a.priority:0};
  }
  switch(action.type){
    case 'person': {
      const name=plain(action.name,42,'Team label',true);
      if(d.people.length>=16)err('The office supports up to 16 manually declared team labels.');
      if(d.people.some(x=>x.name.toLowerCase()===name.toLowerCase()))err('That team label already exists.');
      d.people.push({id:idgen(),name,source:'owner-declared label'});break;
    }
    case 'break': {
      const person=d.people.find(x=>x.id===action.id);if(!person)err('Unknown team label.');
      person.break=!person.break;break;
    }
    case 'new': {
      if(d.cards.length>=cardsMax)err('Card limit reached. No new card saved.');
      const c={id:'hq-'+idgen(),rev:1,status:'triage',...fields(action,null),created:t,updated:t,closed:0};
      d.cards.push(c);record(c,'created',{to:c.status,assignee:c.assignee});break;
    }
    case 'edit':{
      const c=card(d,action.id);revision(c,action.rev);
      if(!active.includes(c.status))err('Reopen a closed card to edit it.');
      const f=fields(action,c.id),from=c.status,oldAssignee=c.assignee;
      Object.assign(c,f);
      if(['running','review'].includes(c.status)&&unresolved(d,c).length)err('This active card cannot acquire unresolved dependencies. Move it to Todo first.');
      if(c.status==='ready'&&unresolved(d,c).length)c.status='todo';
      if(c.status==='running'&&!c.assignee)err('Running cards need an assignee.');
      change(c,'edited',{via:'owner form',from,to:c.status,oldAssignee,assignee:c.assignee});
      break;
    }
    case 'move': {
      const c=card(d,action.id);revision(c,action.rev);
      const to=action.to, from=c.status;
      if(!active.includes(from)||!active.includes(to)||from===to)err('Use Close, Reopen, or Archive for terminal statuses.');
      if(['ready','running','review'].includes(to)&&unresolved(d,c).length)err('Complete prerequisite cards first.');
      if(to==='running'&&!c.assignee)err('Assign the card before marking it Running.');
      const reason=plain(action.reason??'',800,'Transition reason',to==='blocked');
      c.status=to;change(c,'moved',{from,to,reason});break;
    }
    case 'close': {
      const c=card(d,action.id);revision(c,action.rev);
      if(action.confirm!==true||!active.includes(c.status))err('Confirm completion of an active card.');
      if(unresolved(d,c).length)err('Complete prerequisite cards first.');
      const evidence=plain(action.evidence,1800,'Owner-confirmed completion evidence',true);
      const from=c.status;c.status='done';c.closed++;c.completedAt=t;
      change(c,'closed',{from,to:'done',assignee:c.assignee,evidence,closure:c.closed});
      if(d.settings.record){
        if(d.records.length>=recordMax)err('Brain record limit reached; no card or note changed. Turn recording off to close without a note.');
        const r={id:c.id+'-'+c.closed,task:c.id,closure:c.closed,time:t, project:mask(c.project),
          agent:c.assignee?mask(d.people.find(x=>x.id===c.assignee)?.name??'Unassigned'):'Unassigned',
          title:d.settings.titles?mask(c.title):'', summary:d.settings.summaries?mask(evidence):'',
          depends:c.depends.slice(), noteLinks:c.depends.map(id=>d.records.findLast(r=>r.task===id)?.id).filter(Boolean),source:'owner-confirmed Kanban completion; assignee is a label, not observed execution'};
        r.markdown=completionMarkdown(r);d.records.push(r);
      }
      break;
    }
    case 'reopen':{
      const c=card(d,action.id);revision(c,action.rev);
      if(!['done','archived'].includes(c.status))err('Only a closed card can be reopened.');
      const from=c.status;
      if(d.cards.some(x=>x.id!==c.id&&x.depends.includes(c.id)&&['running','review','done','archived'].includes(x.status)))err('An active or closed dependent relies on this completion. Reopen or move that dependent first.');
      c.status='todo';delete c.completedAt;change(c,'reopened',{from,to:'todo'});
      for(const child of d.cards)if(child.status==='ready'&&child.depends.includes(c.id)){
        child.status='todo';change(child,'dependency_wait',{from:'ready',to:'todo',reason:c.id+' reopened'});}
      break;
    }
    case 'archive':{
      const c=card(d,action.id);revision(c,action.rev);
      if(c.status!=='done')err('Only a completed card can be archived.');
      c.status='archived';change(c,'archived',{from:'done',to:'archived'});break;
    }
    case 'comment':{
      const c=card(d,action.id);revision(c,action.rev);
      change(c,'comment',{reason:plain(action.text,1200,'Comment',true)});break;
    }
    case 'recording':
      if(action.expected!==d.rev)err('Settings changed. Open the latest settings before saving.');
      d.settings.record=action.record===true;
      d.settings.titles=d.settings.record&&action.titles===true;
      d.settings.summaries=d.settings.record&&action.summaries===true;
      break;
    case 'readScope':
      if(action.expected!==d.rev)err('Settings changed. Open the latest settings before saving.');
      d.settings.importRoot=action.root?notePath(action.root):'';
      if(d.settings.importRoot.split('/').some(p=>p.toLowerCase()==='agentic brain'))err('Generated Brain folders cannot be selected for import.');
      break;
    case 'exportScope':
      if(action.expected!==d.rev)err('Settings changed. Open the latest settings before saving.');
      d.settings.export=action.enabled===true;break;
    case 'importCopy':{
      if(action.expected!==d.rev||!d.settings.record||!d.settings.importRoot||action.confirm!==true)err('Review the selected note again under the current permissions.');
      if(d.imports.length>=importMax)err('Selected note storage limit reached.');
      if(action.related)card(d,action.related);
      const r={id:idgen(),title:mask(plain(action.title,140,'Note title',true)),
        ...prepareNote(action.text),time:t,related:action.related||null};
      const known=r.related&&d.records.findLast(x=>x.task===r.related)?.id;
      r.markdown='# Selected reference\n\n'+literal(r.title)+'\n\n'+(r.truncated?'Partial copy: '+r.text.length+' of '+r.maskedLength+' masked characters retained.\n\n':'')+(r.related?'Related card: '+r.related+'\n\n':'')+(known?wiki(known)+'\n\n':'')+literal(r.text)+'\n';
      d.imports.push(r);break;
    }
    case 'receipt':{
      if(!/^(?:hq-[a-z0-9-]+-[0-9]+|ref-[a-z0-9-]+)\.md$/i.test(action.name))err('Invalid generated filename.');
      if(!d.receipts.includes(action.name))d.receipts.push(action.name);break;
    }
    case 'pref':
      if(!['office-tour-v1','office-camera-yaw-v1','office-visual-quality-v1','office-master-sound-v1','office-sound','share-private','arcade-sound','ping-pong-tips'].includes(action.key))err('Unknown display preference.');
      if(!['boolean','number','string'].includes(typeof action.value)||JSON.stringify(action.value).length>40)err('Invalid display preference.');
      d.settings.prefs[action.key]=action.value;break;
    default:err('Unknown action.');
  }
  d.rev++;return d;
}
function literal(s){return String(s).replace(/\r/g,'').split('\n').map(l=>'    '+l).join('\n');}
function wiki(id){return /^hq-[a-z0-9-]+-[0-9]+$/i.test(id)?'[[Agentic Brain/'+id+'|Linked completion]]':'';}
function completionMarkdown(r){
  return '# Agentic Brain completion\n\nCard: '+r.task+'\n\nClosure: '+r.closure+'\n\nRecorded: '+r.time+
  '\n\nSource: '+r.source+'\n\nAssignee:\n\n'+literal(r.agent)+'\n\n'+(r.project?'Project:\n\n'+literal(r.project)+'\n\n':'')+
  (r.title?'Masked title:\n\n'+literal(r.title)+'\n\n':'')+(r.summary?'Masked evidence:\n\n'+literal(r.summary)+'\n\n':'')+
  (r.depends.length?'Prerequisites: '+r.depends.join(', ')+'\n\n':'')+
  ((r.noteLinks||[]).length?r.noteLinks.map(wiki).join('\n\n')+'\n\n':'');
}
function brainSnapshot(d){
  if(!d.settings.record)return {records:[],imports:[],links:[]};
  const records=d.records.slice(-100).map(({time,...r})=>({...r,time:Date.parse(time)/1000,status:'done',provenance:r.source}));
  return {records,imports:d.imports.slice(-40),links:records.flatMap(r=>r.depends.map(x=>[r.task,x]))};
}
function exportsFor(d,after=''){
  if(!d.settings.record||!d.settings.export)return [];
  const all=[...d.records.map(r=>({name:r.id+'.md',text:r.markdown})),...d.imports.map(r=>({name:'ref-'+r.id+'.md',text:r.markdown}))];
  const start=all.findIndex(f=>f.name===after)+1;
  return [...all.slice(start),...all.slice(0,start)].filter(f=>!d.receipts.includes(f.name)).slice(0,80);
}
module.exports={statuses,active,plain,mask,prepareNote,notePath,fresh,openState,transact,literal,completionMarkdown,unresolved,historical,brainSnapshot,exportsFor};
