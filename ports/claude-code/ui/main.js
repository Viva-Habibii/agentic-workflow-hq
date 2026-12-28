import {mountOffice} from './office.js';
import {dom,button,field,checkbox,openKanban} from './board-ui.js';
const source=document.querySelector('#source'), office=document.querySelector('#office'), dialog=document.querySelector('#work');
const fragment=location.hash.slice(1);
const secret=/^[a-zA-Z0-9_-]{24,80}$/.test(fragment)?fragment:null;
if(secret)history.replaceState(null,'',location.pathname);
const header={'X-AHQ-Session':secret||''};
const req=(p,options={})=>fetch('/api'+p,{credentials:'omit',referrerPolicy:'no-referrer',cache:'no-store',...options,headers:{...(options.headers||{}),...header,...(options.body?{'Content-Type':'application/json'}:{})}});
async function api(p,body){
  const r=await req(p,body===undefined?{}:{method:'POST',body:JSON.stringify(body)});
  const b=await r.json();
  if(!r.ok)throw new Error(r.status+': '+(b.error||'Request failed'));
  return b;
}
const allowedKey=new Set(['share-private','office-tour-v1','arcade-sound','ping-pong-tips','orbital-best','office-visual-quality-v1','office-camera-yaw-v1']);
function get(k,d){
  if(!allowedKey.has(k))return d;
  try{const v=localStorage.getItem('claude-hq-pref:'+k);return v===null?d:JSON.parse(v)}catch{return d}
}
const privateMode=()=>get('share-private',false)===true;
function set(k,v){
  if(!allowedKey.has(k))return;
  localStorage.setItem('claude-hq-pref:'+k,JSON.stringify(v));
  if(k==='share-private'&&v&&dialog.open){dialog.close();dialog.replaceChildren()}
}
window.addEventListener('storage',e=>{
  if(e.key==='claude-hq-pref:share-private'&&privateMode()&&dialog.open){dialog.close();dialog.replaceChildren()}
});
let unmount=null,config=null;
const valid=()=>Boolean(secret)&&!privateMode()&&!document.hidden;
function mount(){
  unmount?.();
  unmount=mountOffice(office,{owner:true,storage:{get,set},rest:(p,o)=>api(p,o?.body),
    openBoard:()=>void openKanban({api,dialog,valid}),brainTools});
}
async function update(){
  config=await api('/config');
  source.textContent=(config.fixture?'SYNTHETIC FIXTURE':'LOCAL PROJECT')+' · '+(config.observe?'metadata on':'metadata off')+
    ' · '+(config.brain?'Brain on':'Brain off');
}
async function settings(){
  if(!valid())return;
  try{await update()}catch(e){source.textContent=e.message;return}
  if(!valid())return;
  const revision=config.revision;
  let saved=false;
  const [observe,o]=checkbox('Capture sanitized Claude lifecycle metadata for this project',config.observe);
  const [brain,b]=checkbox('Record confirmed task completions in local Agentic Brain',config.brain);
  const [titles,t]=checkbox('Keep masked native TaskCompleted subjects in pending candidates',config.titles);
  const notice=dom('p',{class:'hq-status',role:'status'});
  dialog.replaceChildren(dom('header',{},dom('h2',{},'Project capture permissions'),button('Close',()=>dialog.close())),
    dom('p',{},'Off by default. No prompts, transcript paths or bodies, tool arguments, credentials, or vaults are read. Native task notices may be vetoed and always need owner confirmation.'),
    o,b,t,dom('p',{},'Turning recording off hides notes and stops new capture. Existing notes stay on disk and become visible if you opt in again.'),notice,
    button('Save explicit choices',async()=>{
      if(!valid()||!dialog.open||saved)return;
      try{
        const result=await api('/config',{revision,observe:observe.checked,brain:brain.checked,titles:titles.checked});
        saved=true;
        if(result.brainNotice){
          notice.textContent=result.brainNotice;
          observe.disabled=brain.disabled=titles.disabled=true;
          await update();mount();return;
        }
        dialog.close();dialog.replaceChildren();await update();mount();
      }catch(e){if(!saved)notice.textContent=e.message}
    }));
  if(!dialog.open)dialog.showModal();
}
document.querySelector('#settings').onclick=()=>void settings();
function brainTools(data,request,render,stillValid){
  const shell=dom('section',{class:'claude-brain-extra','aria-label':'Claude Project Brain controls'});
  if(!data.enabled){
    shell.append(dom('p',{},'Turn on Brain recording in Capture settings. Your existing notes remain private while disabled.'));
    return shell;
  }
  const check=()=>valid()&&stillValid()&&shell.isConnected;
  const notice=dom('p',{class:'hq-status',role:'status'});
  let sending=false;
  const run=async(p,b)=>{
    if(!check()||sending)return;
    sending=true;
    notice.textContent='Saving…';
    try{const next=await request(p,{...b,grant:data.grant});if(check())render(next)}
    catch(e){if(check())notice.textContent=e.message}
    finally{sending=false}
  };
  shell.append(dom('p',{},'An Agentic Brain card requires an explicit local board closure or owner-confirmed native task. No notes are exposed to model tools.'),notice);
  if(data.totals&&(data.totals.completions>data.records.length||data.totals.references>data.imports.length))shell.append(dom('p',{role:'status'},'Showing the latest '+data.records.length+' of '+data.totals.completions+' completions and '+data.imports.length+' of '+data.totals.references+' selected notes. Older records remain in the local Brain folder.'));
  const candidates=dom('details',{},dom('summary',{},'Claude native completion notices ('+(data.pending||[]).length+')'));
  for(const p of data.pending||[]){
    const heading=dom('input',{value:p.title||'',maxlength:120,placeholder:'Optional note title'});
    const evidence=dom('textarea',{maxlength:8000,rows:2,placeholder:'Optional evidence checked in Claude Code'});
    const [confirmed,confirmLabel]=checkbox('I checked the actual Claude task is completed. A hook notice alone is not completion.');
    candidates.append(dom('section',{},dom('strong',{},p.task+' · '+p.agent),
      dom('p',{},p.postToolSeen?'Structured TaskUpdate result was also observed.':'Pre-commit notice only; may have been vetoed.'),
      field('Title',heading),field('Checked evidence',evidence),confirmLabel,
      button('Record confirmed task',()=>{if(confirmed.checked)void run('/confirm',{key:p.key,confirmed:true,title:heading.value,summary:evidence.value});else notice.textContent='Check the actual task and confirm before recording.'})));
  }
  const picker=dom('input',{type:'file',accept:'.md,text/markdown','aria-label':'Choose one Markdown note'});
  const preview=dom('pre',{class:'hq-note-preview'});
  const related=dom('select',{'aria-label':'Link selected note to a task'},dom('option',{value:''},'No related task'),
    (data.records||[]).map(r=>dom('option',{value:r.task},r.task+' · '+r.title)));
  const [approved, approval]=checkbox('Make one masked local copy of this selected file.');
  let picked=null;
  picker.addEventListener('change',async()=>{
    picked=null;preview.textContent='';approved.checked=false;
    const f=picker.files?.[0];
    if(!check()||!f)return;
    if(!f.name.toLowerCase().endsWith('.md')||f.size>64000){notice.textContent='Choose one Markdown file under 64 KB.';return}
    const text=await f.text();
    if(!check()||picker.files?.[0]!==f)return;
    if(text.length>8000||text.includes('\u0000')){notice.textContent='Choose Markdown of at most 8,000 characters without null characters. Nothing was imported.';return}
    picked={title:f.name,text};preview.textContent=text;
  });
  const imports=dom('details',{},dom('summary',{},'Import one selected Markdown note'),
    dom('p',{},'No folder or whole-vault access. The selected file is read only in this browser; export is manual.'),picker,preview,field('Optional related task',related),
    approval,button('Import selected note',()=>{if(picked&&approved.checked)void run('/import',{...picked,confirmed:true,related:related.value||null});
      else notice.textContent='Select and confirm one Markdown file first.'}));
  const exports=dom('details',{},dom('summary',{},'Download Markdown for Obsidian or local use'));
  for(const r of [...data.records||[],...data.imports||[]]){
    if(!/^[a-f0-9]{32}$/.test(r.id))continue;
    exports.append(dom('div',{},button('Download '+String(r.title).slice(0,100),async()=>{
      if(!check())return;
      try{
        const result=await req('/note/'+r.id,{headers:{'X-AHQ-Brain-Grant':data.grant||''}});
        if(!result.ok)throw Error('Note export is not currently authorized');
        const blob=await result.blob();if(!check())return;
        const latest=await api('/state');if(!check())return;
        if(!data.grant||latest.brainGrant!==data.grant)throw Error('Recording permission changed; reopen Agentic Brain and confirm export again');
        const url=URL.createObjectURL(blob),a=dom('a',{href:url,download:'ahq-'+r.id+'.md'});
        a.click();setTimeout(()=>URL.revokeObjectURL(url),3000);
      }catch(e){if(check())notice.textContent=e.message}
    })));
  }
  shell.append(candidates,imports,exports);
  return shell;
}
if(secret){
  try{await update();mount()}catch(e){source.textContent=e.message}
}else source.textContent='Open the full loopback link printed by the CLI (including its key).';
window.addEventListener('pagehide',()=>unmount?.());
document.addEventListener('visibilitychange',()=>{
  if(document.hidden&&dialog.open){dialog.close();dialog.replaceChildren()}
});
