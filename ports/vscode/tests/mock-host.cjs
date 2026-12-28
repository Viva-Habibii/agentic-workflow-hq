'use strict';
const path=require('node:path');
const {createRuntime}=require('../src/extension.cjs');
function emitter(){
  const listeners=new Set();
  return {on(fn){listeners.add(fn);return {dispose(){listeners.delete(fn);}};},async emit(v){await Promise.all([...listeners].map(f=>f(v)));}};
}
function uri(fsPath){
  return {scheme:'file',fsPath,toString(){return 'file://'+fsPath.replaceAll('\\','/');}};
}
function fixture(folder,root,options={}){
  const commandMap=new Map(),toolMap=new Map(),panels=new Map(),preferences=new Map();
  const start=emitter(),end=emitter(),processEnd=emitter(),changed=emitter();
  const confirmations=[],nativeCommands=[];
  const context={extensionUri:uri(root),globalStorageUri:uri(folder),workspaceState:{get(k,d){return preferences.get(k)??d;},async update(k,v){preferences.set(k,v);}},subscriptions:[]};
  const f=uri(path.join(folder,'fixture-workspace'));
  const host={
    workspace:{isTrusted:true,workspaceFolders:[{uri:f,name:'Fixture'}],onDidChangeWorkspaceFolders:changed.on},
    env:{},
    tasks:{taskExecutions:[],onDidStartTask:start.on,onDidEndTask:end.on,onDidEndTaskProcess:processEnd.on},
    TaskScope:{Workspace:2},ViewColumn:{Active:-1},StatusBarAlignment:{Left:1},Uri:{joinPath(base,...p){return uri(path.join(base.fsPath,...p));}},
    commands:{registerCommand(k,f){commandMap.set(k,f);return {dispose(){commandMap.delete(k);}};},async executeCommand(k,...a){nativeCommands.push(k);return commandMap.get(k)?.(...a);}},
    lm:{registerTool(k,v){toolMap.set(k,v);return {dispose(){toolMap.delete(k);}};}},
    LanguageModelToolResult:class{constructor(content){this.content=content;}},
    LanguageModelTextPart:class{constructor(value){this.value=value;}},
    window:{
      createWebviewPanel(kind){
        const receive=emitter(),closed=emitter(),visibility=emitter();
        const messages=[];
        const p={kind,visible:true,messages,reveal(){this.visible=true;},onDidDispose:closed.on,onDidChangeViewState:visibility.on,dispose(){this.visible=false;void closed.emit();},webview:{cspSource:"'self'",html:'',asWebviewUri(u){return {toString(){return '/media/'+path.basename(u.fsPath);}};},onDidReceiveMessage:receive.on,async postMessage(m){messages.push(m);return true;}},receive};
        panels.set(kind.split('.').at(-1),p);
        return p;
      },
      async showWarningMessage(...args){
        const response=confirmations.shift();
        return typeof response==='function'?response(...args):response;
      },
      async showInformationMessage(){},
      async showOpenDialog(){return options.selectedFolder?[uri(options.selectedFolder)]:[];},
    }
  };
  const runtime=createRuntime(host,context,options);
  let serial=0;
  async function send(kind,method,...args){
    const p=panels.get(kind);
    if(!p)throw Error('Panel not initialized');
    const id=++serial;
    await p.receive.emit({type:'rpc',id,method,args});
    const m=p.messages.findLast(a=>a.type==='result'&&a.id===id);
    if(!m)throw Error('No mock webview response');
    if(!m.ok)throw Error(m.error);
    return m.value;
  }
  return {runtime,host,start,end,processEnd,changed,f,panels,toolMap,confirmations,nativeCommands,send};
}
module.exports={fixture};
