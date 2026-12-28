const LANES = Object.freeze([
  ['triage','Triage'],['backlog','Backlog'],['ready','Ready'],['running','Running'],
  ['blocked','Blocked'],['review','Review'],['done','Done'],['archived','Archived'],
])
const openLanes = new Set(LANES.slice(0,6).map(x => x[0]))
const statuses = new Set(['working','blocked','idle','away','unknown'])
const LIMIT = Object.freeze({cards:300, notes:600, actors:16, body:8000, history:500})

function fresh() {
  return {version:1, revision:0, recordingEpoch:0, next:1, recording:false, cards:[], notes:[], agents:[], prefs:{}}
}
function safeText(value,limit,required=false) {
  if (value == null) value=''
  if (typeof value!=='string') throw Error('Text expected')
  const s=value.replace(/\r\n?/g,'\n').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g,'').trim()
  if (s.length>limit) throw Error('Text exceeds '+limit+' characters')
  if (!s && required) throw Error('This field is required')
  return s
}
function single(v,n,required=false){return safeText(v,n,required).replace(/\n/g,' ')}
function mask(v) {
  // Match the same PEM type at the end; a cut-off paste is redacted through EOF.
  return v.replace(/-----BEGIN ((?:[^-\r\n]+ )?PRIVATE KEY)-----[\s\S]*?(?:-----END \1-----|(?![\s\S]))/g,'[redacted private key]')
    .replace(/("(?:api[_-]?key|token|secret|password)"\s*:\s*")(?:\\[\s\S]|[^"\\])*(")/gi,'$1[redacted]$2')
    .replace(/\b(Bearer\s+)[^\s,;]+/gi,'$1[redacted]')
    .replace(/\b(?:sk-[\w-]{12,}|gh[pousr]_[\w-]{10,}|github_pat_[\w-]{10,}|AKIA[A-Z0-9]{16})\b/g,'[redacted token]')
    .replace(/((?:api[_-]?key|token|secret|password)\s*[:=]\s*)[^\n]+/gi,'$1[redacted]')
}
function referenceText(value) {
  if(typeof value!=='string')throw Error('Text expected')
  if(value.length>LIMIT.body)throw Error('Text exceeds 8000 characters')
  const clean=mask(value.replace(/\r\n?/g,'\n').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g,''))
  if(!clean.trim())throw Error('This field is required')
  if(clean.length>LIMIT.body)throw Error('Masked text exceeds 8000 characters; choose a smaller note')
  return clean
}
function clone(value){return structuredClone(value)}
const cardID = n => 'HQ-'+String(n).padStart(4,'0')
function pickCard(state,id) {
  const card=state.cards.find(c=>c.id===id)
  if(!card)throw Error('Unknown card')
  return card
}
function dependencies(state,card,ids) {
  if(!Array.isArray(ids)||ids.length>32||ids.some(x=>typeof x!=='string'))throw Error('Provide up to 32 task IDs')
  const result=[...new Set(ids)]
  function reaches(id,seen) {
    if(id===card.id)return true
    if(seen.has(id))return false
    seen.add(id)
    return pickCard(state,id).depends.some(k=>reaches(k,seen))
  }
  for(const id of result) {
    if(pickCard(state,id).lane==='archived')throw Error('An archived card cannot be added as a dependency')
    if(reaches(id,new Set()))throw Error('Dependencies must be acyclic')
  }
  return result
}
function ready(state,card) {
  return card.depends.every(id=>{const d=pickCard(state,id);return d.lane==='done'||(d.lane==='archived'&&d.archivedFrom==='done')})
}
function audited(card,action,at,detail='') {
  if(card.history.length>=LIMIT.history)throw Error('History limit reached; export the history before creating a new card')
  card.rev++
  card.updated=at
  card.history.push({revision:card.rev,action,at,detail})
}
function markdown(note) {
  const fenced = v=>String(v||'').split('\n').map(line=>'    '+line).join('\n')
  if (note.kind==='reference')
    return '# Selected reference\n\nName: '+fenced(note.title).trimStart().replace(/[<>&*\x5b\x5d`]/g,' ')+'\n\n'+fenced(note.body)+'\n'
  let out='---\nid: '+JSON.stringify(note.id)+'\ntask: '+JSON.stringify(note.card)+'\nrevision: '+note.revision+'\nclosed_at: '+JSON.stringify(note.at)+'\nsource: owner-confirmed-local-kanban\n---\n\n'
  out+='# '+note.card+' completion\n\n### Task\n\n'+fenced(note.title)+'\n\n### Assignee (recorded board label, not verified execution)\n\n'+fenced(note.assignee||'Unassigned')+'\n\n### Completion evidence\n\n'+fenced(note.evidence)+'\n'
  if(note.links.length)out+='\n### Related cards\n\n'+note.links.map(id=>'- [['+id+']]').join('\n')+'\n'
  if(note.references.length)out+='\n### Selected reference copies\n\n'+note.references.map(id=>'- [['+id+']]').join('\n')+'\n'
  return out
}
function applyCommand(current, cmd, at=new Date().toISOString()) {
  if (!current||current.version!==1||!cmd||typeof cmd!=='object') throw Error('Unsupported state or change')
  if (!Number.isSafeInteger(cmd.expected)||current.revision!==cmd.expected) throw Error('Board changed in another view. Refresh and try again.')
  const s=clone(current)
  const op=cmd.op
  if(op==='prefs') {
    const allowed={'share-private':'boolean','office-tour-v1':'boolean','arcade-sound':'boolean','ping-pong-tips':'boolean','office-visual-quality-v1':'string','office-camera-yaw-v1':'number','orbital-best':'number'}
    if(!Object.hasOwn(allowed,cmd.key)||typeof cmd.value!==allowed[cmd.key])throw Error('Unknown preference')
    if(typeof cmd.value==='number'&&(!Number.isFinite(cmd.value)||Math.abs(cmd.value)>1e10))throw Error('Invalid preference')
    if(typeof cmd.value==='string'&&!['low','balanced','high'].includes(cmd.value))throw Error('Invalid quality preference')
    s.prefs[cmd.key]=cmd.value
  } else if(op==='recording') {
    if (typeof cmd.value!=='boolean')throw Error('A recording choice is required')
    if(s.recording!==cmd.value)s.recordingEpoch=(s.recordingEpoch??0)+1
    s.recording=cmd.value
  } else if(op==='reference') {
    if (!s.recording || cmd.confirm!==true)throw Error('Enable Brain and review the selected copy first')
    if(s.notes.length>=LIMIT.notes)throw Error('Brain storage limit reached')
    const title=single(cmd.name,160,true)
    if(!/\.md$/i.test(title)||/[\\/]/.test(title))throw Error('Select one Markdown file')
    const body=referenceText(cmd.body)
    if(cmd.recordingEpoch!==undefined && cmd.recordingEpoch!==(s.recordingEpoch??0))throw Error('Recording permission changed; select the note again')
    if(s.notes.some(n=>n.kind==='reference'&&n.title===title&&n.body===body))throw Error('This note copy already exists')
    s.notes.push({id:'HQ-reference-'+(s.revision+1),kind:'reference',title,body,at})
  } else if(op==='agent') {
    if(s.agents.length>=LIMIT.actors)throw Error('Desk limit reached')
    const name=single(cmd.name,64,true)
    if(s.agents.some(a=>a.name.toLowerCase()===name.toLowerCase()))throw Error('Desk label already exists')
    s.agents.push({id:'desk-'+(s.revision+1),name,status:'unknown'})
  } else if(op==='desk-status') {
    const a=s.agents.find(x=>x.id===cmd.id)
    if(!a||!statuses.has(cmd.status))throw Error('Unknown desk or status')
    a.status=cmd.status
  } else if (op==='create') {
    if(s.cards.length>=LIMIT.cards)throw Error('Card limit reached')
    const c={id:cardID(s.next++),rev:0,lane:'backlog',title:single(cmd.title,180,true),body:safeText(cmd.body,LIMIT.body),
      assignee:single(cmd.assignee,64),priority:single(cmd.priority||'Normal',32),created:at,updated:at,depends:[],references:[],history:[]}
    audited(c,'created',at)
    s.cards.push(c)
  } else {
    const c=pickCard(s,cmd.id)
    if(!Number.isSafeInteger(cmd.cardRev)||c.rev!==cmd.cardRev)throw Error('This card changed; reopen its details')
    if (op==='edit') {
      if(!openLanes.has(c.lane))throw Error('Reopen before editing')
      c.title=single(cmd.title,180,true)
      c.body=safeText(cmd.body,LIMIT.body)
      c.assignee=single(cmd.assignee,64)
      c.priority=single(cmd.priority||'Normal',32)
      c.depends=dependencies(s,c,cmd.depends||[])
      if ((c.lane==='running'||c.lane==='review') && !c.assignee)throw Error('A worker label is required in this lane')
      if (['ready','running','review'].includes(c.lane) && !ready(s,c))throw Error('Move to Backlog or Blocked before adding unfinished dependencies')
      audited(c,'edited',at)
    } else if (op==='move') {
      if(!openLanes.has(c.lane)||!openLanes.has(cmd.lane)||c.lane===cmd.lane)throw Error('Use Close, Reopen or Archive for those transitions')
      if(['ready','running','review'].includes(cmd.lane) && !ready(s,c))throw Error('Complete dependencies before moving into '+cmd.lane)
      if(['running','review'].includes(cmd.lane)&&!c.assignee)throw Error('Assign this card first')
      const before=c.lane
      c.lane=cmd.lane
      audited(c,'moved',at,before+' → '+c.lane)
    } else if (op==='close') {
      if(c.lane!=='review'||cmd.confirm!==true||!ready(s,c))throw Error('Move to Review, complete dependencies, and explicitly confirm closure')
      const evidence=mask(safeText(cmd.evidence,LIMIT.body,true))
      if(s.recording&&s.notes.length>=LIMIT.notes)throw Error('Brain storage limit reached; disable recording to close without a note')
      c.lane='done'
      audited(c,'closed',at,evidence)
      if(s.recording){
        s.notes.push({id:c.id+'-r'+c.rev,kind:'completion',title:mask(c.title),card:c.id,revision:c.rev,assignee:mask(c.assignee),evidence,at,links:[...c.depends],references:[...c.references]})
      }
    } else if(op==='reopen'){
      if(!['done','archived'].includes(c.lane))throw Error('Only Done or Archived cards can reopen')
      const dependents=s.cards.filter(other=>['ready','running','review','done'].includes(other.lane)&&other.depends.includes(c.id))
      if(dependents.length)throw Error('Reopen or move dependent cards first: '+dependents.map(x=>x.id).join(', '))
      c.lane='backlog'
      audited(c,'reopened',at)
    } else if(op==='archive'){
      if(c.lane!=='done' && !openLanes.has(c.lane))throw Error('Already archived')
      if(c.lane!=='done'&&s.cards.some(other=>other.lane!=='archived'&&other.depends.includes(c.id)))throw Error('Other cards still depend on this unfinished card')
      c.archivedFrom=c.lane;c.lane='archived';audited(c,'archived',at)
    } else if(op==='link'){
      if(!openLanes.has(c.lane))throw Error('Reopen before linking')
      const n=s.notes.find(x=>x.id===cmd.note&&x.kind==='reference')
      if(!s.recording||!n)throw Error('Selected reference unavailable')
      if(c.references.includes(n.id))throw Error('Reference already linked')
      if(c.references.length>=32)throw Error('Reference limit reached')
      c.references.push(n.id);audited(c,'reference linked',at,n.id)
    } else throw Error('Unknown board change')
  }
  s.revision++
  return s
}

function allowedOrigin(loc) {
  if(loc.protocol==='dsh-app:'&&loc.hostname==='app')return true
  return ['http:','https:'].includes(loc.protocol)&&['localhost','127.0.0.1','[::1]'].includes(loc.hostname)
}
function openLedger(idb, namespace='native') {
  if(!idb)throw Error('Durable browser storage is unavailable')
  const result = new Promise((resolve,reject)=>{
    const request=idb.open('dsh-agentic-hq-v1-'+namespace,1)
    request.onupgradeneeded=()=>{request.result.createObjectStore('ledger')}
    request.onsuccess=()=>resolve(request.result)
    request.onerror=()=>reject(Error('Local ledger could not be opened'))
    request.onblocked=()=>reject(Error('Close another version of HQ and retry'))
  })
  let closed=false
  function transaction(mode,change) {
    return result.then(db=>new Promise((resolve,reject)=>{
      if(closed){reject(Error('HQ panel closed'));return}
      const tx=db.transaction('ledger',mode)
      const store=tx.objectStore('ledger')
      const read=store.get('board')
      let next, err
      read.onsuccess=()=>{
        try {
          const value=read.result??fresh()
          if(value.version!==1)throw Error('Unknown local ledger version')
          next=change?applyCommand(value,change):value
          if(change)store.put(next,'board')
        } catch(e){err=e;tx.abort()}
      }
      tx.oncomplete=()=>resolve(next)
      tx.onabort=()=>reject(err||Error('Local ledger transaction did not commit'))
      tx.onerror=()=>{err??=Error('Local storage failed; changes were not committed')}
    }))
  }
  return {read:()=>transaction('readonly'),dispatch:cmd=>transaction('readwrite',cmd),close(){closed=true;void result.then(db=>db.close(),()=>{})}}
}
export { LANES,LIMIT,fresh,safeText,mask,referenceText,ready,markdown,applyCommand,allowedOrigin,openLedger }
