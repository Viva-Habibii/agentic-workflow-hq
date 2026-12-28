// Reproduce the narrow UI adaptation from the exact certified upstream blob.
import fs from 'node:fs';
import {createHash} from 'node:crypto';
const file=process.argv[2];
if(!file)throw Error('Specify copied upstream office.js, never the canonical checkout');
let src=fs.readFileSync(file,'utf8');
const upstream='cf88d7ddef61eded1a4e96726e4e2b1210ed2f0e9dbfad47e7ea6b54949fd809';
if(createHash('sha256').update(src).digest('hex')!==upstream)throw Error('Unexpected upstream baseline');
src=src.replace(/\r\n/g,'\n');
function replace(a,b){
  if(!src.includes(a))throw Error('Missing upstream anchor: '+a.slice(0,100));
  src=src.replace(a,b);
}
replace("import { ROUTES_AREA, SIDEBAR_NAV_AREA, PALETTE_AREA, host } from '@hermes/plugin-sdk'\nimport { jsx } from 'react/jsx-runtime'\nimport { useEffect, useRef, useSyncExternalStore } from 'react'", "import {host} from './host.js'");
const tail=src.indexOf('\nfunction OfficePage(');
if(tail<0)throw Error('Missing registration boundary');
src=src.slice(0,tail)+'\n';
replace("if(shared||scope()!=='local'||!manages())return\n    if(host.pluginDecisions?.get?.()?.kanban===true)host.navigate('/kanban')\n    else host.notify?.({kind:'error',message:'Enable the native Kanban plugin in Hermes to open the board.'})","if(!shared)ctx.openBoard?.()");
replace("panel.requiresOwner=true;panel.brain=true;panel.fullKey=JSON.stringify(lastState?.full||[])","panel.brain=true;panel.brainGrant=lastState?.brainGrant;panel.fullKey=JSON.stringify(lastState?.full||[])");
replace("scope()==='local'&&manages()&&panel.fullKey","scope()==='local'&&ctx.owner===true&&panel.fullKey");
replace("const project=r.project?node('project',r.project,{provenance:'native task project ID'})","const project=r.project?node('project',r.project,{provenance:'Local Claude project scope'})");
replace("provenance:'native Kanban task'","provenance:r.taskSource||'Owner-confirmed task'");
replace("provenance:'completed run assignee'","provenance:r.agentSource||'Recorded actor'");
replace("edge(task,agent,'completed run')","edge(task,agent,'recorded actor')");
replace("edge(task,project,'native project')","edge(task,project,'local project')");
replace("el('dt',{},'Recorded run profile')","el('dt',{},'Recorded actor')");
const detailsStart=src.indexOf("'task_events #'+r.event+' / task_runs #'+r.run");
const detailsEnd=src.indexOf(",el('dt',{},'Completed')",detailsStart);
if(detailsStart<0||detailsEnd<0)throw Error('Missing inspector source');
src=src.slice(0,detailsStart)+"r.taskSource||'Owner-confirmed record')"+src.slice(detailsEnd);
replace("'Opted-in masked summary'","'Recorded closure evidence'");
const begin=src.indexOf("    function render(data){\n      if(!valid())return");
const end=src.indexOf("\n    try{const data=await request('');",begin);
if(begin<0||end<0)throw Error('Missing Brain render boundaries');
src=src.slice(0,begin)+
"    function render(data){\n"+
"      if(!valid())return;\n"+
"      panel.stopGraphMotion?.();panel.data=data;\n"+
"      panel.notice=el('p',{class:'ohq-brain-notice',role:'status'},data.enabled?'Local board evidence and owner-confirmed Claude tasks':'Brain recording is off');\n"+
"      const header=el('div',{class:'ohq-brain-toolbar'},el('strong',{},(data.records||[]).length+' completion records'),data.enabled?el('button',{type:'button',onclick:sync},'Sync updates'):null);\n"+
"      const graph=data.enabled&&(data.records?.length||data.imports?.length)?graphView(data):el('div',{class:'ohq-brain-empty'},el('h3',{},data.enabled?'Waiting for verified completion evidence':'Recording is off'),el('p',{},'Use Capture settings to opt in. An idle Claude actor is never evidence of a completion.'));\n"+
"      const tools=ctx.brainTools?.(data,request,render,valid);\n"+
"      panel.body.replaceChildren(...[header,panel.notice,tools,graph].filter(Boolean));\n"+
"    }"+src.slice(end);
replace("office.tvHit.addEventListener('click', () => tvOpen(office.tvHit))","office.tvHit.setAttribute('aria-disabled','true'); office.tvHit.removeAttribute('role'); office.tvHit.style.pointerEvents='none'; office.tvHit.removeAttribute('tabindex'); office.tvHit.setAttribute('aria-label','Decorative office TV (streaming not enabled)')");
replace("office.tvHit.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); tvOpen(office.tvHit) } })","");
replace("['Your office tools','Recap shows who needs help. Usage checks limits only on request. Insights shows shared work.']","['Your office tools','Kanban manages your local task board. Agentic Brain shows explicit completion evidence.']");
replace("Select the TV, pinball or ping pong.","Select pinball or ping pong.");
replace("!shared && usageButton.style.display==='none' && el","!ctx.owner && !shared && usageButton.style.display==='none' && el");
replace("kanbanButton.style.display=!shared&&scope()==='local'&&manages()?'':'none'","kanbanButton.style.display=!shared&&ctx.owner?'':'none'");
replace("brainButton.style.display=!shared&&scope()==='local'&&manages()?'':'none'","brainButton.style.display=!shared&&ctx.owner?'':'none'");
replace("surface.fullKey!==JSON.stringify(lastState?.full||[])","surface.fullKey!==JSON.stringify(lastState?.full||[])||surface.brainGrant!==lastState?.brainGrant");
replace("    // Right: tokens, whole session then round by round.","    if(ctx.owner){cols[2].replaceChildren(el('h2',{},'Claude Code metadata'),el('p',{},'Transcripts, models and token totals are not collected.'));return}\n    // Right: tokens, whole session then round by round.");
src=src.replace(/Summary only\. To read the full text, add [^\n]+?Until then chat and task titles are hidden too\./,'Claude metadata only. Chat contents and tool arguments are not collected.');
replace('No card or current checklist to show for this session. The screen in the middle shows each step as it happens.','No native task checklist is supplied for this actor. Use the local Kanban for explicit assignments.');
replace('Native Kanban Terminate may restart a job; it is not Stop.','Stop a running actor inside Claude Code.');
replace('HQ only; other Hermes windows are not covered.','HQ only; other Claude windows are not covered.');
replace("if(order[0].kind !== 'tv'","if(order[0]?.kind !== 'tv'");
replace("    for (const a of looking.splice(0, Math.min(size, free(g).length))) {","    if(!g)break;\n    for (const a of looking.splice(0, Math.min(size, free(g).length))) {");
replace("const round = Math.floor(data.now / 120)","const round = Math.floor((Number.isFinite(data.now)?data.now:Date.now()/1000) / 120)");
fs.writeFileSync(file,src.replace(/[ \t]+$/gm,'').trimEnd()+'\n');
