import {mountOffice} from './office.js'
import {createAdapter,HQ_ID} from './adapter.js'
export function mountOpenClaw(container,initial){
  let currentContext=initial,adapter=null,unmount=null,subscription=null,retired=false,rendering=false,hostRef=null
  const frame=document.createElement('div');frame.className='agentic-workflow-hq-openclaw-root';Object.assign(frame.style,{position:'relative',width:'100%',height:'100%',minHeight:'560px',overflow:'hidden'})
  container.replaceChildren(frame)
  function clear(){unmount?.();unmount=null;adapter?.stop();adapter=null;frame.replaceChildren()}
  function reconcile(){
    if(retired||rendering)return
    rendering=true
    try{
      const c=currentContext,h=c.host
      if(c.signal.aborted||c.presented===false||h.apiVersion!==1||h.pluginId!==HQ_ID||!h.connection?.connected||!h.connection?.canRead){clear();frame.textContent='Agentic HQ requires the presented, authenticated OpenClaw operator view.';return}
      if(adapter?.current()&&hostRef===h)return
      clear();hostRef=h
      adapter=createAdapter(h,{onPrivacyLoss:()=>{clear();frame.textContent='Permission or connection changed. Reopen Agentic HQ to continue.'}})
      if(!adapter.current()){clear();frame.textContent='Agentic HQ account authority unavailable.';return}
      adapter.start();unmount=mountOffice(frame,adapter.ctx)
    }catch{clear();frame.textContent='Agentic HQ could not mount with this host SDK.'}
    finally{rendering=false}
  }
  function subscribe(){subscription?.();subscription=currentContext.host.subscribe?.(reconcile)}
  function dispose(){if(retired)return;retired=true;subscription?.();subscription=null;clear();frame.remove()}
  initial.signal.addEventListener('abort',dispose,{once:true});subscribe();reconcile()
  return{update(next){if(retired)return;const changed=next.host!==currentContext.host;currentContext=next;if(changed){clear();subscribe()}next.signal.addEventListener('abort',dispose,{once:true});reconcile()},dispose}
}
const plugin={id:HQ_ID,activate(host){
  if(host.apiVersion!==1||host.pluginId!==HQ_ID)return
  const page=host.ui.registerPage({id:'office',label:'Agentic Workflow HQ',mount:mountOpenClaw})
  const nav=host.ui.registerNavigation({id:'office',label:'Agentic Workflow HQ',page:{id:'office'},defaultVisible:true,icon:'activity'})
  return()=>{nav?.();page?.()}
}}
export default plugin
