// OpenClaw native browser adapter; no credentials, internal databases or hidden directory reads.
export const HQ_ID='agentic-workflow-hq-openclaw'
const VERSION='1.0.3',PRIVACY=1
const cleanId=v=>typeof v==='string'&&/^[a-zA-Z0-9._:-]{1,120}$/.test(v)?v:null
const seq=v=>Array.isArray(v)?v:[]
const now=()=>Math.floor(Date.now()/1000)
const clone=v=>JSON.parse(JSON.stringify(v))
export function maskText(host,v,limit=8000){
  let text=String(v??'').slice(0,limit*2)
  text=text.replace(/-----BEGIN ((?:[A-Z0-9]+ )*PRIVATE KEY)-----[\s\S]*?(?:-----END \1-----|$)/gi,'[redacted key]').replace(/\b(?:sk-[\w-]{12,}|gh[pousr]_[\w]{12,}|github_pat_[\w_]{12,}|AKIA[A-Z0-9]{16}|Bearer\s+\S+)\b/gi,'[redacted credential]').replace(/"(?:api[_-]?key|token|password|secret)"\s*:\s*"(?:[^"\\]|\\[\s\S])*(?:"|\\?$)/gi,'"credential":"[redacted credential]"').replace(/\b(?:api[_-]?key|token|password|secret)\s*[:=]\s*[^\s,;]+/gi,'[redacted credential]').replace(/\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi,'[redacted email]').replace(/\b[A-Z]:[\\/]+Users[\\/]+[^\\/\s]+/gi,'[redacted user path]')
  try{if(typeof host.redact==='function')text=host.redact(text)}catch{return '[unavailable]'}
  return String(text).slice(0,limit)
}
const missingWorkboard=e=>/unknown method|method not found|method is not registered|not implemented|workboard.*(?:disabled|not enabled)/i.test(String(e?.message||e))
const safeStatus=new Set(['triage','backlog','todo','scheduled','ready','running','review','blocked','done'])
export async function readWorkboard(host,guard=()=>{}){
  const cards=[],seen=new Set();let after,revision
  for(let page=0;page<5;page++){
    guard();const r=await host.request('workboard.cards.list',{boardId:'default',limit:100,...(after?{after}:{})});guard()
    if(!r||!Array.isArray(r.cards)||r.cards.length>100||!['number','string'].includes(typeof r.revision)&&page===0)throw Error('Workboard snapshot incomplete')
    if(page===0)revision=r.revision
    else if(r.revision!==undefined&&r.revision!==revision)throw Error('Workboard revision changed during paging')
    for(const c of r.cards){if(!cleanId(c?.id)||seen.has(c.id)||!safeStatus.has(c.status))throw Error('Workboard snapshot invalid');seen.add(c.id);cards.push(c)}
    if(!r.nextCursor){
      if(page>0){const checked=await host.request('workboard.cards.list',{boardId:'default',limit:100,sinceRevision:revision});guard();if(!checked||checked.revision!==revision||checked.unchanged!==true&&!Array.isArray(checked.cards))throw Error('Workboard revision could not be confirmed after paging')}
      return {source:'native',cards,revision}
    }
    const next=JSON.stringify(r.nextCursor);if(next===JSON.stringify(after))throw Error('Workboard cursor did not advance')
    after=r.nextCursor
  }
  throw Error('Workboard exceeds the 500-card snapshot limit; evidence unavailable')
}
function numeric(x){return typeof x==='number'&&Number.isFinite(x)&&x>=0}
const tokenRow=s=>({input:numeric(s?.inputTokens)?s.inputTokens:0,output:numeric(s?.outputTokens)?s.outputTokens:0,cached:0,calls:0,reasoning:0,cost:0,known:numeric(s?.inputTokens)&&numeric(s?.outputTokens)})
export function projectOffice(agentRows,snapshot,board,scopeId,mask=x=>String(x??'')){
  const agents=seq(agentRows).filter(a=>cleanId(a?.id)&&a.kind!=='system'&&(!scopeId||a.id===scopeId)).slice(0,40)
  const allowed=new Set(agents.map(a=>a.id)),rows=seq(snapshot?.result?.sessions).filter(s=>allowed.has(s?.agentId)&&typeof s.key==='string'&&s.key&&!s.incognito&&!s.isDock&&!s.archived)
  const visible=seq(board?.cards).filter(c=>c.agentId&&allowed.has(c.agentId))
  const state=agents.map(a=>{
    const sessions=rows.filter(s=>s.agentId===a.id).sort((x,y)=>(y.updatedAt||0)-(x.updatedAt||0)),latest=sessions.find(s=>s.hasActiveRun===true)||sessions[0]
    const known=snapshot&&!snapshot.loading&&!snapshot.error&&snapshot.result&&(snapshot.result.hasMore===false||Number.isInteger(snapshot.result.totalCount)&&snapshot.result.totalCount===seq(snapshot.result.sessions).length)
    const active=sessions.some(s=>s.hasActiveRun===true)
    const blocked=visible.some(c=>c.agentId===a.id&&c.status==='blocked')
    const idle=known&&sessions.length>0&&sessions.every(s=>s.hasActiveRun===false)
    const status=active?'working':blocked?'blocked':idle?'idle':'unknown'
    const tokens=tokenRow(latest)
    return {profile:a.id,name:mask(a.name||a.identity?.name||a.id,80),status,activity:active?'Native session active':blocked?'Workboard card blocked':idle?'No active run reported':'Activity unknown',attention:blocked?{waiting:'Blocked card'}:{},tokens,tokenKnown:tokens.known}
  })
  return {state,rows,visible}
}
const emptyBrain=()=>({settings:{enabled:false,agents:[],readers:[],titles:false},records:[],imports:[],baseline:[],episodes:[],generation:0})
const stableId=v=>{let a=2166136261,b=0x9e3779b9;for(const c of v){a=Math.imul(a^c.charCodeAt(0),16777619);b=Math.imul(b^c.charCodeAt(0),2246822519)}return (a>>>0).toString(16).padStart(8,'0')+(b>>>0).toString(16).padStart(8,'0')}
export function createAdapter(host,{onPrivacyLoss=()=>{},onBoardChange=()=>{}}={}){
  const scopeId=host.agents?.scopeId??null,recovery=host.recoveryStorage
  let stopped=false,sessionSnapshot=null,board=null,boardBusy=null,boardVersion=0,lastRecap=0,observation=null,dirty=false
  const off=[],prefs=new Map(),callbacks=new Set(),recaps=new Map()
  // A private view populated as an administrator must retire synchronously on downgrade.
  const mountedAsOwner=host.connection?.canAdmin===true&&host.connection?.canWrite===true&&!scopeId
  const current=()=>{
    if(stopped||host.signal?.aborted||!host.connection?.connected||!host.connection?.canRead||(host.agents?.scopeId??null)!==scopeId)return false
    if(mountedAsOwner&&(host.connection.canAdmin!==true||host.connection.canWrite!==true))return false
    if(recovery){try{recovery.assertCurrent()}catch{return false}}
    return true
  }
  const guard=()=>{if(!current())throw Error('authority unavailable or connection changed')}
  const owner=()=>current()&&host.connection?.canAdmin===true&&host.connection?.canWrite===true&&!scopeId
  const mask=(v,n)=>maskText(host,v,n)
  const nativeBrainKey='agentic-hq-workboard-brain-v1'
  const readNativeBrain=()=>{if(!owner()||!recovery)throw Error('Account-bound recovery unavailable');recovery.assertCurrent();const raw=recovery.getItem(nativeBrainKey);const b=raw?JSON.parse(raw):emptyBrain();if(!b?.settings||!Array.isArray(b.records)||!Array.isArray(b.imports)||!Array.isArray(b.baseline))throw Error('Local recording unavailable');if(!Array.isArray(b.episodes))b.episodes=[];if(!Number.isSafeInteger(b.generation))b.generation=0;return b}
  const writeNativeBrain=b=>{if(!owner()||!recovery)throw Error('Recording unavailable');recovery.assertCurrent();const text=JSON.stringify(b);if(text.length>400000)throw Error('Recovery store limit');recovery.setItem(nativeBrainKey,text)}
  const projection=()=>projectOffice(host.agents?.rows,sessionSnapshot,board,scopeId,mask)
  const agents=()=>projection().state.map(a=>a.profile)
  const invoke=async(action,payload={})=>{
    guard();if(!owner())throw Error('Private administrator authority required')
    const r=await host.request('plugins.sessionAction',{pluginId:HQ_ID,actionId:action,payload});guard()
    if(r?.ok!==true)throw Error(typeof r?.error==='string'?r.error:'Local board unavailable')
    return r.result
  }
  const nativeVisible=()=>projection().visible
  const closureEvent=c=>{
    // Workboard cards carry bounded recent events; same-lane moves are not closures.
    const e=seq(c.events).findLast(x=>cleanId(x?.id)&&x.toStatus==='done'&&(x.kind==='created'||x.kind==='moved'&&x.fromStatus&&x.fromStatus!=='done'))
    return e||null
  }
  const closureId=c=>closureEvent(c)?.id||null
  const confirmationStamp=(b,c)=>stableId(JSON.stringify([b.generation,board.revision,c.updatedAt??null,closureId(c)]))
  function pendingNative(b,visible=nativeVisible()){
    if(!b.settings.enabled)return []
    const cards=new Map(visible.filter(c=>c.status==='done'&&b.settings.agents.includes(c.agentId)).map(c=>[c.id,c]))
    return b.episodes.flatMap(e=>{
      const c=cards.get(e.task),closure=c&&closureId(c)
      if(!e.eligible||!c||c.agentId!==e.agent||closure&&e.closure&&closure!==e.closure||b.records.some(r=>r.id===e.id))return []
      return [{id:e.id,task:e.task,agent:e.agent,title:b.settings.titles?mask(c.title,180):undefined,stamp:confirmationStamp(b,c)}]
    })
  }
  function nativeBrainSnapshot(b){
    const ids=agents(),visible=nativeVisible(),settings={...b.settings,agents:seq(b.settings.agents).filter(id=>ids.includes(id)),readers:[]}
    // Preserve pre-1.0.1 observations in recovery, but do not show/export them as accepted.
    const records=settings.enabled?b.records.filter(r=>r.ownerConfirmed===true&&settings.agents.includes(r.agent)&&visible.some(c=>c.id===r.task&&c.agentId===r.agent)).map(r=>({...r,title:settings.titles?r.title:undefined})):[]
    const legacyCount=settings.enabled?b.records.filter(r=>r.ownerConfirmed!==true&&settings.agents.includes(r.agent)&&visible.some(c=>c.id===r.task&&c.agentId===r.agent)).length:0
    return {available:true,enabled:settings.enabled,board:'native',agents:ids,settings,records,pending:pendingNative(b,visible),legacyCount,links:[],imports:settings.enabled?b.imports.map(r=>({...r,title:mask(r.title,180),text:mask(r.text)})):[],durable:false}
  }
  function syncNative(b,{backfill=false,configure=false}={}){
    if(!b.settings.enabled)return nativeBrainSnapshot(b)
    const episodes=new Map(b.episodes.map(e=>[e.task,e])),baseline=new Set(b.baseline)
    for(const c of nativeVisible()){
      if(c.status!=='done'){episodes.delete(c.id);baseline.delete(c.id);continue}
      if(!b.settings.agents.includes(c.agentId))continue
      const prev=episodes.get(c.id),eventInfo=closureEvent(c),closure=eventInfo?.id||null
      // A bounded native history may omit the original closure. Only a provably later
      // dated transition, not late metadata for the same Done, starts a new episode.
      const laterDated=!prev?.closure&&Number.isFinite(prev?.observedAt)&&Number.isFinite(eventInfo?.at)&&eventInfo.at>prev.observedAt
      const nextEpisode=prev&&closure&&(prev.closure?prev.closure!==closure:laterDated)
      if(!prev||nextEpisode){
        const event=closure||String(board.revision),id='note-'+stableId(c.id+'|'+c.agentId+'|'+event)
        episodes.set(c.id,{id,task:c.id,agent:c.agentId,closure,event,observedAt:Number.isFinite(c.updatedAt)?c.updatedAt:null,time:now(),eligible:backfill||!configure&&(!baseline.has(c.id)||!!nextEpisode)})
      }else if(prev.agent===c.agentId){
        if(closure&&!prev.closure)prev.closure=closure
        if(!closure&&Number.isFinite(c.updatedAt))prev.observedAt=Math.max(prev.observedAt??0,c.updatedAt)
        if(backfill)prev.eligible=true
      }
      baseline.add(c.id)
    }
    if(baseline.size>500)throw Error('Native Workboard observation limit reached; existing data preserved')
    b.episodes=[...episodes.values()];b.baseline=[...baseline];writeNativeBrain(b);return nativeBrainSnapshot(b)
  }
  function acceptNative(b,body){
    if(body?.confirmed!==true)throw Error('Owner confirmation required')
    const p=pendingNative(b).find(x=>x.id===body.id&&x.stamp===body.stamp)
    if(!p)throw Error('Native Workboard confirmation expired; sync and review the current card')
    if(b.records.length>=100)throw Error('Browser Brain completion limit reached')
    const e=b.episodes.find(x=>x.id===p.id)
    b.records.push({id:e.id,task:e.task,agent:e.agent,project:'Default Workboard',source:'native',...(p.title!==undefined?{title:p.title}:{}),ownerConfirmed:true,provenance:'Owner-confirmed native Workboard Done (not proof of run)',status:'done',event:e.event,run:null,time:e.time})
    writeNativeBrain(b);return nativeBrainSnapshot(b)
  }
  async function refreshBoard(notify=true){
    guard()
    if(boardBusy){dirty=true;return boardBusy}
    boardBusy=(async()=>{
      let next=null
      try{next=await readWorkboard(host,guard)}
      catch(e){if(missingWorkboard(e)&&owner()){try{next=await invoke('board.read')}catch{next=null}}}
      guard()
      if(next?.source==='local'&&(!Array.isArray(next.cards)||!Number.isInteger(next.revision)))next=null
      const changed=String(board?.source)+'|'+String(board?.revision)!==String(next?.source)+'|'+String(next?.revision)
      board=next;boardVersion++
      if(changed&&notify){onBoardChange();for(const cb of callbacks)cb()}
      return board
    })()
    try{return await boardBusy}finally{boardBusy=null;if(dirty&&current()){dirty=false;void refreshBoard().catch(()=>{})}}
  }
  function invalidate(){if(stopped)return;if(!current()){stop();onPrivacyLoss()}}
  function start(){
    guard()
    if(typeof host.subscribe==='function')off.push(host.subscribe(invalidate))
    if(typeof host.onEvent==='function')off.push(host.onEvent('plugin.workboard.changed',()=>{if(current())void refreshBoard().catch(()=>{})}))
    if(typeof host.sessions?.observe==='function'){
      observation=host.sessions.observe({...(scopeId?{agentId:scopeId}:{}),configuredAgentsOnly:true,excludeDock:true,includeGlobal:false,includeUnknown:false,includeDerivedTitles:false,includeLastMessage:false,limit:100},s=>{
        if(!current())return
        const previous=sessionSnapshot
        sessionSnapshot=s?.error||!s?.result?null:s
        // Avoid retaining revoked/unavailable session titles.
        if(previous?.result&&(!sessionSnapshot||previous.result.sessions.some(p=>!sessionSnapshot.result.sessions.some(n=>n.key===p.key&&n.agentId===p.agentId))))for(const cb of callbacks)cb()
      })
    }
    void refreshBoard().catch(()=>{})
  }
  function stop(){if(stopped)return;stopped=true;for(const f of off)f?.();observation?.dispose?.();callbacks.clear();sessionSnapshot=null;board=null;prefs.clear();recaps.clear()}
  const state=()=>{guard();const p=projection();return{version:VERSION,privacy:PRIVACY,now:now(),agents:p.state,full:p.state.map(a=>a.profile),manage:[],today:{partial:true,input:0,output:0,cached:0,calls:0},workflow:!!board,recap:!!board}}
  const desk=(id,selected)=>{
    guard();const p=projection(),a=p.state.find(a=>a.profile===id)
    if(!a)throw Error('Unknown agent')
    const rows=p.rows.filter(s=>s.agentId===id).sort((x,y)=>(y.updatedAt||0)-(x.updatedAt||0))
    const row=selected?rows.find(s=>s.key===selected):rows.find(s=>s.hasActiveRun===true)||rows[0]
    if(selected&&!row)throw Error('Session not in the recent list')
    const card=p.visible.filter(c=>c.agentId===id).sort((x,y)=>(y.updatedAt||0)-(x.updatedAt||0)).slice(0,12)
    const recent=r=>numeric(r.updatedAt)?Math.floor(r.updatedAt/1000):null
    const title=r=>mask(r.displayName||r.label||r.derivedTitle||'Native session',100)
    return {privacy:PRIVACY,now:now(),agent:a,full:true,role:'Native configured agent',session:row?{key:row.key,title:title(row),model:mask(row.activeModel||row.model||'',100),tokens:tokenRow(row)}:null,
      sessions:rows.slice(0,20).map(r=>({key:r.key,title:title(r),last:recent(r)})),feed:[],rounds:{items:[],total:0},chain:{cards:card.map((c,i)=>({id:c.id,title:mask(c.title,180),assignee:id,status:c.status,current:i===0&&c.status==='running'})),branches:false,more:false},todos:[],cards:[],problems:[],note:'Native card and session metadata only; no transcript inspection.',progress:null,attention:{rows:a.status==='blocked'?[{kind:'waiting'}]:[]}}
  }
  async function brain(path,body){
    guard();if(!owner()||!board)return{available:false,enabled:false,records:[],links:[],imports:[]}
    if(board.source==='local'){
      const a={'':'brain.read','/sync':'brain.read','/settings':'brain.configure','/import':'brain.import','/erase':'brain.erase'}[path]
      if(!a)throw Error('Unsupported local Brain operation')
      return invoke(a,body||{})
    }
    if(!recovery)return{available:false,enabled:false,records:[],links:[],imports:[]}
    if(path==='/accept-native')while(boardBusy){await boardBusy;guard()}
    if(['','/sync','/settings','/import','/accept-native'].includes(path)){await refreshBoard(false);guard();if(board?.source!=='native')throw Error('Board source changed')}
    const b=readNativeBrain()
    if(path==='')return nativeBrainSnapshot(b)
    if(path==='/sync')return syncNative(b)
    if(path==='/accept-native')return acceptNative(b,body)
    if(path==='/settings'){
      if(body?.enabled===false){b.settings.enabled=false;b.generation++;for(const e of b.episodes)e.eligible=false;writeNativeBrain(b);return nativeBrainSnapshot(b)}
      const selected=seq(body?.agents).filter(id=>agents().includes(id))
      if(body?.enabled!==true||selected.length!==seq(body?.agents).length)throw Error('Invalid recording selection')
      b.settings={enabled:true,agents:[...new Set(selected)],readers:[],titles:body.titles===true}
      b.generation++
      for(const e of b.episodes)if(!selected.includes(e.agent))e.eligible=false
      return syncNative(b,{backfill:body.backfill===true,configure:true})
    }
    if(path==='/import'){
      if(!b.settings.enabled||body?.confirmed!==true||typeof body.text!=='string'||!body.text||body.text.length>16000)throw Error('Explicit note confirmation required')
      const title=mask(body.title,180),text=mask(body.text,16000)
      if(text.length>8000)throw Error('Note exceeds the 8,000-character masked copy limit; nothing imported')
      const id='import-'+stableId(title+'\0'+text)
      if(!b.imports.some(x=>x.id===id)){if(b.imports.length>=40)throw Error('Browser Brain import limit reached');b.imports.push({id,title,text,related:null})}
      writeNativeBrain(b);return nativeBrainSnapshot(b)
    }
    if(path==='/erase'&&body?.confirmed===true){const cleared={...emptyBrain(),generation:b.generation+1};writeNativeBrain(cleared);return nativeBrainSnapshot(cleared)}
    throw Error('Unsupported Brain operation')
  }
  const rest=async(path,options={})=>{
    guard()
    if(path==='/state')return state()
    if(path.startsWith('/desk/')){const u=new URL(path,'https://fixture.invalid');return desk(decodeURIComponent(u.pathname.slice(6)),u.searchParams.get('session'))}
    if(path==='/agentic-brain/accept-native'&&options.method!=='POST')throw Error('Owner confirmation required')
    if(path.startsWith('/agentic-brain'))return brain(path.slice('/agentic-brain'.length),options.body)
    if(path==='/workflow'){
      if(!board)return{available:false}
      const p=projection()
      return{available:true,decision:null,quiet:null,receipts:null,collisions:null,rehearsal:p.state.map(a=>({desk:a.name,ready:p.visible.filter(c=>c.agentId===a.profile&&c.status==='ready').length,running:p.visible.filter(c=>c.agentId===a.profile&&c.status==='running').length,review:p.visible.filter(c=>c.agentId===a.profile&&c.status==='review').length}))}
    }
    if(path.startsWith('/recap')){
      if(!board)return{available:false}
      const p=projection(),done=p.visible.filter(c=>c.status==='done').map(c=>c.id),cursor='r'+(++lastRecap),prior=recaps.get(new URL(path,'https://fixture.invalid').searchParams.get('since'));recaps.set(cursor,new Set(done));while(recaps.size>8)recaps.delete(recaps.keys().next().value)
      return{available:true,baseline:!prior,finished:prior?done.filter(id=>!prior.has(id)).length:0,waiting:p.state.filter(a=>a.status==='blocked').length,stuck:0,cursor,partial:true}
    }
    throw Error('Unsupported OpenClaw operation')
  }
  const bridge={
    pluginDecisions:{get:()=>({kanban:!!board})},notify:({message,kind})=>host.ui?.showToast?.({message,placement:'action',severity:kind==='error'?'error':'info'}),
    request:()=>Promise.reject(Error('Host mutation unavailable'))
  }
  function openSession(id,selected){
    guard();const p=projection(),rows=p.rows.filter(s=>s.agentId===id),row=selected?rows.find(s=>s.key===selected):rows.find(s=>s.hasActiveRun===true)||rows.sort((a,b)=>(b.updatedAt||0)-(a.updatedAt||0))[0]
    if(row)host.sessions.open({sessionKey:row.key,agentId:row.agentId})
    else bridge.notify({kind:'error',message:'No currently authorized session to open.'})
  }
  const boardSnapshot=async()=>{await refreshBoard();guard();return board?{...board,cards:board.cards.filter(c=>!scopeId||c.agentId===scopeId),agents:agents()}:null}
  const boardMutate=async payload=>{guard();if(board?.source!=='local')throw Error('Only the local fallback board can be edited here');const next=await invoke('board.mutate',payload);guard();board=next;return boardSnapshot()}
  const openNativeBoard=()=>{guard();if(board?.source!=='native')return false;const base=String(host.basePath||'').replace(/\/$/,'');const target=new URL((base.startsWith('/')&&!base.startsWith('//')?base:'')+'/workboard/default',window.location.href);if(target.origin!==window.location.origin)throw Error('Native board origin mismatch');window.location.assign(target.href);return true}
  const download=file=>{guard();if(!owner()||!/^ahq-[a-z0-9-]+\.md$/.test(file?.name)||typeof file.text!=='string')return;const url=URL.createObjectURL(new Blob([file.text],{type:'text/markdown;charset=utf-8'})),a=document.createElement('a');a.href=url;a.download=file.name;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000)}
  return {start,stop,current,refreshBoard,boardSnapshot,boardMutate,openNativeBoard,ctx:{rest,hostBridge:bridge,isCurrent:current,canRecord:()=>owner()&&!!board&&(board.source==='local'||!!recovery),mask,download,openSession,boardSnapshot,boardMutate,openNativeBoard,onEvent:(_e,fn)=>{callbacks.add(fn);return()=>callbacks.delete(fn)},storage:{get:(k,d)=>prefs.has(k)?prefs.get(k):d,set:(k,v)=>prefs.set(k,v)},os:{openExternal:url=>{guard();const u=new URL(url);if(u.protocol==='https:'&&['www.youtube.com','www.tradingview.com','www.youtube-nocookie.com','policies.google.com'].includes(u.hostname))window.open(u.href,'_blank','noopener,noreferrer')}}}}
}
