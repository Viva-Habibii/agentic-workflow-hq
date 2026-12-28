const plugin=require('@opencode/plugin')
const ui=require('@opencode/ui')
function ownerLink(text){
 const m=/^http:\/\/127\.0\.0\.1:([1-9]\d{0,4})\/#([0-9a-f]{64})$/.exec(String(text||'').trim())
 return m&&Number(m[1])<=65535?m[0]:null
}
module.exports=plugin.defineWindow(ctx=>{
 const Layout=ctx.GetService('Layout'), Embeds=ctx.GetService('Embeds'), System=ctx.GetService('System')
 const changed=ctx.CreateSignal(), input=ctx.CreateEditor()
 let current=null,busy=false,warning='',generation=0
 function clear(){
  generation++;if(current)Embeds.Close(current);current=null;busy=false;input.SetText('');changed.Fire()
 }
 async function connect(){
  const url=ownerLink(input.Text())
  if(!url){warning='Paste the private 127.0.0.1 owner link printed by the local launcher.';changed.Fire();return}
  input.SetText('');warning='';busy=true
  const request=++generation;changed.Fire()
  try{
   if(current){Embeds.Close(current);current=null}
   if(!Embeds.Available()){System.OpenExternal(url);warning='Opened the local HQ in your browser because this desktop build cannot embed it.';return}
   const opened=await Embeds.CreateAsync({url,title:'Agentic Workflow HQ',width:1200,height:760,backgroundColor:'#0e1317'})
   if(request!==generation){Embeds.Close(opened);return}
   current=opened
  }catch{warning='Could not open this local HQ. Check that its launcher is still running.'}
  finally{if(generation===request){busy=false;changed.Fire()}}
 }
 ctx.AddPanel({id:'office',title:'Agentic HQ',render:(view)=>view.Memo("agentic-hq-office",changed.Version(),()=>ui.frame({direction:'column',w:'full',h:'full',gap:8,p:8},[
  ui.text('Agentic Workflow HQ',{weight:'semibold'}),
  current?ui.embed({embed:current,w:'full',grow:1,label:'Local office, Kanban and Agentic Brain'}):ui.text(warning||'Start the included local launcher and paste its owner link.'),
  current?ui.button({text:'Disconnect',onPress:clear}):ui.field({editor:input,secure:true,placeholder:'Local HQ owner link',disabled:busy}),
  current?ui.text('Local connection only.',{color:'text-weak'}):ui.button({text:'Open local HQ',disabled:busy,onPress:connect})
 ]))})
 ctx.AddCommand({id:'open',title:'Open Agentic Workflow HQ',slash:{name:'hq'},run:()=>Layout.OpenPanel('office')})
 ctx.AddTitlebarItem({id:'shortcut',show:()=>({label:'Agentic HQ',icon:'grid'}),run:()=>Layout.OpenPanel('office')})
})
