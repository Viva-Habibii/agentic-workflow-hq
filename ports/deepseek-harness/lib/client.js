window.__ModuleLoader__.load({id:"dsh-agentic-workflow-hq",factory:function(require){
'use strict'
const PACKAGE = 'dsh-agentic-workflow-hq'
const PANEL = 'agentic-workflow-hq-deepseek'
const inject = ['slots','layout']
function apply(ctx) {
  const {createElement:h,useEffect,useRef}=require('react')
  function Panel(){
    const node=useRef(null)
    useEffect(()=>{
      const target=node.current
      let gone=false, cleanup
      void require.async('./client.hq.js').then(({mountApp})=>{
        if(!gone)cleanup=mountApp(target,{namespace:'native'})
      }).catch(()=>{
        if(!gone)target.textContent='Agentic HQ could not start. Check the pinned DeepSeek Harness version and reload.'
      })
      return ()=>{gone=true;cleanup?.()}
    },[])
    return h('div',{ref:node,style:{minHeight:'100%',paddingTop:'var(--dsh-frame-top-clearance, 0px)'},'aria-label':'Agentic Workflow Headquarters'})
  }
  const Icon=()=>h('span',{'aria-hidden':'true'},'▦')
  ctx.effect(function*(){
    yield ctx.slots.inject('main',()=>ctx.slots.register({name:'main',key:PANEL},Panel))
    yield ctx.slots.inject('sidebar.panellist',()=>ctx.slots.register({name:'sidebar.panellist',id:PANEL,order:20,label:'Agentic HQ'},Icon))
  })
}
return {name:PACKAGE,inject,apply}

}})
