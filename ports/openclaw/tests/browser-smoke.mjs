// Synthetic localhost only: actual compiled page entry + actual backend registrations, no external access.
import {createServer} from 'node:http'
import {readFileSync,mkdtempSync,mkdirSync,writeFileSync,rmSync,existsSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join,resolve} from 'node:path'
import {spawn} from 'node:child_process'
import assert from 'node:assert/strict'
import plugin from '../index.js'
const chrome=process.argv[2]||'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe', evidence=resolve(process.argv[3]||'evidence')
const tmp=mkdtempSync(join(tmpdir(),'ahq-openclaw-browser-'));mkdirSync(evidence,{recursive:true})
const notePath=join(tmp,'reference.md');writeFileSync(notePath,'# Synthetic reference\n\n- line\n![[demo]]\nalice@example.invalid\n'+'x'.repeat(7800)+'\nFINAL-LINE')
const longPath=join(tmp,'too-long.md');writeFileSync(longPath,'Z'.repeat(8001))
const manifest=JSON.parse(readFileSync(new URL('../openclaw.plugin.json',import.meta.url),'utf8'))
const bundle=readFileSync(new URL('../'+manifest.controlUi.entry,import.meta.url)),fixture=readFileSync(new URL('./fixture.js',import.meta.url))
const actions=new Map(),requests=[]
plugin.register({registrationMode:'full',config:{agents:{list:[{id:'alpha'},{id:'beta'}]}},runtime:{state:{resolveStateDir:()=>tmp}},session:{controls:{registerSessionAction:x=>actions.set(x.id,x)}},registerTool(){}})
const client={scopes:['operator.admin'],isSharedGateway:()=>false,allowsAgent:()=>true,assertCurrent:()=>{}}
const html='<!doctype html><html><head><meta charset="utf-8"><title>AHQ synthetic native host</title><style>html,body,#root{width:100%;height:100%;margin:0;background:#151918;color:#f3f3f3;font:14px system-ui;overflow:hidden}</style></head><body><div id="root"></div><script type="module" src="/fixture.js"></script></body></html>'
const server=createServer((req,res)=>{
 if(req.url==='/bundle.js'){res.writeHead(200,{'content-type':'text/javascript'});return res.end(bundle)}
 if(req.url==='/fixture.js'){res.writeHead(200,{'content-type':'text/javascript'});return res.end(fixture)}
 if(req.url==='/workboard/default'){res.writeHead(200,{'content-type':'text/html'});return res.end('<h1>Native Workboard route fixture</h1>')}
 if(req.method==='POST'&&req.url==='/action'){
  let body='';req.on('data',b=>body+=b);req.on('end',()=>{try{const p=JSON.parse(body);requests.push(p.actionId);const fn=actions.get(p.actionId);const result=fn?.handler({client,payload:p.payload});res.writeHead(200,{'content-type':'application/json'});res.end(JSON.stringify(result||{ok:false,error:'Unknown action'}))}catch{res.writeHead(400);res.end('{}')}});return
 }
 res.writeHead(200,{'content-type':'text/html'});res.end(html)
})
let browser,sock
const sleep=ms=>new Promise(r=>setTimeout(r,ms))
async function until(f,ms=17000){const end=Date.now()+ms;while(Date.now()<end){try{const x=await f();if(x)return x}catch{};await sleep(100)}throw Error('timed out')}
async function main(){
 await new Promise(r=>server.listen(0,'127.0.0.1',r));const origin='http://127.0.0.1:'+server.address().port
 browser=spawn(chrome,['--headless=new','--disable-background-networking','--disable-component-update','--disable-sync','--disable-default-apps','--disable-extensions','--no-first-run','--no-default-browser-check','--proxy-server=http://127.0.0.1:1','--proxy-bypass-list=127.0.0.1;localhost','--remote-debugging-port=0','--remote-debugging-address=127.0.0.1','--user-data-dir='+join(tmp,'chrome-profile'),'--window-size=1440,1000','about:blank'],{stdio:'ignore'})
 const port=await until(()=>{const f=join(tmp,'chrome-profile','DevToolsActivePort');return existsSync(f)&&readFileSync(f,'utf8').trim().split(/\r?\n/)[0]})
 const pages=await until(async()=>await(await fetch('http://127.0.0.1:'+port+'/json/list')).json())
 sock=new WebSocket(pages.find(p=>p.type==='page').webSocketDebuggerUrl)
 await new Promise((r,j)=>{sock.onopen=r;sock.onerror=j})
 let id=0;const pending=new Map()
 sock.onmessage=e=>{const m=JSON.parse(e.data);if(m.id){const p=pending.get(m.id);pending.delete(m.id);m.error?p?.reject(Error(m.error.message)):p?.resolve(m.result)}}
 const send=(method,params={})=>new Promise((resolve,reject)=>{const i=++id;pending.set(i,{resolve,reject});sock.send(JSON.stringify({id:i,method,params}))})
 const js=async expression=>{const x=await send('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true});if(x.exceptionDetails)throw Error(x.exceptionDetails.text+' '+x.exceptionDetails.exception?.description);return x.result.value}
 await send('Emulation.setDeviceMetricsOverride',{width:1440,height:1000,deviceScaleFactor:1,mobile:false});await send('Page.enable');await send('Page.navigate',{url:origin})
 const shot=async name=>{const x=await send('Page.captureScreenshot',{format:'png'});writeFileSync(join(evidence,name+'.png'),Buffer.from(x.data,'base64'))}
 const button=t=>'[...document.querySelectorAll("button")].find(b=>b.textContent.trim()==='+JSON.stringify(t)+'&&b.offsetWidth)'
 const click=async t=>{const e=button(t);await until(()=>js('!!('+e+')'));await js('('+e+').click();true')}
 const change=async(label,value)=>{const selector='[aria-label="'+label+'"]';await until(()=>js('!!document.querySelector('+JSON.stringify(selector)+')'));await js('(()=>{const n=document.querySelector('+JSON.stringify(selector)+');n.value='+JSON.stringify(value)+';n.dispatchEvent(new Event("change",{bubbles:true}));return true})()')}
 const checked=async label=>js('document.querySelector('+JSON.stringify('[aria-label="'+label+'"]')+').checked=true;true')
 const waitText=async t=>{try{return await until(()=>js('document.body.innerText.includes('+JSON.stringify(t)+')'))}catch(e){throw Error('Waiting for '+t+'; view: '+(await js('document.body.innerText')).slice(0,1000))}}
 await until(()=>js("document.querySelectorAll('.ohq-desk').length===2"));await sleep(500)
 if(await js('!!('+button('Skip tour')+')'))await click('Skip tour')
 await shot('01-office');assert.equal(await js("document.querySelectorAll('.ohq-person').length"),2)
 for(const game of ['Play pinball','Play ping pong']){
  await js("document.querySelector("+JSON.stringify('[aria-label="'+game+'"]')+").dispatchEvent(new MouseEvent('click',{bubbles:true}));true")
  await until(()=>js("!!document.querySelector('.ohq-game')"));await shot(game==='Play pinball'?'07-pinball':'08-ping-pong')
  await send('Input.dispatchKeyEvent',{type:'keyDown',key:'Escape',code:'Escape'});await send('Input.dispatchKeyEvent',{type:'keyUp',key:'Escape',code:'Escape'})
  await until(()=>js("!document.querySelector('.ohq-game')"))
 }
 await click('Workboard');await waitText('Plugin-owned durable local Kanban')
 await change('Card title','Synthetic task');await change('Card notes','Initial scope');await change('Assign agent','alpha');await click('Create card');await waitText('Edit Synthetic task')
 await click('Edit Synthetic task');await change('Card title','Revised task');await change('Assign agent','beta');await click('Save card edit');await waitText('Edit Revised task')
 for(const st of ['ready','running','review']){await change('Move card Revised task',st);await click('Apply status');await waitText('Saved in local board.')}
 await shot('02-local-kanban-review')
 await click('Close (Esc)');await click('Agentic Brain');await waitText('Enable recording');await checked('Record beta');await checked('Allow read access for beta');await checked('Include masked task titles');await click('Enable recording');await waitText('Sync updates')
 await click('Close (Esc)');await click('Workboard');await waitText('Edit Revised task');await change('Move card Revised task','done');await click('Apply status');await waitText('Accept completion')
 await change('Completion evidence Revised task','Owner accepted fixture output');await checked('Confirm completion Revised task');await click('Apply status');await waitText('Saved in local board.');await shot('03-accepted-done')
 await click('Close (Esc)');await click('Agentic Brain');await waitText('1 accepted-card records');await until(()=>js("document.querySelectorAll('.ohq-brain-node').length>0"));await shot('04-brain-accepted')
 await js("[...document.querySelectorAll('summary')].find(e=>e.textContent==='Add selected existing note').click();true")
 await send('DOM.enable');const root=await send('DOM.getDocument');const inp=await send('DOM.querySelector',{nodeId:root.root.nodeId,selector:'input[type=file]'});assert.ok(inp.nodeId)
 await send('DOM.setFileInputFiles',{nodeId:inp.nodeId,files:[longPath]});await waitText('Nothing imported; choose a shorter note.');assert.equal(await js("!!document.querySelector('[aria-label=\"Selected note preview\"]')"),false)
 // Delayed File.text() from a retired chooser must not replace the visible confirmation draft.
 const slowPath=join(tmp,'slow.md');writeFileSync(slowPath,'WRONG OLD NOTE')
 await js("window.oldInput=document.querySelector('input[type=file]');window.originalText=File.prototype.text;File.prototype.text=function(){if(this.name==='slow.md')return new Promise(r=>window.releaseSlow=()=>r('WRONG OLD NOTE'));return window.originalText.call(this)};true")
 await send('DOM.setFileInputFiles',{nodeId:inp.nodeId,files:[slowPath]});await until(()=>js("typeof window.releaseSlow==='function'"))
 await click('Sync updates');await until(()=>js("document.querySelector('input[type=file]')&&document.querySelector('input[type=file]')!==window.oldInput"))
 await js("document.querySelector('input[type=file]').closest('details').open=true;true")
 const freshRoot=await send('DOM.getDocument'),freshInput=await send('DOM.querySelector',{nodeId:freshRoot.root.nodeId,selector:'input[type=file]'})
 await send('DOM.setFileInputFiles',{nodeId:freshInput.nodeId,files:[notePath]});await until(()=>js("!!document.querySelector('[aria-label=\"Selected note preview\"]')"))
 const confirmedText=await js("document.querySelector('[aria-label=\"Selected note preview\"]').value")
 await js("window.releaseSlow();true");await sleep(100)
 assert.equal(await js("document.querySelector('[aria-label=\"Selected note preview\"]').value"),confirmedText)
 assert.match(await js("document.querySelector('[aria-label=\"Selected note preview\"]').value"),/\[redacted email\]/)
 assert.match(await js("document.querySelector('[aria-label=\"Selected note preview\"]').value"),/FINAL-LINE$/)
 await checked('Share this copy with beta');await click('Import selected copy');await until(()=>js("document.querySelectorAll('.ohq-brain-node[data-kind=\"reference\"]').length===1"));await shot('05-brain-note')
 const raw=JSON.parse(readFileSync(join(tmp,'agentic-workflow-hq-openclaw','board-v1.json'),'utf8'));assert.equal(raw.brain.imports[0].text,confirmedText,'confirmed visible copy must match persisted text');console.log('Retired chooser delayed-read control passed')
 await click('Close (Esc)');await click('Workboard');await change('Move card Revised task','todo');await click('Apply status');await waitText('Saved in local board.');await click('Close (Esc)')
 await send('Page.reload');await until(()=>js("document.querySelectorAll('.ohq-desk').length===2"));await sleep(700)
 if(await js('!!('+button('Skip tour')+')'))await click('Skip tour')
 await click('Workboard');await waitText('Edit Revised task');assert.match(await js('document.body.innerText'),/To do \(1\)/);await shot('06-reopen-durable')
 await change('Card title','Dependent');await change('Assign agent','beta');await checked('Prerequisite Revised task');await click('Create card');await waitText('Edit Dependent');await waitText('Requires: Revised task')
 await change('Move card Dependent','ready');await js("[...document.querySelectorAll('.ohq-local-card')].find(e=>e.querySelector('b').textContent==='Dependent').querySelector('select').closest('article').querySelectorAll('button')[1].click();true")
 await waitText('Prerequisite incomplete');await shot('09-prerequisite')
 await click('Close (Esc)');await js("window.fixture.scope('beta');true");await until(()=>js("document.querySelectorAll('.ohq-desk').length===1"));assert.doesNotMatch(await js('document.body.innerText'),/Alpha/)
 await send('Page.navigate',{url:origin+'/?mode=native'});await until(()=>js("document.querySelectorAll('.ohq-desk').length===2"));await sleep(500)
 if(await js('!!('+button('Skip tour')+')'))await click('Skip tour')
 await click('Agentic Brain');await waitText('Enable recording');await click('Enable recording');await waitText('Sync updates')
 const nativeSync=async status=>{await js("window.fixture.nativeStatus("+JSON.stringify(status)+");window.oldNativeSync="+button('Sync updates')+";true");await click('Sync updates');await until(()=>js("!window.oldNativeSync.isConnected"))}
 await nativeSync('done');await waitText('Confirm native Done cards');await waitText('0 accepted-card records');await shot('10-native-pending')
 await click('Confirm and record');await waitText('1 accepted-card records');await shot('11-native-confirmed')
 await nativeSync('ready');await until(()=>js("!document.body.innerText.includes('Confirm native Done cards')"));await waitText('1 accepted-card records')
 await nativeSync('done');await waitText('Confirm native Done cards');await click('Confirm and record');await waitText('2 accepted-card records')
 await nativeSync('done');await waitText('2 accepted-card records');assert.doesNotMatch(await js('document.body.innerText'),/Confirm native Done cards/);await shot('12-native-second-confirmed');await click('Close (Esc)')
 const before=requests.length;await click('Workboard');await waitText('Native Workboard route fixture');assert.equal(requests.length,before)
 assert.ok(requests.includes('board.mutate'));assert.ok(requests.includes('brain.configure'));assert.ok(requests.includes('brain.import'))
 console.log(JSON.stringify({ok:true,requests,syntheticBoardState:'persisted-and-reopened',nativeWorkboardRoute:true,nativeOwnerConfirmedClosures:2,images:12}))
 await send('Browser.close').catch(()=>{})
}
main().catch(e=>{console.error(e.stack);process.exitCode=1}).finally(()=>{try{sock?.close()}catch{};try{browser?.kill()}catch{};server.close();try{rmSync(tmp,{recursive:true,force:true})}catch{}})
