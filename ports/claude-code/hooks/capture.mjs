import {Store} from '../companion/store.mjs';
const {CLAUDE_PROJECT_DIR:project,CLAUDE_PLUGIN_DATA:data}=process.env;
if(project&&data){
  try{
    let bytes=0;
    const chunks=[];
    for await(const chunk of process.stdin){
      bytes+=chunk.length;
      if(bytes>131072)break;
      chunks.push(chunk);
    }
    if(bytes<=131072){
      const input=JSON.parse(Buffer.concat(chunks).toString('utf8'));
      new Store(data,project,{initialize:false}).accept(input);
    }
  }catch{ /* read-only/pass-through native hook: no payload in output or error logs */ }
}
