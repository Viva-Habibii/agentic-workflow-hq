import { createHash } from "node:crypto";
import { snapshot, transition, view } from "./core.mjs";

function cancelled(signal) {
  if(signal?.aborted)throw Object.assign(new Error("Board request cancelled."),{code:"cancelled"});
}
export default function activate(orca){
  let queue=Promise.resolve();
  const current=async()=> (await orca.host.call("workspace.readContext",{}))?.workspaceId;
  async function handle(input,{signal}={}){
    cancelled(signal);
    if(!input||typeof input.workspace!=="string"||!input.workspace||input.workspace.length>256)
      throw Object.assign(new Error("Open an Orca workspace first."),{code:"invalid_params"});
    const assertScope=async()=>{
      cancelled(signal);
      if(await current()!==input.workspace)
        throw Object.assign(new Error("Workspace changed; reopen the current board."),{code:"conflict"});
      cancelled(signal);
    };
    await assertScope();
    const key="hq-board-v1-"+createHash("sha256").update(input.workspace).digest("hex");
    const result=await orca.host.call("storage.get",{key});
    if(!result||!Object.hasOwn(result,"value"))throw new Error("Workspace board storage unavailable.");
    const before=snapshot(result.value);
    await assertScope();
    if(input.op==="list")return view(before);
    const next=transition(before,input,{workspace:input.workspace});
    if(next.revision!==before.revision){
      await assertScope();
      const ok=await orca.host.call("storage.set",{key,value:next});
      if(ok?.ok!==true)throw new Error("Orca did not confirm this board save.");
      // The content never rides broadcasts; other windows re-read their current workspace.
      try{orca.panels.post("hq.changed",{revision:next.revision});}catch{}
    }
    await assertScope();
    return view(next);
  }
  orca.panels.handle("hq.board",(input,ctx)=>{
    const run=queue.then(()=>handle(input,ctx));
    queue=run.catch(()=>{});
    return run;
  });
}
