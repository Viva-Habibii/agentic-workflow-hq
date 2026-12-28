import * as fs from "node:fs/promises";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { SafeError, mask, markdown, plainDir, readHere, locked, save } from "./store.mjs";

export const columns = ["triage","todo","scheduled","ready","running","blocked","review","done","archived"];
const uuid = v => typeof v==="string" && /^[a-f0-9-]{36}$/.test(v);
const allowed = {
  triage:["todo","scheduled","archived"], todo:["triage","scheduled","ready","blocked","archived"],
  scheduled:["triage","todo","ready","blocked","archived"], ready:["todo","scheduled","running","blocked","archived"],
  running:["ready","blocked","review","done"], blocked:["todo","ready","archived"],
  review:["ready","blocked","done"], done:["todo","archived"], archived:["todo"]
};
const checkedText=(value,max,name,required=false)=>{
  if(typeof value!=="string"||value.length>max) throw new SafeError(name+" exceeds its supported length.");
  const result=mask(value).trim();
  if(required&&!result) throw new SafeError(name+" is required.");
  return result;
};
function fields(d,input,excluding) {
  const title=checkedText(input.title,140,"Title",true).replace(/\n/g," ");
  const body=checkedText(input.body??"",4000,"Description");
  const assignee=checkedText(input.assignee??"",96,"Assignment").replace(/\n/g," ");
  const due=input.due??"";
  if(typeof due!=="string"||(due&&(!/^\d{4}-\d{2}-\d{2}$/.test(due)||!Number.isFinite(Date.parse(due))||new Date(due).toISOString().slice(0,10)!==due))) throw new SafeError("Choose a valid schedule date.");
  const deps=input.dependencies??[];
  if(!Array.isArray(deps)||deps.length>12||deps.some(id=>!uuid(id)||id===excluding||!Object.hasOwn(d.cards,id))) throw new SafeError("Select up to 12 existing dependency cards, not this card.");
  const dependencies=[...new Set(deps)];
  const descendants=new Set();
  const explore=id=>{if(id===excluding)throw new SafeError("This dependency would create a cycle.");if(descendants.has(id))return;descendants.add(id);for(const parent of d.cards[id].dependencies)explore(parent);};
  dependencies.forEach(explore);
  return {title,body,assignee,due,dependencies};
}
function unmet(d,deps){return deps.filter(id=>{const c=d.cards[id];return !c||!(c.status==="done"||(c.status==="archived"&&c.history.findLast(e=>e.into==="archived")?.from==="done"));});}
const ready = (d,c,state) => {
  if(["ready","running","review","done"].includes(state)&&unmet(d,c.dependencies).length) throw new SafeError("Complete all dependency cards before moving this card to "+state+".");
  if(state==="running"&&!c.assignee) throw new SafeError("Provide an owner-entered assignment before starting.");
  if(state==="scheduled"&&!c.due) throw new SafeError("Add a schedule date before moving to Scheduled.");
};
export function boardView(d) {
  return {columns,recording:d?.recording===true,cards:Object.values(d?.cards??{}).sort((a,b)=>b.changed-a.changed)
    .map(c=>({...c,next:allowed[c.status],unmet:unmet(d,c.dependencies)}))};
}
export async function mutateBoard(root,input,now=Date.now()) {
  if(!input||!["create","edit","move","note"].includes(input.action)) throw new SafeError("Unknown board action.");
  return locked(root,async folder=>{
    const d=await readHere(folder);d.cards??={};
    let c;
    if(input.action==="create"){
      if(Object.keys(d.cards).length>=120) throw new SafeError("Board has reached 120 cards.");
      const id=randomUUID();
      c={...fields(d,input),id,status:"triage",revision:1,cycle:0,created:now,changed:now,history:[{id:randomUUID(),type:"created",into:"triage",time:now}]};
      d.cards[id]=c;
    } else {
      if(!uuid(input.id)||!Object.hasOwn(d.cards,input.id)) throw new SafeError("Card unavailable.");
      c=d.cards[input.id];
      if(input.revision!==c.revision) throw new SafeError("Card changed in another view. Refresh before retrying.");
      if(c.history.length>=100) throw new SafeError("Card history is full. No previous activity was removed.");
      const rev=c.revision+1, event={id:randomUUID(),time:now,revision:rev};
      if(input.action==="edit"){
        if(["done","archived"].includes(c.status)) throw new SafeError("Reopen a closed card before editing its current fields.");
        const next={...c,...fields(d,input,c.id)};
        ready(d,next,c.status);
        Object.assign(c,next);
        event.type="edited";event.assignment=c.assignee;
      } else if(input.action==="note"){
        event.type="owner-note";event.note=checkedText(input.note,2000,"Evidence note",true);
      } else {
        if(typeof input.status!=="string"||!allowed[c.status].includes(input.status)) throw new SafeError("This status transition is unavailable; a blocked card must be unblocked first.");
        const next=input.status;
        ready(d,c,next);
        if(next==="done"&&input.confirmed!==true) throw new SafeError("Explicit owner confirmation is required to close a card.");
        const reopen=["archived","done"].includes(c.status)&&next==="todo";
        if(reopen&&Object.values(d.cards).some(x=>x.dependencies.includes(c.id)&&["ready","running","review"].includes(x.status))) throw new SafeError("Move active dependent cards back to To do before reopening this dependency.");
        event.type=next==="done"?"owner-closed":reopen?"reopened":next==="running"?"owner-started":"moved";
        event.from=c.status;event.into=next;
        if(["done","blocked"].includes(next)) event.note=checkedText(input.note??"",2000,next==="done"?"Completion evidence":"Blocker",true);
        if(next==="done") c.cycle++;
        c.status=next;
      }
      c.revision=rev;c.changed=now;
      c.history.push(event);
      if(event.type==="owner-closed"&&d.recording===true){
        if(d.records.length>=180) throw new SafeError("Agentic Brain record cap reached. No closure was saved.");
        const rid=randomUUID(),r={id:rid,kind:"completion",title:c.title,text:event.note,task:c.id,card:c.id,cycle:c.cycle,provenance:"Owner-confirmed local Kanban closure",closedEvent:event.id,agent:c.assignee||null,project:d.label,at:now,related:null,shared:false};
        event.record=rid;d.records.push(r);
        // Commit the accepted close and receipt together before deriving any file.
        await save(folder,d);
        const result={card:c,record:rid,board:boardView(d)};
        try {
          const dest=path.join(await plainDir(path.join(folder,"notes")),"ahq-codex-"+rid+".md");
          await fs.writeFile(dest,markdown(r),{mode:0o600,flag:"wx"});
        } catch {
          result.notice="Card closed and Brain record saved; the local Markdown copy could not be written. Open the Brain record to download Markdown.";
        }
        return result;
      }
    }
    await save(folder,d);
    return {card:c,board:boardView(d)};
  });
}
