import {readFile,writeFile,mkdir} from 'node:fs/promises'
import {createHash} from 'node:crypto'
const root=new URL('../',import.meta.url)
const get=path=>readFile(new URL(path,root),'utf8')
const put=(path,text)=>writeFile(new URL(path,root),text)
const packageId='dsh-agentic-workflow-hq'
const original=await readFile(new URL('vendor/office-original.js',root))
const hash=createHash('sha256').update(original).digest('hex')
if(hash!=='2805124edc24032f6b01310f403ab262e65c07d576cea869160c0f3535208fab')throw Error('The approved office source is not byte-exact')
let source=original.toString('utf8').replace(/\r\n/g,'\n')
const end=source.indexOf('\nfunction OfficePage(')
if(end<0)throw Error('Approved renderer boundary missing')
source=source.slice(0,end).replace(/^import [^\n]*\n/gm,'').replace(/^export /gm,'')
function once(oldValue,newValue){
  if(source.split(oldValue).length!==2)throw Error('Unexpected renderer boundary: '+oldValue)
  source=source.replace(oldValue,newValue)
}
once('  function open(profile) {','  function open(profile) {\n    if(!shared)ctx.localDesk?.(profile)\n    return\n')
once('  function tvOpen(back) {','  function tvOpen(back) {\n    ctx.televisionBlocked?.()\n    return\n')
once("  const recapButton = el('button'","  shareButton.style.display='none'\n  const recapButton = el('button'")
once("      !shared && usageButton.style.display==='none' && el('span',{class:'ohq-today',tabindex:0},'Today',el('span',{class:'ohq-today-detail'},dailyDetail))","      false")
once("    const ours = !e.target || e.target === document.body || wrap.contains?.(e.target) // not keys meant for the rest of Hermes","    const ours = e.composedPath?.().includes(wrap)\n    if(!ours)return")
const tour=source.match(/^  const guideText=\[[^\n]*\]$/m)?.[0]
if(!tour)throw Error('Reviewed guide boundary missing')
once(tour,'  const guideText='+JSON.stringify([
  ['Welcome to Agentic HQ','Select a manual desk to see its label and status. Use + or - to zoom.'],
  ['Your local workflow','Use the Kanban tab to manage cards. Agentic Brain records reviewed closures when you opt in.'],
  ['Take a break','Play Pinball or Ping Pong. Office sound starts off. Use Screen share privacy before sharing.'],
]))
source=source.replaceAll('document.activeElement','(root.getRootNode().activeElement||document.activeElement)')
const board=(await get('src/board.js')).replace(/^export \{[^\n]+\}\s*$/m,'')
const app=await get('src/app.js')
const native=await get('src/native.js')
await mkdir(new URL('lib/',root),{recursive:true})
await put('lib/client.js','window.__ModuleLoader__.load({id:'+JSON.stringify(packageId)+',factory:function(require){\n\'use strict\'\n'+native+'\n}})\n')
await put('lib/client.hq.js','window.__ModuleLoader__.load({id:'+JSON.stringify(packageId)+',chunk:"client.hq.js",factory:function(){\n\'use strict\'\n'
  +'const mountOffice=(()=>{const host=Object.freeze({});\n'+source+'\nreturn mountOffice})();\n'+board+'\n'+app+'\nreturn { mountApp };\n}})\n')
console.log('Built deterministic Cordis client entry and lazy HQ chunk')
