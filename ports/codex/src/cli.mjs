import * as fs from "node:fs/promises";
import { homedir, tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { defaultRoot, initStore, readStore, changeSettings, ingest, statuses, addRecord, SafeError } from "./store.mjs";
import { mutateBoard } from "./board.mjs";
import { startOffice } from "./office-http.mjs";

const help="Agentic Workflow HQ for Codex\n"+
"  node src/cli.mjs demo                         isolated fictional workspace\n"+
"  node src/cli.mjs init <workspace> <label>     explicit one-workspace store; tracking and model grants off\n"+
"  node src/cli.mjs office                       open the private local address it prints\n"+
"  node src/cli.mjs hooks                        print optional Codex hook JSON; never changes Codex config\n";
const quote=s=>{
  if(process.platform==="win32"){
    if(/["%!\r\n$]/.test(s))throw new SafeError("Unsupported character in hook launcher path.");
    return '"'+s.replace(/\\/g,"/")+'"';
  }
  return "'"+s.replace(/'/g,"'\\''")+"'";
};
function hookConfig(){
  const command=quote(process.execPath)+" "+quote(fileURLToPath(new URL("../hooks/record.mjs",import.meta.url)));
  return {description:"Optional Agentic HQ metadata-only observation. Review and trust in Codex after explicitly enabling tracking in the companion.",hooks:Object.fromEntries(Object.keys(statuses).map(kind=>[kind,[{hooks:[{type:"command",command,timeout:3}]}]]))};
}
async function demo(){
  const temp=await fs.mkdtemp(path.join(tmpdir(),"ahq-codex-demo-"));
  try{
    const work=path.join(temp,"synthetic");await fs.mkdir(work);
    const root=path.join(temp,"owner-store");
    const cwd=await fs.realpath(work), gate=await fs.realpath(temp);
    await initStore(root,cwd,"Fictional workshop");
    await changeSettings(root,{tracking:true,recording:true});
    for(const [i,event] of ["UserPromptSubmit","PostToolUse","PermissionRequest","Stop","Stop","SessionEnd","SubagentStart","SubagentStop","SubagentStop"].entries()){
      await ingest(root,{cwd,session_id:"fixture-"+i,agent_id:"demo-sub-"+i,hook_event_name:event});
    }
    for(const seed of [{title:"Draft release checklist",assignee:"Workshop Lead",status:"done"},{title:"Review access notes",assignee:"Reviewer",status:"review"},{title:"Wire the settings panel",assignee:"Builder",status:"running"},{title:"Await interface feedback",assignee:"Designer",status:"blocked"},{title:"Sketch a test matrix",assignee:"Analyst",status:"todo"}]){
      let {card}=await mutateBoard(root,{...seed,action:"create",body:"Fictional demonstration. No real Codex workspace or task has been read."});
      const stages=seed.status==="done"?["todo","ready","running","review","done"]:seed.status==="review"?["todo","ready","running","review"]:seed.status==="running"?["todo","ready","running"]:seed.status==="blocked"?["todo","blocked"]:["todo"];
      for(const status of stages)({card}=await mutateBoard(root,{action:"move",id:card.id,revision:card.revision,status,confirmed:true,note:"Fictional acceptance notes were entered by the demo fixture."}));
    }
    const d=await readStore(root);
    await addRecord(root,{kind:"reference",confirmed:true,title:"Fictional launch notes",text:"A selected example Markdown copy.\n\nThe test plan has no real client or project data.",related:d.records[0].id});
    return {root,demo:true,cleanup:()=>fs.rm(gate,{recursive:true,force:true})};
  }catch(e){await fs.rm(temp,{recursive:true,force:true});throw e;}
}
const [action,...args]=process.argv.slice(2);
try {
  if(action==="hooks"&&!args.length) process.stdout.write(JSON.stringify(hookConfig(),null,2)+"\n");
  else if(action==="init"&&args.length===2){
    if(path.resolve(defaultRoot())===path.resolve(homedir()))throw new SafeError("Use a dedicated empty HQ store, not your home.");
    await initStore(defaultRoot(),args[0],args[1]);
    process.stdout.write("HQ store created. Recording, hook collection and model sharing are off.\n");
  } else if(["office","demo"].includes(action)&&args.length===0){
    const options=action==="demo"?await demo():{root:defaultRoot()};
    if(!await readStore(options.root))throw new SafeError("No HQ store. Use demo for fictional data or initialize your chosen workspace explicitly.");
    const {server,open}=await startOffice(options);
    process.stdout.write((options.demo?"Fictional demo. ":"Local owner view. ")+"Open privately: "+open+"\n");
    const stop=()=>server.close(async()=>{await options.cleanup?.();process.exit();});
    process.once("SIGINT",stop);process.once("SIGTERM",stop);
  } else { process.stdout.write(help); if(action&&action!=="--help")process.exitCode=2; }
} catch(e){process.stderr.write((e instanceof SafeError?e.message:"HQ command failed; verify the selected paths and permissions.")+"\n");process.exitCode=1;}
