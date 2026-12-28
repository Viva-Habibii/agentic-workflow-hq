export const LANES = Object.freeze([['backlog','Backlog'],['ready','Ready'],['running','Running'],['review','Review'],['blocked','Blocked'],['done','Done'],['archived','Archived']]);
const activeLanes = LANES.slice(0,5).map(([id])=>id);
const endLanes = ['done','archived'];
const hqId = /^HQ-[a-f0-9]{12}$/;
const nativeStatuses = ['pending','in_progress','needs_input','finished','verified'];

export function createBoard() {
  return {schema:1,revision:0,consentEpoch:0,cards:[],recording:false,notes:[],observations:[]};
}
export function boardState(value) {
  if (!value || value.schema !== 1 || !Number.isSafeInteger(value.revision) || typeof value.recording!=='boolean' ||
      !Array.isArray(value.cards) || !Array.isArray(value.notes) || !Array.isArray(value.observations)) {
    throw new Error('The saved HQ board format is unavailable; no data was changed.');
  }
  return value;
}
export function mask(value) {
  return String(value ?? '')
    .replace(/-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----[\s\S]*?(?:-----END [A-Z0-9 ]*PRIVATE KEY-----|$)/g,'[redacted private key]')
    .replace(/("password"\s*:\s*)"(?:\\[\s\S]?|[^"\\])*"?/gi,'$1"[redacted]"')
    .replace(/\b(authorization\s*:\s*bearer\s+|(?:api[-_ ]?key|password|secret|token)\s*[:=]\s*)(["']?)(?:bearer[ \t]+)?[^\s"'<>]+/gi,'$1[redacted]')
    .replace(/\b(bearer[ \t]+)[a-z\d._~+\/-]+=*/gi,'$1[redacted]')
    .replace(/\b(?:sk-(?:proj-)?[a-z\d_-]{12,}|gh[pousr]_[a-z\d]{15,}|github_pat_[a-z\d_]{12,}|AKIA[A-Z0-9]{16})\b/gi,'[redacted]');
}
const clean=(v,max)=>mask(typeof v==='string'?v.slice(0,max):'').trim().slice(0,max);
function field(v,max,what){const s=clean(v,max); if(!s)throw new Error(what+' is required.');return s}
const index = (board,id) => board.cards.findIndex(card=>card.id===id);
function item(board,action) {
  const i=index(board,action.id), card=board.cards[i];
  if(!card)throw new Error('This card could not be found.');
  if(card.revision!==action.revision)throw new Error('Card changed in another view. Refresh and try again.');
  return card;
}
function dependencies(board,ids,self) {
  if(!Array.isArray(ids)||ids.length>12||ids.some(x=>typeof x!=='string'||!hqId.test(x)||index(board,x)<0))
    throw new Error('Choose up to twelve existing dependencies by card ID.');
  const visited=new Set();
  function visit(id){if(id===self)throw new Error('Dependencies cannot create a cycle.'); if(visited.has(id))return; visited.add(id);
    const other=board.cards[index(board,id)]; for(const next of other.dependencies)visit(next);
  }
  for(const id of ids)visit(id);
  return [...new Set(ids)];
}
function ensureReady(board,card){
  if(card.dependencies.some(id=>!endLanes.includes(board.cards[index(board,id)]?.status)))
    throw new Error('Finish the dependencies before running or closing this card.');
}
const fresh=()=>[...crypto.getRandomValues(new Uint8Array(6))].map(n=>n.toString(16).padStart(2,'0')).join('');
export const brainEpoch = board => board.consentEpoch ?? 0; // v1 boards created before consent generations
export function selectedMarkdown(text){
  if(typeof text!=='string'||text.length>16000)throw new Error('Markdown input exceeds 16,000 characters.');
  const masked=mask(text);
  if(masked.length>8000)throw new Error('Masked note exceeds 8,000 characters. Select a shorter note; nothing was imported.');
  return masked;
}
export function applyBoard(input, action, {time=new Date(),id=fresh}={}) {
  const b=structuredClone(boardState(input)), now=time.toISOString();
  const epoch=brainEpoch(b);
  const validEpoch=()=>{if(action.consentEpoch!==epoch)throw new Error('Recording permission changed. Refresh and confirm again.');};
  function nextId() { const value=id(); if(!/^[a-f0-9]{12}$/.test(value))throw new Error('Invalid generated ID.');return value; }
  function room(list,max) { if(list.length>=max)throw new Error('Local HQ storage limit reached. Export your existing notes or use a different board before adding more.'); }
  function save(card,verb,note=''){
    room(card.history,1000);
    card.revision++;card.updatedAt=now;
    card.history.push({at:now,action:verb,note,status:card.status,revision:card.revision});
  }
  function note(record) {
    room(b.notes,1000); const key='note-'+nextId(); if(b.notes.some(n=>n.id===key))throw new Error('Duplicate note ID.');
    b.notes.push({...record,id:key,at:now});
  }
  function fields(card){
    if(Object.hasOwn(action,'title'))card.title=field(action.title,120,'Title');
    if(Object.hasOwn(action,'description'))card.description=clean(action.description,4000);
    if(Object.hasOwn(action,'project'))card.project=clean(action.project,90);
    if(Object.hasOwn(action,'assignee'))card.assignee=clean(action.assignee,80);
    if(Object.hasOwn(action,'priority'))card.priority=['low','normal','high','urgent'].includes(action.priority)?action.priority:'normal';
    if(Object.hasOwn(action,'dependencies'))card.dependencies=dependencies(b,action.dependencies,card.id);
  }
  switch(action.type) {
    case 'create':{
      room(b.cards,500); const key='HQ-'+nextId(); if(index(b,key)>=0)throw new Error('Duplicate card ID.');
      const c={id:key,title:field(action.title,120,'Title'),status:'backlog',createdAt:now,revision:0,description:'',project:'',assignee:'',priority:'normal',dependencies:[],history:[]};
      fields(c); save(c,'created'); b.cards.push(c);break;
    }
    case 'edit': { const c=item(b,action);if(endLanes.includes(c.status))throw new Error('Reopen this card to edit it.');
      fields(c); save(c,'edited');break; }
    case 'move':{ const c=item(b,action);
      if(!activeLanes.includes(action.status))throw new Error('Done and Archived require an explicit action.');
      if(endLanes.includes(c.status))throw new Error('Use Reopen for a closed card.');
      if(c.status===action.status)return b;
      if(action.status==='running')ensureReady(b,c);
      const before=c.status;c.status=action.status;save(c,'moved',before+' → '+c.status+(action.reason?': '+clean(action.reason,500):''));break;
    }
    case 'comment': { const c=item(b,action);save(c,'commented',field(action.text,1000,'Comment'));break; }
    case 'close':{
      const c=item(b,action);if(endLanes.includes(c.status))throw new Error('This card is already closed.');
      if(action.confirmed!==true)throw new Error('Confirm the result before closing.');
      const evidence=field(action.evidence,2000,'Completion evidence');ensureReady(b,c);
      c.status='done';save(c,'closed',evidence);c.closure=c.revision;
      if(b.recording)note({kind:'completion',cardId:c.id,closure:c.closure,title:c.title,project:c.project,assignee:c.assignee,body:evidence,dependencies:[...c.dependencies],provenance:'owner-confirmed'});
      break;
    }
    case 'reopen': { const c=item(b,action);if(!endLanes.includes(c.status))throw new Error('Only closed cards can be reopened.');
      c.status='ready';c.closure=null;save(c,'reopened');break; }
    case 'archive': { const c=item(b,action);if(c.status!=='done')throw new Error('Only Done cards can be archived.');
      c.status='archived';save(c,'archived');break; }
    case 'recording':
      if(action.enabled===true&&action.confirmed!==true)throw new Error('Confirm local recording first.');
      validEpoch();
      if(b.recording!==(action.enabled===true)){b.consentEpoch=epoch+1;b.recording=action.enabled===true;}
      break;
    case 'reference': {
      if(!b.recording)throw new Error('Enable recording before importing a selected note.');
      if(action.confirmed!==true)throw new Error('Confirm the selected note copy.');
      if(typeof action.name!=='string'||!/^[^./\\\x00-\x1f][^/\\\x00-\x1f]{0,150}\.md$/iu.test(action.name))throw new Error('Choose one Markdown file.');
      validEpoch();const body=selectedMarkdown(action.text);
      const cardId=action.cardId||'';
      if(cardId&&index(b,cardId)<0)throw new Error('The linked card does not exist.');
      note({kind:'reference',title:field(action.name.slice(0,-3),120,'Note title'),cardId,project:cardId?b.cards[index(b,cardId)].project:'',body,provenance:'owner-selected-markdown'});
      break;
    }
    case 'native': {
      if(action.confirmed!==true)throw new Error('Confirm recording this selected observation.');
      validEpoch();const o=action.observation;
      if(!o||!/^[a-f0-9]{12}$/.test(o.workspace)||!/^[a-f0-9]{12}$/.test(o.ticket)||!nativeStatuses.includes(o.status)||!Number.isSafeInteger(o.rev)||o.rev<0)throw new Error('Invalid verified ticket observation.');
      const key=o.workspace+'/'+o.ticket;const previous=b.observations.find(x=>x.key===key);
      if(previous&&o.rev<previous.rev)throw new Error('An older ticket revision cannot replace the observed one.');
      if(previous&&o.rev===previous.rev){
        if(o.status!==previous.status)throw new Error('Conflicting same-revision observation; refresh OpenHands.');
        if(previous.consentEpoch===epoch)return b;
      }
      const title=clean(o.title,120)||'Native ticket '+o.ticket;
      if(!previous)room(b.observations,500);
      b.observations=b.observations.filter(x=>x.key!==key);const verifiedSince=o.status==='verified'?(previous?.status==='verified'?(previous.verifiedSince??previous.rev):o.rev):null;
      b.observations.push({key,status:o.status,rev:o.rev,title,verifiedSince,consentEpoch:epoch});
      if(b.recording&&previous?.consentEpoch===epoch&&previous.status!=='verified'&&o.status==='verified')
        note({kind:'completion',title,cardId:'',nativeKey:key,nativeRevision:o.rev,project:'OpenHands Kanban Manager',body:'Selected native ticket transitioned from '+previous.status+' to verified. No worker identity inferred.',provenance:'native-verified'});
      break;
    }
    default: throw new Error('Unsupported HQ board action.');
  }
  b.revision++;return b;
}
export function visibleNotes(b, query=''){
  if(!b.recording)return [];
  const q=clean(query,120).toLocaleLowerCase();
  return b.notes.filter(n=>!q||[n.title,n.body,n.cardId,n.project,n.provenance].some(x=>String(x||'').toLowerCase().includes(q))).map(n=>({...n,current:n.kind==='reference'||(n.nativeKey?b.observations.some(o=>o.key===n.nativeKey&&o.status==='verified'&&(o.verifiedSince??o.rev)===n.nativeRevision):b.cards.some(c=>c.id===n.cardId&&c.closure===n.closure&&endLanes.includes(c.status)))}));
}
const strict=(v)=>String(v??'').replace(/[\r\n]/g,' ').replace(/[<>&]/g,'').slice(0,200);
const literal=(v)=>String(v??'').replace(/\r\n?/g,'\n').split('\n').map(line=>'    '+line.replace(/[\x00-\x08\x0b\x0c\x0e-\x1f]/g,'')).join('\n');
export function noteMarkdown(note) {
  const link=note.cardId&&hqId.test(note.cardId)?'\nCard: [['+note.cardId+']]\n':'';
  return '---\nsource: '+JSON.stringify(strict(note.provenance))+'\nid: '+JSON.stringify(strict(note.id))+'\ncreated: '+JSON.stringify(strict(note.at))+'\n---\n\n# Agentic Brain note\n'+link+
    '\nTitle:\n\n'+literal(note.title)+'\n\nEvidence or selected copy:\n\n'+literal(note.body)+'\n';
}
export function cardMarkdown(card) {
  if(!hqId.test(card.id))throw new Error('Invalid card ID.');
  return '# '+card.id+'\n\nTitle:\n\n'+literal(card.title)+'\n\nDescription:\n\n'+literal(card.description)+'\n';
}
