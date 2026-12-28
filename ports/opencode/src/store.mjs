import {randomUUID,createHash} from 'node:crypto'
import {mkdir,open,readFile,rename,unlink,rmdir,lstat,realpath} from 'node:fs/promises'
import {join,resolve,basename,isAbsolute} from 'node:path'
import {homedir} from 'node:os'
import {setTimeout as delay} from 'node:timers/promises'
export const LANES=['backlog','ready','running','blocked','review','done','archived']
const moves={backlog:['ready','blocked'],ready:['backlog','running','blocked'],running:['ready','blocked','review'],blocked:['backlog','ready','running'],review:['ready','running','blocked']}
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/
const session=/^[A-Za-z0-9_-]{1,96}$/
export const source='dffacc52ad63c8ddf6c2a31952c5d909ebe8cf56'
export function dataFor(workspace) {
 if(!isAbsolute(workspace))throw Error('Choose an absolute local workspace path')
 const path=resolve(workspace), normalized=process.platform==='win32'?path.toLowerCase():path
 return join(homedir(),'.agentic-hq','opencode',createHash('sha256').update(normalized).digest('hex').slice(0,24))
}
const mask=s=>s
 .replace(/-----BEGIN ((?:(?:(?!-----)[^\r\n])+ )?PRIVATE KEY)-----[\s\S]*?(?:-----END \1-----|(?![\s\S]))/g,'[redacted]')
 .replace(/("(?:authorization|api[-_ ]?key|secret|password|token)"\s*:\s*)"(?:\\[\s\S]|[^"\\])*(?:"|\\?$)/gi,'$1"[redacted]"')
 .replace(/(\b(?:authorization|api[-_ ]?key|secret|password|token)\s*[:=]\s*)(?:bearer\s+)?[^\s]+/gi,'$1[redacted]')
 .replace(/\bbearer[ \t]+[A-Za-z0-9._~+/-]+=*/gi,'[redacted]')
 .replace(/\b(?:sk-[A-Za-z0-9_-]{12,}|gh[pousr]_[A-Za-z0-9_]{12,}|xox[baprs]-[A-Za-z0-9-]{12,}|github_pat_[A-Za-z0-9_]{12,}|AKIA[A-Z0-9]{16})\b/g,'[redacted]')
function value(v,n,required=false){
 if(typeof v!=='string'||v.length>n)throw Error('Text missing or over its length limit')
 const s=mask(v.replace(/\r\n?/g,'\n').replace(/[\x00-\x08\x0b-\x1f\x7f\u202a-\u202e\u2066-\u2069]/g,'')).trim()
 if(required&&!s)throw Error('This field is required')
 return s
}
const literal=s=>s.split(/\r\n|[\n\r\v\f\x1c-\x1e\x85\u2028\u2029]/).map(line=>'    '+line).join('\n')
const title=s=>s.replace(/[\n\u2028\u2029]/g,' ').replace(/[\\[\]()<>!#*_&|]/g,'\\$&').replaceAll(String.fromCharCode(96),'\\'+String.fromCharCode(96))
const makeState=()=>({version:1,settings:{recording:false,readers:[],revision:0},cards:[],notes:[]})
async function fileExclusive(path,text){
 let f;try{f=await open(path,'wx',0o600);await f.writeFile(text,'utf8');await f.sync()}finally{await f?.close()}
}
function cardBy(s,id){
 if(!uuid.test(id||''))throw Error('Invalid card ID')
 const c=s.cards.find(x=>x.id===id)
 if(!c)throw Error('Card was not found')
 return c
}
function dependencies(s,card,ids){
 if(!Array.isArray(ids)||ids.length>20||new Set(ids).size!==ids.length)throw Error('Select no more than 20 unique dependencies')
 function reaches(id,seen=new Set()){
  if(id===card.id)return true
  if(seen.has(id))return false
  seen.add(id);return cardBy(s,id).dependencies.some(next=>reaches(next,seen))
 }
 if(ids.some(x=>reaches(x)))throw Error('Dependency cycle is not allowed')
 return ids
}
export function unresolved(s,c){return c.dependencies.filter(id=>!['done','archived'].includes(cardBy(s,id).status))}
function history(c,op,from,extra={}){c.history.push({sequence:c.rev,event:op,from,to:c.status,actor:'owner',time:new Date().toISOString(),...extra})}
function currentConsent(s,rev){if(!Number.isSafeInteger(rev)||rev!==s.settings.revision)throw Error('Recording settings changed; reload and confirm again')}
function approval(a){if(a.confirmed!==true)throw Error('Explicit owner confirmation required')}
function note(s,{id,kind,card,heading,body,share=false}){
 const file='ahq-'+(kind==='completion'?'done':'reference')+'-'+id+'.md'
 const related=card?.id||null
 const markdown=['---','type: '+JSON.stringify('agentic-brain-'+kind),'id: '+JSON.stringify(id),'task: '+JSON.stringify(related),'provenance: '+JSON.stringify(kind==='completion'?'OpenCode HQ owner-confirmed Kanban completion':'owner-selected Markdown copy'),'---','','# '+title(heading),'',...(related?['Task: [['+'ahq-task-'+related+']]','']:[]),literal(body),''].join('\n')
 const n={id,file,kind,title:heading,text:body,task:related,agent:card?.assignee||'',project:card?.project||'',time:Math.floor(Date.now()/1000),markdown,share}
 if(s.notes.length>=1000)throw Error('1,000 recorded-note capacity reached')
 s.notes.push(n);return n
}
export class Store {
 constructor(dir){if(!isAbsolute(dir))throw Error('State directory must be absolute');this.dir=resolve(dir)}
 diagnostics=[]
 async snapshot(){
  try{const raw=await readFile(join(this.dir,'board.json'));if(raw.length>8*1024*1024)throw Error('State file is over the safe capacity')
   const data=JSON.parse(raw);if(data?.version!==1||!Array.isArray(data.cards)||!Array.isArray(data.notes)||!data.settings)throw Error('Unrecognized HQ state');return data
  }catch(e){if(e.code==='ENOENT')return makeState();throw e}
 }
 async locked(fn){
  await mkdir(this.dir,{recursive:true,mode:0o700})
  const lock=join(this.dir,'.write-lock')
  for(let i=0;;i++){
   try{await mkdir(lock);break}catch(e){if(e.code!=='EEXIST')throw e;if(i>=80)throw Error('Board busy; retry. If a writer crashed, use the offline write-lock recovery in the OpenCode HQ README. Never remove a live lock.');await delay(25)}
  }
  try{return await fn()}finally{await rmdir(lock)}
 }
 async change(mutate){
  return this.locked(async()=>{
   const s=await this.snapshot(), before=s.notes.length, result=mutate(s)
   const data=JSON.stringify(s,null,2)
   if(Buffer.byteLength(data)>8*1024*1024)throw Error('Board reached its 8 MiB capacity')
   const stage=join(this.dir,'.board-'+randomUUID()+'.tmp')
   try{await fileExclusive(stage,data);await rename(stage,join(this.dir,'board.json'))}
   finally{await unlink(stage).catch(()=>{})}
   for(const n of s.notes.slice(before))try{await this.project(s,n)}catch(e){this.diagnostics.push('Durable note retained in board state; Markdown projection requires repair: '+String(e.code||e.message));this.diagnostics=this.diagnostics.slice(-10)}
   return result
  })
 }
 async project(s,n){
  if(!uuid.test(n.id)||!/^ahq-(?:done|reference)-[0-9a-f-]{36}\.md$/.test(n.file))throw Error('Invalid durable note filename')
  const output=join(this.dir,'notes');await mkdir(output,{recursive:true,mode:0o700})
  const put=async(name,content)=>{const path=join(output,name);try{await fileExclusive(path,content)}catch(e){if(e.code!=='EEXIST')throw e;const stat=await lstat(path);if(!stat.isFile()||stat.isSymbolicLink()||stat.size>100000||(await readFile(path,'utf8'))!==content)throw Error('Existing note was not replaced')}}
  if(n.task){if(!uuid.test(n.task))throw Error('Invalid linked card');await put('ahq-task-'+n.task+'.md','# Kanban task '+n.task+'\n\nSource: OpenCode HQ local board.\n')}
  await put(n.file,n.markdown)
 }
 async restoreProjections(rev){
  return this.locked(async()=>{const s=await this.snapshot();currentConsent(s,rev);if(!s.settings.recording)throw Error('Recording is off');let copied=0;for(const n of s.notes){await this.project(s,n);copied++}this.diagnostics=[];return copied})
 }
 async act(a){
  return this.change(s=>{
   if(a.op==='create'){
    if(s.cards.length>=1000)throw Error('1,000-card capacity reached')
    const c={id:randomUUID(),rev:1,status:'backlog',title:value(a.title,160,true),description:value(a.description??'',4000),assignee:value(a.assignee??'',100),project:value(a.project??'',120),evidence:'',summary:'',history:[],dependencies:[],created:new Date().toISOString()}
    c.dependencies=dependencies(s,c,a.dependencies??[]);history(c,'create',null);s.cards.push(c);return c
   }
   const c=cardBy(s,a.id)
   if(!Number.isSafeInteger(a.rev)||a.rev!==c.rev)throw Error('Card revision changed; reload the board')
   if(c.history.length>=256)throw Error('256-event audit capacity reached for this card')
   const from=c.status;c.rev++
   switch(a.op){
    case 'edit':
     if(['done','archived'].includes(from))throw Error('Reopen completed work before editing')
     for(const [k,max] of Object.entries({title:160,description:4000,assignee:100,project:120}))if(Object.hasOwn(a,k))c[k]=value(a[k],max,k==='title')
     if(from==='running'&&!c.assignee)throw Error('Running work needs an assigned owner; move it first')
     if(Object.hasOwn(a,'dependencies')){
      c.dependencies=dependencies(s,c,a.dependencies)
      if(['ready','running','review'].includes(from)&&unresolved(s,c).length)throw Error('Move to Blocked before adding an unfinished dependency')
     }
     history(c,'edit',from,{title:c.title,assignee:c.assignee,project:c.project,dependencies:[...c.dependencies]});break
    case 'move':
     if(!moves[from]?.includes(a.status))throw Error('Invalid transition. Use explicit close, reopen or archive for completed cards.')
     if(['ready','running','review'].includes(a.status)&&unresolved(s,c).length)throw Error('Unfinished dependency blocks this move')
     if(a.status==='running'&&!c.assignee)throw Error('Assign an owner first')
     c.status=a.status;history(c,'move',from);break
    case 'close':
     approval(a);currentConsent(s,a.settingsRev)
     if(from!=='review'||unresolved(s,c).length)throw Error('Close requires Reviewed work with completed dependencies')
     c.summary=value(a.summary,1500,true);c.evidence=value(a.evidence,1500,true);c.status='done'
     history(c,'close',from,{summary:c.summary,evidence:c.evidence})
     if(s.settings.recording)note(s,{id:randomUUID(),kind:'completion',card:c,heading:c.title,share:true,body:['Outcome: '+c.summary,'Evidence: '+c.evidence,'Assignee: '+(c.assignee||'unassigned'),'Project: '+(c.project||'unspecified')].join('\n')})
     break
    case 'reopen':
     approval(a);if(!['done','archived'].includes(from))throw Error('Only completed work can reopen')
     if(s.cards.some(d=>d.dependencies.includes(c.id)&&!['backlog','blocked'].includes(d.status)))throw Error('Move active dependents to Blocked or Backlog first; reopen completed dependents first')
     c.summary='';c.evidence='';c.status=unresolved(s,c).length?'blocked':'ready';history(c,'reopen',from);break
    case 'archive':
     approval(a);if(from!=='done')throw Error('Only Done work can archive')
     c.status='archived';history(c,'archive',from);break
    default:throw Error('Unknown board operation')
   }
   return c
  })
 }
 async settings(a){
  return this.change(s=>{
   if(typeof a.recording!=='boolean'||!Array.isArray(a.readers)||a.readers.length>40||a.readers.some(id=>typeof id!=='string'||!session.test(id)))throw Error('Invalid recording settings or session IDs')
   currentConsent(s,a.rev)
   s.settings={recording:a.recording,readers:[...new Set(a.readers)],revision:s.settings.revision+1}
   return s.settings
  })
 }
 async importNote(a){
  return this.change(s=>{
   approval(a);currentConsent(s,a.settingsRev);if(!s.settings.recording)throw Error('Recording is off')
   if(typeof a.name!=='string'||!/^[-\p{L}0-9 ._]{1,120}\.md$/iu.test(a.name)||a.name.startsWith('.'))throw Error('Select exactly one Markdown file')
   const text=value(a.text,16000,true)
   if(text.length>8000)throw Error('Masked copy exceeds 8,000 characters; choose a shorter note. Nothing was imported.')
   const card=a.task?cardBy(s,a.task):null
   return note(s,{id:randomUUID(),kind:'reference',heading:value(a.name.slice(0,-3),120,true),card,body:text,share:a.share===true})
  })
 }
 async search(q,reader=null,expectedRev=null){
  const query=value(q,200).toLowerCase()
  const s=await this.snapshot()
  if((expectedRev!==null&&expectedRev!==s.settings.revision)||!s.settings.recording||(reader!==null&&!s.settings.readers.includes(reader)))return []
  return s.notes.filter(n=>(reader===null||n.share)&&(n.title+' '+n.text).toLowerCase().includes(query)).slice(-15).map(n=>({id:n.id,title:n.title,task:n.task,kind:n.kind,text:n.text.slice(0,800)}))
 }
}
export async function vaultGrant(folder){
 if(!isAbsolute(folder)||basename(resolve(folder))!=='Agentic Brain')throw Error('Choose an existing dedicated Agentic Brain folder')
 const p=resolve(folder), stat=await lstat(p)
 if(!stat.isDirectory()||stat.isSymbolicLink()||(await realpath(p))!==p)throw Error('Vault export folder is not a direct local directory')
 return {path:p,dev:stat.dev,ino:stat.ino,birth:stat.birthtimeMs}
}
export async function exportNote(store,grant,id,confirmed=false,rev){
 approval({confirmed});if(!uuid.test(id||''))throw Error('Invalid note ID')
 grant=typeof grant==='string'?await vaultGrant(grant):grant
 return store.locked(async()=>{
  const s=await store.snapshot()
  if(!s.settings.recording)throw Error('Recording is off; export not authorized');currentConsent(s,rev)
  const n=s.notes.find(n=>n.id===id)
  if(!n||!/^ahq-(?:done|reference)-[0-9a-f-]{36}\.md$/.test(n.file))throw Error('No exportable note')
  const next=await vaultGrant(grant.path)
  if(next.dev!==grant.dev||next.ino!==grant.ino||next.birth!==grant.birth)throw Error('Export folder changed')
  if(n.task){
   if(!uuid.test(n.task))throw Error('Invalid linked card')
   const target=join(grant.path,'ahq-task-'+n.task+'.md'), content='# Kanban task '+n.task+'\n\nSource: OpenCode HQ local board.\n'
   try{await fileExclusive(target,content)}catch(e){if(e.code!=='EEXIST')throw e;const st=await lstat(target);if(!st.isFile()||st.isSymbolicLink()||st.size>1000||(await readFile(target,'utf8'))!==content)throw Error('Existing linked note differs; no overwrite')}
  }
  await fileExclusive(join(grant.path,n.file),n.markdown)
  return {file:n.file}
 })
}
