'use strict';
// Host-independent local store. No network, transcript, prompt, keychain or IDE DB access.
const fs=require('node:fs'), path=require('node:path'), crypto=require('node:crypto');
const MAX_AGE=5*60*1000, MAX_EVENTS=360, MAX_TASKS=180, MAX_HISTORY=80, MAX_REF=80;
const COLUMNS=Object.freeze(['backlog','ready','in_progress','blocked','review','done']);
const id=(s)=>typeof s==='string' && /^[a-f0-9]{20}$/.test(s);
const hash=s=>crypto.createHash('sha256').update(s).digest('hex');
const token=()=>crypto.randomBytes(10).toString('hex');
const inside=(base,p)=>{const r=path.relative(base,p);return r!==''&&r!=='..'&&!r.startsWith('..'+path.sep)&&!path.isAbsolute(r)};
const comparable=p=>process.platform==='win32'?p.toLowerCase():p;
const canonical=p=>fs.realpathSync.native(path.resolve(p));
const same=(a,b)=>comparable(a)===comparable(b);
function requireDir(p){
  const st=fs.lstatSync(p);
  if(st.isSymbolicLink()||!st.isDirectory()||!same(path.resolve(p),canonical(p)))throw Error('Folder alias or unsupported location');
  return p;
}
function childDir(parent,name){
  const p=path.join(parent,name); try{fs.mkdirSync(p,{mode:0o700})}catch(e){if(e.code!=='EEXIST')throw e}
  return requireDir(p);
}
const fileIdentity=(info,directory=false)=>[info.dev,info.ino,...(directory?[]:[info.size,info.mtimeNs,info.ctimeNs])].map(String).join(':');
function text(p,max=128000,expected){
  const st=fs.lstatSync(p,{bigint:true}),initial=fileIdentity(st);
  if(!st.isFile()||st.isSymbolicLink()||st.size>BigInt(max)||!same(canonical(p),path.resolve(p)))throw Error('Not a regular bounded file');
  if(expected!==undefined&&expected!==initial)throw Error('Selected note changed. Select it again.');
  const fd=fs.openSync(p,fs.constants.O_RDONLY|(fs.constants.O_NOFOLLOW||0));
  try{
    const again=fs.fstatSync(fd,{bigint:true});
    if(!again.isFile()||fileIdentity(again)!==initial)throw Error('File changed before read');
    const data=Buffer.alloc(max+1);let n=0;
    while(n<data.length){const got=fs.readSync(fd,data,n,data.length-n,n);if(!got)break;n+=got}
    if(n>max)throw Error('File too large');
    const after=fs.fstatSync(fd,{bigint:true});
    if(fileIdentity(after)!==initial||BigInt(n)!==st.size)throw Error('File changed during read');
    if(expected!==undefined&&selectedEntry(p,false)!==initial)throw Error('Selected note changed. Select it again.');
    return new TextDecoder('utf-8',{fatal:true}).decode(data.subarray(0,n));
  }finally{fs.closeSync(fd)}
}
function json(p,max){
  try{return JSON.parse(text(p,max))}catch(e){if(e.code==='ENOENT')return null;throw e}
}
function atomic(p,v){
  const tmp=p+'.'+token()+'.tmp';
  try{fs.writeFileSync(tmp,JSON.stringify(v)+'\n',{flag:'wx',mode:0o600});fs.renameSync(tmp,p)}
  finally{try{fs.unlinkSync(tmp)}catch(e){if(e.code!=='ENOENT')throw e}}
}
function note(p,value){
  try{fs.writeFileSync(p,value,{flag:'wx',encoding:'utf8',mode:0o600});return 'written'}
  catch(e){if(e.code!=='EEXIST')throw e;try{return text(p)===value?'existing':'conflicts'}catch{return 'conflicts'}}
}
const clean=(v,max)=>String(typeof v==='string'?v:'').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g,'')
  .replace(/-----BEGIN ((?:[A-Z0-9_-]+ )*PRIVATE KEY)-----[\s\S]*?(?:-----END \1-----|$)/gi,'[masked]')
  .replace(/("([A-Za-z0-9_.-]+)"\s*:\s*)"(?:\\[^\r\n]|[^"\\\r\n])*(?:"|(?=[\r\n]|$))/g,(all,prefix,key)=>
    /secret|password|passphrase|token|api[_-]?key|credential/i.test(key)?prefix+'"[masked]"':all)
  // Mask structured token shapes before generic assignment values can consume only the word Bearer.
  .replace(/\b(?:Bearer\s+|sk-[A-Za-z0-9_-]*|gh[pousr]_|github_pat_|AKIA)[A-Za-z0-9_\-.]{8,}/gi,'[masked]')
  .replace(/\b([A-Za-z0-9_\-.]*(?:secret|password|passphrase|token|api[_-]?key|credential)[A-Za-z0-9_\-.]*)\s*[:=]\s*(?:"[^"\r\n]*"|'[^'\r\n]*'|[^\s,;]+)/gi,'$1=[masked]').trim().slice(0,max);
const one=(v,max)=>clean(v,max).replace(/\s+/g,' ').trim();
const literal=v=>String(v).split(/\r\n|[\r\n\v\f\x1c-\x1e\x85\u2028\u2029]/).map(l=>'    '+l).join('\n');
const esc=v=>String(v).replace(/[\r\n]/g,' ').replace(/[\\<>\[\]()*_!#]/g,'\\$&');
function md(title,body,links=[]){
  return '# '+esc(title)+'\n\n'+literal(body)+'\n'+(links.length?'\n## Connections\n\n'+links.map(x=>'- [['+x+']]').join('\n')+'\n':'');
}
// Bind asynchronous owner prompts to the actual selected entry and consent generation.
function selectedEntry(p,directory){
  if(typeof p!=='string'||!path.isAbsolute(p)||p.startsWith(String.fromCharCode(92,92)))throw Error('Select one local entry.');
  if(directory)requireDir(p);
  const info=fs.lstatSync(p,{bigint:true});
  if(info.isSymbolicLink()||!(directory?info.isDirectory():info.isFile())||!same(canonical(p),path.resolve(p)))throw Error('Selected entry changed.');
  return fileIdentity(info,directory);
}
const revision=t=>t.revision||hash(JSON.stringify(t)).slice(0,20);
function checkRevision(t,expected){
  if(expected!==undefined&&expected!==revision(t))throw Error('This card changed in another action. Refresh the board and try again.');
}
const historyWasTrimmed=t=>t.historyTrimmed===true||(t.history.length>0&&t.history[0]?.type!=='created');
function boardCard(t){
  const {captures,lastClose,...publicFields}=t;return {...publicFields,historyTrimmed:historyWasTrimmed(t),revision:revision(t)};
}
const taskKey=t=>'cursor-task-'+t.id;
const projectKey=p=>'cursor-project-'+hash(p).slice(0,20);
const taskFile=k=>({name:taskKey({id:k})+'.md',text:md('Local task '+k,'Stable task ID on the owner’s Cursor HQ board.')});
const projectFile=p=>({name:projectKey(p)+'.md',text:md(p,'Owner-assigned local project label.')});
const completionFile=r=>({name:'cursor-completion-'+r.id+'.md',text:md(r.title,'Source: owner-confirmed completion on the local Cursor HQ board\nTask: '+r.task+'\nAssigned label: '+r.agent+'\nUTC: '+new Date(r.time*1000).toISOString()+'\n\n'+r.summary,[taskKey({id:r.task}),...(r.project?[projectKey(r.project)]:[])])});
function importFile(r){
  return {name:'cursor-reference-'+r.id+'.md',text:md(r.title,'Owner-selected reference copy; original unchanged.\n\n'+r.text,r.related?[taskKey({id:r.related})]:[])};
}
function openStore(storage,root,create=true){
  const workspace=canonical(root),scope=hash(comparable(workspace)).slice(0,32);
  if(create) fs.mkdirSync(storage,{recursive:true,mode:0o700}); requireDir(storage);
  const area=path.join(storage,scope);
  if(create)childDir(storage,scope); requireDir(area);
  const settings=path.join(area,'consent.json');
  const directory=n=>create?childDir(area,n):requireDir(path.join(area,n));
  const cards=directory('cards'),completions=directory('completions'),refs=directory('references'),events=directory('events');
  const consent=()=>json(settings,4096)||{observe:false,recording:false,epoch:null,recordingEpoch:null};
  const locked=fn=>{
    const lock=path.join(area,'owner-write.lock');
    try{fs.mkdirSync(lock,{mode:0o700})}catch(e){if(e.code==='EEXIST')throw Error('Another HQ owner action may be in progress; retry when it finishes. If HQ was interrupted, see Agentic HQ Cursor: Copy Owner Lock Path for offline recovery.');throw e}
    try{return fn()}finally{fs.rmdirSync(lock)}
  };
  const setConsent=(key,on,expectedEpoch)=>locked(()=>{
    if(!['observe','recording'].includes(key)||typeof on!=='boolean')throw Error('Unknown consent');
    const old=consent(),next={...old,[key]:on};
    const epochKey=key==='observe'?'epoch':'recordingEpoch';
    if(expectedEpoch!==undefined&&(old[epochKey]??null)!==expectedEpoch)throw Error('Recording permission changed. Try again.');
    if(key==='observe'&&old.observe!==on)next.epoch=token();
    if(key==='recording'&&old.recording!==on)next.recordingEpoch=token();
    atomic(settings,next);
    if(key==='observe'&&!on){
      // Remove only our own bounded observations, never other files or projects.
      for(const n of fs.readdirSync(events).filter(n=>/^\d{13}-[a-f0-9]{20}\.json$/.test(n)))try{fs.unlinkSync(path.join(events,n))}catch(e){if(e.code!=='ENOENT')throw e}
    }
    return next;
  });
  const card=k=>{
    if(!id(k))throw Error('Unknown task');
    const t=json(path.join(cards,k+'.json'),640000);
    if(!t||t.id!==k||!COLUMNS.includes(t.status)||!Array.isArray(t.history))throw Error('Unknown task');
    return t;
  };
  const tasks=()=>fs.readdirSync(cards).filter(n=>/^[a-f0-9]{20}\.json$/.test(n)).slice(0,MAX_TASKS).map(n=>card(n.slice(0,-5))).sort((a,b)=>b.updated-a.updated||a.id.localeCompare(b.id));
  const append=(t,event,patch)=>{
    let history=[...t.history,event];
    const overLimit=history.length>MAX_HISTORY;
    if(overLimit)history=history[0]?.type==='created'?[history[0],...history.slice(-(MAX_HISTORY-1))]:history.slice(-MAX_HISTORY);
    return {...t,...patch,revision:token(),updated:event.at,history,historyTrimmed:overLimit||historyWasTrimmed(t)};
  };
  const save=t=>(atomic(path.join(cards,t.id+'.json'),t),t);
  function addTask(title,fields={}){
    return locked(()=>{
      if(tasks().length>=MAX_TASKS)throw Error('Local board limit reached.');
      title=one(title,140);if(!title)throw Error('A task title is required');
      const t={id:token(),title,description:clean(fields.description,1800),project:one(fields.project,70),assignee:one(fields.assignee,70),
        status:'backlog',history:[],captures:[],updated:Date.now()};
      return save(append(t,{type:'created',at:t.updated,to:t.status,evidence:clean(fields.evidence,800)},{}));
    });
  }
  function changeTask(k,p={}){
    return locked(()=>{
      const t=card(k);checkRevision(t,p.revision);
      if(t.status==='done'||p.status==='done')throw Error('Use explicit Close or Reopen for completion transitions.');
      const patch={};
      if(p.title!==undefined){patch.title=one(p.title,140);if(!patch.title)throw Error('A task title is required')}
      if(p.description!==undefined)patch.description=clean(p.description,1800);
      if(p.assignee!==undefined)patch.assignee=one(p.assignee,70);
      if(p.project!==undefined)patch.project=one(p.project,70);
      if(p.status!==undefined){if(!COLUMNS.includes(p.status))throw Error('Unknown status');patch.status=p.status}
      const changes=Object.keys(patch).filter(key=>patch[key]!==t[key]);
      const evidence=clean(p.evidence,800);
      if(!changes.length&&!evidence)return t;
      return save(append(t,{type:'updated',at:Date.now(),from:t.status,to:patch.status||t.status,changes,evidence},patch));
    });
  }
  // The card JSON (or accepted reference JSON) is the authoritative receipt.
  // Derive local Markdown only AFTER the atomic receipt commit. A failed file
  // write is recoverable from the same immutable receipt, never a new close.
  function writeLocal(dir,file){
    requireDir(dir);return note(path.join(dir,file.name),file.text)!=='conflicts';
  }
  function materializeCompletion(r,index){
    try{
      const f=completionFile(r);
      if(!writeLocal(completions,taskFile(r.task)))return false;
      if(r.project&&!writeLocal(completions,projectFile(r.project)))return false;
      // Preserve the original deterministic first-completion filename.
      return writeLocal(completions,index===0?{...f,name:r.task+'.md'}:f);
    }catch{return false}
  }
  function materializeReference(r){
    try{
      if(r.related&&!writeLocal(completions,taskFile(r.related)))return false;
      return writeLocal(refs,importFile(r));
    }catch{return false}
  }
  function complete(k,summary,expectedRevision,expectedEpoch){
    return locked(()=>{
      const t=card(k);checkRevision(t,expectedRevision);checkEpoch(expectedEpoch);
      const recording=consent().recording===true;
      if(t.status==='done'){
        const i=t.captures.findIndex(r=>r.id===t.lastClose?.id);
        return recording&&i>=0?{...t.lastClose,notePending:!materializeCompletion(t.captures[i],i)}:t.lastClose;
      }
      const at=Date.now(), why=clean(summary,1600);
      const r={id:token(),task:t.id,title:t.title,project:t.project||null,agent:t.assignee||'Unassigned',
        summary:why,status:'done',time:at/1000,provenance:'owner-confirmed local task'};
      const captures=[...t.captures];
      if(recording){
        if(captures.length>=MAX_HISTORY)throw Error('This card reached its completion-note limit.');
        captures.push(r);
      }
      save(append(t,{type:'closed',at,from:t.status,to:'done',evidence:why,receipt:r.id,recorded:recording},{status:'done',lastClose:r,captures}));
      return recording?{...r,notePending:!materializeCompletion(r,captures.length-1)}:r;
    });
  }
  function reopen(k,why,expectedRevision){
    return locked(()=>{
      const t=card(k);checkRevision(t,expectedRevision);if(t.status!=='done')return t;
      return save(append(t,{type:'reopened',at:Date.now(),from:'done',to:'ready',evidence:clean(why,800)},{status:'ready'}));
    });
  }
  const references=()=>fs.readdirSync(refs).filter(n=>/^[a-f0-9]{20}\.json$/.test(n)).slice(0,MAX_REF).map(n=>json(path.join(refs,n),44000)).filter(Boolean).sort((a,b)=>b.time-a.time);
  const brain=()=>{
    const policy=consent(),hidden={enabled:false,records:[],imports:[]};
    if(!policy.recording)return hidden;
    const epoch=policy.recordingEpoch??null;
    const captures=tasks().flatMap(t=>(t.captures||[]).map((r,i)=>({r,i}))).sort((a,b)=>b.r.time-a.r.time).slice(0,180);
    const imports=references();let localNotesPending=0;
    // Reconcile only already committed owner receipts, bounded by the visible
    // snapshot. A peer can revoke between records; never resurrect old consent.
    const reconcile=fn=>{
      try{return locked(()=>{checkEpoch(epoch);if(!consent().recording)return false;return fn()})}catch{return false}
    };
    for(const {r,i} of captures)if(!reconcile(()=>materializeCompletion(r,i)))localNotesPending++;
    for(const r of imports)if(!reconcile(()=>materializeReference(r)))localNotesPending++;
    const current=consent();
    return current.recording&&(current.recordingEpoch??null)===epoch?{enabled:true,records:captures.map(x=>x.r),imports,localNotesPending}:hidden;
  };
  function checkEpoch(expected){
    if(expected!==undefined&&(consent().recordingEpoch??null)!==expected)throw Error('Recording permission changed. Try again.');
  }
  function importNote(file,related=null,approval){
    return locked(()=>{
      if(!consent().recording)throw Error('Enable Agentic Brain recording to import a reference.');
      if(typeof file!=='string'||!path.isAbsolute(file)||path.extname(file).toLowerCase()!=='.md'||path.basename(file).startsWith('.')||file.startsWith('\\\\'))throw Error('Select one regular local Markdown file.');
      checkEpoch(approval?.epoch);if(approval&&selectedEntry(file,false)!==approval.entry)throw Error('Selected note changed. Select it again.');
      if(related)card(related);
      const raw=text(file,64000,approval?.entry);
      if(!raw.trim()||raw.length>16000)throw Error('Selected note must have 1–16,000 characters.');
      const title=one(path.basename(file,path.extname(file)),120),value=clean(raw,8000);
      const k=hash(JSON.stringify([title,value,related])).slice(0,20),p=path.join(refs,k+'.json');
      const prior=json(p,44000);if(prior)return {...prior,notePending:!materializeReference(prior)};
      if(references().length>=MAX_REF)throw Error('Reference limit reached.');
      const r={id:k,title,text:value,related,time:Date.now()/1000,provenance:'owner-selected reference'};
      atomic(p,r);return {...r,notePending:!materializeReference(r)};
    });
  }
  function exportNotes(target,approval){
      const policy=consent();checkEpoch(approval?.epoch);
      if(!policy.recording)throw Error('Enable Agentic Brain recording to export.');
      if(typeof target!=='string'||!path.isAbsolute(target)||target.startsWith('\\\\')||path.basename(target)!=='Agentic Brain')throw Error('Select the dedicated Agentic Brain folder, not a vault root.');
      requireDir(target);
      const data=brain(), files=new Map();
      const includeTask=(k)=>{if(!k)return;const f=taskFile(k);files.set(f.name,f)};
      for(const r of data.records){const f=completionFile(r);files.set(f.name,f);includeTask(r.task);if(r.project){const project=projectFile(r.project);files.set(project.name,project)}}
      for(const r of data.imports){const f=importFile(r);files.set(f.name,f);includeTask(r.related)}
      const grant=selectedEntry(target,true);
      if(approval&&grant!==approval.entry)throw Error('Selected folder changed. Select it again.');
      const result={written:0,existing:0,conflicts:0,remaining:0};
      let attempts=0;
      for(const f of files.values()){
        // Consent is read at the write boundary. No recurring grants, background writes or overwrite.
        const current=consent();
        if(!current.recording||current.recordingEpoch!==policy.recordingEpoch)throw Error('Recording permission changed.');
        if(selectedEntry(target,true)!==grant)throw Error('Selected folder changed.');
        const filename=path.join(target,f.name);
        try{if(fs.lstatSync(filename)){try{result[text(filename)===f.text?'existing':'conflicts']++}catch{result.conflicts++}continue}}catch(err){if(err.code!=='ENOENT')throw err}
        if(attempts>=80){result.remaining++;continue}
        attempts++;
        const state=locked(()=>{
          const verified=consent();if(!verified.recording||verified.recordingEpoch!==policy.recordingEpoch)throw Error('Recording permission changed.');
          if(selectedEntry(target,true)!==grant)throw Error('Selected folder changed.');
          return note(filename,f.text);
        });result[state]++;
      }
      return result;
  }
  function activity(now=Date.now()){
    const c=consent();if(!c.observe||!id(c.epoch))return [];
    const all=[];
    for(const n of fs.readdirSync(events).filter(n=>/^\d{13}-[a-f0-9]{20}\.json$/.test(n)).sort().slice(-MAX_EVENTS)){
      try{
        const e=json(path.join(events,n),2048);
        if(e&&e.epoch===c.epoch&&id(e.session)&&id(e.turn)&&Number.isSafeInteger(e.at)&&e.at<=now+1000&&['start','done','end','error','aborted'].includes(e.kind))all.push(e);
      }catch{} // A concurrent partial receipt must not be mistaken for activity.
    }
    const sessions=new Map();
    for(const e of all.sort((a,b)=>a.at-b.at)){
      if(!sessions.has(e.session))sessions.set(e.session,new Map());
      const turns=sessions.get(e.session),prior=turns.get(e.turn);
      let event=e;
      if(prior&&e.kind==='start'&&prior.kind!=='start')event={...prior,start:prior.start??e.at};
      else if(prior)event={...e,start:prior.start??(prior.kind==='start'?prior.at:null)??(e.kind==='start'?e.at:null)};
      else event={...e,start:e.kind==='start'?e.at:null};
      turns.set(e.turn,event);
    }
    return [...sessions].map(([key,ts])=>{
      const e=[...ts.values()].sort((a,b)=>(b.start??-1)-(a.start??-1)||b.at-a.at)[0];
      const status=now-e.at>MAX_AGE?'unknown':e.kind==='start'?'working':e.kind==='done'?'idle':e.kind==='end'?'away':'unknown';
      return {profile:key,name:'Cursor '+key.slice(0,5).toUpperCase(),status,kind:e.kind,at:e.at};
    }).sort((a,b)=>b.at-a.at).slice(0,24);
  }
  return {workspace,scope,area,events,completions,consent,setConsent,tasks,addTask,changeTask,complete,reopen,brain,activity,importNote,exportNotes};
}
function acceptHook(store,e,at=Date.now()){
  const c=store.consent();
  if(!c.observe||!id(c.epoch)||!e||typeof e!=='object'||Array.isArray(e))return false;
  if(!Array.isArray(e.workspace_roots)||e.workspace_roots.length!==1||typeof e.workspace_roots[0]!=='string'||e.workspace_roots[0].length>2048||!path.isAbsolute(e.workspace_roots[0])||e.workspace_roots[0].startsWith('\\\\'))return false;
  try{if(!same(canonical(e.workspace_roots[0]),store.workspace))return false}catch{return false}
  if(typeof e.conversation_id!=='string'||!e.conversation_id||e.conversation_id.length>256||typeof e.generation_id!=='string'||!e.generation_id||e.generation_id.length>256)return false;
  const kind=e.hook_event_name==='beforeSubmitPrompt'?'start':e.hook_event_name==='sessionEnd'?'end':e.hook_event_name==='stop'?({completed:'done',aborted:'aborted',error:'error'})[e.status]:null;
  if(!['start','done','end','error','aborted'].includes(kind)||!Number.isSafeInteger(at)||at<0)return false;
  const record={kind,at,epoch:c.epoch,session:hash(store.scope+':'+e.conversation_id).slice(0,20),turn:hash(store.scope+':'+e.generation_id).slice(0,20)};
  requireDir(store.events);
  const filenames=fs.readdirSync(store.events).filter(n=>/^\d{13}-[a-f0-9]{20}\.json$/.test(n)).sort();
  // Bounded FIFO, scoped to the local inbox. None of the original hook body reaches disk.
  while(filenames.length>=MAX_EVENTS){const filename=filenames.shift();try{fs.unlinkSync(path.join(store.events,filename))}catch(f){if(f.code!=='ENOENT')throw f}}
  const current=store.consent();if(!current.observe||current.epoch!==record.epoch)return false;
  atomic(path.join(store.events,String(at).padStart(13,'0')+'-'+token()+'.json'),record);return true;
}
module.exports={openStore,acceptHook,MAX_AGE,literal,COLUMNS,esc,boardCard,selectedEntry,revision};
