import {Plugin} from '@opencode/plugin/tui'
import {HQ} from './rpc.js'
export default Plugin.define({
 id:'agentic-workflow-hq-opencode.tui',
 setup(context) {
  context.keymap.layer(()=>({mode:'global',commands:[{
   id:'agentic-hq.status',title:'Agentic HQ: local board status',group:'Agentic HQ',palette:true,slash:{name:'hq'},run:async()=>{
    let text='Start the included local HQ launcher to open the animated office, Kanban and Agentic Brain. Enable shareCounts in the local plugin configuration to see board counts here.'
    try{const status=await context.client.rpc(HQ).status({});if(status.available)text='Local board: '+status.cards+' cards, '+status.review+' in Review, '+status.done+' closed. Brain recording '+(status.recording?'on.':'off.')+'\n\nUse the local HQ owner link for card edits.'}catch{}
    await context.ui.dialog.alert({title:'Agentic Workflow HQ',message:text})
   }
  }]}))
 }
})
