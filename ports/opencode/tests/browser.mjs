import {spawn} from 'node:child_process'
import {once} from 'node:events'
import {access,mkdtemp,readFile,mkdir,writeFile,rm} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join,resolve} from 'node:path'
import {setTimeout as delay} from 'node:timers/promises'
import assert from 'node:assert/strict'
import {startOffice} from '../src/server.mjs'
const out=resolve('evidence')
const temp=await mkdtemp(join(tmpdir(),'opencode-hq-browser-'))
const chromePath=process.argv[2]||[process.env.ProgramFiles,process.env['ProgramFiles(x86)']].filter(Boolean).map(x=>join(x,'Google','Chrome','Application','chrome.exe'))[0]
let app,child,ws
async function eventually(fn,ms=6500){
 const end=Date.now()+ms
 do{try{const r=await fn();if(r)return r}catch{}await delay(85)}while(Date.now()<end)
 throw Error('UI condition timed out')
}
try{
 await access(chromePath);await mkdir(out,{recursive:true})
 const vault=join(temp,'Agentic Brain');await mkdir(vault)
 app=await startOffice({directory:join(temp,'state'),vault})
 await app.store.act({op:'create',title:'Synthetic starting assignment',assignee:'Fixture Reviewer'})
 const profile=join(temp,'chrome')
 child=spawn(chromePath,['--headless=new','--disable-gpu','--disable-extensions','--disable-background-networking','--disable-component-update','--no-first-run','--no-proxy-server','--no-default-browser-check','--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1','--remote-debugging-port=0','--user-data-dir='+profile,'about:blank'],{stdio:'ignore',windowsHide:true})
 const port=await eventually(async()=>Number((await readFile(join(profile,'DevToolsActivePort'),'utf8')).split('\n')[0]))
 const page=(await (await fetch('http://127.0.0.1:'+port+'/json/list')).json()).find(p=>p.type==='page')
 ws=new WebSocket(page.webSocketDebuggerUrl);await once(ws,'open')
 let seq=0;const waits=new Map(),errors=[],net=[]
 ws.onmessage=event=>{const r=JSON.parse(event.data);if(r.id){const p=waits.get(r.id);if(!p)return;waits.delete(r.id);clearTimeout(p.timer);r.error?p.reject(Error(r.error.message)):p.resolve(r.result)}
  if(r.method==='Runtime.exceptionThrown')errors.push(r.params.exceptionDetails.exception?.description||r.params.exceptionDetails.text)
  if(r.method==='Network.requestWillBeSent')net.push(r.params.request.url)}
 function cdp(method,params={}){return new Promise((resolve,reject)=>{const id=++seq,timer=setTimeout(()=>{waits.delete(id);reject(Error('CDP '+method+' timed out'))},9000);waits.set(id,{resolve,reject,timer});ws.send(JSON.stringify({id,method,params}))})}
 async function evaluate(code){const r=await cdp('Runtime.evaluate',{expression:code,returnByValue:true,awaitPromise:true});if(r.exceptionDetails)throw Error(r.exceptionDetails.exception?.description||r.exceptionDetails.text);return r.result.value}
 async function check(label,code){try{await eventually(()=>evaluate(code))}catch(e){const page=await evaluate('document.body.innerText.slice(0,1100)');throw Error(label+': '+e.message+'\n'+page+'\n'+errors.join('\n'))}}
 async function click(selector){await check('click '+selector,'(()=>{const n=document.querySelector('+JSON.stringify(selector)+'); if(!n)return false; n.dispatchEvent(new MouseEvent("click",{bubbles:true})); return true})()')}
 async function button(label){await check('button '+label,'(()=>{const n=[...document.querySelectorAll("button")].find(b=>b.textContent.trim()==='+JSON.stringify(label)+'&&!b.disabled&&b.getClientRects().length);if(!n)return false;n.click();return true})()')}
 async function set(selector,value){await evaluate('(()=>{const n=document.querySelector('+JSON.stringify(selector)+');if(!n)throw Error("no field");n.value='+JSON.stringify(value)+'})()')}
 async function shot(name){const v=await cdp('Page.captureScreenshot',{format:'png'});await writeFile(join(out,name+'.png'),Buffer.from(v.data,'base64'))}
 await cdp('Page.enable');await cdp('Runtime.enable');await cdp('Network.enable')
 await cdp('Emulation.setDeviceMetricsOverride',{width:1450,height:900,deviceScaleFactor:1,mobile:false})
 await cdp('Page.navigate',{url:app.url})
 await check('office','!!document.querySelector(".ohq-stage svg")&&!document.querySelector(".ohq-err")?.getClientRects().length')
 await shot('01-office')
 await click('.ohq-desk')
 await check('desk','document.querySelector(".ohq-desk-summary")?.textContent.includes("Fixture Reviewer")')
 await shot('02-desk');await button('Close (Esc)')
 await click('[aria-label="Play pinball"]')
 await check('pinball','!!document.querySelector("[aria-label=\\"Orbital pinball playfield\\"]")')
 await shot('03-pinball');await cdp('Input.dispatchKeyEvent',{type:'keyDown',key:'Escape',code:'Escape',windowsVirtualKeyCode:27})
 await click('[aria-label="Play ping pong"]')
 await check('ping pong','!!document.querySelector("[aria-label=\\"Ping pong table\\"]")')
 await shot('04-ping-pong')
 await button('Settings');await check('settings','!!document.querySelector("#main input[type=checkbox]")')
 await click('#main input[type=checkbox]');await button('Save settings')
 await check('settings persistence','document.querySelector("#status").textContent.includes("saved")')
 await button('Kanban');await button('New card')
 await set('dialog input[maxlength="160"]','Browser created fixture')
 await set('dialog input[maxlength="100"]','Fixture Sol')
 await set('dialog input[maxlength="120"]','Synthetic project')
 await button('Create card')
 const cardButton='button.card'
 const openCard=async()=>await check('open browser-created card','(()=>{const n=[...document.querySelectorAll('+JSON.stringify(cardButton)+')].find(x=>x.textContent.includes("Browser created fixture"));if(!n)return false;n.click();return true})()')
 for(const status of ['ready','running','review']){
  await openCard();await set('dialog select[aria-label="Move card to"]',status);await button('Move card')
  await check('moved '+status,'!![...document.querySelectorAll(".lane")].find(n=>n.getAttribute("aria-label")?.toLowerCase()==='+JSON.stringify(status)+'&&n.textContent.includes("Browser created fixture"))')
 }
 await shot('05-board')
 await openCard();await button('Close as Done')
 await set('dialog textarea:nth-of-type(1)','Synthetic accepted result')
 // two labels; textarea index is deliberate and independent of visual arrangement
 await evaluate('document.querySelectorAll("dialog textarea")[1].value="Isolated browser fixture"')
 await click('dialog input[type=checkbox]');await button('Confirm Done')
 await check('closed','document.querySelector("[aria-label=Done]")?.textContent.includes("Browser created fixture")')
 await button('Agentic Brain');await check('real graph','!!document.querySelector("svg.graph")&&document.querySelector(".notes")?.textContent.includes("Browser created fixture")')
 await shot('06-brain')
 await button('Browser created fixture');await check('brain evidence','document.querySelector(".notes pre")?.textContent.includes("Isolated browser fixture")')
 await cdp('Page.handleJavaScriptDialog',{accept:true}).catch(()=>{}) // install the handler before the export action below
 ws.addEventListener('message',e=>{const ev=JSON.parse(e.data);if(ev.method==='Page.javascriptDialogOpening')void cdp('Page.handleJavaScriptDialog',{accept:true})})
 await button('Export this Markdown')
 await check('export','document.querySelector("#status").textContent.includes("Exported")')
 await click('#private')
 await check('privacy','document.querySelector("#main").textContent.includes("Private content hidden")')
 assert.deepEqual(errors,[])
 const external=net.filter(url=>/^https?:/.test(url)&&!url.startsWith(app.base+'/'))
 assert.deepEqual(external,[])
 console.log(JSON.stringify({ok:true,flow:['office','desk','pinball','ping pong','record opt-in','board create/move/close','Brain graph/evidence','exclusive scoped export','privacy'],screenshots:6,external:external.length,errors:errors.length}))
}finally{
 ws?.close()
 if(child&&child.exitCode===null){child.kill();await Promise.race([once(child,'exit'),delay(2500)]).catch(()=>{})}
 await app?.close()
 await rm(temp,{recursive:true,force:true,maxRetries:4,retryDelay:100}).catch(()=>{})
}
