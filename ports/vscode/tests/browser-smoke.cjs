'use strict';
// Actual browser/Webview modules; public VS Code host contract mocked locally.
// Requires existing Chrome only. The test origin and browser profile are temporary.
const assert=require('node:assert/strict');
const fs=require('node:fs/promises');
const path=require('node:path');
const os=require('node:os');
const http=require('node:http');
const {spawn}=require('node:child_process');
const {setTimeout:sleep}=require('node:timers/promises');
const {fixture}=require('./mock-host.cjs');
const root=path.resolve(__dirname,'..');
const chrome=process.env.AHQ_CHROME||'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const entries=new Map(['board.mjs','bridge.mjs','office-entry.mjs','office.mjs','panel.css','logo.png'].map(n=>[n,path.join(root,'media',n)]));
const MIME={'.mjs':'text/javascript','.css':'text/css','.png':'image/png'};
const preload="window.acquireVsCodeApi=()=>({postMessage:async m=>{const kind=document.body.dataset.kind;try{const r=await fetch('/rpc/'+kind,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(m)});const data=await r.json();window.dispatchEvent(new MessageEvent('message',{data}));}catch{window.dispatchEvent(new MessageEvent('message',{data:{type:'result',id:m.id,ok:false,error:'Offline'}}));}},getState(){return {};},setState(){}});";
async function wait(f,ms=10000){
  const until=Date.now()+ms;
  let last,err;
  do{try{last=await f();if(last)return last;}catch(e){err=e;}await sleep(80);}while(Date.now()<until);
  throw Error('Browser condition timed out: '+f.toString()+' last '+last+' error '+err);
}
const card={title:'Synthetic release review',description:'Fixture task notes',project:'Demo',assignee:'Builder',links:[],shared:true};
async function run(){
  const tmp=await fs.mkdtemp(path.join(os.tmpdir(),'ahq-vscode-chromium-'));
  let proc,server,ws;
  const b=fixture(tmp,root);
  const known=new Set(['/office','/board']);
  let evaluate,errors=[];
  try{
    await b.host.commands.executeCommand('agenticHqVs.open');await b.host.commands.executeCommand('agenticHqVs.board');
    await b.send('office','rest','/agentic-brain/settings',{method:'POST',body:{enabled:true,agents:['default'],readers:[],titles:true,summary:true,workspace:false}});
    await b.send('board','board','create',card);
    server=http.createServer(async(req,res)=>{
      const p=new URL(req.url,'http://localhost').pathname;
      try{
        if(known.has(p)&&req.method==='GET'){
          const html=b.panels.get(p.slice(1)).webview.html.replace("connect-src 'none'","connect-src 'self'")
            .replace(/(<script type="module" nonce="([^"]+)")/,(_m,a,n)=>'<script nonce="'+n+'" src="/fixture-bridge.js"></script>'+a);
          res.writeHead(200,{'content-type':'text/html; charset=utf-8'});res.end(html);return;
        }
        if(p==='/fixture-bridge.js'){res.writeHead(200,{'content-type':'text/javascript'});res.end(preload);return;}
        if(p.startsWith('/media/')&&entries.has(p.slice(7))){
          const file=entries.get(p.slice(7));res.writeHead(200,{'content-type':MIME[path.extname(file)]});res.end(await fs.readFile(file));return;
        }
        if(['/rpc/office','/rpc/board'].includes(p)&&req.method==='POST'){
          let body='';
          for await(const chunk of req){body+=chunk;if(body.length>110000)throw Error('Request too large');}
          const m=JSON.parse(body);
          let result;
          try{result={type:'result',id:m.id,ok:true,value:await b.send(p.slice(5),m.method,...m.args)};}
          catch(e){result={type:'result',id:m.id,ok:false,error:e.message};}
          res.writeHead(200,{'content-type':'application/json'});res.end(JSON.stringify(result));return;
        }
        res.writeHead(404);res.end();
      }catch{res.writeHead(500);res.end();}
    });
    await new Promise(r=>server.listen(0,'127.0.0.1',r));const base='http://127.0.0.1:'+server.address().port;
    const profile=path.join(tmp,'chrome');
    proc=spawn(chrome,['--headless=new','--no-first-run','--disable-sync','--disable-background-networking','--disable-component-update','--disable-extensions','--disable-default-apps','--disable-gpu','--no-default-browser-check','--remote-debugging-port=0','--user-data-dir='+profile,'--window-size=1500,950','--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1, EXCLUDE localhost','about:blank'],{stdio:'ignore',windowsHide:true});
    let spawnError;proc.on('error',e=>{spawnError=e;});
    const port=await wait(async()=>{
      if(spawnError)throw spawnError;
      if(proc.exitCode!==null)throw Error('Browser terminated: '+proc.exitCode);
      return Number((await fs.readFile(path.join(profile,'DevToolsActivePort'),'utf8')).split(/\r?\n/)[0]);
    });
    const info=await (await fetch('http://127.0.0.1:'+port+'/json/list')).json();
    ws=new WebSocket(info.find(x=>x.type==='page').webSocketDebuggerUrl);
    await new Promise((resolve,reject)=>{ws.addEventListener('open',resolve,{once:true});ws.addEventListener('error',reject,{once:true});});
    let i=0;const pending=new Map();
    ws.addEventListener('message',({data})=>{
      const m=JSON.parse(String(data));
      if(m.id&&pending.has(m.id)){const [yes,no]=pending.get(m.id);pending.delete(m.id);if(m.error)no(Error(m.error.message));else yes(m.result);}
      if(m.method==='Runtime.exceptionThrown')errors.push(m.params.exceptionDetails.text+' '+(m.params.exceptionDetails.exception?.description||''));
    });
    const cdp=(method,params={})=>new Promise((yes,no)=>{const id=++i;pending.set(id,[yes,no]);ws.send(JSON.stringify({id,method,params}));});
    evaluate=async expression=>{const x=await cdp('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true});if(x.exceptionDetails)throw Error(x.exceptionDetails.exception?.description||x.exceptionDetails.text);return x.result.value;};
    const shot=async name=>{
      const x=await cdp('Page.captureScreenshot',{format:'png',captureBeyondViewport:false,fromSurface:true});
      await fs.writeFile(path.join(root,'evidence',name+'.png'),Buffer.from(x.data,'base64'));
    };
    await cdp('Page.enable');await cdp('Runtime.enable');await cdp('Emulation.setDeviceMetricsOverride',{width:1500,height:950,deviceScaleFactor:1,mobile:false});
    await cdp('Page.navigate',{url:base+'/board'});
    await wait(()=>evaluate("document.querySelector('[data-column=todo] h3')?.textContent==='Synthetic release review'"));
    await evaluate("document.querySelector('[data-column=todo] article button').click()");
    await wait(()=>evaluate("document.querySelector('dialog')?.open===true"));
    await evaluate("document.querySelector('dialog input[aria-label=Assignee]').value='Design Reviewer'; [...document.querySelectorAll('dialog button')].find(x=>x.textContent==='Save changes').click()");
    await wait(()=>evaluate("document.querySelector('[data-column=todo] article')?.textContent.includes('Design Reviewer')"));
    await evaluate("const m=document.querySelector('[data-column=todo] article select');m.value='review';m.dispatchEvent(new Event('change',{bubbles:true}))");
    await wait(()=>evaluate("document.querySelector('[data-column=review] article h3')?.textContent==='Synthetic release review'"));
    await shot('vscode-board-review');
    b.confirmations.push('Mark Done');
    await evaluate("[...document.querySelectorAll('[data-column=review] article button')].find(x=>x.textContent==='Mark Done').click()");
    await wait(()=>evaluate("document.querySelector('[data-column=done] article h3')?.textContent==='Synthetic release review'"));
    assert.equal((await b.send('office','rest','/agentic-brain')).records.length,1);
    await shot('vscode-board-done');
    const e={task:{name:'Synthetic native task',scope:{uri:b.f}}};await b.start.emit({execution:e});
    await cdp('Page.navigate',{url:base+'/office'});
    await wait(()=>evaluate("document.querySelector('.ohq-stage svg')?.childNodes.length>0&&document.body.innerText.includes('Local Kanban assignments')"),15000);
    await shot('vscode-office');
    await evaluate("[...document.querySelectorAll('button')].find(x=>x.textContent==='Agentic Brain').click()");
    await wait(()=>evaluate("document.body.innerText.includes('1 completion records')&&!!document.querySelector('.ohq-brain-node')"),15000);
    await shot('vscode-brain');
    await evaluate("[...document.querySelectorAll('button')].find(x=>x.textContent==='Close (Esc)'&&x.getClientRects().length).click()");
    await evaluate("document.querySelector('[aria-label=\"Play pinball\"]').dispatchEvent(new MouseEvent('click',{bubbles:true}))");
    await wait(()=>evaluate("!!document.querySelector('[aria-label=\"First-person pinball\"]')"));
    await evaluate("[...document.querySelectorAll('button')].find(x=>x.textContent==='Hold / release plunger').click()");
    await shot('vscode-pinball');
    await evaluate("[...document.querySelectorAll('button')].find(x=>x.textContent==='Stop playing (Esc)').click()");
    await evaluate("document.querySelector('[aria-label=\"Play ping pong\"]').dispatchEvent(new MouseEvent('click',{bubbles:true}))");
    await wait(()=>evaluate("!!document.querySelector('.ohq-game[aria-label=\"Ping pong table\"]')"));
    await shot('vscode-ping-pong');
    assert.deepEqual(errors,[]);console.log('Browser UI: board edit/assign/move/Done, native task desk office, persisted completion graph, both games; fresh fixture, no runtime exceptions.');
  }catch(e){if(evaluate)console.error(JSON.stringify({page:await evaluate('({url:location.href,text:document.body?.innerText,fixture:typeof acquireVsCodeApi,scripts:[...document.scripts].map(s=>s.src)})').catch(()=>null),errors}));throw e;}finally{
    if(ws)ws.close();
    if(proc&&proc.exitCode===null){proc.kill();await Promise.race([new Promise(y=>proc.once('exit',y)),sleep(2000)]);}
    b.runtime.dispose();if(server)server.close();
    await fs.rm(tmp,{recursive:true,force:true,maxRetries:4,retryDelay:180}).catch(()=>{});
  }
}
run().catch(e=>{console.error(e);process.exitCode=1;});
