'use strict';
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const {openStore,COLUMNS,boardCard,selectedEntry,revision}=require('./core.cjs');
const COMMAND='agenticHqCursor.';
const allowedTabs=new Set(['office','board','brain']);
const publicError='The local HQ action could not be completed. Check workspace, permissions or limits; no remote action was attempted.';
const caption={backlog:'Backlog',ready:'Ready',in_progress:'In progress',blocked:'Blocked',review:'Review',done:'Done'};
function scope(vscode){
  const folders=vscode.workspace.workspaceFolders;
  return vscode.workspace.isTrusted===true&&!vscode.env.remoteName&&folders?.length===1&&folders[0].uri.scheme==='file'
    &&!folders[0].uri.authority&&typeof folders[0].uri.fsPath==='string'&&!/^[\\/]{2}/.test(folders[0].uri.fsPath)
    ?folders[0].uri.fsPath:null;
}
function state(store){
  const people=store.activity(), rows=people.map(p=>({...p,
    activity:p.status==='working'?'Observed Cursor turn':p.kind==='error'?'Turn reported an error':'',
    tokens:{input:0,output:0,calls:0}, attention:null, steps:null
  }));
  // Unavailable usage metrics are hidden in the host-adapted renderer, not represented as zero to the owner.
  return {version:'1.0.0',privacy:1,now:Date.now()/1000,today:{input:0,output:0,cached:0,calls:0,partial:true},
    agents:rows,full:[],manage:[],observe:store.consent().observe,workflow:false,recap:false};
}
function buildHookPlugin(context, storage, store){
  const base=path.join(context.globalStorageUri.fsPath,'selector-plugins');
  const installed=path.join(base,store.scope,'agentic-hq-cursor-observation');
  const hooks=path.join(installed,'hooks'),meta=path.join(installed,'.cursor-plugin');
  fs.mkdirSync(hooks,{recursive:true,mode:0o700});fs.mkdirSync(meta,{recursive:true,mode:0o700});
  for(const f of ['core.cjs','hook.cjs'])fs.copyFileSync(path.join(context.extensionPath,'src',f),path.join(installed,f));
  fs.writeFileSync(path.join(installed,'bridge.json'),JSON.stringify({storage,root:store.workspace,scope:store.scope}),{mode:0o600});
  fs.writeFileSync(path.join(meta,'plugin.json'),JSON.stringify({
    name:'agentic-hq-cursor-observation',version:'0.1.4',
    description:'Local opt-in Cursor session observations. No transcripts, prompts, network or callbacks.'
  },null,2));
  const binary='node "'+'$'+'{CURSOR_PLUGIN_ROOT}/hook.cjs"';
  fs.writeFileSync(path.join(hooks,'hooks.json'),JSON.stringify({version:1,hooks:{
    beforeSubmitPrompt:[{command:binary+' --before'}],
    stop:[{command:binary}]
  }},null,2));
  return path.join(base,store.scope);
}
function html(webview,uri,nonce,initial){
  const csp=webview.cspSource;
  return '<!doctype html><html lang="en"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1.0">'
    +'<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; img-src '+csp+' data:; style-src '+csp+' \'unsafe-inline\'; script-src '+csp+' \'nonce-'+nonce+'\'; connect-src \'none\'; frame-src \'none\'; base-uri \'none\'; form-action \'none\'">'
    +'<link rel="stylesheet" href="'+uri('panel.css')+'"><title>Agentic HQ Cursor</title></head><body data-tab="'+initial+'">'
    +'<header class="shell"><strong>Agentic HQ <span>CURSOR EDITION</span></strong><nav aria-label="HQ views">'
    +'<button type="button" data-tab="office">Office</button><button type="button" data-tab="board">Kanban</button><button type="button" data-tab="brain">Agentic Brain</button>'
    +'</nav><button type="button" id="observe">Session observation</button></header>'
    +'<p id="status" class="status" role="status"></p><main id="office"></main><main id="page" hidden></main>'
    +'<dialog id="desk" aria-labelledby="deskHeading"><h2 id="deskHeading"></h2><p id="deskText"></p><button id="deskClose" type="button">Close</button></dialog>'
    +'<script type="module" nonce="'+nonce+'" src="'+uri('panel.mjs')+'"></script></body></html>';
}
function inject(vscode,context){
  const storage=path.join(context.globalStorageUri.fsPath,'workspaces-v1');
  let panel=null, store=null, registered=null, dead=false;
  let watcher=null;
  const unwatch=()=>{watcher?.close();watcher=null};
  function watchPolicy(ours,target){
    unwatch();
    let signature=JSON.stringify(ours.consent());
    function notify(){
      if(dead||panel!==target)return;
      try{
        const c=ours.consent(),next=JSON.stringify(c);
        if(next===signature)return;signature=next;
        if(!c.observe)unreg();
        if(target.visible)void Promise.resolve(target.webview.postMessage({policyChanged:true})).catch(()=>{});
      }catch{target.dispose()}
    }
    try{
      watcher=fs.watch(ours.area,{persistent:false},(_event,name)=>{if(!name||String(name)==='consent.json')notify()});
      watcher.unref();watcher.on('error',()=>{if(panel===target){unwatch();target.dispose()}});
      notify();
    }catch{target.dispose();throw Error('Cannot watch local recording permission.')}
  }
  const unreg=()=>{
    if(!registered)return;
    const old=registered;registered=null;
    try{vscode.cursor?.plugins?.unregisterPath?.(old)}catch{}
  };
  function getStore(){
    const root=scope(vscode); if(!root)throw Error('Use a single trusted local Cursor workspace.');
    const current=openStore(storage,root);
    if(store&&current.scope!==store.scope)throw Error('The workspace changed; reopen HQ.');
    return store=current;
  }
  function ensureRegistered(ours){
    if(registered)return true;
    if(typeof vscode.cursor?.plugins?.registerPath!=='function'||typeof vscode.cursor?.plugins?.unregisterPath!=='function')return false;
    const plugin=buildHookPlugin(context,storage,ours);
    vscode.cursor.plugins.registerPath(plugin);registered=plugin;
    return true;
  }
  async function askObservation(){
    const ours=getStore();
    const initial=ours.consent();
    if(initial.observe){
      const answer=await vscode.window.showWarningMessage('Turn off Cursor session observation and remove its saved local activity receipts? Board and Brain notes will remain.',{modal:true},'Turn off');
      if(answer!=='Turn off')return;
      if(getStore()!==null&&ours.scope===store.scope){ours.setConsent('observe',false,initial.epoch??null);unreg()}
      return;
    }
    if(typeof vscode.cursor?.plugins?.registerPath!=='function'||typeof vscode.cursor?.plugins?.unregisterPath!=='function'){
      await vscode.window.showInformationMessage('This Cursor build does not expose its plugin registration bridge. Office, local Kanban and Brain still work; session observation stays off.');
      return;
    }
    const answer=await vscode.window.showInformationMessage('Allow local Cursor Agent Chat observation in this workspace? HQ keeps only scoped, pseudonymous start/stop metadata. It never saves prompt text, transcripts or credentials. Requires Node on PATH.',{modal:true},'Enable');
    if(answer!=='Enable')return;
    if(getStore().scope!==ours.scope)return;
    ours.setConsent('observe',true,initial.epoch??null);
    try{if(!ensureRegistered(ours))throw Error('Registration unavailable')}
    catch(e){ours.setConsent('observe',false);throw e}
  }
  const handlers={
    'office/state': ours=>state(ours),
    'office/desk': (ours,arg)=>{
      const p=ours.activity().find(x=>x.profile===arg.id);
      if(!p)return null;
      return {...p,assignments:ours.tasks().filter(t=>t.assignee===p.name&&t.status!=='done').slice(0,8).map(t=>({title:t.title,status:t.status}))};
    },
    'board/read': ours=>({columns:COLUMNS,caption,tasks:ours.tasks().map(boardCard)}),
    'board/create': (ours,arg)=>boardCard(ours.addTask(arg.title,arg)),
    'board/edit': (ours,arg)=>boardCard(ours.changeTask(arg.id,arg)),
    'board/close': async(ours,arg,still)=>{
      const card=ours.tasks().find(t=>t.id===arg.id);if(!card)throw Error('Unknown task');
      const ver=arg.revision??revision(card),epoch=ours.consent().recordingEpoch??null;
      if(ver!==revision(card))throw Error('This card changed. Refresh the board and try again.');
      const choice=await vscode.window.showInformationMessage('Close this HQ card as completed? This is your confirmation, not an agent turn.',{modal:true},'Close as done');
      if(choice!=='Close as done'||!still())return null;
      const receipt=ours.complete(card.id,arg.evidence,ver,epoch);return {id:card.id,status:'done',notePending:receipt?.notePending===true};
    },
    'board/reopen': (ours,arg)=>boardCard(ours.reopen(arg.id,arg.evidence,arg.revision)),
    'brain/read': ours=>({...ours.brain(),port:true}),
    'brain/record': async(ours,arg,still)=>{
      const epoch=ours.consent().recordingEpoch??null;
      if(typeof arg.enabled!=='boolean')throw Error('Invalid recording choice');
      const choice=await vscode.window.showInformationMessage(arg.enabled?'Enable local Agentic Brain recording for future owner-closed cards? Old completions are not imported.':'Stop recording? Existing local notes are retained and hidden. Exported copies cannot be recalled.',{modal:true},arg.enabled?'Enable':'Stop');
      if(choice===(arg.enabled?'Enable':'Stop')&&still())ours.setConsent('recording',arg.enabled,epoch);
      return {...ours.brain(),port:true};
    },
    'brain/import': async(ours,arg,still)=>{
      const current=ours.consent();if(!current.recording)throw Error('Enable recording first.');
      const pick=await vscode.window.showOpenDialog({canSelectFiles:true,canSelectFolders:false,canSelectMany:false,filters:{Markdown:['md']},openLabel:'Select one Markdown reference'});
      if(pick?.length!==1||pick[0].scheme!=='file'||!still())return null;
      const approval={epoch:current.recordingEpoch??null,entry:selectedEntry(pick[0].fsPath,false)};
      const choice=await vscode.window.showInformationMessage('Copy only this selected Markdown note into Agentic Brain? The original is not changed. No agent receives the copy.',{modal:true},'Copy reference');
      if(choice!=='Copy reference'||!still())return null;
      return ours.importNote(pick[0].fsPath,arg.related||null,approval);
    },
    'brain/export': async (ours,_arg,still)=>{
      const current=ours.consent();if(!current.recording)throw Error('Enable recording first.');
      const pick=await vscode.window.showOpenDialog({canSelectFiles:false,canSelectFolders:true,canSelectMany:false,openLabel:'Select the dedicated Agentic Brain folder'});
      if(pick?.length!==1||pick[0].scheme!=='file'||!still())return null;
      const approval={epoch:current.recordingEpoch??null,entry:selectedEntry(pick[0].fsPath,true)};
      const choice=await vscode.window.showInformationMessage('Export new linked Markdown notes to the selected Agentic Brain folder? Existing different files will not be overwritten.',{modal:true},'Export new notes');
      if(choice!=='Export new notes'||!still())return null;
      return ours.exportNotes(pick[0].fsPath,approval);
    },
    'office/observe': async()=>{await askObservation();return true}
  };
  const perform=async(source,message)=>{
    if(dead||source!==panel||!source.visible||!message||typeof message!=='object'||Array.isArray(message)||!Number.isSafeInteger(message.id)||message.id<0||
      typeof message.method!=='string'||!Object.hasOwn(handlers,message.method))return;
    const arg=message.arg??{};if(typeof arg!=='object'||Array.isArray(arg)||Object.keys(arg).length>12)return;
    for(const v of Object.values(arg))if(!['string','boolean'].includes(typeof v)||(typeof v==='string'&&v.length>2000))return;
    try{
      const ours=getStore(), still=()=> !dead&&source===panel&&source.visible&&getStore().scope===ours.scope;
      const result=await handlers[message.method](ours,arg,still);
      if(!dead&&source===panel&&source.visible&&getStore().scope===ours.scope)await source.webview.postMessage({id:message.id,ok:true,result});
    }catch(e){
      // Send safe own validation text only; filesystem errors can contain paths.
      const safe=typeof e?.message==='string'&&/^(Enable|Select|Unknown|A task|A card|Use explicit|Local board|Another HQ|This card|Reference limit|Recording permission|Selected note)/.test(e.message)&&!e.code?e.message:publicError;
      if(!dead&&source===panel&&source.visible)await source.webview.postMessage({id:message.id,ok:false,error:safe});
    }
  };
  async function showOwnerLockPath(){
    // Read-only help. The extension never reclaims uncertain locks, even if
    // they are old; only the owner can rename one after all writers stop.
    const ours=getStore(),lock=path.join(ours.area,'owner-write.lock');
    let info;
    try{info=fs.lstatSync(lock)}catch(e){if(e.code==='ENOENT')return vscode.window.showInformationMessage('There is no HQ owner-write lock in this workspace.');throw e}
    if(!info.isDirectory()||info.isSymbolicLink()||fs.readdirSync(lock).length!==0)
      return vscode.window.showWarningMessage('This is not an empty HQ lock folder. Leave it in place; see the Cursor HQ README.');
    const choice=await vscode.window.showInformationMessage('Copy the current HQ owner lock path? This does not remove the lock.',{modal:true,
      detail:'Never rename a live lock. Before any offline rename, restart the computer and keep Cursor/Grok and all HQ writers closed. Follow the Cursor HQ README.'},'Copy path');
    if(choice==='Copy path'&&!dead&&getStore().scope===ours.scope)await vscode.env.clipboard.writeText(lock);
  }
  const reset=()=>{unwatch();unreg();store=null;panel?.dispose();panel=null};
  const open=async(tab='office')=>{
    if(!allowedTabs.has(tab))return;
    try{
      const ours=getStore();
      if(ours.consent().observe)try{ensureRegistered(ours)}catch{} // Honest only actual hook records are shown.
      if(panel){panel.reveal();await panel.webview.postMessage({tab});return}
      const media=vscode.Uri.joinPath(context.extensionUri,'media');
      const p=vscode.window.createWebviewPanel('agenticHqCursor','Agentic HQ · Cursor',vscode.ViewColumn.Active,{
        enableScripts:true,enableCommandUris:false,localResourceRoots:[media],retainContextWhenHidden:false
      });
      panel=p;
      context.subscriptions.push(p,p.onDidDispose(()=>{if(panel===p){unwatch();panel=null}}),p.webview.onDidReceiveMessage(msg=>perform(p,msg)));
      const uri=name=>p.webview.asWebviewUri(vscode.Uri.joinPath(media,name)).toString();
      p.webview.html=html(p.webview,uri,crypto.randomBytes(24).toString('base64'),tab);
      watchPolicy(ours,p);
    }catch{await vscode.window.showWarningMessage('Open one trusted local Cursor workspace to use Agentic HQ. Remote workspaces and multiple roots are not supported.')}
  };
  context.subscriptions.push(
    vscode.commands.registerCommand(COMMAND+'open',()=>open('office')),
    vscode.commands.registerCommand(COMMAND+'board',()=>open('board')),
    vscode.commands.registerCommand(COMMAND+'brain',()=>open('brain')),
    vscode.commands.registerCommand(COMMAND+'observation',async()=>{try{await askObservation()}catch{await vscode.window.showWarningMessage(publicError)}}),
    vscode.commands.registerCommand(COMMAND+'ownerLockPath',async()=>{try{await showOwnerLockPath()}catch{await vscode.window.showWarningMessage(publicError)}}),
    vscode.workspace.onDidChangeWorkspaceFolders(reset),
    {dispose(){dead=true;reset()}}
  );
  return { open,perform };
}
function activate(context){return inject(require('vscode'),context)}
module.exports={activate,inject,scope,html,state,buildHookPlugin};
