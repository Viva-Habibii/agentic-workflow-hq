'use strict';
// Isolated Chromium + actual extension handler. The shim transports VS Code
// Webview messages over secret-path localhost for this test only. No live IDE.
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),http=require('node:http'),crypto=require('node:crypto');
const {spawn}=require('node:child_process');
const {strict:assert}=require('node:assert');
const {inject}=require('../src/extension.cjs');
const {openStore,acceptHook}=require('../src/core.cjs');
const project=path.join(__dirname,'..'), media=path.join(project,'media');
const chrome=process.env.HQ_TEST_CHROME||'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
async function until(fn, name, ms=6000){
  const deadline=Date.now()+ms;
  while(Date.now()<deadline){const value=await fn();if(value)return value;await sleep(90)}
  throw Error('Browser fixture timed out: '+name);
}
const nonce=crypto.randomBytes(12).toString('hex'),prefix='/'+nonce;
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'cursor-hq-chromium-'));
const workspace=path.join(tmp,'fixture-workspace'), storage=path.join(tmp,'global');
const vault=path.join(tmp,'vault'), exportDir=path.join(vault,'Agentic Brain'), ref=path.join(vault,'Selected.md');
fs.mkdirSync(workspace);fs.mkdirSync(exportDir,{recursive:true});
fs.writeFileSync(ref,'# Selected fixture\n\nDo not activate [[external]] references.\n');
const store=openStore(path.join(storage,'workspaces-v1'),workspace);
store.setConsent('observe',true);
acceptHook(store,{hook_event_name:'beforeSubmitPrompt',conversation_id:'fixture-alpha',generation_id:'gen-one',workspace_roots:[workspace]});
const fixturePanel={visible:true,reveal(){},dispose(){fixturePanel.visible=false},onDidDispose(){return {dispose(){}}},webview:{
  html:'',cspSource:'',asWebviewUri:u=>u,onDidReceiveMessage(){return {dispose(){}}},postMessage(body){if(!body.policyChanged)reply=body;return Promise.resolve(true)}
}};
let answerPath, reply;
const uri=p=>({scheme:'file',fsPath:p});
const vscode={
  workspace:{isTrusted:true,workspaceFolders:[{uri:uri(workspace)}],onDidChangeWorkspaceFolders:()=>({dispose(){}})},
  Uri:{joinPath:(_uri,...components)=>origin+prefix+'/assets/'+components.slice(-1)[0]},
  env:{},ViewColumn:{Active:1}, commands:{registerCommand:()=>({dispose(){}})},
  window:{
    createWebviewPanel:()=>fixturePanel,
    showOpenDialog:opts=>Promise.resolve([uri(opts.canSelectFolders?exportDir:ref)]),
    showInformationMessage:(_m,_o,label)=>Promise.resolve(label),
    showWarningMessage:(_m,_o,label)=>Promise.resolve(label)
  }
};
let origin,app,proc,ws;
const getBody=async req=>{
  const arr=[];let size=0;for await(const c of req){size+=c.length;if(size>12000)throw Error('oversize');arr.push(c)}
  return JSON.parse(Buffer.concat(arr).toString('utf8'));
};
const server=http.createServer(async(req,res)=>{
  try{
    if(req.url===prefix+'/'){
      // Only the synthetic browser shim needs this loopback transport.
      const html=fixturePanel.webview.html.replace("connect-src 'none'","connect-src "+origin).replace('<script type="module"','<script src="'+prefix+'/fixture-bridge.js"></script><script type="module"');
      res.setHeader('Content-Type','text/html');res.end(html);return;
    }
    if(req.url===prefix+'/fixture-bridge.js'){
      res.setHeader('Content-Type','application/javascript');
      res.end("window.acquireVsCodeApi=()=>{let state={};return {getState:()=>state,setState:x=>(state=x),postMessage:m=>fetch('"+prefix+"/rpc',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(m)}).then(r=>r.json()).then(r=>window.postMessage(r,location.origin))}}");return;
    }
    if(req.url===prefix+'/rpc'&&req.method==='POST'){
      const message=await getBody(req);
      reply=null;await app.perform(fixturePanel,message);
      const result=reply?.id===message.id?reply:{id:message.id,ok:false,error:'Rejected fixture request'};
      res.setHeader('Content-Type','application/json');res.end(JSON.stringify(result));return;
    }
    if(req.url.startsWith(prefix+'/assets/')){
      const name=req.url.slice((prefix+'/assets/').length);
      if(['panel.mjs','office.mjs','panel.css'].includes(name)){
        res.setHeader('Content-Type',name.endsWith('.css')?'text/css':'application/javascript');
        fs.createReadStream(path.join(media,name)).pipe(res);return;
      }
    }
    res.writeHead(404);res.end();
  }catch(e){res.writeHead(400);res.end('bad fixture request')}
});
const possibleErrors=[], requests=[];
async function run(){
  assert.ok(fs.existsSync(chrome),'Existing Chrome binary required, no download');
  await new Promise(r=>server.listen(0,'127.0.0.1',r));origin='http://127.0.0.1:'+server.address().port;
  fixturePanel.webview.cspSource=origin;
  app=inject(vscode,{extensionPath:project,extensionUri:{},globalStorageUri:uri(storage),subscriptions:[]});
  await app.open();
  assert.ok(fixturePanel.webview.html.includes('connect-src \'none\''));
  const profile=path.join(tmp,'chrome-profile');
  proc=spawn(chrome,['--headless','--disable-gpu','--disable-background-networking','--disable-default-apps','--disable-extensions','--disable-sync','--disable-component-update','--no-first-run','--remote-debugging-port=0','--user-data-dir='+profile,'--window-size=1344,900','about:blank'],{stdio:'ignore',windowsHide:true});
  const dbg=await until(()=>{try{return Number(fs.readFileSync(path.join(profile,'DevToolsActivePort'),'utf8').split('\n')[0])}catch{}},'Chrome debug port',10000);
  const pages=await (await fetch('http://127.0.0.1:'+dbg+'/json/list')).json(), tab=pages.find(p=>p.type==='page');
  ws=new WebSocket(tab.webSocketDebuggerUrl);
  await new Promise((r,j)=>{ws.addEventListener('open',r,{once:true});ws.addEventListener('error',j,{once:true})});
  const pending=new Map();let seq=0;
  ws.addEventListener('message',ev=>{
    const m=JSON.parse(ev.data);
    if(m.id&&pending.has(m.id)){const {resolve,reject}=pending.get(m.id);pending.delete(m.id);if(m.error)reject(Error(m.error.message));else resolve(m.result)}
    if(m.method==='Runtime.exceptionThrown')possibleErrors.push(m.params.exceptionDetails.exception?.description||m.params.exceptionDetails.text);
    if(m.method==='Network.requestWillBeSent')requests.push(m.params.request.url);
  });
  const send=(method,params={})=>new Promise((resolve,reject)=>{const id=++seq;pending.set(id,{resolve,reject});ws.send(JSON.stringify({id,method,params}));setTimeout(()=>{if(pending.delete(id))reject(Error(method+' timed out'))},7000).unref()});
  const ev=async expression=>{
    const out=await send('Runtime.evaluate',{expression,awaitPromise:true,returnByValue:true});
    if(out.exceptionDetails)throw Error(out.exceptionDetails.exception?.description||out.exceptionDetails.text);
    return out.result.value;
  };
  const ready=(expression,name)=>until(()=>ev(expression),name);
  const click=async selector=>{assert.ok(await ev('(()=>{const b=document.querySelector('+JSON.stringify(selector)+');b?.click();return !!b})()'),selector)};
  const byText=label=>'[...document.querySelectorAll("button")].find(b=>b.textContent.trim()==='+JSON.stringify(label)+')';
  const btn=async label=>{assert.ok(await ev('(()=>{const b='+byText(label)+';b?.click();return !!b})()'),label)};
  await send('Runtime.enable');await send('Network.enable');await send('Page.enable');
  await send('Page.navigate',{url:origin+prefix+'/'});
  await ready('!!document.querySelector("#office .ohq") && document.getElementById("office").textContent.includes("Working")','office renderer and true fixture receipt');
  await click('button[data-tab=board]');
  await ready('!!document.querySelector(".board .column")','board');
  assert.equal(await ev('document.querySelectorAll(".column").length'),6);
  await btn('New card');
  assert.ok(await ev('(()=>{const f=document.querySelector("dialog[open] form");f.elements.title.value="Review isolated Cursor bridge";f.elements.assignee.value="Reviewer";f.elements.project.value="Proof";f.requestSubmit();return true})()'));
  await ready('document.querySelector(".card")?.textContent.includes("Review isolated Cursor bridge")','created real card');
  await ev('(()=>{const s=document.querySelector(".card select");s.value="ready";s.dispatchEvent(new Event("change",{bubbles:true}));return true})()');
  await ready('document.querySelector(\"section[aria-label=Ready] .card\")!==null','moved to Ready');
  await click('button[data-tab=brain]');
  await ready('!!'+byText('Enable recording'),'brain disabled');
  await btn('Enable recording');
  await ready('!!'+byText('Stop recording'),'brain explicit opt-in');
  await click('button[data-tab=board]');
  await ready('!!'+byText('Close as done'),'close control');
  await btn('Close as done');
  await ready('document.querySelector(\"section[aria-label=Done] .card\")!==null','confirmed task completion');
  await click('button[data-tab=brain]');
  await ready('document.querySelector(".results")?.textContent.includes("Review isolated Cursor bridge")','linked completion in UI');
  await btn('Proof');
  await ready("[...document.querySelectorAll('.canvas g[role=button]')].filter(n=>Number(n.getAttribute('opacity'))===1).length>=4",'selected project unfolds task, note and assigned label');
  await btn('Import one Markdown note');
  await ready('document.querySelector(".results")?.textContent.includes("Selected")','explicit selected reference import');
  await btn('Export to Obsidian folder');
  await ready('document.getElementById("status").textContent.includes("exported")','explicit exclusive export');
  const notes=fs.readdirSync(exportDir);
  assert.equal(notes.length,4);
  assert.match(fs.readFileSync(path.join(exportDir,notes.find(n=>n.startsWith('cursor-reference-'))),'utf8'),/    # Selected fixture/);
  assert.match(fs.readFileSync(ref,'utf8'),/^# Selected fixture/);
  assert.deepEqual(possibleErrors,[]);
  const outside=requests.filter(url=>!url.startsWith(origin+prefix+'/')&&!url.startsWith('data:')&&url!==origin+'/favicon.ico');
  assert.deepEqual(outside,[],'unapproved browser request');
  if(requests.includes(origin+'/favicon.ico')) console.log('Chrome requested its normal loopback favicon; returned 404.');
  const output=path.join(project,'evidence','synthetic-brain-browser.png');
  fs.mkdirSync(path.dirname(output),{recursive:true});const photo=await send('Page.captureScreenshot',{format:'png'});
  fs.writeFileSync(output,Buffer.from(photo.data,'base64'));
  const bounded=store.addTask('Bounded audit fixture');
  for(let n=0;n<85;n++)store.changeTask(bounded.id,{evidence:'fixture update '+n});
  await click('button[data-tab=board]');
  await ready('!!'+byText('Bounded audit fixture'),'bounded history fixture on board');
  await btn('Bounded audit fixture');
  await ready('document.querySelector("dialog[open] details summary")?.textContent.includes("80 entries (older changes trimmed)")','visible audit-trim notice');
  const rows=await ev('[...document.querySelectorAll("dialog[open] details p")].map(p=>p.textContent)');
  assert.equal(rows.length,80);
  assert.ok(rows.at(-1).includes('created'));
  assert.ok(rows[0].includes('fixture update 84'));
  console.log('PASS: 85 updates keep a visible creation event and disclose older audit omissions.');
  console.log('PASS: isolated Chromium office receipt, six-column board, create/move/close, Brain opt-in/graph, one selected reference, four exclusive Markdown files; original unchanged; no uncaught JS or external browser requests.');
}
run().catch(e=>{console.error(e.stack);if(possibleErrors.length)console.error('Browser errors:',possibleErrors);process.exitCode=1})
  .finally(async()=>{ws?.close();proc?.kill();server.close();await sleep(180);try{fs.rmSync(tmp,{recursive:true,force:true,maxRetries:4,retryDelay:200})}catch{console.log('Disposable Chrome profile could not be deleted yet.')}});