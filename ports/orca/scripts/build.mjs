import { readFileSync, mkdirSync, writeFileSync, copyFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { fileURLToPath } from "node:url";

const root=fileURLToPath(new URL("../",import.meta.url));
const src=readFileSync(root+"upstream/hermes-office.mjs");
const expected="2805124edc24032f6b01310f403ab262e65c07d576cea869160c0f3535208fab";
if(createHash("sha256").update(src).digest("hex")!==expected)throw new Error("Reviewed Hermes renderer changed.");
let office=src.toString("utf8").replace(/\r\n/g,"\n");
const end=office.indexOf("\nfunction OfficePage(");
if(end<0)throw new Error("Expected Hermes registration boundary not found");
office="import { officeHost as host } from './bridge.mjs';\n"+office.slice(0,end).replace(/^import .*$/gm,"");
function change(a,b){if(!office.includes(a))throw new Error("Expected Orca adaptation anchor not found: "+a);office=office.replace(a,b);}
change("const sub = a.status === 'working' || a.status === 'blocked' ?", "const sub = data.statusOnly ? (a.observed ? 'Orca: '+a.observed : LABEL[a.status]) : a.status === 'working' || a.status === 'blocked' ?");
change("!shared && usageButton.style.display==='none' && el('span',{class:'ohq-today'", "!shared && !data.statusOnly && usageButton.style.display==='none' && el('span',{class:'ohq-today'");
change("const { cols, status, picker } = pc\n    const a = d.agent", "const { cols, status, picker } = pc\n    const a = d.agent\n    if (a.observed) {\n      status.textContent='Orca: '+a.observed; pc.title.textContent=a.name;\n      picker.style.display='none';\n      pc.summary.replaceChildren(el('b',{},a.name+' · '+(a.kind||'Agent')),el('p',{},d.note));\n      cols[0].replaceChildren(el('h2',{},'Observed agent state'),el('p',{},'Orca reports '+a.observed+'. This does not create, assign or complete any HQ card.'));\n      cols[1].replaceChildren(el('h2',{},'Private terminal'),el('p',{},'HQ does not read terminal output, transcripts or task payloads.'));\n      cols[2].replaceChildren(el('h2',{},'Provider data'),el('p',{},'Model, quotas, usage and provider controls are not supplied by this integration.'));\n      pc.painted=true; return;\n    }");
change("const pick = (name, url, id) => {\n      if (tv !== mine || shared) return", "const pick = (name, url, id) => {\n      // Orca sandbox forbids remote frames. Only a second explicit Open gesture leaves HQ.\n      id = null\n      if (tv !== mine || shared) return");
change("Live TV comes from the internet. Pick a channel to connect. YouTube (Google) will then see your IP address and may store data on this computer. By playing a video you agree to YouTube's Terms. Nothing loads before you pick.", "Orca does not allow embedded network playback in plugin frames. Pick a channel, then explicitly open it in your browser; nothing connects from HQ.");
change("NBC, ABC, Sky and Markets open in your browser, when you press their button.", "All channels open externally only after a second explicit button press and approval from Orca.");
change("tvSeats(true)\n      if (lastState) paint(lastState)", "tvSeats(false)\n      if (lastState) paint(lastState)");
change("window.addEventListener('keydown', onKey)\n  raf", "const unroster=ctx.onRoster?.(()=>pollState());\n  window.addEventListener('keydown', onKey)\n  raf");
change("unhear?.()\n    calm", "unhear?.();unroster?.()\n    calm");
office=office.replaceAll("other Hermes windows","other Orca windows").replaceAll("Restart Hermes to finish.","Reopen Agentic HQ to finish.");
const dest=root+"dist/plugin/";
for(const sub of ["","ui/","src/"])mkdirSync(dest+sub,{recursive:true});
for(const f of ["orca-plugin.json","LICENSE","README.md","src/main.mjs","src/core.mjs"]){copyFileSync(root+f,dest+f);}
for(const f of ["index.html","app.mjs","bridge.mjs","style.css"]){copyFileSync(root+"src/"+f,dest+"ui/"+f);}
copyFileSync(root+"src/core.mjs",dest+"ui/core.mjs");
writeFileSync(dest+"ui/office.mjs",office);
console.log("Built native plugin at dist/plugin; pinned renderer "+expected);
