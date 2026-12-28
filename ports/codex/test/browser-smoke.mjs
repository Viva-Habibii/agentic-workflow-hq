import * as fs from "node:fs/promises";
import path from "node:path";
import { tmpdir } from "node:os";
import { spawn } from "node:child_process";
import { once } from "node:events";
import assert from "node:assert/strict";
import { setTimeout as delay } from "node:timers/promises";
import { readStore, initStore, changeSettings, ingest } from "../src/store.mjs";
import { startOffice } from "../src/office-http.mjs";

const bin=process.argv[2];
if(!bin) throw Error("Pass an existing Chrome executable; nothing is installed by this smoke test.");
const temp=await fs.mkdtemp(path.join(tmpdir(),"hq-codex-browser-")), fixture=await fs.realpath(temp);
const work=path.join(fixture,"fake-codex-workspace"), root=path.join(fixture,"fake-owner-data");
let server, child, cdp, exit;
const pngs=[];
const waitFor=async (label,check,timeout=10000)=>{
  const end=Date.now()+timeout;let last;
  while(Date.now()<end){try{const r=await check();if(r)return r;}catch(e){last=e;}await delay(100);}
  throw Error(label+" timed out"+(last?": "+last.message:""));
};
async function attach(url){
  const ws=new WebSocket(url),pending=new Map(),exceptions=[],requests=[];
  let seq=0;
  const cmd=(method,params={})=>new Promise((resolve,reject)=>{
    const id=++seq,t=setTimeout(()=>{pending.delete(id);reject(Error(method+" timeout"));},6000);
    pending.set(id,{resolve,reject,t,method});ws.send(JSON.stringify({id,method,params}));
  });
  ws.addEventListener("message",({data})=>{
    const p=JSON.parse(data);
    if(p.id&&pending.has(p.id)){const v=pending.get(p.id);pending.delete(p.id);clearTimeout(v.t);p.error?v.reject(Error(v.method+": "+p.error.message)):v.resolve(p.result);}
    if(p.method==="Runtime.exceptionThrown")exceptions.push(p.params.exceptionDetails.exception?.description||p.params.exceptionDetails.text);
    if(p.method==="Network.requestWillBeSent")requests.push(p.params.request.url);
    if(p.method==="Page.javascriptDialogOpening")void cmd("Page.handleJavaScriptDialog",{accept:true});
  });
  await new Promise((resolve,reject)=>{ws.addEventListener("open",resolve,{once:true});ws.addEventListener("error",reject,{once:true});});
  return {cmd,ws,exceptions,requests};
}
try{
  await fs.mkdir(work);
  const sample=path.join(fixture,"fictional-reference.md");await fs.writeFile(sample,"# Fictional reference\n\nOwner selected this one fixture.\n![[literal]]");
  await initStore(root,work,"Synthetic Browser Workshop");await changeSettings(root,{tracking:true,recording:true});
  for(const [i,kind] of ["UserPromptSubmit","PermissionRequest","Stop","Stop","Stop","SessionEnd","PostToolUse","SubagentStart"].entries()){
    await ingest(root,{cwd:work,session_id:"synthetic-"+i,agent_id:"fictional-sub-"+i,hook_event_name:kind});
  }
  const running=await startOffice({root,demo:true});server=running.server;
  const profile=path.join(fixture,"fresh-profile");
  child=spawn(bin,["--headless=new","--disable-gpu","--disable-background-networking","--disable-sync","--disable-component-update","--disable-extensions","--no-first-run","--disable-default-apps","--remote-debugging-port=0","--user-data-dir="+profile,"about:blank"],{stdio:"ignore",windowsHide:true});
  exit=once(child,"exit");
  const port=await waitFor("isolated browser debugging port",async()=>{const t=await fs.readFile(path.join(profile,"DevToolsActivePort"),"utf8");return /^\d+$/.test(t.split(/\r?\n/)[0])?Number(t.split(/\r?\n/)[0]):false;});
  const pages=await (await fetch("http://127.0.0.1:"+port+"/json/list")).json();
  cdp=await attach(pages.find(p=>p.type==="page").webSocketDebuggerUrl);
  const {cmd}=cdp;
  await cmd("Page.enable");await cmd("Runtime.enable");await cmd("Network.enable");
  await cmd("Emulation.setDeviceMetricsOverride",{width:1440,height:940,deviceScaleFactor:1,mobile:false});
  await cmd("Page.navigate",{url:running.open});
  const ev=async expression=>{
    const r=await cmd("Runtime.evaluate",{expression,returnByValue:true,awaitPromise:true,userGesture:true});
    if(r.exceptionDetails)throw Error(r.exceptionDetails.exception?.description||r.exceptionDetails.text);
    return r.result.value;
  };
  const qs=s=>"document.querySelector("+JSON.stringify(s)+")";
  const find=(s)=>waitFor(s,()=>ev("Boolean("+qs(s)+")"));
  const tap=async sel=>{await find(sel);await ev(qs(sel)+".dispatchEvent(new MouseEvent('click',{bubbles:true}))");};
  const named=label=>"[...document.querySelectorAll('button')].find(b=>b.textContent.trim()==="+JSON.stringify(label)+"&&!b.disabled&&b.getClientRects().length)";
  const click=async name=>{await waitFor(name,()=>ev("Boolean("+named(name)+")"));await ev(named(name)+".click()");};
  const fill=(s,value)=>ev(qs(s)+".value="+JSON.stringify(value));
  const evidence=path.resolve(".test-output");await fs.mkdir(evidence,{recursive:true});
  const shot=async name=>{const {data}=await cmd("Page.captureScreenshot",{format:"png",captureBeyondViewport:false});assert.ok(data.length>2000);await fs.writeFile(path.join(evidence,name),Buffer.from(data,"base64"));pngs.push(name);};
  const key=async key=>{await cmd("Input.dispatchKeyEvent",{type:"keyDown",key,code:key===" "?"Space":key,windowsVirtualKeyCode:key===" "?32:27});await delay(180);await cmd("Input.dispatchKeyEvent",{type:"keyUp",key,code:key===" "?"Space":key,windowsVirtualKeyCode:key===" "?32:27});};
  await find("#room .ohq-stage svg");
  await click("Skip tour");
  assert.match(await ev("document.querySelector('#mode').textContent"),/fictional demo/);
  await shot("01-animated-office.png");
  const desks=await ev("[...document.querySelectorAll('#room [role=button][aria-label]')].map(x=>x.getAttribute('aria-label')).filter(x=>/Session|Subagent/.test(x))");
  assert.ok(desks.length>=6,"observable desk count");
  await tap("#room [aria-label="+JSON.stringify(desks[0])+"]");
  await waitFor("desk metadata",()=>ev("document.body.textContent.includes('Transcript not collected')"));
  await shot("02-codex-desk.png");await click("Close (Esc)");
  await tap('[aria-label="Play ping pong"]');await find('[aria-label="Ping pong table"]');await key(" ");await delay(400);await shot("03-ping-pong.png");await key("Escape");
  await tap('[aria-label="Play pinball"]');await find('[aria-label="Orbital pinball playfield"]');await key(" ");await delay(400);await shot("04-orbital-pinball.png");await key("Escape");
  await click("Kanban");await click("New card");await fill('input[name=title]',"Verified fictional Codex card");
  await fill('input[name=assignee]',"Fictional builder");await click("Create card");
  const getCard=async()=>Object.values((await readStore(root)).cards)[0];
  await waitFor("card creation",getCard);
  await find('input[name=title]');await fill('input[name=title]',"Verified fictional Codex card, edited");await click("Save changes");
  await waitFor("card edit",async()=>(await getCard())?.title.endsWith(", edited"));
  await waitFor("edited card rendered",()=>ev("document.querySelector('#card-detail')?.innerText.includes('revision 2')"));
  const move=async(status,note=null)=>{
    await find('[aria-label="Move card to"]');
    await fill('[aria-label="Move card to"]',status);
    if(note!==null)await fill('[aria-label="Blocker or completion evidence"]',note);
    await click("Move card");
    await waitFor("board moved "+status,async()=> (await getCard())?.status===status);
    await waitFor("raw UI rerender",()=>ev("document.querySelector('#card-detail').innerText.includes('revision "+(status==="todo"?3:status==="ready"?4:status==="running"?5:status==="review"?6:7)+"')"));
  };
  for(const status of ["todo","ready","running","review"])await move(status);
  await move("done","Actual browser-driven fixture closure with owner confirmation.");
  await shot("05-kanban-review-history.png");
  const d=await readStore(root),card=await getCard();
  assert.equal(d.records.length,1);assert.equal(d.records[0].card,card.id);
  await click("Open Brain record");await find("svg.graph");
  assert.ok(await ev("document.body.innerText.includes('Actual browser-driven fixture closure')"));
  await shot("06-agentic-brain.png");
  await cmd("DOM.enable");
  const {root:dom}=await cmd("DOM.getDocument");
  const {nodeId}=await cmd("DOM.querySelector",{nodeId:dom.nodeId,selector:"input[type=file]"});
  assert.ok(nodeId);
  await cmd("DOM.setFileInputFiles",{nodeId,files:[sample]});
  await find('[aria-label="Selected note preview"]');
  await ev("document.querySelector('#owner input[type=checkbox]').click()");
  await click("Import selected copy");await waitFor("single file import",async()=> (await readStore(root)).records.length===2);
  assert.match(await fs.readFile(sample,"utf8"),/!\[\[literal\]\]/);
  const original=(await readStore(root)).records.find(r=>r.kind==="reference");
  assert.equal(original.shared,false);
  const note=await fs.readFile(path.join(root,"notes","ahq-codex-"+original.id+".md"),"utf8");assert.match(note,/\n    !\[\[literal\]\]/);
  await click("Share privacy");await waitFor("privacy restored office",()=>ev("document.querySelector('#owner').hidden && !document.querySelector('#owner').textContent"));
  assert.equal(cdp.exceptions.length,0,"browser uncaught exceptions: "+JSON.stringify(cdp.exceptions));
  const external=cdp.requests.filter(x=>!x.startsWith(running.url)&&!x.startsWith("data:")&&!x.startsWith("blob:")&&x!=="about:blank");
  assert.deepEqual(external,[]);
  const result={passed:true,checks:["office renderer","real desk metadata","ping-pong entry","pinball entry","real Kanban create/edit lifecycle","explicit close records durable Brain note","single selected file import and literal Markdown","share privacy clears owner views","zero external page requests or uncaught exceptions"],pngs};
  await fs.writeFile(path.join(evidence,"browser-result.json"),JSON.stringify(result,null,2));
  console.log(JSON.stringify(result));
} finally{
  if(cdp){try{await cdp.cmd("Browser.close");}catch{}cdp.ws.close();}
  if(child&&child.exitCode===null){child.kill();await Promise.race([exit,delay(3000)]).catch(()=>{});}
  if(server)await new Promise(resolve=>{server.close(resolve);server.closeAllConnections();});
  await fs.rm(temp,{recursive:true,force:true,maxRetries:5,retryDelay:150});
}
