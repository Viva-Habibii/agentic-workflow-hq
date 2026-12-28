// Synthetic local browser smoke of the shipped Blob-loaded Canvas App, never a live host.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { existsSync, mkdtempSync, readFileSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
const chrome=process.env.CHROME_PATH||['C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe','C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe','/usr/bin/chromium'].find(existsSync);
if(!chrome)throw new Error('Set CHROME_PATH to an existing browser; this test does not install one.');
const fixture=`<!doctype html><meta charset=utf-8><title>OpenHands HQ isolated fixture</title><style>body{margin:14px;background:#161a17}#host{min-height:680px}</style><h1 style="position:absolute;left:-10000px">Isolated OpenHands Canvas fixture</h1><div id="host"></div>
<script type="module" nonce="synthetic-fixture">
const u=URL.createObjectURL(new Blob([await (await fetch('/extension.js')).text()],{type:'text/javascript'}));
const m=await import(u);const {activate}=m;URL.revokeObjectURL(u);
let mount,current;window.hostRequests=[];
const host={apiVersion:'1',backend:{id:'synthetic-local',kind:'local',orgId:'test'},extension:{name:'agentic-workflow-hq-openhands'},registerPage(id,fn){if(id!=='headquarters')throw Error(id);mount=fn;return ()=>{mount=null}},agentServer:{async request(input){hostRequests.push(input);if(input.path.startsWith('/api/conversations/'))return{id:'12345678-1234-4234-9234-123456789012',execution_status:window.syntheticStatus||'running',title:'PRIVATE DO NOT RENDER'};if(input.path==='/api/file/home')return{home:'/fixture'};if(input.path.startsWith('/api/file/download?'))return{id:'bb1122334455',status:'finished',rev:1,title:'Synthetic native ticket'};throw Error('Unexpected request '+input.path)}}};
const off=activate(host);
// Independent fixture writer: simulate another window with delayed/missing BroadcastChannel delivery.
window.fixtureSnapshot=async()=>{const db=await m.openBoardDB(indexedDB,m.storageScope(host.backend));try{return await db.read()}finally{db.close()}};
window.fixtureSetRecording=async enabled=>{const db=await m.openBoardDB(indexedDB,m.storageScope(host.backend));try{await db.change(b=>m.applyBoard(b,{type:'recording',enabled,confirmed:true,consentEpoch:m.brainEpoch(b)}))}finally{db.close()}};
window.fixtureDownloads=[];const nativeClick=HTMLAnchorElement.prototype.click;
HTMLAnchorElement.prototype.click=function(){if(this.download){window.fixtureDownloads.push(this.download);return}return nativeClick.call(this)};

window.reopenHQ=(route='')=>{current?.();current=mount({container:document.querySelector('#host'),path:route});};
window.closeHQ=()=>{current?.();off();};
reopenHQ();
</script>`;
const bundle=readFileSync(new URL('../extension.js',import.meta.url));
const server=createServer((req,res)=>{
 const h={'Cache-Control':'no-store','Content-Security-Policy':"default-src 'none'; script-src 'nonce-synthetic-fixture' blob:; style-src 'unsafe-inline'; connect-src 'self'; img-src data:; font-src 'none'; media-src data:"};
 if(req.url==='/extension.js'){res.writeHead(200,{...h,'Content-Type':'text/javascript'});res.end(bundle)}
 else if(req.url==='/'){res.writeHead(200,{...h,'Content-Type':'text/html; charset=utf-8'});res.end(fixture)}
 else{res.writeHead(404);res.end('not found')}
});
await new Promise(r=>server.listen(0,'127.0.0.1',r));
const origin='http://127.0.0.1:'+server.address().port;
const temp=mkdtempSync(path.join(tmpdir(),'openhands-hq-fixture-'));
const proc=spawn(chrome,['--headless=new','--disable-gpu','--disable-background-networking','--disable-component-update','--disable-sync','--no-first-run','--no-default-browser-check',
 '--proxy-server=127.0.0.1:1','--proxy-bypass-list=127.0.0.1','--remote-debugging-address=127.0.0.1','--remote-debugging-port=0','--user-data-dir='+temp,'about:blank'],{stdio:'ignore'});
const delay=ms=>new Promise(r=>setTimeout(r,ms));
let socket,serial=0;
const waiters=new Map(),errors=[],network=[];
let exited;const done=new Promise(r=>proc.once('exit',r));proc.once('error',e=>{exited=e});done.then(()=>{exited??=new Error('Fixture browser stopped')});
const call=(method,params={})=>new Promise((resolve,reject)=>{const id=++serial;const timer=setTimeout(()=>{waiters.delete(id);reject(new Error('CDP timeout: '+method))},15000);
 waiters.set(id,(msg)=>{clearTimeout(timer);if(msg.error)reject(new Error(msg.error.message));else resolve(msg.result)});socket.send(JSON.stringify({id,method,params}));});
const evaluate=async (expression)=>{const result=await call('Runtime.evaluate',{expression,awaitPromise:true,returnByValue:true});if(result.exceptionDetails)throw new Error(result.exceptionDetails.exception?.description||result.exceptionDetails.text);return result.result.value;};
try{
 const f=path.join(temp,'DevToolsActivePort');
 for(let i=0;i<90&&!existsSync(f)&&!exited;i++)await delay(100);
 if(exited)throw exited;
 const port=readFileSync(f,'utf8').split(/\r?\n/)[0];
 const tabs=await (await fetch('http://127.0.0.1:'+port+'/json/list')).json();
 socket=new WebSocket(tabs.find(t=>t.type==='page').webSocketDebuggerUrl);
 socket.onmessage=e=>{const m=JSON.parse(e.data);if(m.id){waiters.get(m.id)?.(m);waiters.delete(m.id)}
 else if(m.method==='Runtime.exceptionThrown')errors.push(m.params.exceptionDetails.exception?.description||m.params.exceptionDetails.text);
 else if(m.method==='Network.requestWillBeSent')network.push(m.params.request.url);};
 await new Promise((r,j)=>{socket.onopen=r;socket.onerror=j;});
 await call('Page.enable');await call('Runtime.enable');await call('Network.enable');
 const screenshot=async name=>{const file=await call('Page.captureScreenshot',{format:'png',captureBeyondViewport:false});writeFileSync(path.join('.test-evidence',name+'.png'),Buffer.from(file.data,'base64'))};
 await call('Emulation.setDeviceMetricsOverride',{width:1450,height:890,deviceScaleFactor:1,mobile:false});
 await call('Page.navigate',{url:origin+'/'});
 for(let i=0;i<70;i++){try{if(await evaluate("!!document.querySelector('.ah-tabs button')"))break}catch{}await delay(100)}
 mkdirSync('.test-evidence',{recursive:true});
 const helpers=` const sleep=ms=>new Promise(r=>setTimeout(r,ms));
 const wait=async(fn,label)=>{for(let i=0;i<70;i++){const x=fn();if(x)return x;await sleep(60)}throw Error('Missing '+label+' / '+document.querySelector('.ah-status')?.textContent)};
 const btn=text=>[...document.querySelectorAll('.ahq-openhands button')].find(x=>x.textContent===text);
 const click=async text=>(await wait(()=>btn(text),text)).click();
 const by=(selector)=>wait(()=>document.querySelector(selector),selector);
 const has=text=>document.querySelector('.ahq-openhands')?.textContent.includes(text);
 const fill=async(selector,value)=>{const x=await by(selector);x.value=value;x.dispatchEvent(new Event('input',{bubbles:true}));};
 `;
 const go=(body)=>evaluate('(async()=>{'+helpers+body+'})()');
 await go(`
 await by('.ohq-stage svg');
 await click('OpenHands links');
 await fill('[name=conversation-uuid]','12345678-1234-4234-9234-123456789012');await fill('[name=office-alias]','Fixture Builder');
 await click('Read conversation status');await wait(()=>has('Fixture Builder · Running conversation'),'observed status');
 await fill('[name=kanban-manager-workspace]','aa1122334455');await fill('[name=kanban-manager-ticket]','bb1122334455');
 await click('Read selected native ticket');await click('Accept selected observation');await wait(()=>has('Synthetic native ticket · finished · rev 1'),'native observation');
 if(hostRequests.length!==5||hostRequests.some(r=>r.method!=='GET'))throw Error('unexpected requests');
 await click('Office');await by('.ohq-desk');await wait(()=>has('Fixture Builder'),'office roster');if(has('PRIVATE DO NOT RENDER')||has('0 tokens'))throw Error('Private title or invented token figure rendered.');
 `);
 await screenshot('01-office');
 await go(`
 const desk=await by('.ohq-desk');desk.dispatchEvent(new MouseEvent('click',{bubbles:true}));
 await by('.ohq-pc');await wait(()=>has('Metadata only')&&has('Token totals not provided'),'desk metadata');
 await click('Kanban');
 await click('New card');await fill('[name=card-title]','Finish fixture design');await fill('[name=card-assignee]','Fixture Builder');
 await click('Create card');await wait(()=>has('Finish fixture design')&&has('revision 1'),'new card');
 await fill('[name=destination-lane]','review');await click('Move card');await wait(()=>has('revision 2 · review'),'move');
 `);
 await screenshot('02-kanban');
 await go(`
 await click('New card');await fill('[name=card-title]','Unrelated sentinel');await click('Create card');await wait(()=>has('Unrelated sentinel')&&has('revision 1'),'sentinel');
 const before=await fixtureSnapshot();window.sentinel=JSON.stringify(before.cards[1]);window.firstCard=before.cards[0].id;
 await click('Agentic Brain');(await by('.ah-section input[type=checkbox]')).click();await click('Enable Brain recording');await wait(()=>has('Stop Brain recording'),'opt-in');
 await click('OpenHands links');for(const signal of ['idle','finished','paused','interrupted']){
  window.syntheticStatus=signal;await fill('[name=conversation-uuid]','12345678-1234-4234-9234-123456789012');
  await click('Read conversation status');await wait(()=>!document.querySelector('.ah-body').hasAttribute('aria-busy'),'host read settled');
  const snap=await fixtureSnapshot();if(JSON.stringify(snap.cards)!==JSON.stringify(before.cards)||snap.notes.length)throw Error('Host signal changed a board or Brain record.');
 }
 await click('Kanban');(await by('[data-card="'+firstCard+'"]')).click();
 `);
 await go(`
 await fill('[name=completion-evidence]','Owner checked the synthetic design output.');
 (await by('.ah-check input')).click();await click('Close as Done');await wait(()=>has('revision 3 · done'),'verified close');
 // Simulated peer disables recording before a new navigation; the old in-memory board is not a grant.
 await fixtureSetRecording(false);await click('Agentic Brain');
 if(has('Finish fixture design')||has('Stop Brain recording'))throw Error('New Brain view exposed stale evidence before consent check');
 await wait(()=>has('Enable Brain recording'),'fresh disabled consent');
 if(has('Finish fixture design')||has('Owner checked the synthetic design output.'))throw Error('Disabled Brain still displayed a record');
 await fixtureSetRecording(true);await click('Kanban');await click('Agentic Brain');
 await wait(()=>has('Stop Brain recording'),'fresh re-enabled consent');
 // Existing open list is not authority to newly reveal a note detail after a peer disable.
 await fixtureSetRecording(false);await click('Finish fixture design');
 if(has('Owner checked the synthetic design output.'))throw Error('Note selection exposed stale detail');
 await wait(()=>has('Enable Brain recording'),'fresh selection consent');
 await fixtureSetRecording(true);await click('Kanban');await click('Agentic Brain');
 await wait(()=>has('Stop Brain recording'),'fresh selection re-enable');await click('Finish fixture design');
 await wait(()=>has('Owner checked the synthetic design output.'),'linked evidence');
 await by('.ah-graph');
 const snap=await fixtureSnapshot();if(JSON.stringify(snap.cards[1])!==sentinel||snap.notes.length!==1||snap.notes[0].cardId!==firstCard)throw Error('Wrong closure receipt');
 // One real UI download is allowed; then an unchanged old view cannot export after a revoke/re-enable in another window.
 await click('Download note Markdown');await wait(()=>fixtureDownloads.length===1,'current export');
 await fixtureSetRecording(false);await fixtureSetRecording(true);await click('Download note Markdown');await click('Download linked card Markdown');
 await sleep(100);if(fixtureDownloads.length!==1)throw Error('Old export grant revived');
 reopenHQ('brain');await by('input[type=file]');
 const select=async(text,name)=>{const f=await by('input[type=file]');const d=new DataTransfer();d.items.add(new File([text],name));f.files=d.files;f.dispatchEvent(new Event('change'));};
 await select('A'.repeat(8001),'long.md');await wait(()=>has('8,000 characters'),'overlength rejected');if(btn('Import selected note copy'))throw Error('Truncated copy was offered.');
 await select('Old selected fixture','old.md');await wait(()=>has('Old selected fixture'),'old preview');(await by('.ah-check input')).click();
 await fixtureSetRecording(false);await fixtureSetRecording(true);await click('Import selected note copy');await wait(()=>has('Recording permission changed'),'reject stale preview');
 if((await fixtureSnapshot()).notes.length!==1)throw Error('Stale import recorded');
 reopenHQ('brain'); const file=await by('input[type=file]');const t=new DataTransfer();t.items.add(new File(['Selected synthetic note.'],'example.md',{type:'text/markdown'}));file.files=t.files;file.dispatchEvent(new Event('change'));
 await wait(()=>has('Selected synthetic note.'),'preview note');(await by('.ah-check input')).click();await click('Import selected note copy');
 await click('example');await wait(()=>has('owner-selected-markdown'),'selected note copy');if(document.querySelector('.ah-detail')?.textContent?.includes('Markdownnull')||has('Markdownnull'))throw Error('Malformed note action markup');
 `);
 await screenshot('03-brain');
 await go(`
 reopenHQ('board');await wait(()=>has('Finish fixture design'),'persistent card after remount');
 if(JSON.stringify((await fixtureSnapshot()).cards[1])!==sentinel)throw Error('Unrelated card changed across reload');(await by('[data-card="'+firstCard+'"]')).click();await click('Reopen card');await wait(()=>has('revision 4 · ready'),'reopened card');await click('Agentic Brain');await click('Finish fixture design');await wait(()=>has('earlier closure / reopened'),'historical note');
 const after=await fixtureSnapshot();if(after.notes.filter(n=>n.kind==='completion').length!==1||JSON.stringify(after.cards[1])!==sentinel)throw Error('Reopening modified other card or receipt count');
 await click('Office');const p=await by('[aria-label="Play pinball"]');p.dispatchEvent(new MouseEvent('click',{bubbles:true}));await by('[aria-label="First-person pinball"]');
 `);
 await screenshot('04-pinball');
 await go(`
 await click('Stop playing (Esc)');const ping=await by('[aria-label="Play ping pong"]');ping.dispatchEvent(new MouseEvent('click',{bubbles:true}));await by('[aria-label="Ping pong table"]');
 `);
 await screenshot('05-ping-pong');
 await go(`
 await click('Hide HQ data');await wait(()=>has('HQ privacy view'),'privacy');
 if(has('Finish fixture design')||has('Fixture Builder'))throw Error('privacy did not hide');
 closeHQ();if(document.querySelector('.ahq-openhands'))throw Error('App was not disposed');
 `);
 assert.deepEqual(errors,[]);
 assert.equal(network.filter(x=>/^https?:/.test(x)&&!x.startsWith(origin+'/')).length,0);
 console.log('Canvas Blob/activation, IndexedDB remount, explicit metadata and native ticket observation, office+desk, seven-column Kanban, completion-linked Brain and one selected Markdown import, both games, privacy, and cleanup passed in Chromium.');
}catch(e){
 try{console.error(await evaluate("document.querySelector('#host')?.textContent.slice(0,1300)"))}catch{}
 throw e;
}finally{socket?.close();proc.kill();await Promise.race([done,delay(1200)]);server.close();try{rmSync(temp,{recursive:true,force:true,maxRetries:2})}catch{}}
