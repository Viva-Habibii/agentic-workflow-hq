'use strict';
// Observer only: no tool input, prompt, transcript, user identity or auth is saved.
const fs=require('node:fs'), path=require('node:path');
const { openStore, acceptHook }=require('./core.cjs');
let length=0, dropped=false;const chunks=[];
process.stdin.on('data',chunk=>{
  length+=chunk.length;if(length>65536){dropped=true;chunks.length=0}else if(!dropped)chunks.push(chunk);
});
process.stdin.on('error',()=>{process.stdout.write(process.argv.includes('--before')?'{"continue":true}\n':'{}\n');process.exitCode=0});
process.stdin.on('end',()=>{
  let response=process.argv.includes('--before')?{continue:true}:{};
  try{
    if(!dropped){
      const event=JSON.parse(Buffer.concat(chunks).toString('utf8'));
      // The beforeSubmitPrompt hook acknowledges continuation; never changes the prompt.
      if(event?.hook_event_name==='beforeSubmitPrompt') response={continue:true};
      const file=path.join(__dirname,'bridge.json');
      const st=fs.lstatSync(file);
      if(!st.isSymbolicLink()&&st.isFile()&&st.size<=8192){
        const c=JSON.parse(fs.readFileSync(file,'utf8'));
        if(typeof c?.storage==='string'&&typeof c?.root==='string'&&path.isAbsolute(c.storage)&&path.isAbsolute(c.root)){
          const store=openStore(c.storage,c.root,false);
          if(c.scope===store.scope)acceptHook(store,event);
        }
      }
    }
  }catch{} // This observer never blocks a run or writes any identity to stdout.
  process.stdout.write(JSON.stringify(response)+'\n');
});
