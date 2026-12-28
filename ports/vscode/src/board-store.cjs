'use strict';
const fs=require('node:fs/promises');
const path=require('node:path');
const {randomUUID}=require('node:crypto');
const {setTimeout:sleep}=require('node:timers/promises');
const columns=Object.freeze({todo:'Todo',ready:'Ready',running:'Running',blocked:'Blocked',review:'Review',done:'Done',archived:'Archived'});
const open=['todo','ready','running','blocked','review'];
const recordsLimit=400, importsLimit=40, eventsLimit=5000, cardsLimit=300;
const idPattern=/^(?:card|rec|ref)-[a-f0-9-]{36}$/;
const id=(kind)=>kind+'-'+randomUUID();
const clean=(s,n=120,multi=false)=>{
  if(typeof s!=='string')throw Error('Invalid text');
  if(s.length>n*3)throw Error('Text exceeds the size limit');
  let v=s.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g,'');
  if(!multi)v=v.replace(/\s+/g,' ');
  return v.trim().slice(0,n);
};
// These masks are a safety net, not DLP. Never paste credentials in a note or card.
const mask=s=>s
  .replace(/-----BEGIN ([A-Z ]*PRIVATE KEY)-----[\s\S]*?(?:-----END \1-----|$)/g,'[REDACTED KEY]')
  .replace(/\b(?:sk-(?:proj-)?[A-Za-z0-9_-]{16,}|gh[pousr]_[A-Za-z0-9]{18,}|github_pat_[A-Za-z0-9_]{20,}|xox[baprs]-[A-Za-z0-9-]{10,}|AKIA[A-Z0-9]{16})\b/g,'[REDACTED TOKEN]')
  .replace(/\b(Bearer)\s+[A-Za-z0-9._~+/-]{12,}={0,2}/gi,'$1 [REDACTED]')
  .replace(/"(password|passwd|client_secret|api[_ -]?key|access[_ -]?token)"(\s*:\s*)"(?:\\[^\r\n]|[^"\\\r\n])*(?:"|\\?$)/gi,'"$1"$2"[REDACTED]"')
  .replace(/\b(password|passwd|client_secret|api[_ -]?key|access[_ -]?token)\s*[:=]\s*(?:"[^"\r\n]*"|'[^'\r\n]*'|[^\s,;]+)/gi,'$1=[REDACTED]')
  .replace(/(https?:\/\/)[^/\s:@]+:[^@/\s]+@/gi,'$1[REDACTED]@');
const text=(s,n,m=false)=>mask(clean(s??'',n,m));
const initial=()=>({v:1,seq:0,cards:[],records:[],imports:[],brain:{enabled:false,readers:false,titles:false,summary:false,epoch:0}});
const exists=e=>e?.code==='ENOENT';
const busy='Local HQ storage is busy. Retry after the other window finishes. After a crash, see Offline lock recovery in the extension README.';
const validateState=s=>{
  if(!s||s.v!==1||!Number.isSafeInteger(s.seq)||s.seq<0||!Array.isArray(s.cards)||!Array.isArray(s.records)||!Array.isArray(s.imports)||!s.brain||typeof s.brain.enabled!=='boolean'||typeof s.brain.readers!=='boolean'||typeof s.brain.titles!=='boolean'||typeof s.brain.summary!=='boolean')throw Error('Unsupported or damaged HQ data; no changes made.');
  if(s.cards.length>cardsLimit||s.records.length>recordsLimit||s.imports.length>importsLimit||s.cards.some(c=>!idPattern.test(c.id)||!Object.hasOwn(columns,c.status)||!Number.isSafeInteger(c.rev)||!Array.isArray(c.history)||!Array.isArray(c.links)))throw Error('Unsupported or damaged HQ data; no changes made.');
  return s;
};
class BoardStore {
  constructor(folder){this.folder=folder;this.file=path.join(folder,'board.json');this.lock=path.join(folder,'board.lock');this.notes=path.join(folder,'brain');}
  async read(){
    try{
      const handle=await fs.open(this.file,'r');
      try{
        if((await handle.stat()).size>16*1024*1024)throw Error('HQ storage limit exceeded; no changes made.');
        return validateState(JSON.parse(await handle.readFile('utf8')));
      }finally{await handle.close();}
    }catch(e){if(exists(e))return initial();throw e;}
  }
  async locked(fn){
    await fs.mkdir(this.folder,{recursive:true});
    let f;
    for(let i=0;i<20&&!f;i++){
      try{f=await fs.open(this.lock,'wx',0o600);}
      catch(e){if(e.code!=='EEXIST')throw e;await sleep(35);}
    }
    if(!f)throw Error(busy);
    try{return await fn();}finally{await f.close();await fs.unlink(this.lock);}
  }
  async mutate(fn){return this.locked(async()=>{
    const tmp=path.join(this.folder,'board-'+randomUUID()+'.tmp');
    try{
      const state=await this.read(),result=fn(state);
      const serialized=JSON.stringify(state);
      if(Buffer.byteLength(serialized)>16*1024*1024)throw Error('HQ storage limit exceeded; no changes made.');
      const out=await fs.open(tmp,'wx',0o600);
      try{await out.writeFile(serialized,'utf8');await out.sync();}finally{await out.close();}
      await fs.rename(tmp,this.file);
      return result;
    }finally{
      await fs.unlink(tmp).catch(()=>{});
    }
  });}
  event(s,c,kind,data,time){
    if(s.seq>=eventsLimit)throw Error('HQ audit capacity reached. Back up the board before any maintenance; no event was added.');
    c.history.push({seq:++s.seq,kind,time,...data});
    c.rev++;
    c.updated=time;
  }
  async create(value){
    return this.mutate(s=>{
      if(s.cards.length>=cardsLimit)throw Error('HQ board capacity reached; no task was added.');
      const now=Date.now(), c={id:id('card'),title:'',description:'',project:'',assignee:'',links:[],shared:false,status:'todo',rev:0,created:now,updated:now,history:[]};
      this.fields(s,c,value);
      this.event(s,c,'created',{to:'todo'},now);
      s.cards.push(c);
      return c;
    });
  }
  fields(s,c,value){
    const title=text(value?.title,120);
    if(!title)throw Error('A task title is required.');
    const a=Array.isArray(value.links)?value.links:[];
    if(a.length>12||a.some(x=>typeof x!=='string'||x===c.id||!s.cards.some(t=>t.id===x)))throw Error('Invalid linked card.');
    c.title=title;c.description=text(value.description,3000,true);c.project=text(value.project,80);c.assignee=text(value.assignee,80);
    c.links=[...new Set(a)];c.shared=value.shared===true;
  }
  card(s,key,rev){
    const c=typeof key==='string'&&idPattern.test(key)&&s.cards.find(c=>c.id===key);
    if(!c||c.rev!==rev)throw Error('This card changed in another view. Refresh and retry.');
    return c;
  }
  async edit(key,rev,value){
    return this.mutate(s=>{
      const c=this.card(s,key,rev),before={title:c.title,description:c.description,assignee:c.assignee,project:c.project,shared:c.shared,links:c.links};
      this.fields(s,c,value);
      const changed=['title','description','assignee','project','shared','links'].filter(k=>JSON.stringify(before[k])!==JSON.stringify(c[k]));
      this.event(s,c,'edited',{fields:changed},Date.now());return c;
    });
  }
  async move(key,rev,to,confirmed=false){
    const result=await this.mutate(s=>{
      const c=this.card(s,key,rev),from=c.status;
      if(!Object.hasOwn(columns,to)||from===to)throw Error('Invalid board move.');
      if((to==='done'&&(!confirmed||!open.includes(from)))||(to==='archived'&&from!=='done')||(!open.includes(from)&&from!=='done'&&from!=='archived')||(['done','archived'].includes(from)&&to!=='ready'&&to!=='archived'))throw Error('Use the explicit Done, Archive, or Reopen action.');
      const capture=to==='done'&&s.brain.enabled;
      if(capture&&s.records.length>=recordsLimit)throw Error('Brain storage limit reached; stop recording or back up before closing more cards.');
      const now=Date.now();
      this.event(s,c,to==='done'?'owner-confirmed done':to==='archived'?'archived':!open.includes(from)?'reopened':'moved',{from,to},now);
      c.status=to;
      let record;
      if(capture){
        record={id:id('rec'),task:c.id,agent:c.assignee||'Unassigned',project:c.project,status:'done',title:s.brain.titles?c.title:'',summary:s.brain.summary?c.description:'',provenance:'owner-confirmed local HQ Kanban completion',event:s.seq,time:Math.floor(now/1000),shared:c.shared};
        record.markdown=markdown(record);
        s.records.push(record);
      }
      return {card:c,record};
    });
    if(result.record)try{await this.materialize([result.record]);}catch{result.notePending=true;}
    return result;
  }
  async configure(body){
    if(typeof body?.enabled!=='boolean')throw Error('Invalid recording choice.');
    if(body.backfill===true||body.workspace===true)throw Error('History scanning and workspace telemetry are unavailable.');
    for(const k of ['agents','readers'])if(!Array.isArray(body[k])||body[k].some(x=>x!=='default'))throw Error('Only this workspace is supported.');
    if(body.enabled&&!body.agents.includes('default'))throw Error('Select this workspace to record new completions.');
    return this.mutate(s=>{
      s.brain={enabled:body.enabled,readers:body.enabled&&body.readers.includes('default'),titles:body.titles===true,summary:body.summary===true,epoch:(Number.isSafeInteger(s.brain.epoch)?s.brain.epoch:0)+1};
      return brainData(s);
    });
  }
  async importNote(proof,body){
    if(!proof||body?.confirmed!==true||body.title!==proof.title||body.text!==proof.text||!Array.isArray(body.readers)||body.readers.some(x=>x!=='default'))throw Error('Select, review, and confirm one note first.');
    const result=await this.mutate(s=>{
      if(!s.brain.enabled||(proof.epoch!==undefined&&s.brain.epoch!==proof.epoch))throw Error('Recording permission changed; review the note again.');
      if(s.imports.length>=importsLimit)throw Error('Selected-note limit reached.');
      if(body.related!=null&&!s.records.some(r=>r.task===body.related))throw Error('Selected related task is unavailable.');
      const r={id:id('ref'),title:text(proof.title,120),text:text(proof.text,16000,true),related:body.related||null,shared:s.brain.readers&&body.readers.includes('default'),time:Math.floor(Date.now()/1000)};
      if(!r.title||!r.text)throw Error('The selected note is empty.');
      r.markdown=markdown(r);s.imports.push(r);return {r,data:brainData(s)};
    });
    try{await this.materialize([result.r]);}catch{result.data.warning='The selected copy was saved; private Markdown materialization will retry on Sync.';}
    return result.data;
  }
  async materialize(list){
    if(!list.length)return;
    await fs.mkdir(this.notes,{recursive:true});
    for(const r of list){
      if(!idPattern.test(r.id)||typeof r.markdown!=='string')throw Error('Invalid local note.');
      const target=path.join(this.notes,r.id+'.md');
      try{await fs.writeFile(target,r.markdown,{flag:'wx',mode:0o600});}
      catch(e){if(e.code!=='EEXIST')throw e;if(await fs.readFile(target,'utf8')!==r.markdown)throw Error('A different private Markdown file already exists.');}
    }
  }
  async sync(){
    const s=await this.read(),data=brainData(s);
    if(s.brain.enabled)try{await this.materialize([...s.records,...s.imports]);}catch{data.warning='Private Markdown materialization unavailable; no existing file was changed.';}
    return data;
  }
}
const literal=s=>String(s??'').split(/\r\n|[\n\r\v\f\x1c-\x1e\x85\u2028\u2029]/).map(l=>'    '+l).join('\n');
function markdown(r){
  const title=r.title||r.task||'Local note';
  const facts=r.task?['Type: owner-confirmed completion','Task: '+r.task,'Evidence: local board event #'+r.event,'Completed: '+new Date(r.time*1000).toISOString(),'Declared assignee: '+r.agent,'Project: '+(r.project||'unassigned')]:['Type: owner-selected note copy',...(r.related?['Related task: '+r.related]:[])];
  return '# Agentic Brain note\n\n'+facts.map(l=>literal(l)).join('\n')+'\n\n'+literal(title)+'\n\n'+literal(r.summary||r.text||'')+'\n';
}
function brainData(s){
  const cfg=s.brain;
  const visible=(r)=>{const {markdown,shared,...rest}=r;return rest;};
  const records=cfg.enabled?s.records.slice(-100).reverse().map(r=>({...visible(r),status:s.cards.find(c=>c.id===r.task)?.status||'unknown'})):[];
  const known=new Set(records.map(r=>r.task));
  const links=cfg.enabled?s.cards.filter(c=>known.has(c.id)).flatMap(c=>c.links.filter(t=>known.has(t)).map(t=>[c.id,t])):[];
  return {available:true,enabled:cfg.enabled,agents:['default'],settings:{agents:cfg.enabled?['default']:[],readers:cfg.readers?['default']:[],titles:cfg.titles,summary:cfg.summary,workspace:false},records,imports:cfg.enabled?s.imports.map(visible):[],links,more:false};
}
function queryShared(s,mode,input){
  if(!s.brain.enabled||!s.brain.readers)throw Error('Agentic Brain model tools are not enabled for this workspace.');
  const open=s.records.filter(r=>r.shared&&s.cards.some(c=>c.id===r.task&&c.shared)).concat(s.imports.filter(i=>i.shared));
  if(mode==='read'){
    const key=clean(input?.id,80);
    const exact=open.find(r=>r.id===key);
    return exact?{id:exact.id,title:exact.title||exact.task,text:(exact.summary||exact.text||'').slice(0,1600),source:exact.provenance||'owner-selected reference'}:null;
  }
  const q=clean(input?.query,120).toLowerCase();
  if(!q)throw Error('Enter a search term.');
  return open.filter(r=>[r.title,r.task,r.project,r.summary,r.text].some(x=>String(x||'').toLowerCase().includes(q))).slice(-10).reverse().map(r=>({id:r.id,title:r.title||r.task,source:r.provenance||'owner-selected reference'}));
}
module.exports={BoardStore,columns,brainData,clean,text,mask,queryShared,idPattern};
