'use strict';
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const root=path.join(__dirname,'..');
const raw=fs.readFileSync(path.join(root,'upstream','agentic-workflow-hq','desktop','plugin.js'));
const blob=crypto.createHash('sha1').update('blob '+raw.length+'\0').update(raw).digest('hex');
if(blob!=='017920637402d2ea69e01f217abbb77849b0fe27')throw Error('Unexpected pinned Git blob');
const upstream=raw.toString('utf8').replace(/\r\n/g,'\n');
const boundary='\nfunction OfficePage({ ctx }) {';
if(upstream.split(boundary).length!==2)throw Error('Unexpected renderer entry point');
let result=upstream.split(boundary)[0];
for(const prefix of ["import { ROUTES_AREA","import { jsx }","import { useEffect"]){
  const idx=result.split('\n').findIndex(s=>s.startsWith(prefix));if(idx<0)throw Error('Unexpected Hermes import');
  result=result.split('\n').filter((_,i)=>i!==idx).join('\n');
}
function adapt(a,b){if(result.split(a).length!==2)throw Error('Unexpected upstream seam: '+a);result=result.replace(a,b)}
function line(begin,replacement){
  const rows=result.split('\n'),i=rows.findIndex(l=>l.trimStart().startsWith(begin));
  if(i<0)throw Error('Unexpected upstream line: '+begin);
  rows[i]=replacement;result=rows.join('\n');
}
result='// Generated from pinned Hermes renderer. Native Cursor host actions are bridged separately.\nconst host=Object.freeze({});\n'+result;
adapt('  function tvOpen(back) {','  function tvOpen(back) {\n    if(ctx.port?.tv){ctx.port.tv();return}');
adapt("idle: 'On break'","idle: 'Turn ended'");
adapt('  function open(profile) {','  function open(profile) {\n    if(ctx.port?.desk){if(!shared)ctx.port.desk(profile);return}');
line("const sub = a.status","      const sub = (a.status==='working'||a.status==='blocked')?'Observed locally':PROBLEM[a.problem]||LABEL[a.status]");
line("const dailyLabel=","    const dailyLabel='Usage is not exposed by Cursor hooks'");
line("const dailyDetail=","    const dailyDetail=dailyLabel");
adapt("other Hermes windows are not covered.","other Cursor windows are not covered.");
adapt("provenance:'native task project ID'","provenance:data?.port?'owner-assigned project':'native task project ID'");
adapt("provenance:'native Kanban task'","provenance:data?.port?'local HQ board card':'native Kanban task'");
adapt("provenance:'completed run assignee'","provenance:data?.port?'owner-assigned label':'completed run assignee'");
adapt("edge(task,agent,'completed run')","edge(task,agent,data?.port?'owner assignment':'completed run')");
adapt("edge(task,project,'native project')","edge(task,project,data?.port?'owner-assigned project':'native project')");
adapt("if(e.kind==='native project'&&(e.from===hub.id||e.to===hub.id))","if((e.kind==='native project'||e.kind==='owner-assigned project')&&(e.from===hub.id||e.to===hub.id))");
fs.writeFileSync(path.join(root,'media','office.mjs'),result.trimEnd()+'\n');
console.log('Derived office/game renderer from Git blob '+blob);
