// Separate optional low-CPU smoke. Uses only one existing local browser and temporary profiles.
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {fileURLToPath} from 'node:url';
const root=fileURLToPath(new URL('../',import.meta.url));
const candidates=[
  process.env.AHQ_CHROME,
  ...[process.env.ProgramFiles,process.env['ProgramFiles(x86)'],process.env.LOCALAPPDATA].filter(Boolean)
    .flatMap(p=>['Google\\Chrome\\Application\\chrome.exe','Microsoft\\Edge\\Application\\msedge.exe'].map(d=>path.join(p,d))),
  '/usr/bin/chromium','/usr/bin/google-chrome'
].filter(Boolean);
const browser=candidates.find(x=>fs.existsSync(x));
if(!browser)throw Error('No existing browser found; set AHQ_CHROME to an approved executable');
const profile=fs.mkdtempSync(path.join(os.tmpdir(),'claude-hq-chromium-'));
const fixtureTemp=fs.mkdtempSync(path.join(os.tmpdir(),'claude-hq-browser-fixture-'));
const pause=ms=>new Promise(r=>setTimeout(r,ms));
const until=async(fn,label)=>{
  let e;
  for(let i=0;i<100;i++){
    try{const v=await fn();if(v)return v}catch(err){e=err}
    await pause(100);
  }
  throw Error('Timeout: '+label+(e?' / '+e.message:''));
};
const cli=spawn(process.execPath,['companion/cli.mjs','serve','--fixture'],{cwd:root,env:{...process.env,TMPDIR:fixtureTemp,TMP:fixtureTemp,TEMP:fixtureTemp},stdio:['ignore','pipe','pipe'],windowsHide:true});
let log='',failure='';
cli.stdout.on('data',d=>{log+=d});cli.stderr.on('data',d=>{failure+=d});
const chrome=spawn(browser,[
  '--headless=new','--disable-gpu','--disable-background-networking','--disable-component-update','--disable-default-apps','--disable-extensions','--disable-sync',
  '--no-first-run','--no-default-browser-check','--metrics-recording-only',
  '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1',
  '--remote-debugging-address=127.0.0.1','--remote-debugging-port=0','--user-data-dir='+profile,
  '--window-size=1280,800','about:blank'
],{stdio:'ignore',windowsHide:true});
let ws,send;
const errors=[];
try{
  const url=await until(()=>{if(cli.exitCode!==null)throw Error(failure||'fixture stopped');return log.match(/http:\/\/127\.0\.0\.1:\d+\/#[a-zA-Z0-9_-]+/)?.[0]},'actual companion CLI');
  const port=await until(()=>fs.readFileSync(path.join(profile,'DevToolsActivePort'),'utf8').split(/\r?\n/)[0],'headless listener');
  const target=await until(async()=>(await (await fetch('http://127.0.0.1:'+port+'/json/list')).json()).find(x=>x.type==='page'),'headless page');
  ws=new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((ok,fail)=>{ws.addEventListener('open',ok,{once:true});ws.addEventListener('error',fail,{once:true})});
  const pending=new Map();
  let id=0;
  ws.addEventListener('message',event=>{
    const m=JSON.parse(event.data);
    if(m.method==='Runtime.exceptionThrown')errors.push(m.params.exceptionDetails.exception?.description||m.params.exceptionDetails.text);
    if(m.id&&pending.has(m.id)){
      const [yes,no]=pending.get(m.id);pending.delete(m.id);
      if(m.error)no(Error(m.error.message));else yes(m.result);
    }
  });
  send=(method,params={})=>new Promise((yes,no)=>{const key=++id;pending.set(key,[yes,no]);ws.send(JSON.stringify({id:key,method,params}));setTimeout(()=>{if(pending.delete(key))no(Error('CDP timeout '+method))},5000).unref()});
  const evaluate=async(expression)=>{
    const res=await send('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true});
    if(res.exceptionDetails)throw Error(res.exceptionDetails.exception?.description||res.exceptionDetails.text);
    return res.result.value;
  };
  const click=(q)=>evaluate("document.querySelector("+JSON.stringify(q)+").click(); true");
  const clickText=(s,section='body')=>evaluate("[...document.querySelectorAll("+JSON.stringify(section+' button')+")].find(b=>b.textContent.trim()==="+JSON.stringify(s)+").click(); true");
  const exists=(q)=>evaluate("!!document.querySelector("+JSON.stringify(q)+")");
  const esc=()=>send('Input.dispatchKeyEvent',{type:'keyDown',key:'Escape',code:'Escape',windowsVirtualKeyCode:27});
  const evidence=path.join(root,'evidence');
  fs.mkdirSync(evidence,{recursive:true});
  const snap=async(name)=>{
    assert.equal(await evaluate("document.querySelector('.ohq-err')?.textContent.trim()||''"),'',name+' has no caught office error');
    const p=await send('Page.captureScreenshot',{format:'png'});
    fs.writeFileSync(path.join(evidence,name+'.png'),Buffer.from(p.data,'base64'));
  };

  await send('Runtime.enable');await send('Page.enable');
  await send('Page.navigate',{url});
  await until(()=>evaluate("document.querySelector('#source')?.textContent.includes('SYNTHETIC FIXTURE') && !!document.querySelector('#office .ohq-stage svg')"),'office and fixture label');
  await snap('01-office-fixture');
  await evaluate("document.querySelector('.ohq-desk').dispatchEvent(new MouseEvent('click',{bubbles:true}));true");
  await until(()=>evaluate("document.querySelector('.ohq-pc')?.textContent.includes('Transcripts, models and token totals are not collected.')"),'desk metadata without inferred usage');
  await snap('01b-desk-metadata-fixture');
  await esc();
  await until(()=>evaluate("!document.querySelector('.ohq-pc')"),'desk view closed');
  await click('.ohq-tool-kanban');
  await until(()=>exists('#work .hq-column'),'Kanban columns');
  assert.equal(await evaluate("document.querySelectorAll('#work .hq-column').length"),5);
  await evaluate("document.querySelector('#work .hq-create').open=true; document.querySelector('#work input[placeholder=\"New card title\"]').value='Browser proof card'");
  await clickText('Create card','#work');
  await until(()=>evaluate("document.querySelector('#work .hq-edit-grid')?.textContent.includes('HQ-3')"),'actual card creation');
  await evaluate("document.querySelector('#work textarea[placeholder*=\"Completion evidence\"]').value='Browser verified the synthetic closure.'");
  await clickText('Close with evidence','#work');
  await until(()=>evaluate("document.querySelector('#work .hq-edit-grid h3')?.textContent.includes('Done')"),'actual audited closure');
  await snap('02-kanban-close-fixture');
  await clickText('Close','#work');
  await click('.ohq-tool-brain');
  await until(()=>evaluate("document.querySelector('.ohq-brain-toolbar')?.textContent.includes('2 completion records') && !!document.querySelector('.ohq-brain-network')"),'Brain graph from actual closure');
  const downloadDir=path.join(fixtureTemp,'downloads');
  fs.mkdirSync(downloadDir);
  try{await send('Browser.setDownloadBehavior',{behavior:'allow',downloadPath:downloadDir})}
  catch{await send('Page.setDownloadBehavior',{behavior:'allow',downloadPath:downloadDir})}
  await evaluate("document.querySelector('.claude-brain-extra details:last-child').open=true");
  await clickText('Download Browser proof card','.claude-brain-extra');
  const downloaded=await until(()=>fs.readdirSync(downloadDir).find(n=>/^[a-z0-9-]+\.md$/.test(n)),'authorized manual Markdown download');
  const markdown=fs.readFileSync(path.join(downloadDir,downloaded),'utf8');
  assert.match(markdown,/Explicit local Kanban close, audit event/);
  assert.match(markdown,/Browser verified the synthetic closure/);
  assert.doesNotMatch(markdown,/ahq-record-v1:|TaskCompleted notice/);
  await evaluate("document.querySelector('.claude-brain-extra details:last-child').open=false");
  await snap('03-brain-graph-fixture');
  await esc();
  await until(()=>evaluate("!document.querySelector('.ohq-brain-network')"),'Brain view closed');
  await evaluate("document.querySelector('[aria-label=\"Play pinball\"]').dispatchEvent(new MouseEvent('click',{bubbles:true}));true");
  await until(()=>exists('[aria-label=\"Orbital pinball playfield\"]'),'actual pinball start');
  await snap('04-pinball-fixture');
  await esc();
  await until(()=>evaluate("!document.querySelector('[aria-label=\"Orbital pinball playfield\"]')"),'pinball close');
  await evaluate("document.querySelector('[aria-label=\"Play ping pong\"]').dispatchEvent(new MouseEvent('click',{bubbles:true}));true");
  await until(()=>exists('[aria-label=\"Ping pong table\"]'),'actual ping pong start');
  await snap('05-ping-pong-fixture');
  assert.deepEqual(errors,[]);
  console.log('PASS Chromium: actual companion launch, office, Kanban create+close with history, Brain graph, authorized Markdown download, pinball and ping pong.');
}finally{
  try{if(send)await send('Browser.close')}catch{}
  ws?.close();
  if(chrome.exitCode===null)chrome.kill();
  if(cli.exitCode===null)cli.kill();
  await pause(500);
  for(const p of [profile,fixtureTemp])try{fs.rmSync(p,{recursive:true,force:true,maxRetries:2})}catch{}
}
