import { mkdirSync, lstatSync, readFileSync, writeFileSync, renameSync, fsyncSync, openSync, closeSync, unlinkSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { randomUUID, createHash } from 'node:crypto'

export const STATUS=['todo','ready','running','review','blocked','done']
const cleanId=v=>typeof v==='string'&&/^[a-zA-Z0-9._:-]{1,120}$/.test(v)?v:null
export function mask(v,limit=8000){
  return String(v??'').slice(0,limit*2).replace(/-----BEGIN ((?:[A-Z0-9]+ )*PRIVATE KEY)-----[\s\S]*?(?:-----END \1-----|$)/gi,'[redacted key]').replace(/\b(?:sk-[\w-]{12,}|gh[pousr]_[\w]{12,}|github_pat_[\w_]{12,}|AKIA[A-Z0-9]{16}|Bearer\s+\S+)\b/gi,'[redacted credential]').replace(/"(?:api[_-]?key|token|password|secret)"\s*:\s*"(?:[^"\\]|\\[\s\S])*(?:"|\\?$)/gi,'"credential":"[redacted credential]"').replace(/\b(?:api[_-]?key|token|password|secret)\s*[:=]\s*[^\s,;]+/gi,'[redacted credential]').replace(/\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi,'[redacted email]').replace(/\b[A-Z]:[\\/]+Users[\\/]+[^\\/\s]+/gi,'[redacted user path]').slice(0,limit)
}
const empty=()=>({schema:1,revision:0,cards:[],brain:{settings:{enabled:false,agents:[],readers:[],titles:false},records:[],imports:[]}})
const fail=message=>{throw new Error(message)}
const check=client=>{
  if(!client||!Array.isArray(client.scopes)||!client.scopes.includes('operator.admin')||typeof client.isSharedGateway!=='function'||client.isSharedGateway()!==false||typeof client.assertCurrent!=='function'||typeof client.allowsAgent!=='function')fail('Private gateway administrator authority required')
  client.assertCurrent()
}
const permitted=(client,id)=>id===null||client.allowsAgent(id)===true
const eligible=(client,id,roster)=>id===null||(!!cleanId(id)&&roster.includes(id)&&permitted(client,id))
const hash=x=>createHash('sha256').update(x).digest('hex').slice(0,32)
const brainRecord=(card,event,settings)=>({id:'note-'+hash(card.id+'|'+event.id),task:card.id,agent:card.agentId,project:'HQ local board',source:'local',title:settings.titles?mask(card.title,180):undefined,provenance:'Owner-confirmed accepted card, not proof of a native run',status:'done',event:event.id,run:null,time:Math.floor(event.at/1000),summary:undefined})
export class BoardStore {
  constructor(stateDir,roster=()=>['main']){
    if(typeof stateDir!=='string'||!stateDir.trim())fail('State directory unavailable')
    this.dir=join(resolve(stateDir),'agentic-workflow-hq-openclaw');this.path=join(this.dir,'board-v1.json');this.roster=roster
  }
  readRaw(){
    let st
    try{st=lstatSync(this.dir)}catch(e){if(e.code==='ENOENT')return empty();throw e}
    if(!st.isDirectory()||st.isSymbolicLink())fail('Unsafe board directory')
    try{st=lstatSync(this.path)}catch(e){if(e.code==='ENOENT')return empty();throw e}
    if(!st.isFile()||st.isSymbolicLink()||st.size>8*1024*1024)fail('Unsafe or oversized board file')
    const data=JSON.parse(readFileSync(this.path,'utf8'))
    if(data?.schema!==1||!Number.isInteger(data.revision)||!Array.isArray(data.cards)||!Array.isArray(data.brain?.records)||!Array.isArray(data.brain?.imports)||!data.brain?.settings)fail('Board data invalid; preserved unchanged')
    return data
  }
  writeRaw(data,assertCurrent){
    const text=JSON.stringify(data)
    if(Buffer.byteLength(text)>8*1024*1024)fail('Board storage limit reached; existing data preserved')
    mkdirSync(this.dir,{recursive:true,mode:0o700})
    const st=lstatSync(this.dir)
    if(!st.isDirectory()||st.isSymbolicLink())fail('Unsafe board directory')
    assertCurrent()
    const tmp=join(this.dir,'board-'+randomUUID()+'.tmp')
    let fd
    try{
      fd=openSync(tmp,'wx',0o600);writeFileSync(fd,text,'utf8');fsyncSync(fd);closeSync(fd);fd=undefined
      assertCurrent();renameSync(tmp,this.path)
    } finally{if(fd!==undefined)closeSync(fd);try{unlinkSync(tmp)}catch{}}
  }
  board(client){
    check(client);const s=this.readRaw(),roster=this.roster().filter(id=>permitted(client,id));check(client)
    const visible=s.cards.filter(c=>permitted(client,c.agentId)),ids=new Set(visible.map(c=>c.id))
    return {source:'local',revision:s.revision,cards:visible.map(c=>{
      const copy=structuredClone(c),filter=arr=>(arr||[]).filter(id=>ids.has(id))
      copy.dependencies=filter(c.dependencies);copy.hiddenDependency=copy.dependencies.length!==(c.dependencies||[]).length
      for(const event of copy.history)for(const snap of [event.before,event.after])if(snap?.dependencies)snap.dependencies=filter(snap.dependencies)
      return copy
    }),agents:roster}
  }
  mutate(client,input){
    check(client);const s=this.readRaw(),roster=this.roster()
    if(input?.revision!==s.revision)fail('Board changed; refresh before saving')
    const op=input.op,card=op==='create'?null:s.cards.find(c=>c.id===input.id)
    if(op!=='create'&&(!card||!permitted(client,card.agentId)))fail('Card unavailable')
    const now=Date.now(),event={id:randomUUID(),at:now,kind:op}
    const fields=()=>{const title=mask(input.title,180).trim(),notes=mask(input.notes,4000),agentId=input.agentId??null
      if(!title)fail('A title is required');if(!eligible(client,agentId,roster))fail('Agent unavailable or not authorized')
      let dependencies=card?.dependencies||[]
      if(Object.hasOwn(input,'dependencies')){
        if(!Array.isArray(input.dependencies)||input.dependencies.length>32)fail('Prerequisite selection invalid (maximum 32)')
        const map=new Map(s.cards.map(row=>[row.id,row]))
        if(dependencies.some(id=>!map.has(id)||!permitted(client,map.get(id).agentId)))fail('Prerequisite change requires access to the full selection')
        dependencies=[...new Set(input.dependencies)]
        for(const id of dependencies){
          if(typeof id!=='string'||!map.has(id)||!permitted(client,map.get(id).agentId))fail('Prerequisite unavailable')
          const stack=[id],seen=new Set()
          while(stack.length){const n=stack.pop();if(n===card?.id)fail('Prerequisite cycle');if(seen.has(n))continue;seen.add(n);stack.push(...(map.get(n)?.dependencies||[]))}
        }
        if(card&&['ready','running','review','done'].includes(card.status)&&dependencies.some(id=>!(card.dependencies||[]).includes(id)&&map.get(id)?.status!=='done'))fail('Prerequisite incomplete; move card to To do or Blocked first')
      }
      return {title,notes,agentId,dependencies}}
    if(op==='create'){
      if(s.cards.length>=1000)fail('Card limit reached; no card was created')
      const f=fields();event.after=f;s.cards.push({id:randomUUID(),...f,status:'todo',createdAt:now,updatedAt:now,history:[event],proof:[]})
    }else{
      if(card.history.length>=200)fail('Card history limit reached; no event was dropped')
      if(op==='edit'){const next=fields();event.before={title:card.title,notes:card.notes,agentId:card.agentId,dependencies:[...(card.dependencies||[])]};event.after=next;Object.assign(card,next)}
      else if(op==='move'){
        if(!STATUS.includes(input.status)||input.status===card.status)fail('Choose a different valid status')
        if(['ready','running','review','done'].includes(input.status)&&(card.dependencies||[]).some(id=>!s.cards.some(c=>c.id===id&&c.status==='done')))fail('Prerequisite incomplete; complete it before advancing this card')
        event.from=card.status;event.to=input.status
        if(input.status==='done'){
          const evidence=mask(input.evidence,2000).trim()
          if(input.confirmed!==true||!evidence)fail('Accept completion and supply evidence before moving to Done')
          event.evidence=evidence;event.accepted={agentId:card.agentId,title:card.title};card.proof.push({id:event.id,text:evidence,at:now})
          const settings=s.brain.settings
          if(settings.enabled&&card.agentId&&settings.agents.includes(card.agentId)){
            if(s.brain.records.length>=1000)fail('Brain record limit reached; completion was not saved')
            s.brain.records.push(brainRecord(card,event,settings))
          }
        }
        card.status=input.status
      }else fail('Unknown board operation')
      card.updatedAt=now;card.history.push(event)
    }
    ++s.revision;this.writeRaw(s,()=>check(client));return this.board(client)
  }
  brain(client){
    check(client);const s=this.readRaw(),b=s.brain,agents=this.roster().filter(id=>permitted(client,id));if(agents.length!==this.roster().length)fail("Private gateway administrator authority required for all configured agents")
    const settings={...b.settings,agents:b.settings.agents.filter(id=>agents.includes(id)),readers:b.settings.readers.filter(id=>agents.includes(id))}
    const allowed=r=>settings.agents.includes(r.agent)&&agents.includes(r.agent)&&s.cards.some(c=>c.id===r.task&&permitted(client,c.agentId))
    const records=b.settings.enabled?b.records.filter(allowed).map(r=>({...r,title:settings.titles&&r.title!==undefined?mask(r.title,180):undefined})):[]
    check(client);return {available:true,enabled:b.settings.enabled,board:'local',agents,settings,records,links:[],imports:b.settings.enabled?b.imports.map(r=>({id:r.id,title:mask(r.title,180),text:mask(r.text),related:records.some(c=>c.task===r.related)?r.related:null})):[],durable:true}
  }
  changeBrain(client,op,input){
    check(client);const s=this.readRaw(),b=s.brain,roster=this.roster();if(roster.some(id=>!permitted(client,id)))fail("Private gateway administrator authority required for all configured agents")
    const select=arr=>{if(!Array.isArray(arr)||arr.length>64||arr.some(id=>!eligible(client,id,roster)||id===null))fail('Agent selection invalid');return [...new Set(arr)]}
    if(op==='configure'){
      if(input?.enabled!==true&&input?.enabled!==false)fail('Explicit recording choice required')
      if(!input.enabled){b.settings.enabled=false;b.settings.readers=[]}
      else{
        const agents=select(input.agents),readers=select(input.readers||[])
        b.settings={enabled:true,agents,readers,titles:input.titles===true}
        if(input.backfill===true){
          for(const card of s.cards.filter(c=>c.status==='done'&&permitted(client,c.agentId))){
            const event=card.history.filter(e=>e.kind==='move'&&e.to==='done'&&e.evidence).at(-1)
            if(!event)continue
            // Older schema-1 events have no snapshot: use the last create/edit BEFORE acceptance.
            const at=card.history.indexOf(event),snapshot=event.accepted||card.history.slice(0,at).reverse().find(e=>(e.kind==='edit'||e.kind==='create')&&e.after)?.after
            if(!snapshot||!agents.includes(snapshot.agentId)||!permitted(client,snapshot.agentId))continue
            const r=brainRecord({...card,title:snapshot.title,agentId:snapshot.agentId},event,b.settings)
            if(!b.records.some(x=>x.id===r.id)){if(b.records.length>=1000)fail('Brain record limit reached');b.records.push(r)}
          }
        }
      }
    }else if(op==='import'){
      if(!b.settings.enabled||input?.confirmed!==true||typeof input.text!=='string'||input.text.length<1||input.text.length>16000)fail('Confirmed bounded note required')
      const title=mask(input.title,180).trim(),text=mask(input.text,16000),readers=select(input.readers||[])
      if(text.length>8000)fail('Note exceeds the 8,000-character masked copy limit; nothing imported')
      if(!title||!text||readers.some(id=>!b.settings.readers.includes(id)))fail('Note or reader permission invalid')
      const id='import-'+hash(title+'\0'+text+'\0'+JSON.stringify(readers.sort()))
      if(!b.imports.some(r=>r.id===id)){if(b.imports.length>=100)fail('Note limit reached; no note was dropped');b.imports.push({id,title,text,readers,related:null})}
    }else if(op==='erase'){
      if(input?.confirmed!==true)fail('Confirm clearing local Brain copies')
      s.brain=empty().brain
    }else fail('Unknown Brain operation')
    ++s.revision;this.writeRaw(s,()=>check(client));return this.brain(client)
  }
  agentSearch(ctx,query){
    if(ctx?.senderIsOwner!==true||typeof ctx.assertInvocationCurrent!=='function'||typeof ctx.assertMemoryAudienceCurrent!=='function'||ctx.memoryAudience?.kind!=='owner-private'||ctx.memoryAudience.agentId!==ctx.agentId||!cleanId(ctx.agentId)||typeof ctx.sessionKey!=='string'||!ctx.sessionKey)fail('Authorized owner-private agent audience required')
    ctx.assertInvocationCurrent();ctx.assertMemoryAudienceCurrent()
    const s=this.readRaw(),b=s.brain,id=ctx.agentId
    if(!this.roster().includes(id)||!b.settings.enabled||!b.settings.readers.includes(id))fail('Brain reading is not granted')
    const q=String(query??'').trim().toLowerCase().slice(0,160)
    if(!q)fail('Search text required')
    const own=b.records.filter(r=>r.agent===id&&b.settings.agents.includes(id)&&s.cards.some(c=>c.id===r.task&&c.agentId===id)).map(r=>({id:r.id,title:b.settings.titles&&r.title!==undefined?mask(r.title,180):'Accepted card',text:'Owner-confirmed card '+r.task}))
    const refs=b.imports.filter(r=>r.readers.includes(id)).map(r=>({id:r.id,title:mask(r.title,180),text:mask(r.text)}))
    const result=[...own,...refs].filter(r=>(r.id+' '+r.title+' '+r.text).toLowerCase().includes(q)).slice(0,10)
    ctx.assertInvocationCurrent();ctx.assertMemoryAudienceCurrent();return result
  }
}
