const api=acquireVsCodeApi();
const pending=new Map(),events=new Map();
let serial=0;
window.addEventListener('message',({data:m})=>{
  if(m?.type==='result'){
    const item=pending.get(m.id);
    if(!item)return;
    pending.delete(m.id);clearTimeout(item.timer);
    if(m.ok)item.resolve(m.value);else item.reject(new Error(m.error||'Local operation failed.'));
  }else if(m?.type==='event')for(const fn of events.get(m.name)||[])fn();
});
export function rpc(method,...args){
  return new Promise((resolve,reject)=>{
    const id=++serial,timer=setTimeout(()=>{pending.delete(id);reject(Error('No response from the local VS Code host.'));},method==='native'||method==='board'||method==='files'?180000:23000);
    pending.set(id,{resolve,reject,timer});api.postMessage({type:'rpc',id,method,args});
  });
}
export function onEvent(name,fn){
  if(!events.has(name))events.set(name,new Set());
  events.get(name).add(fn);
  return ()=>{events.get(name)?.delete(fn);};
}
export function localState(next){if(next===undefined)return api.getState()||{};return api.setState(next);}
export const h=(tag,attrs={},...kids)=>{
  const n=document.createElement(tag);
  for(const [k,v] of Object.entries(attrs)){
    if(v==null||v===false)continue;
    if(k.startsWith('on')&&typeof v==='function')n.addEventListener(k.slice(2),v);
    else if(k==='text')n.textContent=v;
    else if(k==='value')n.value=v;
    else n.setAttribute(k,v===true?'':v);
  }
  n.append(...kids.flat().filter(x=>x!=null&&x!==false));
  return n;
};
