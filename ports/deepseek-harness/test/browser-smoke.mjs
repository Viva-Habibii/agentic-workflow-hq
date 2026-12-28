import {spawn} from 'node:child_process'
import {mkdtemp,readFile,writeFile,mkdir,rm,access} from 'node:fs/promises'
import {fileURLToPath} from 'node:url'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import assert from 'node:assert/strict'
import {startPreview} from '../src/preview.mjs'
const exe=process.env.HQ_CHROME||'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe'
await access(exe)
if(process.env.HQ_ISOLATED_BROWSER!=='1')throw Error('Coordinate the isolated Windows browser slot before enabling HQ_ISOLATED_BROWSER')
const data=await mkdtemp(join(tmpdir(),'deepseek-hq-browser-'))
const preview=await startPreview(0)
const out=new URL('../.test-output/',import.meta.url)
await mkdir(out,{recursive:true})
const processExit=[]
const proc=spawn(exe,['--headless=new','--disable-gpu','--disable-background-networking','--disable-component-update','--disable-sync',
  '--no-first-run','--no-default-browser-check','--remote-debugging-port=0','--window-size=1400,900','--user-data-dir='+data,
  '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1','about:blank'],{stdio:'ignore'})
proc.on('error',error=>processExit.push(error.message))
let socket
const delay=ms=>new Promise(r=>setTimeout(r,ms))
async function wait(f,what){
  for(let tries=0;tries<60;tries++){
    if(processExit.length)throw Error(processExit[0])
    const value=await f()
    if(value)return value
    await delay(90)
  }
  throw Error('Timed out: '+what)
}
try{
  const active=await wait(async()=>readFile(join(data,'DevToolsActivePort'),'utf8').catch(()=>''),'isolated CDP port')
  const port=Number(active.split(/\r?\n/)[0])
  const [target]=await(await fetch('http://127.0.0.1:'+port+'/json/list')).json()
  socket=new WebSocket(target.webSocketDebuggerUrl)
  await new Promise((resolve,reject)=>{socket.onopen=resolve;socket.onerror=reject})
  let seq=0
  const futures=new Map(), problems=[], requests=[]
  socket.onmessage=e=>{
    const event=JSON.parse(e.data)
    if(event.id&&futures.has(event.id)){
      const {resolve,reject,timer}=futures.get(event.id);futures.delete(event.id);clearTimeout(timer)
      event.error?reject(Error(event.error.message)):resolve(event.result)
    }
    if(event.method==='Runtime.exceptionThrown')problems.push(event.params.exceptionDetails.exception?.description||event.params.exceptionDetails.text)
    if(event.method==='Network.requestWillBeSent')requests.push(event.params.request.url)
  }
  function send(method,params={}){
    return new Promise((resolve,reject)=>{
      const id=++seq
      const timer=setTimeout(()=>{futures.delete(id);reject(Error('CDP timeout: '+method))},5000)
      futures.set(id,{resolve,reject,timer});socket.send(JSON.stringify({id,method,params}))
    })
  }
  const evaluate=async expression=>{
    const r=await send('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true})
    if(r.exceptionDetails)throw Error(r.exceptionDetails.exception?.description||r.exceptionDetails.text)
    return r.result.value
  }
  await send('Page.enable');await send('Runtime.enable');await send('Network.enable')
  await send('Page.navigate',{url:preview.url})
  const q='document.querySelector("#fixture")?.shadowRoot'
  const exists=s=>evaluate('!!('+q+')?.querySelector('+JSON.stringify(s)+')')
  const contains=s=>evaluate('('+q+')?.textContent?.includes('+JSON.stringify(s)+')')
  const button=s=>evaluate(`(()=>{const b=[...(${q}).querySelectorAll('button')].find(x=>x.textContent.trim()===${JSON.stringify(s)});if(b&&!b.disabled){b.click();return true}return false})()`)
  const set=(s,v)=>evaluate(`(()=>{const x=(${q}).querySelector(${JSON.stringify(s)});if(!x) return false;x.value=${JSON.stringify(v)};return true})()`)
  const save=async name=>{
    const data=(await send('Page.captureScreenshot',{format:'png',fromSurface:true,captureBeyondViewport:false})).data
    await writeFile(new URL(name+'.png',out),Buffer.from(data,'base64'))
  }
  await wait(()=>exists('.ohq-stage svg'),'animated office')
  assert.ok(await button('Desks'))
  assert.ok(await set('input[placeholder=Reviewer]','Fixture Reviewer'))
  assert.ok(await button('Add desk'))
  await wait(()=>contains('Fixture Reviewer'),'saved one manual desk')
  assert.ok(await evaluate(`(()=>{const x=(${q}).querySelector('.hq-content select');if(!x)return false;x.value='working';x.dispatchEvent(new Event('change'));return true})()`))
  assert.ok(await button('Office'))
  await wait(()=>exists('.ohq-stage svg'),'updated office')
  await wait(()=>contains('Fixture Reviewer'),'manual label painted')
  await wait(()=>evaluate(`(${q}).querySelector('.ohq-info .ohq-chip')?.textContent.includes('1')`),'manual Working status painted')
  await save('01-office')
  assert.ok(await evaluate(`(()=>{const x=(${q}).querySelector('[aria-label="Play ping pong"]');if(x){x.dispatchEvent(new MouseEvent('click',{bubbles:true,composed:true}));return true}return false})()`))
  await wait(()=>exists('.ohq-game'),'real ping pong')
  await save('02-ping-pong')
  assert.ok(await button('Office'))
  await wait(()=>exists('.ohq-stage svg'),'return to office')
  assert.ok(await evaluate(`(()=>{const x=(${q}).querySelector('[aria-label="Play pinball"]');if(x){x.dispatchEvent(new MouseEvent('click',{bubbles:true,composed:true}));return true}return false})()`))
  await wait(()=>exists('[aria-label="Orbital pinball playfield"]'),'real pinball')
  await save('03-orbital-pinball')
  assert.ok(await button('Agentic Brain'))
  await wait(()=>button('Enable recording'),'fresh recording controls')
  await wait(()=>exists('input[type=file]'),'Brain consent saved')
  assert.ok(await evaluate(`(()=>{const x=(${q}).querySelector('input[type=file]');const dt=new DataTransfer();dt.items.add(new File(['First line\\n\\nFixture only'],'Demo.md',{type:'text/markdown'}));x.files=dt.files;x.dispatchEvent(new Event('change'));return true})()`))
  await wait(()=>contains('Review selected copy: Demo.md'),'selected copy preview')
  assert.ok(await button('Confirm import'))
  await wait(()=>contains('HQ-reference-'),'selected copy persisted')
  assert.ok(await button('Kanban'))
  assert.ok(await set('input[placeholder="Document the build"]','Independent fixture card'))
  assert.ok(await set('.hq-grid input[maxlength="64"]','Fixture Reviewer'))
  assert.ok(await button('Create card'))
  await wait(()=>contains('HQ-0001 · Independent fixture card'),'card created')
  assert.ok(await evaluate(`(()=>{const b=[...(${q}).querySelectorAll('.hq-card')].find(x=>x.textContent.startsWith('HQ-0001'));b.click();return true})()`))
  await wait(()=>exists('.hq-cardform'),'card details')
  assert.ok(await button('Link reference'))
  await wait(()=>contains('Links: HQ-reference-'),'explicitly linked reference')
  for(const [lane,label] of [['ready','Ready'],['running','Running'],['review','Review']]){
    assert.ok(await evaluate(`(()=>{const l=[...(${q}).querySelectorAll('label')].find(x=>x.textContent.startsWith('Open lane'));l.querySelector('select').value=${JSON.stringify(lane)};return true})()`))
    assert.ok(await button('Move card'))
    await wait(()=>exists('[aria-label="'+label+'"] .hq-card'),'move to '+lane)
  }
  await save('04-kanban-review')
  assert.ok(await evaluate(`(()=>{const c=(${q}).querySelector('#hq-confirm-close');c.checked=true;const l=[...(${q}).querySelectorAll('label')].find(x=>x.textContent.startsWith('Completion evidence'));l.querySelector('textarea').value='Reviewed fixture output.\\nNo live host touched.';return true})()`))
  assert.ok(await button('Close as Done'))
  await wait(()=>exists('[aria-label=Done] .hq-card'),'explicitly closed')
  assert.ok(await button('Agentic Brain'))
  await wait(()=>exists('.hq-graph [role=button]'),'graph and durable completion')
  assert.ok(await evaluate(`(()=>{const g=[...(${q}).querySelectorAll('.hq-graph [role=button]')].find(x=>/^HQ-0001-r/.test(x.getAttribute('aria-label')));g.dispatchEvent(new MouseEvent('click',{bubbles:true}));return true})()`))
  await wait(()=>contains('Reviewed fixture output.'),'actual linked Markdown')
  await save('05-agentic-brain')
  // Exercise two mounted real clients, isolated shared IndexedDB and BroadcastChannel.
  await evaluate(`(()=>{const peer=document.createElement('div');peer.id='peer';document.body.append(peer);window.peerCleanup=window.__testHQ.mountApp(peer,{namespace:'isolated-preview'});return true})()`)
  const peerQ="document.querySelector('#peer').shadowRoot"
  const peerButton=s=>evaluate(`(()=>{const b=[...(${peerQ}).querySelectorAll('button')].find(x=>x.textContent===${JSON.stringify(s)});if(b){b.click();return true}return false})()`)
  await wait(()=>peerButton('Agentic Brain'),'peer mounts')
  await wait(()=>peerButton('Stop recording'),'peer revokes recording')
  await wait(()=>contains('Recording is off.'),'peer revokes active detail view')
  assert.equal(await contains('Reviewed fixture output.'),false)
  await wait(()=>peerButton('Enable recording'),'peer enables new consent')
  await wait(()=>exists('input[type=file]'),'new consent received')
  await evaluate(`(()=>{const root=${q};function pick(name,f){const input=root.querySelector('input[type=file]'),dt=new DataTransfer();const file=new File(['synthetic'],name);file.text=f;dt.items.add(file);input.files=dt.files;input.dispatchEvent(new Event('change'))}window.pickHeld=()=>pick('old.md',()=>new Promise(r=>{window.releaseHeld=r}));window.pickNew=()=>pick('latest.md',async()=>'Latest selection');window.pickHeld();return true})()`)
  await wait(()=>evaluate("typeof window.releaseHeld==='function'"),'old read pending')
  await evaluate("window.pickNew();true")
  await wait(()=>contains('Review selected copy: latest.md'),'new selection wins')
  await evaluate("window.releaseHeld('Late old selection');true")
  await delay(80);assert.equal(await contains('Late old selection'),false)
  await wait(()=>peerButton('Stop recording'),'peer revokes unconfirmed preview')
  await wait(()=>contains('Recording is off.'),'unconfirmed copy cleared')
  await evaluate("window.peerCleanup();document.getElementById('peer').remove();true")
  await wait(()=>contains('Recording is off.'),'recording revoked')
  assert.equal(await exists('.hq-graph'),false)
  await send('Page.reload')
  await wait(()=>exists('.ohq-stage svg'),'refresh durable ledger')
  assert.ok(await button('Kanban'))
  await wait(()=>exists('[aria-label=Done] .hq-card'),'card survives browser reload')
  await save('06-durable-done')
  assert.ok(await set('input[placeholder="Document the build"]','Unrelated fixture card'));assert.ok(await button('Create card'))
  await wait(()=>contains('Unrelated fixture card'),'second card')
  await evaluate(`(()=>{const b=[...(${q}).querySelectorAll('.hq-card')].find(x=>x.textContent.startsWith('HQ-0001'));b.click();return true})()`)
  assert.ok(await button('Reopen to Backlog'))
  await wait(()=>evaluate(`(${q}).querySelectorAll('[aria-label=Backlog] .hq-card').length===2`),'reopened card and unrelated card')
  assert.ok(await button('Agentic Brain'))
  await wait(()=>button('Enable recording'),'recording persists off after reload')
  await wait(()=>contains('2 matching notes.'),'one completion plus one selected reference, without duplicate or unauthorized late copy')
  assert.deepEqual(problems,[])
  assert.deepEqual(requests.filter(x=>!x.startsWith(preview.url+'/')&&!x.startsWith('data:')&&x!=='about:blank'),[])
  await writeFile(new URL('browser-result.json',out),JSON.stringify({passed:true,native:false,externalRequests:0,runtimeErrors:0,
    notes:'Actual lazy client chunk, isolated Chromium; simulated operator actions only.'},null,2))
  console.log('PASS browser: actual office, desks, both arcade games, selected reference, Kanban lifecycle, Brain linked evidence, privacy revocation, persistence, six screenshots')
}finally{
  socket?.close()
  proc.kill()
  await preview.close()
  for(let retry=0;retry<10;retry++){try{await rm(data,{recursive:true,force:true});break}catch{await delay(100)}}
}
