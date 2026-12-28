// Thin local facade for the pinned office visual runtime. Never forwards Hermes RPCs.
let open=()=>{}, notice=()=>{};
export function connectOffice(show,note){open=show;notice=note;}
export const officeHost=Object.freeze({
   pluginDecisions:{get:()=>({kanban:true})},
   navigate:path=>{if(path==="/kanban")open("board");},
   notify:({message})=>notice(message)
});
