import {rpc,onEvent} from './bridge.mjs';
import {mountOffice} from './office.mjs';
const root=document.getElementById('app');
try{
  const {prefs}=await rpc('init'),state={...prefs};
  const durable=new Set(['office-tour-v1','arcade-sound','office-camera-yaw-v1','office-visual-quality-v1','share-private','ping-pong-tips','orbital-best']);
  const send=(...a)=>rpc(...a).catch(()=>{});
  const storage={get:(k,otherwise)=>Object.hasOwn(state,k)?state[k]:otherwise,set(k,v){state[k]=v;if(durable.has(k))void send('pref',k,v);}};
  const files=Object.fromEntries(['requestFolder','folders','release','stat','readText','writeText'].map(k=>[k,(...args)=>rpc('files',k,...args)]));
  const dispose=mountOffice(root,{rest:(p,o)=>rpc('rest',p,o),storage,files,onEvent,
    port:{action:(name)=>send('native',name),notice:()=>send('native','notice'),beginExport:async id=>!!(await send('native','beginExport',id))}});
  window.addEventListener('pagehide',dispose,{once:true});
}catch{root.textContent='The local office could not load. Reopen Agentic HQ.';}
