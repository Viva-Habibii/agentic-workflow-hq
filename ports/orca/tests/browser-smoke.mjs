import assert from 'node:assert/strict';
import http from 'node:http';
import {spawn} from 'node:child_process';
import {existsSync,mkdtempSync,readFileSync,mkdirSync,rmSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import activate from '../dist/plugin/src/main.mjs';

let ws='test-workspace';
const vals=new Map(),handlers=new Map(),saved=[];
const ops={
 'workspace.readContext':()=>({workspaceId:ws,displayName:'Synthetic Orca Project'}),
 'agents.list':()=>({agents:[
  {terminalId:'one',title:'Builder',agent:'codex',state:'working',sessionId:'a',task:{title:'HIDDEN FIXTURE PAYLOAD'}},
  {terminalId:null,title:'Reviewer',agent:'claude',state:'waiting',sessionId:'b'},
  {terminalId:'three',title:'Scout',agent:'codex',state:'done',sessionId:'c'}]}),
 'storage.get':p=>({value:structuredClone(vals.get(p.key)??null)}),
 'storage.set':p=>{vals.set(p.key,structuredClone(p.value));return {ok:true};},
 'plugin.request':async p=>({output:await handlers.get(p.name)(p.input,{})}),
 'files.saveAs':p=>{saved.push(p);return {status:'saved'};}
};
const call=async (method,input)=>{if(!Object.hasOwn(ops,method))throw Error('Unexpected '+method);return ops[method](input);};
activate({host:{call},panels:{handle:(n,f)=>handlers.set(n,f),post:()=>{}}});
const types={'index.html':'text/html','app.mjs':'text/javascript','core.mjs':'text/javascript','office.mjs':'text/javascript','bridge.mjs':'text/javascript','style.css':'text/css'};
const server=http.createServer(async(req,res)=>{
 if(req.method==='POST'&&req.url==='/fixture-rpc'){
  try{
   let b='';for await(const c of req){b+=c;if(b.length>65536)throw Error('oversized fixture call');}
   const [n,x]=JSON.parse(b);
   res.end(JSON.stringify({result:await call(n,x)}));
  }catch(e){res.end(JSON.stringify({error:e.message}));}return;
 }
 const name=req.url.slice(4);
 if(!req.url.startsWith('/ui/')||!Object.hasOwn(types,name)){res.writeHead(404).end();return;}
 let bytes=readFileSync(new URL('../dist/plugin/ui/'+name,import.meta.url));
 if(name==='index.html')bytes=bytes.toString().replace("connect-src 'none'","connect-src 'self'");
 res.writeHead(200,{'Content-Type':types[name]+'; charset=utf-8'}).end(bytes);
});
await new Promise(r=>server.listen(0,'127.0.0.1',r));
const origin='http://127.0.0.1:'+server.address().port, temp=mkdtempSync(join(tmpdir(),'orca-hq-smoke-'));
const chrome=[process.env.HQ_CHROME,'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe','C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe'].find(p=>p&&existsSync(p));
const wait=ms=>new Promise(r=>setTimeout(r,ms));
let child,socket;
const errors=[],network=[],passed=[];
try{
 if(!chrome)throw Error('Existing Chrome/Edge unavailable');
 child=spawn(chrome,['--headless=new','--disable-gpu','--disable-background-networking','--disable-component-update','--no-first-run','--disable-extensions','--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1','--window-size=1365,850','--remote-debugging-port=0','--user-data-dir='+temp,'about:blank'],{stdio:'ignore',windowsHide:true});
 const mark=join(temp,'DevToolsActivePort');
 for(let i=0;i<100&&!existsSync(mark);i++)await wait(50);
 const port=readFileSync(mark,'utf8').split(/\s/)[0];
 const [page]=(await (await fetch('http://127.0.0.1:'+port+'/json/list')).json()).filter(x=>x.type==='page');
 socket=new WebSocket(page.webSocketDebuggerUrl);
 await new Promise((y,n)=>{socket.addEventListener('open',y,{once:true});socket.addEventListener('error',n,{once:true});});
 let sn=0;const waiters=new Map();
 socket.addEventListener('message',e=>{
  const m=JSON.parse(e.data),w=waiters.get(m.id);
  if(w){clearTimeout(w.timer);waiters.delete(m.id);if(m.error)w.n(Error(m.error.message));else w.y(m.result);}
  if(m.method==='Runtime.exceptionThrown')errors.push(m.params.exceptionDetails?.exception?.description||m.params.exceptionDetails?.text);
  if(m.method==='Network.requestWillBeSent')network.push(m.params.request.url);
 });
 const cdp=(method,params={})=>new Promise((y,n)=>{
  const id=++sn,timer=setTimeout(()=>{waiters.delete(id);n(Error('timeout '+method));},5000);waiters.set(id,{y,n,timer});socket.send(JSON.stringify({id,method,params}));
 });
 const ev=async expression=>{
  const r=await cdp('Runtime.evaluate',{expression,awaitPromise:true,returnByValue:true});
  if(r.exceptionDetails)throw Error(r.exceptionDetails.exception?.description||r.exceptionDetails.text);return r.result.value;
 };
 const ok=async (label,expr)=>{
  for(let i=0;i<100;i++){if(await ev(expr)){passed.push(label);return;}await wait(50);}
  throw Error('UI wait: '+label+'\n'+(await ev('document.body.innerText')).slice(0,1300));
 };
 const click=s=>ev('document.querySelector('+JSON.stringify(s)+').click();true');
 const btn=t=>ev('Array.from(document.querySelectorAll("button")).find(x=>x.textContent.trim()==='+JSON.stringify(t)+').click();true');
 const pointer=async text=>{
   const pt=await ev('(()=>{const b=[...document.querySelectorAll("button")].find(b=>b.textContent.trim()==='+JSON.stringify(text)+');b.scrollIntoView({block:"center"});const r=b.getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2}})()');
   for(const type of ['mousePressed','mouseReleased'])await cdp('Input.dispatchMouseEvent',{type,...pt,button:'left',clickCount:1});
 };
 const set=(s,v)=>ev('document.querySelector('+JSON.stringify(s)+').value='+JSON.stringify(v)+';true');
 const shot=async name=>{mkdirSync('.test-output',{recursive:true});writeFileSync(join('.test-output',name+'.png'),Buffer.from((await cdp('Page.captureScreenshot',{format:'png'})).data,'base64'));};
 await cdp('Runtime.enable');await cdp('Network.enable');await cdp('Page.enable');
 await cdp('Page.addScriptToEvaluateOnNewDocument',{source:'('+function(){
  if(location.hostname!=='127.0.0.1')return;
  const call=async(n,x={})=>{const a=await (await fetch('/fixture-rpc',{method:'POST',body:JSON.stringify([n,x])})).json();if(a.error)throw Error(a.error);return a.result;};
  const listeners=new Map();
  window.orca={api:{major:1,minor:10},host:{has:()=>true,call},on:(n,f)=>{listeners.set(n,f);return {dispose(){listeners.delete(n)}};},plugin:{on:()=>({dispose(){}})},files:{saveAs:p=>call('files.saveAs',p)},document:{get:async()=>({version:1,content:{kind:'text',text:''}})}};
  window.switchFixture=()=>listeners.get('workspace.changed')?.({});
  localStorage.setItem('orca-hq-pref-v1:office-tour-v1','true');
 }.toString()+')();'});
 await cdp('Page.navigate',{url:origin+'/ui/index.html'});
 await ok('Pinned renderer and native-scoped synthetic roster','document.querySelectorAll(".ohq-desk").length===3 && document.body.innerText.includes("3 observed")');
 await ok('Private payload absent, both arcade landmarks present','!document.body.innerText.includes("HIDDEN FIXTURE PAYLOAD") && [...document.querySelectorAll("[aria-label]")].some(e=>/pinball/i.test(e.getAttribute("aria-label"))) && [...document.querySelectorAll("[aria-label]")].some(e=>/ping.pong/i.test(e.getAttribute("aria-label")))');
 await shot('01-orca-office');
 const hit=s=>ev('[...document.querySelectorAll("[aria-label]")].find(e=>'+s+').dispatchEvent(new MouseEvent("click",{bubbles:true}));true');
 await ev('document.querySelector(".ohq-desk").dispatchEvent(new MouseEvent("click",{bubbles:true})); true');
 await ok('Observed agent desk shows only Orca metadata','document.querySelector(".ohq-desk-summary")?.innerText.includes("Orca metadata only")');await shot('06-orca-desk');await btn('Close (Esc)');
 await hit('/pinball/i.test(e.getAttribute("aria-label"))');await ok('Actual native-sized Pinball canvas opened','!!document.querySelector(".ohq-arcade .ohq-pin-hud")');await shot('02-orca-pinball');
 await ev('document.body.dispatchEvent(new KeyboardEvent("keydown",{key:"Escape",bubbles:true}));true');
 await hit('/ping.pong/i.test(e.getAttribute("aria-label"))');await ok('Actual Ping Pong table opened','!!document.querySelector(".ohq-game:not(.ohq-arcade)")');await shot('03-orca-ping-pong');
 await click('[data-tab=board]');await ok('Native worker bridge loads six lanes','document.querySelectorAll(".lane").length===6');
 await btn('New card');await set('input[name=title]','Ship synthetic workspace');await set('input[name=assignee]','Reviewer');await btn('Create card');
 await ok('Stable ID backed by persisted board','!!document.querySelector("[data-card=AHQ-0001]")');
 await click('[data-card=AHQ-0001]');await set("select[aria-label='Move card to']",'running');await btn('Move card');
 await ok('Card moves to Running','!!document.querySelector("[data-lane=running] [data-card=AHQ-0001]")');await shot('04-orca-kanban');
 await click('[data-tab=brain]');await ok('Recording is off initially','document.body.innerText.includes("Enable recording")');await btn('Enable recording');
 await ok('Recording on with no backfill','document.body.innerText.includes("Stop recording") && document.body.innerText.includes("No matching records")');
 await click('[data-tab=board]');await ok('Board still intact','!!document.querySelector("[data-card=AHQ-0001]")');
 await click('[data-card=AHQ-0001]');await set('textarea[name=evidence]','Reviewed synthetic smoke test.\n-----BEGIN PRIVATE KEY-----\nFAKEORCAbrowserKEYBODY');
 await click("input[aria-label='Confirm Task Done']");await btn('Mark Done');
 await ok('Explicit checked Done with evidence','!!document.querySelector("[data-lane=done] [data-card=AHQ-0001]")');
 await click('[data-tab=brain]');await ok('Brain evidence graph linked to real card','document.querySelectorAll("svg.brain-graph [role=button]").length===1');
 await click('.records .record');await ok('Evidence visible as Markdown text','document.querySelector("#brain-evidence").innerText.includes("Reviewed synthetic smoke")');
 await pointer('Save Markdown copy');await ok('Selected record passed to native Save As fixture','document.querySelector("#notice").innerText.includes("Markdown copy saved")');
 assert.match(saved[0].data,/orca-hq-card: AHQ-0001/);
 assert.match(saved[0].data,/\[redacted private key\]/);
 assert.doesNotMatch(saved[0].data,/FAKEORCAbrowserKEYBODY/);
 passed.push('Cut-off fictional private key absent from exact worker Save As bytes');
 await shot('05-orca-brain');
 await ev('document.querySelector("details").open=true;const x=document.querySelector("input[type=file]");const dt=new DataTransfer();dt.items.add(new File(["# Selected fixture\\nLiteral body"],"fixture.md",{type:"text/markdown"}));x.files=dt.files;x.dispatchEvent(new Event("change"));true');
 await ok('Single Markdown copy asks for explicit approval','document.body.innerText.includes("Confirm selected note copy")');await set("select[aria-label='Optional linked card']",'AHQ-0001');await btn('Confirm selected note copy');
 await ok('Selected literal note copied','document.querySelectorAll(".records .record").length===2');
 const stale=await call('plugin.request',{name:'hq.board',input:{op:'list',workspace:ws}});
 await call('plugin.request',{name:'hq.board',input:{op:'recording',enabled:false,confirm:true,revision:stale.output.revision,workspace:ws}});
 await pointer('Save Markdown copy');await ok('Stale preview cannot export after remote Stop even with a real click','document.body.innerText.includes("Nothing saved")||document.body.innerText.includes("Board or consent changed")');
 assert.equal(saved.length,1);
 await ok('Stop hides evidence without changing board','document.body.innerText.includes("copies or evidence") && !document.querySelector(".record")');
 await click('[data-tab=board]');await ok('Board returned','!!document.querySelector("[data-card=AHQ-0001]")');await click('[data-card=AHQ-0001]');await btn('Reopen');
 await ok('Reopen returns to Ready','!!document.querySelector("[data-lane=ready] [data-card=AHQ-0001]")');
 ws='other-workspace';await ev('window.switchFixture();true');await ok('Workspace switch clears old board','document.querySelectorAll(".lane").length===6 && !document.querySelector("[data-card]")');
 await click('[data-tab=office]');await ok('Office still available in second workspace','document.querySelectorAll(".ohq-desk").length===3');await click("[aria-label='Screen share privacy']");
 await ok('Screen share obscures workspace and disables private views','document.querySelector("#workspace").innerText.includes("Private workspace") && document.querySelector("[data-tab=board]").disabled && document.querySelector("[data-tab=brain]").disabled');
 assert.deepEqual(errors,[]);assert.deepEqual(network.filter(x=>!x.startsWith(origin+'/')&&!x.startsWith('data:')),[]);
 console.log(JSON.stringify({passed,errors,saveCalls:saved.length},null,2));
}finally{
 socket?.close();if(child&&!child.killed)child.kill();server.closeAllConnections();server.close();await wait(120);
 try{rmSync(temp,{recursive:true,force:true,maxRetries:2,retryDelay:100});}catch{}
}
