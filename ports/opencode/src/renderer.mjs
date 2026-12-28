import {readFile} from 'node:fs/promises'
import {createHash} from 'node:crypto'
export const rendererPin='ae1573e556c71ab85dbbd922f9131ceceeae596deada1247ee79b2456c1457f4'
export async function renderer() {
 const bytes=await readFile(new URL('../vendor/hermes-office.js',import.meta.url))
 if(createHash('sha256').update(bytes).digest('hex')!==rendererPin)throw Error('Canonical office renderer hash mismatch')
 const raw=bytes.toString('utf8').replace(/\r\n/g,'\n'),end=raw.indexOf('\nfunction OfficePage(')
 if(end<0)throw Error('Pinned renderer entry boundary missing')
 function adapt(s,from,to){if(!s.includes(from))throw Error('Missing renderer adapter anchor: '+from);return s.replaceAll(from,to)}
 let out=raw.slice(0,end).replace(/^import .*$/gm,'')
 out=adapt(out,"kanbanButton.style.display=!shared&&scope()==='local'&&manages()?'':'none'", "kanbanButton.style.display=!shared?'':'none'")
 out=adapt(out,"if(shared||scope()!=='local'||!manages())return", "if(shared)return")
 out=adapt(out,"Enable the native Kanban plugin in Hermes to open the board.","The local OpenCode HQ board is unavailable.")
 out=adapt(out,"Enable the native Kanban plugin in Hermes to create tasks. No task was created here.","Open the local OpenCode HQ board to create tasks.")
 out=out.replace(/Share privacy on[^']+other Hermes windows are not covered./g,'Share privacy is on. Other OpenCode windows are not covered.')
 out=adapt(out,"Their screen (recreated from the session log)","Desk activity metadata (no chat contents collected)")
 out=adapt(out,"Hidden until Hermes confirms what may be shown.","Hidden until current visibility is confirmed.")
 out=out.replace(/Summary only\. To read the full text, add \$\{a\.profile\} under Settings, Plugins, Agentic Workflow Headquarters, Agents whose full text can be read\. Until then chat and task titles are hidden too\./g,'Summary only. HQ does not read OpenCode chats or tool output.')
 out=adapt(out,"Direct Stop is not supported by this host contract. Native Kanban Terminate may restart a job; it is not Stop.","This view does not send commands to OpenCode workers.")
 out=adapt(out,"Use native Kanban to find the assigned blocked task and reply. That board may show other titles. HQ does not send replies.","Use the local Kanban board to inspect an assigned blocked task. HQ does not send replies.")
 out=adapt(out,"!shared && usageButton.style.display==='none' && el('span',{class:'ohq-today',tabindex:0},'Today',el('span',{class:'ohq-today-detail'},dailyDetail))","!shared && el('span',{class:'ohq-muted'},'Provider usage unavailable')")
 out=adapt(out,"cols[2].replaceChildren(el('h2',{},'Token summary'),pc.tokenTotal,pc.sessionDetails,pc.roundDetails)","cols[2].replaceChildren(el('h2',{},'Provider token counters unavailable'))")
 out=adapt(out,"function tvOpen(back) {","function tvOpen(back) { const panel=openSurface('Lounge TV',back);if(panel)panel.body.textContent='This standalone port renders the lounge locally and does not connect to external TV streams.'; return;")
 return "const host={state:{},pluginDecisions:{get:()=>({kanban:true})},navigate:()=>dispatchEvent(new Event('hq:board')),notify:()=>{}};\n"+out
}
