import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {Store} from './store.mjs';
import {Board} from './board.mjs';
import {start} from './server.mjs';
import {recoverWriterLock} from './writer-lock.mjs';

function fixture(){
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'claude-hq-fixture-'));
  const store=new Store(root,root,{fixture:true});
  store.configure({observe:true,brain:true,titles:true});
  const emit=(hook_event_name,props={})=>store.accept({session_id:'sample-a',cwd:root,hook_event_name,...props});
  emit('SessionStart');
  for(const a of ['Builder','Reviewer','Researcher','Architect'])emit('SubagentStart',{agent_id:a,agent_type:a});
  emit('SubagentStop',{agent_id:'Reviewer',agent_type:'Reviewer'});
  const board=new Board(store);
  const run=a=>board.mutate({revision:board.read().revision,...a});
  run({action:'create',title:'Create synthetic outline',description:'Fixture for local companion testing',depends:[]});
  run({action:'close',id:'HQ-1',evidence:'Fictional closure proof, fixture only'});
  run({action:'create',title:'Review outline',description:'No real task or account',depends:['HQ-1']});
  run({action:'move',id:'HQ-2',to:'review'});
  emit('TaskCompleted',{task_id:'9',task_subject:'Synthetic pending native task'});
  return {store,root};
}
function readArgs(args){
  if(args[0]!=='serve')throw Error('Usage: node companion/cli.mjs serve --data <absolute path> [--project <absolute path>] [--port 0]');
  const options={port:0};
  for(let i=1;i<args.length;i++){
    const a=args[i];
    if(a==='--fixture')options.fixture=true;
    else if(['--data','--project','--port'].includes(a)&&args[i+1]&&!args[i+1].startsWith('--'))options[a.slice(2)]=args[++i];
    else throw Error('Unknown or incomplete argument');
  }
  options.port=Number(options.port);
  if(!Number.isInteger(options.port)||options.port<0||options.port>65535)throw Error('Invalid port');
  if(options.fixture&&(options.data||options.project))throw Error('Fixtures must use their temporary isolated data');
  return options;
}
function recover(args){
  const options={};
  for(let i=0;i<args.length;i++){
    const flag=args[i];
    if(flag==='--confirm'&&!options.confirm)options.confirm=true;
    else if(['--data','--project','--lock'].includes(flag)&&!options[flag.slice(2)]&&args[i+1]&&!args[i+1].startsWith('--'))
      options[flag.slice(2)]=args[++i];
    else throw Error('Unknown or incomplete recovery argument');
  }
  if(!options.confirm||!options.data||!options.project||!['consent','board'].includes(options.lock))
    throw Error('Recovery requires explicit --data, --project, --lock <consent|board> and --confirm. See README.');
  const s=new Store(options.data,options.project,{initialize:false});
  const file=path.join(s.root,options.lock==='consent'?'consent.lock':'kanban.json.lock');
  const removed=recoverWriterLock(file);
  process.stdout.write((removed?'Recovered confirmed stale lock: ':'No writer lock present: ')+path.basename(file)+'\n');
}
let disposable, instance;
try{
  const args=process.argv.slice(2);
  if(args[0]==='recover-lock')recover(args.slice(1));
  else{
  const a=readArgs(args);
  let store;
  if(a.fixture)({store,root:disposable}=fixture());
  else{
    const data=a.data||process.env.CLAUDE_PLUGIN_DATA;
    const project=a.project||process.env.CLAUDE_PROJECT_DIR||process.cwd();
    store=new Store(data,project);
  }
  instance=await start(store,{port:a.port});
  process.stdout.write((a.fixture?'SYNTHETIC FIXTURE — ':'Claude Code project office — ')+instance.url+'\n');
  process.stdout.write('Keep this loopback link private. Ctrl+C stops the companion.\n');
  const stop=()=>instance.server.close(()=>{
    if(disposable)fs.rmSync(disposable,{recursive:true,force:true});
    process.exit(0);
  });
  process.once('SIGINT',stop);process.once('SIGTERM',stop);
  }
}catch(e){
  if(disposable)fs.rmSync(disposable,{recursive:true,force:true});
  process.stderr.write('Agentic HQ could not start: '+String(e?.code||e?.message||'unknown error').slice(0,220)+'\n');
  process.exitCode=1;
}
