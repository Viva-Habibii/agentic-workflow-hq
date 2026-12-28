import fs from 'node:fs';
import path from 'node:path';
import {randomUUID,createHash} from 'node:crypto';
import {redact,localReceipts} from './store.mjs';
import {lockWriter} from './writer-lock.mjs';

export const statuses=['ready','running','review','blocked','done'];
const active=statuses.slice(0,-1), cardId=/^HQ-[1-9]\d{0,5}$/;
const short=(v,max)=>redact(v,max).trim();
const empty=()=>({revision:0,serial:0,cards:[]});
const digest=s=>createHash('sha256').update(s).digest('hex').slice(0,32);
const copy=x=>structuredClone(x);
export class Board {
  constructor(store){
    this.store=store;
    this.file=path.join(store.root,'kanban.json');
    this.lock=this.file+'.lock';
  }
  read(){
    try{
      const st=fs.lstatSync(this.file);
      if(!st.isFile()||st.isSymbolicLink()||st.size>12_000_000)throw Error('Invalid local Kanban state');
      const value=JSON.parse(fs.readFileSync(this.file,'utf8'));
      if(!Number.isSafeInteger(value.revision)||!Number.isSafeInteger(value.serial)||!Array.isArray(value.cards)||value.cards.length>160)
        throw Error('Invalid local Kanban state');
      for(const c of value.cards)if(!cardId.test(c.id)||!statuses.includes(c.status)||!Array.isArray(c.depends)||!Array.isArray(c.history))throw Error('Invalid local card');
      return value;
    }catch(e){if(e.code==='ENOENT')return empty();throw e}
  }
  snapshot(){
    const b=this.read();
    return {revision:b.revision,cards:copy(b.cards).map(c=>{delete c.brain;delete c.brainReceipts;return c}),agents:this.store.observed().filter(a=>a.status!=='away')};
  }
  fields(input,board,card){
    if(typeof input.title!=='string'||typeof input.description!=='string'||!Array.isArray(input.depends)||input.depends.length>16)
      throw Error('Enter a title, description and optional prerequisite IDs');
    const title=short(input.title,160).replace(/\s+/g,' '), description=short(input.description,2000);
    if(!title)throw Error('A card title is required');
    const depends=[...new Set(input.depends)];
    if(depends.some(id=>!cardId.test(id)||id===card?.id||!board.cards.some(c=>c.id===id)))throw Error('Unknown or self prerequisite');
    const seen=new Set();
    const reaches=(id)=>{
      if(id===card?.id)return true;
      if(seen.has(id))return false;
      seen.add(id);
      return (board.cards.find(c=>c.id===id)?.depends||[]).some(reaches);
    };
    if(depends.some(reaches))throw Error('A prerequisite cycle is not allowed');
    return {title,description,depends};
  }
  mutate(input){
    if(!input||!Number.isSafeInteger(input.revision))throw Error('Refresh board before editing');
    const release=lockWriter(this.lock,'Board');
    const draft=this.file+'.new-'+randomUUID();
    let brainNotice=null;
    try{
      const b=this.read();
      if(input.revision!==b.revision)throw Object.assign(Error('The board changed; refresh and retry'),{status:409});
      const action=input.action;
      const prior=b.cards.find(c=>c.id===input.id);
      const seq=b.revision+1,time=new Date().toISOString();
      let card=prior,details={},localClose=false;
      if(action==='create'){
        if(b.cards.length>=160||b.serial>=999999)throw Error('Local board card limit reached');
        card={id:'HQ-'+(++b.serial),status:'ready',...this.fields(input,b,null),assignee:null,history:[],created:time};
        b.cards.push(card);
        details={title:card.title,to:'ready',prerequisites:card.depends};
      }else{
        if(!card)throw Error('Unknown card');
        if(card.history.length>=64)throw Error('This card reached its local history limit');
        if(action==='edit'){
          if(card.status==='done')throw Error('Reopen the card before editing');
          const fields=this.fields(input,b,card);
          details={previous:{title:card.title,description:card.description,prerequisites:card.depends},
            next:{title:fields.title,description:fields.description,prerequisites:fields.depends}};
          Object.assign(card,fields);
        }else if(action==='assign'){
          if(card.status==='done')throw Error('Reopen the card before assigning');
          const assignee=input.agent===null?null:this.store.observed().find(a=>a.id===input.agent&&a.status!=='away');
          if(input.agent!==null&&!assignee)throw Error('Select an available observed Claude actor or Unassigned');
          details={from:card.assignee?.label||null,to:assignee?.label||null};
          card.assignee=assignee?{id:assignee.id,label:assignee.label}:null;
        }else if(action==='move'){
          if(card.status==='done'||!active.includes(input.to)||input.to===card.status)throw Error('Use the separate close/reopen action');
          if(input.to==='running'||input.to==='review')this.checkPrereqs(card,b);
          details={from:card.status,to:input.to,reason:short(input.reason,500)};
          card.status=input.to;
        }else if(action==='close'){
          if(card.status==='done')throw Error('Card is already closed');
          this.checkPrereqs(card,b);
          if(typeof input.evidence!=='string'||!short(input.evidence,2000))throw Error('Provide closure evidence; this does not prove native execution');
          const evidence=short(input.evidence,2000);
          details={from:card.status,to:'done',evidence};
          card.status='done';
          localClose=true;
        }else if(action==='reopen'){
          if(card.status!=='done')throw Error('Only closed cards can be reopened');
          if(typeof input.reason!=='string'||!short(input.reason,500))throw Error('Provide a reopen reason');
          details={from:'done',to:'ready',reason:short(input.reason,500)};
          card.status='ready';
        }else throw Error('Unknown board action');
      }
      card.history.push({seq,action,at:time,...details});
      card.modified=time;
      b.revision=seq;
      const save=()=>{
        fs.writeFileSync(draft,JSON.stringify(b),{flag:'wx',mode:0o600});
        fs.renameSync(draft,this.file);
      };
      if(localClose)this.store.consentAction(()=>{
        const c=this.store.consent();
        if(c.brain){
          // Persist all accepted receipts within the bounded per-card audit history.
          // This write shares the consent lock with revocation and note publication.
          card.brainReceipts=localReceipts(card).map(([p])=>p);
          card.brainReceipts.push({id:digest('kanban:'+this.store.key+':'+card.id+':'+seq),epoch:c.boardEpoch,seq,
            title:card.title,agent:card.assignee?.label||'Unassigned'});
          delete card.brain;
        }
        save();
      });else save();
      // Keep this board mutation and its note publication serialized. Another
      // owner window must not reopen the card before the accepted close is reconciled.
      try{this.reconcileLocked()}catch{brainNotice='Board saved; Brain note not created. Use Sync after checking recording permissions and local storage.'}
    }finally{
      try{fs.unlinkSync(draft)}catch{}
      release();
    }
    return {...this.snapshot(),brainNotice};
  }
  checkPrereqs(card,b){
    if(card.depends.some(id=>b.cards.find(p=>p.id===id)?.status!=='done'))throw Error('Complete every declared prerequisite first');
  }
  reconcile(){
    const release=lockWriter(this.lock,'Board');
    try{return this.reconcileLocked()}finally{release()}
  }
  reconcileLocked(){
    const c=this.store.consent();
    if(!c.brain)return 0;
    const b=this.read(),known=new Set(this.store.notes().map(r=>r.id));
    let made=0;
    for(const card of b.cards)for(const [proof,event] of localReceipts(card)){
      if(proof.epoch!==c.boardEpoch||known.has(proof.id))continue;
      this.store.writeRecord({kind:'completion',id:proof.id,task:card.id,agent:short(proof.agent,120),project:this.store.label,
        title:short(proof.title,160),summary:short(event.evidence,2000),time:event.at,status:'done',taskSource:'Local Claude HQ board card',
        agentSource:'Assignee snapshot at closure; execution not verified',provenance:'Explicit local Kanban close, audit event '+proof.seq},c.brainEpoch);
      known.add(proof.id);
      made++;
    }
    return made;
  }
  brain(){
    const data=this.store.brain();
    if(!data.enabled)return data;
    const b=this.read();
    const local=new Map(b.cards.map(c=>[c.id,c]));
    return this.store.fenceBrain({...data,records:data.records.map(r=>{
      const c=local.get(r.task), time=Math.floor(Date.parse(r.time)/1000);return c?{...r,time,status:c.status,latestStatus:c.status}:{...r,time};
    }), links:b.cards.flatMap(c=>c.depends.map(id=>[id,c.id]))});
  }
}
