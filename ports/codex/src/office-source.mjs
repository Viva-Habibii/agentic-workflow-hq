import { readFileSync } from "node:fs";

const replace=(text,old,next)=>{
  if(!text.includes(old)) throw Error("Reviewed office source layout changed; review adaptation first.");
  return text.replace(old,next);
};
export function officeSource() {
  const original=readFileSync(new URL("../upstream/office.js",import.meta.url),"utf8").replace(/\r\n/g,"\n");
  let text=original.slice(0,original.indexOf("\nfunction OfficePage("));
  text=replace(text,"import { ROUTES_AREA, SIDEBAR_NAV_AREA, PALETTE_AREA, host } from '@hermes/plugin-sdk'","const host=Object.freeze({})");
  text=replace(text,"import { jsx } from 'react/jsx-runtime'\n","");
  text=replace(text,"import { useEffect, useRef, useSyncExternalStore } from 'react'\n","");
  const start=text.indexOf("  function tvOpen(back) {"),end=text.indexOf("  function usageOpen()",start);
  if(start<0||end<0) throw Error("Office TV capability boundary no longer matches.");
  text=text.slice(0,start)+
    "  function tvOpen(back) {\n"+
    "    if(shared||form||openProfile||document.hidden)return\n"+
    "    closeSurface();endGame();tvOff();const off=el('button',{type:'button',onclick:()=>tvOff(true)},'Close');\n"+
    "    const node=el('div',{class:'ohq-tv',role:'region','aria-label':'Office TV'},el('h3',{},'Office TV'),el('p',{},'Fictional local artwork. External channels and Hermes-native embeds are not available in the Codex port.'),off);wrap.append(node);tv={node,back,screen:null};tvDock(tvView());off.focus()\n"+
    "  }\n"+text.slice(end);
  text=replace(text,"Recap shows who needs help. Usage checks limits only on request. Insights shows shared work.","Use the separate Kanban and Agentic Brain tabs for work and notes. Desk activity comes only from opted-in Codex hook metadata.");
  text=replace(text,"'To show agents you already have: Settings, Plugins, Agentic Workflow Headquarters'","'Only explicitly tracked Codex sessions appear here.'");
  text=replace(text,"'Share privacy on — HQ only; other Hermes windows are not covered.'","'Share privacy on — this HQ window only.'");
  text=replace(text,"!shared && usageButton.style.display==='none' && el('span',{class:'ohq-today',tabindex:0},'Today',el('span',{class:'ohq-today-detail'},dailyDetail))",
    "!shared && el('span',{class:'ohq-muted'},'Codex event metadata · token totals unavailable')");
  const sub=text.match(/const sub = a\.status === 'working' [^\n]+/);
  if(!sub)throw Error("Desk label mapping changed.");
  text=text.replace(sub[0],"const sub = LABEL[a.status] || 'Unavailable'");
  text=replace(text,"noticeNode, picker, kan, pc.soundButton, setup, shut","noticeNode, shut");
  text=replace(text,"Their screen (recreated from the session log)","Observed Codex metadata");
  text=replace(text,"const a = d.agent\n    pc.full","const a = d.agent\n    if(d.codexMetadata===true){\n"+
    "      status.textContent=LABEL[a.status]||'Unavailable';pc.title.textContent=a.name;pc.full=false;pc.typing=false;pc.painted=true;\n"+
    "      pc.summary.replaceChildren(el('b',{},a.name),el('p',{},a.activity||'No recent trusted hook event.'),el('p',{},'This is a Codex lifecycle metadata view, not a transcript or a worker run.'));\n"+
    "      cols[0].replaceChildren(el('h2',{},'Observed activity'),el('p',{},a.kind||'No recent event'),el('p',{},a.at?new Date(a.at).toLocaleString():''));\n"+
    "      cols[1].replaceChildren(el('h2',{},'Transcript not collected'),el('p',{},'Commands, prompts, file changes and model responses are never captured.'));\n"+
    "      cols[2].replaceChildren(el('h2',{},'Agent controls unavailable'),el('p',{},'Use Codex itself to start or stop a turn. Local Kanban is owner-managed; no dispatch implied.'));return\n"+
    "    }\n    pc.full");
  text=replace(text,"'Agentic Workflow Headquarters was updated. Restart Hermes to finish.'","'The local HQ data contract changed. Reload the companion.'");
  return text;
}
