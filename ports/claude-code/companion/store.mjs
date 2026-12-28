import fs from 'node:fs';
import path from 'node:path';
import {createHash,randomUUID} from 'node:crypto';
import {lockWriter} from './writer-lock.mjs';

const validId = s => typeof s === 'string' && /^[a-zA-Z0-9_-]{1,128}$/.test(s);
const validKey = s => typeof s === 'string' && /^[a-f0-9]{32}$/.test(s);
const hash = s => createHash('sha256').update(s).digest('hex').slice(0,32);
const sensitive = /-----BEGIN ((?:[A-Z0-9]+ )*PRIVATE KEY)-----[\s\S]*?(?:-----END \1-----|$)|\b(?:sk-[A-Za-z0-9_-]{12,}|gh[pousr]_[A-Za-z0-9_]{12,}|github_pat_[A-Za-z0-9_]{12,}|AKIA[A-Z0-9]{16}|eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}|Bearer\s+[A-Za-z0-9._~+/=-]{8,})/gi;
export function redact(text, max=8000){
  return String(text??'').replace(/\r\n?/g,'\n').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g,'')
    .replace(sensitive,'[redacted]').replace(/("(?:api[_-]?key|password|secret|token)"\s*:\s*)"(?:\\[\s\S]|[^"\\])*"/gi,'$1"[redacted]"').replace(/(\b(?:api[_-]?key|password|secret|token)\s*[:=]\s*)[^\r\n]+/gi,'$1[redacted]').slice(0,max);
}
function maskedNoteText(value){
  const masked=redact(value,Infinity);
  if(masked.length>8000)throw Error('Masked note exceeds 8,000 characters; shorten it before recording. Nothing was imported or recorded.');
  return masked;
}
const oneLine=(value,max=120)=>redact(value,max).replace(/\s+/g,' ').trim();
const markdown=value=>oneLine(value,240).replace(/[\\[\]()<>*_#!|]/g,'\\$&');
const literal=value=>redact(value).split(/\r\n|[\n\r\v\f\x1c-\x1e\x85\u2028\u2029]/).map(line=>'    '+line).join('\n');
const maxEntries=1500, maxNotes=300;
const now=()=>Date.now();
export const idleAfter=10*60*1000;
export const sampleEvents= new Set(['SessionStart','SessionEnd','SubagentStart','SubagentStop','Stop','StopFailure','Interrupt','TaskCompleted','PostToolUse']);
export function canonicalProject(p){
  if(typeof p!=='string'||!path.isAbsolute(p))throw Error('Project must be an absolute path');
  const real=fs.realpathSync.native(p);
  if(!fs.statSync(real).isDirectory())throw Error('Project must be a directory');
  return real;
}
function inside(root,p){
  const rel=path.relative(root,p);
  return rel===''||(!(rel==='..'||rel.startsWith('..'+path.sep))&&!path.isAbsolute(rel));
}
function safeDirectory(p){
  fs.mkdirSync(p,{recursive:true,mode:0o700});
  const stat=fs.lstatSync(p);
  if(!stat.isDirectory()||stat.isSymbolicLink())throw Error('Unsafe local data directory');
  return p;
}
function getFile(file,max=100000){
  try {
    const st=fs.lstatSync(file);
    if(!st.isFile()||st.isSymbolicLink()||st.size>max)return null;
    return fs.readFileSync(file,'utf8');
  }catch{return null}
}
function json(file){try{return JSON.parse(getFile(file))}catch{return null}}
function atomic(file,text,unique=false){
  if(unique){
    // Publish complete content by hard link without replacing any prior record.
    // Local data must be on a filesystem supporting atomic exclusive links.
    const draft=file+'.new-'+randomUUID();
    try{
      fs.writeFileSync(draft,text,{flag:'wx',mode:0o600});
      fs.linkSync(draft,file);
    }finally{
      try{fs.unlinkSync(draft)}catch{}
    }
    return;
  }
  const draft=file+'.new-'+randomUUID();
  try{
    fs.writeFileSync(draft,text,{flag:'wx',mode:0o600});
    fs.renameSync(draft,file);
  }finally{
    try{fs.unlinkSync(draft)}catch{}
  }
}
const entries=(dir,re)=>fs.readdirSync(dir,{withFileTypes:true}).filter(d=>d.isFile()&&!d.isSymbolicLink()&&re.test(d.name)).map(d=>d.name);
const initial=()=>({observe:false,brain:false,titles:false,epoch:null,brainEpoch:null,boardEpoch:null,revision:0});
// A local receipt must refer to an actual accepted close audit event, not merely the current status.
// Keep compatibility with a pending close from before the receipt list was introduced.
export function localReceipts(card){
  if(!Array.isArray(card?.history))return [];
  const proofs=Array.isArray(card.brainReceipts)?card.brainReceipts:card.brain?[card.brain]:[];
  const closes=new Map(card.history.filter(h=>h?.action==='close').map(h=>[h.seq,h]));
  return proofs.filter(p=>validKey(p?.id)&&validKey(p.epoch)&&closes.has(p.seq)).map(p=>[p,closes.get(p.seq)]);
}
const ticket=(id,label)=>({id,label});
export const dataKey=(project)=>hash('claude-hq-project:'+project);
export class Store {
  constructor(data, project, {initialize=true, fixture=false}={}){
    if(typeof data!=='string'||!path.isAbsolute(data))throw Error('Supply an absolute dedicated HQ data folder');
    this.project=canonicalProject(project);
    this.key=dataKey(this.project);
    this.label='Project '+this.key.slice(0,8);
    this.fixture=fixture;
    this.root=path.join(data,'claude-hq',this.key);
    this.eventDir=path.join(this.root,'observed');
    this.pendingDir=path.join(this.root,'pending');
    this.noteDir=path.join(this.root,'brain');
    if(initialize) {
      safeDirectory(data);
      safeDirectory(path.join(data,'claude-hq'));
      for(const p of [this.root,this.eventDir,this.pendingDir,this.noteDir])safeDirectory(p);
    }else{
      // Hooks must not create anything until an owner opted in via the companion.
      for(const p of [data,path.join(data,'claude-hq'),this.root,this.eventDir,this.pendingDir,this.noteDir]){
        const st=fs.lstatSync(p);
        if(!st.isDirectory()||st.isSymbolicLink())throw Error('Unsafe capture folder');
      }
    }
  }
  consent(){
    const c=json(path.join(this.root,'consent.json'));
    if(!c||typeof c.observe!=='boolean'||typeof c.brain!=='boolean'||typeof c.titles!=='boolean'||
      (c.observe&&!validKey(c.epoch))||(c.brain&&!validKey(c.brainEpoch)))return initial();
    return {revision:Number.isSafeInteger(c.revision)?c.revision:0,observe:c.observe,brain:c.brain,titles:c.titles,epoch:c.observe?c.epoch:null,brainEpoch:c.brain?c.brainEpoch:null,
      boardEpoch:c.brain?(validKey(c.boardEpoch)?c.boardEpoch:c.brainEpoch):null};
  }
  consentAction(fn){
    const lock=path.join(this.root,'consent.lock');
    const release=lockWriter(lock,'Capture or permission');
    try{return fn()}finally{release()}
  }
  configure(input,requireRevision=false){
    for(const k of ['observe','brain','titles'])if(typeof input?.[k]!=='boolean')throw Error('Expected explicit approval switches');
    return this.consentAction(()=>{
    const old=this.consent();
    if(requireRevision&&(!Number.isSafeInteger(input.revision)||input.revision!==old.revision))throw Object.assign(Error('Capture permissions changed. Reopen settings and review the current choices.'),{status:409});
    const next={revision:old.revision+1,observe:input.observe,brain:input.brain,titles:input.brain&&input.titles,
      epoch:input.observe?(old.observe?old.epoch:hash(randomUUID())):null,
      brainEpoch:input.brain?(old.brain&&old.titles===input.titles?old.brainEpoch:hash(randomUUID())):null,
      boardEpoch:input.brain?(old.brain?old.boardEpoch:hash(randomUUID())):null};
    // Native titles/preview grants still rotate. The already-authorized local board receipt
    // is unaffected by title changes, but turning Brain off cancels materialization.
    const cancelled=old.brain&&!next.brain?this.pendingLocalClosures(old):0;
    atomic(path.join(this.root,'consent.json'),JSON.stringify(next));
    if(cancelled===null)return {...next,brainNotice:'Recording disabled. Pending local completion notes, if any, were cancelled; cards and history were kept.'};
    if(cancelled>0)return {...next,brainNotice:cancelled+' pending local completion note'+(cancelled===1?' was':'s were')+' cancelled when recording was turned off. Cards and history were kept.'};
    return next;
    });
  }
  pendingLocalClosures(c){
    try{
      const file=path.join(this.root,'kanban.json');
      try{fs.lstatSync(file)}catch(e){if(e.code==='ENOENT')return 0;throw e}
      const b=JSON.parse(getFile(file,12_000_000));
      if(!Array.isArray(b?.cards))return null;
      const published=new Set(this.notes().map(r=>r.id));
      return new Set(b.cards.flatMap(card=>localReceipts(card)
        .filter(([p])=>p.epoch===c.boardEpoch&&!published.has(p.id)).map(([p])=>p.id))).size;
    }catch{return null} // An unreadable board must not prevent successful revocation.
  }
  accept(event){
    const type=event?.hook_event_name;
    if(!sampleEvents.has(type)||!validId(event.session_id)||typeof event.cwd!=='string')return false;
    if(!inside(this.project,canonicalProject(event.cwd)))return false;
    const c=this.consent(), session=hash('session:'+event.session_id), agent=validId(event.agent_id)?hash('agent:'+event.session_id+':'+event.agent_id):null;
    const short=session.slice(0,7), isAgent=type==='SubagentStart'||type==='SubagentStop';
    if(type==='TaskCompleted'||type==='PostToolUse'){
      if(!c.brain)return false;
      const post=type==='PostToolUse',id=post?event.tool_input?.taskId:event.task_id;
      if(!validId(id))return false;
      const key=hash('task:'+session+':'+id), file=path.join(this.pendingDir,key+'.json');
      const old=json(file),at=now();
      if(post){
        // Tool success is not inferred from the requested input or free-form output.
        const r=event.tool_response;
        if(event.tool_name!=='TaskUpdate'||event.tool_input?.status!=='completed'||
          !r||r.task?.id!==id||r.task?.status!=='completed'||!old||old.epoch!==c.brainEpoch)return false;
      }else if(old?.epoch===c.brainEpoch) return true;
      if(entries(this.pendingDir,/^[a-f0-9]{32}\.json$/).length>=maxEntries&&!old)return false;
      if(this.consent().brainEpoch!==c.brainEpoch)return false;
      const candidate=post?{...old,postToolSeen:true}:{
        key,task:short+':'+(/^[0-9]{1,12}$/.test(id)?id:key.slice(0,8)),agent:agent?'Subagent '+agent.slice(0,7):'Session '+short,
        title:c.titles?oneLine(event.task_subject):'',epoch:c.brainEpoch,at,postToolSeen:false
      };
      return this.consentAction(()=>{
        if(this.consent().brainEpoch!==c.brainEpoch)return false;
        atomic(file,JSON.stringify(candidate));return true;
      });
    }
    if(!c.observe||isAgent&&!agent)return false;
    const id=isAgent?agent:session;
    const kind=isAgent?'subagent':'session';
    const status={SessionStart:'unknown',SessionEnd:'away',SubagentStart:'working',SubagentStop:'idle',Stop:'idle',StopFailure:'unknown',Interrupt:'unknown'}[type];
    if(!status)return false;
    const label=isAgent&&typeof event.agent_type==='string'&&/^[\w:-]{1,36}$/.test(event.agent_type)?oneLine(event.agent_type,36)+' '+id.slice(0,5):(isAgent?'Subagent ':'Session ')+id.slice(0,7);
    // Keep start/end separately so delayed hooks don't erase the matching terminal event.
    const file=path.join(this.eventDir,hash(id+':'+type)+'.json');
    if(!getFile(file)&&entries(this.eventDir,/^[a-f0-9]{32}\.json$/).length>=maxEntries)return false;
    if(this.consent().epoch!==c.epoch)return false;
    return this.consentAction(()=>{
      if(this.consent().epoch!==c.epoch)return false;
      atomic(file,JSON.stringify({id,session,kind,label,status,type,at:now(),epoch:c.epoch}));
      return true;
    });
  }
  observed(at=now()){
    const c=this.consent();
    if(!c.observe)return [];
    const raw=entries(this.eventDir,/^[a-f0-9]{32}\.json$/).slice(0,maxEntries)
      .map(name=>json(path.join(this.eventDir,name))).filter(e=>e?.epoch===c.epoch&&validKey(e.id)&&validKey(e.session)&&Number.isFinite(e.at));
    const most=new Map(),closed=new Map();
    for(const row of raw){
      if(row.type==='SessionEnd')closed.set(row.session,Math.max(row.at,closed.get(row.session)||0));
      if(!most.has(row.id)||most.get(row.id).at<=row.at)most.set(row.id,row);
    }
    const output=[...most.values()].filter(e=>at-e.at<=24*60*60*1000).sort((a,b)=>b.at-a.at).slice(0,16).map(e=>{
      const end=closed.get(e.session);
      const expired=e.status!=='away'&&at-e.at>idleAfter;
      const status=end>=e.at?'away':expired?'unknown':e.status;
      return {...ticket(e.id,oneLine(e.label,44)),status,type:e.kind,at:e.at,
        activity:expired?'Recent state no longer verified':end>=e.at?'Session ended':e.type==='SubagentStart'?'Claude subagent started':e.type==='SubagentStop'||e.type==='Stop'?'Claude finished a response; not evidence of task completion':'Claude '+e.type};
    });
    return this.consent().epoch===c.epoch?output:[];
  }
  pending(){
    const c=this.consent();
    if(!c.brain)return [];
    return entries(this.pendingDir,/^[a-f0-9]{32}\.json$/).slice(0,maxEntries)
      .map(name=>json(path.join(this.pendingDir,name)))
      .filter(p=>p?.epoch===c.brainEpoch&&validKey(p.key)&&!getFile(this.noteFile(p.key)))
      .sort((a,b)=>b.at-a.at).slice(0,40);
  }
  noteFile(key){if(!validKey(key))throw Error('Invalid record key');return path.join(this.noteDir,key+'.md')}
  recordMarkdown(record){
    const meta=Buffer.from(JSON.stringify(record),'utf8').toString('base64url');
    const source=record.kind==='reference'?'Owner-selected Markdown copy':record.taskSource==='Local Claude HQ board card'?markdown(record.provenance):record.postToolSeen?'Claude TaskUpdate evidence + owner confirmation':'Owner confirmation after Claude TaskCompleted notice';
    const title=markdown(record.title);
    return '<!-- ahq-record-v1:'+meta+' -->\n# '+title+'\n\nSource: '+source+
      '\n\nProject: '+this.label+'\n\nDate: '+record.time+'\n\n'+
      (record.kind==='reference'?'':('Task: '+markdown(record.task)+'\n\nActor: '+markdown(record.agent)+(record.agentSource?' ('+markdown(record.agentSource)+')':'')+'\n\n'))+
      literal(record.text||record.summary||'')+'\n';
  }
  notes(){
    if(!this.consent().brain)return [];
    return entries(this.noteDir,/^[a-f0-9]{32}\.md$/).slice(0,maxNotes).map(name=>{
      const md=getFile(path.join(this.noteDir,name));
      const m=/^<!-- ahq-record-v1:([a-zA-Z0-9_-]+) -->\n/.exec(md||'');
      if(!m)return null;
      try{
        const r=JSON.parse(Buffer.from(m[1],'base64url').toString('utf8'));
        if(r.id!==name.slice(0,-3)||r.kind!=='completion'&&r.kind!=='reference'||typeof r.time!=='string')return null;
        return r;
      }catch{return null}
    }).filter(Boolean).sort((a,b)=>b.time.localeCompare(a.time));
  }
  writeRecord(r,epoch){
    return this.consentAction(()=>{
    if(!epoch||this.consent().brainEpoch!==epoch)throw Error('Recording permission changed');
    if(entries(this.noteDir,/^[a-f0-9]{32}\.md$/).length>=maxNotes)throw Error('Local note limit reached');
    try{atomic(this.noteFile(r.id),this.recordMarkdown(r),true)}catch(error){
      if(error?.code!=='EEXIST')throw error;
    }
    return r.id;
    });
  }
  confirm({key,confirmed,title,summary,grant}={},requireGrant=false){
    const c=this.consent();
    if(requireGrant&&(!grant||grant!==c.brainEpoch))throw Object.assign(Error('Recording permission changed; reopen Agentic Brain and confirm again'),{status:409});
    if(!c.brain||confirmed!==true||!validKey(key))throw Error('Explicit confirmation required');
    const p=this.pending().find(x=>x.key===key);
    if(!p)throw Error('No current Claude task candidate');
    if(typeof title!=='string'||typeof summary!=='string'||summary.length>8000)throw Error('Invalid note content');
    const record={kind:'completion',id:key,task:p.task,agent:p.agent,project:this.label,
      title:oneLine(title)||p.title||'Confirmed task '+p.task,summary:maskedNoteText(summary),
      postToolSeen:p.postToolSeen,time:new Date().toISOString(),status:'done',
      taskSource:'Claude task ID checked by owner',agentSource:'Hook actor, not an inferred assignee',
      provenance:p.postToolSeen?'Owner-confirmed, with structured Claude TaskUpdate evidence':'Owner-confirmed Claude task'};
    return this.writeRecord(record,c.brainEpoch);
  }
  importNote({title,text,confirmed,related,grant}={},requireGrant=false){
    const c=this.consent();
    if(requireGrant&&(!grant||grant!==c.brainEpoch))throw Object.assign(Error('Recording permission changed; reopen Agentic Brain and confirm again'),{status:409});
    if(!c.brain||confirmed!==true||typeof title!=='string'||!title.toLowerCase().endsWith('.md')||typeof text!=='string'||text.includes('\u0000'))throw Error('Select and confirm one supported Markdown file');
    if(text.length>8000)throw Error('Select a Markdown file of at most 8,000 characters; nothing was imported.');
    const clean=maskedNoteText(text);
    if(related&&!this.notes().some(r=>r.kind==='completion'&&r.task===related))throw Error('Invalid link to a current completion');
    const id=hash('selected-note:'+oneLine(title)+':'+clean+':'+(related||''));
    return this.writeRecord({kind:'reference',id,title:oneLine(title),text:clean,related:related||null,time:new Date().toISOString()},c.brainEpoch);
  }
  download(key){
    const c=this.consent();
    if(!c.brain)return null;
    const record=this.notes().find(r=>r.id===key);
    return record&&this.consent().brainEpoch===c.brainEpoch?this.recordMarkdown(record):null;
  }
  fenceBrain(data){
    const latest=this.consent();
    if(data.enabled&&latest.brain&&data.grant===latest.brainEpoch)return data;
    return {...data,enabled:false,grant:null,observe:latest.observe,titles:false,records:[],imports:[],links:[],pending:[],
      more:false,totals:{completions:0,references:0},localCount:0};
  }
  brain(){
    const c=this.consent(),notes=this.notes(),completions=notes.filter(n=>n.kind==='completion'),references=notes.filter(n=>n.kind==='reference');
    return this.fenceBrain({available:true,enabled:c.brain,grant:c.brainEpoch,observe:c.observe,titles:c.titles,records:completions.slice(0,40),
      imports:references.slice(0,40),links:[],pending:this.pending(),
      more:false,totals:{completions:completions.length,references:references.length},fixture:this.fixture,localCount:notes.length});
  }
}
