const ticketKey=/^[a-f0-9]{12}$/;
export const conversationKey=/^[a-f\d]{8}-[a-f\d]{4}-[a-f\d]{4}-[a-f\d]{4}-[a-f\d]{12}$/i;
const decode=(value)=> {
  if(typeof value!=='string')return value;
  if(value.length>262144)throw new Error('OpenHands response is too large.');
  return JSON.parse(value);
};
export function storageScope(backend){
  if(backend?.kind==='cloud')throw new Error('OpenHands Cloud does not support Canvas Apps.');
  if(typeof backend?.id!=='string'||!backend.id||backend.id.length>256)throw new Error('A known Canvas backend is required for scoped storage.');
  const org=backend.orgId??null;
  if(org!==null&&(typeof org!=='string'||org.length>256))throw new Error('Invalid Canvas backend identity.');
  return JSON.stringify([backend.kind||'unspecified',backend.id,org]);
}
export async function readNativeTicket(request,{workspace,ticket},stillCurrent=()=>true){
  if(!ticketKey.test(workspace)||!ticketKey.test(ticket))throw new Error('Use the exact 12-digit hexadecimal workspace and ticket IDs.');
  if(!stillCurrent())throw new Error('This HQ view is no longer open.');
  const res=decode(await request({method:'GET',path:'/api/file/home'}));
  if(!stillCurrent())throw new Error('This HQ view is no longer open.');
  const home=typeof res?.home==='string'?res.home.replace(/\\/g,'/').replace(/\/+$/,''):'';
  if(!/^(?:[a-z]:)?\/[^/\x00-\x1f]/i.test(home)||home.length>500||home.split('/').some(s=>s==='.'||s==='..'))
    throw new Error('OpenHands did not return a supported absolute home path.');
  const path=home+'/.openhands/vibe-manager/workspaces/'+workspace+'/tickets/'+ticket+'/ticket.json';
  const response=decode(await request({method:'GET',path:'/api/file/download?'+new URLSearchParams({path,_:String(Date.now())}),headers:{'Cache-Control':'no-cache'}}));
  if(!stillCurrent())throw new Error('This HQ view is no longer open.');
  if(response?.id!==ticket||!['pending','in_progress','needs_input','finished','verified'].includes(response.status)||!Number.isSafeInteger(response.rev)||response.rev<0)
    throw new Error('The selection did not match a recognized native ticket revision.');
  return {workspace,ticket,status:response.status,rev:response.rev,title:typeof response.title==='string'?response.title.slice(0,120):''};
}
export async function readConversation(request,id){
  if(typeof id!=='string'||!conversationKey.test(id))throw new Error('Enter one exact OpenHands conversation UUID.');
  const x=decode(await request({method:'GET',path:'/api/conversations/'+id.toLowerCase()}));
  if(typeof x?.id!=='string'||x.id.toLowerCase()!==id.toLowerCase()||typeof x.execution_status!=='string')throw new Error('OpenHands could not verify that conversation.');
  const row={
    running:['working','Running conversation'],
    idle:['idle','Idle conversation'],
    finished:['idle','Run finished; task completion not inferred'],
    paused:['away','Conversation paused'],
    waiting_for_confirmation:['blocked','Conversation waiting for confirmation'],
    error:['unknown','Conversation reports an error'],
    stuck:['blocked','Conversation reports it is stuck'],
  }[x.execution_status]||['unknown','Unrecognized conversation state'];
  return {id:id.toLowerCase(),status:row[0],label:row[1]};
}
export function openBoardDB(indexedDB,scope){
  if(!indexedDB)return Promise.reject(new Error('Persistent browser storage unavailable. No edits were saved.'));
  return new Promise((resolve,reject)=>{
    const r=indexedDB.open('agentic-workflow-hq-openhands-v1',1);
    r.onupgradeneeded=()=>{if(!r.result.objectStoreNames.contains('scoped-boards'))r.result.createObjectStore('scoped-boards')};
    r.onblocked=()=>reject(new Error('Close another HQ tab before opening this storage.'));
    r.onerror=()=>reject(new Error('Persistent browser storage unavailable. No edits were saved.'));
    r.onsuccess=()=>{
      const db=r.result;
      const run=(mode,change)=>new Promise((yes,no)=>{
        let result,failure;const tx=db.transaction('scoped-boards',mode);
        const os=tx.objectStore('scoped-boards'),read=os.get(scope);
        read.onsuccess=()=>{try{
          const current=read.result===undefined?createBoard():boardState(read.result);
          result=change?change(current):current;if(change)os.put(result,scope);
        }catch(error){failure=error;tx.abort()}};
        tx.oncomplete=()=>yes(result);
        tx.onabort=()=>no(failure||new Error('HQ storage transaction was interrupted; no edit saved.'));
        tx.onerror=()=>{};
      });
      resolve({read:()=>run('readonly'),change:fn=>run('readwrite',fn),close:()=>db.close()});
    };
  });
}
import { createBoard, boardState } from './core.mjs';
