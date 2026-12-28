'use strict';
const fs=require('node:fs/promises');
const {constants}=require('node:fs');
const path=require('node:path');
const {randomUUID}=require('node:crypto');
const {TextDecoder}=require('node:util');
const generated=/^ahq-[a-z]+-[a-f0-9]{16}\.md$/;
const fileLimit=65536;
const no={ok:false,error:'not-granted'};
function names(relative){
  if(typeof relative!=='string'||relative.length>300||relative.includes('\\'))throw Error('Use one exact relative Markdown path.');
  const parts=relative.split('/');
  if(!parts.length||parts.length>12||parts.some(p=>!p||p.startsWith('.')||p.endsWith('.')||p.endsWith(' ')||/[:<>"|?*\u0000-\u001f]/.test(p)||/^(?:CON|PRN|AUX|NUL|COM[0-9¹²³]|LPT[0-9¹²³])(?:\.|$)/i.test(p)))throw Error('Path not supported.');
  return parts;
}
function inRoot(root,actual){
  return actual===root||actual.startsWith(root.endsWith(path.sep)?root:root+path.sep);
}
async function verify(root,parts,allowMissing=false,lastDir=false){
  let cur=root;
  if(await fs.realpath(root)!==root||!(await fs.lstat(root)).isDirectory())throw Error('Folder identity changed.');
  for(const [i,part] of parts.entries()){
    cur=path.join(cur,part);
    try{
      const st=await fs.lstat(cur);
      if(st.isSymbolicLink())throw Error('Linked paths are not allowed.');
      const real=await fs.realpath(cur);
      if(!inRoot(root,real)||real!==cur)throw Error('Path identity changed.');
      if((i<parts.length-1||lastDir)?!st.isDirectory():!st.isFile())throw Error('Not a regular permitted file.');
    }catch(e){if(allowMissing&&i===parts.length-1&&e.code==='ENOENT')return cur;throw e;}
  }
  return cur;
}
async function directoryIdentity(p){
  const s=await fs.lstat(p,{bigint:true});
  if(!s.isDirectory()||s.isSymbolicLink()||s.ino===0n||await fs.realpath(p)!==p)throw Error('Folder identity unavailable.');
  return String(s.dev)+':'+String(s.ino)+':'+String(s.birthtimeNs);
}
async function unchanged(g){
  if(await directoryIdentity(g.base)!==g.baseId||await directoryIdentity(g.dest)!==g.destId)throw Error('Selected folder was replaced.');
}
const permitted=(approval,run)=>typeof approval==='function'?approval(run):approval?run():no;
class VaultGrants{
  constructor({pick,active,approvedExport,importEpoch=async()=>0}){this.importEpoch=importEpoch;this.pick=pick;this.active=active;this.approvedExport=approvedExport;this.by=new Map();this.last=null;}
  grant(id,kind){const g=this.by.get(id);if(!this.active()||!g||(kind&&g.kind!==kind))throw Error('Folder permission is not current.');return g;}
  async requestFolder(kind){
    if(!this.active()||!['export','import'].includes(kind)||this.by.size>=3)return no;
    try{
      const folder=await this.pick(kind);
      if(!folder||!this.active())return no;
      const base=await fs.realpath(folder);
      if(!(await fs.lstat(base)).isDirectory())return no;
      let dest=base,prefix='';
      if(kind==='export'&&path.basename(base)!=='Agentic Brain'){
        dest=await verify(base,['Agentic Brain'],false,true);
        prefix='Agentic Brain/';
      }
      if(!this.active())return no;
      const baseId=await directoryIdentity(base),destId=await directoryIdentity(dest);
      if(!this.active())return no;
      const g={baseId,destId,id:randomUUID(),name:path.basename(base)||'Selected folder',kind,base,dest,prefix};
      this.by.set(g.id,g);
      return {ok:true,folder:{id:g.id,name:g.name}};
    }catch{return no;}
  }
  folders(){return this.active()?[...this.by.values()].map(g=>({id:g.id,name:g.name})):[];}
  release(id){if(this.last?.grant===id)this.last=null;return this.by.delete(id);}
  dispose(){this.by.clear();this.last=null;}
  async stat(id,p){
    try{const g=this.grant(id,'export');await unchanged(g);if(p!=='Agentic Brain'||g.prefix!=='Agentic Brain/')return no;await verify(g.base,['Agentic Brain'],false,true);this.grant(id,'export');return {ok:true,exists:true,isDirectory:true};}catch{return no;}
  }
  exportPath(g,p){
    if(typeof p!=='string'||!p.startsWith(g.prefix)||!generated.test(p.slice(g.prefix.length)))throw Error('Not a generated Brain note.');
    return [p.slice(g.prefix.length)];
  }
  async readText(id,p){
    try{
      const g=this.grant(id);await unchanged(g);let root,parts,epoch;
      if(g.kind==='export'){root=g.dest;parts=this.exportPath(g,p);}
      else{
        root=g.base;parts=names(p);
        if(!/\.md$/i.test(parts.at(-1)))return no;
        // Existing copies in the dedicated output folder are never ingested from a broader path.
        if(parts.some(v=>v.toLowerCase()==='agentic brain')||path.basename(root).toLowerCase()==='agentic brain')return no;
        this.last=null;epoch=await this.importEpoch();if(!Number.isSafeInteger(epoch))return no;
      }
      const source=await verify(root,parts);
      this.grant(id);
      const approval=g.kind==='export'?await this.approvedExport(id,parts[0]):true;
      return await permitted(approval,async()=>{
      await unchanged(g);this.grant(id);
      const f=await fs.open(source,constants.O_RDONLY|(process.platform==='win32'?0:constants.O_NOFOLLOW||0));
      let data;
      try{
        const st=await f.stat();
        if(!st.isFile()||st.size>fileLimit)return no;
        const now=await fs.lstat(await verify(root,parts));
        if(st.dev!==now.dev||st.ino!==now.ino)return no;
        data=Buffer.alloc(fileLimit+1);
        const {bytesRead}=await f.read(data,0,data.length,0);
        if(bytesRead>fileLimit)return no;
        data=data.subarray(0,bytesRead);
      }finally{await f.close();}
      await unchanged(g);
      this.grant(id);
      const text=new TextDecoder('utf-8',{fatal:true}).decode(data);
      if(g.kind==='import'){
        if(!text.length||text.length>16000||text.includes('\0'))return no;
        if(await this.importEpoch()!==epoch)return no;
        this.grant(id);this.last={epoch,title:parts.at(-1).slice(0,-3),text,grant:id};
      }
      return {ok:true,text};
      });
    }catch{return no;}
  }
  takeProof(){
    const proof=this.last;this.last=null;
    try{this.grant(proof?.grant,'import');return proof;}catch{return null;}
  }
  async writeText(id,p,text,flags){
    try{
      const g=this.grant(id,'export'),parts=this.exportPath(g,p);
      if(flags?.exclusive!==true||typeof text!=='string'||Buffer.byteLength(text)>fileLimit)return no;
      await unchanged(g);
      const target=await verify(g.dest,parts,true);
      const approval=await this.approvedExport(id,parts[0],text);
      return await permitted(approval,async()=>{
      await unchanged(g);
      this.grant(id,'export');
      // Stage under a unique non-Markdown name. Publish the complete file atomically
      // without replacing the final path; cleanup must never unlink a final note.
      const staged=path.join(g.dest,'.ahq-export-'+randomUUID()+'.tmp');
      let f,created;
      const stillStaged=async()=>{
        const now=await fs.lstat(staged,{bigint:true});
        return created.isFile()&&created.ino!==0n&&now.isFile()&&
          created.dev===now.dev&&created.ino===now.ino&&created.birthtimeNs===now.birthtimeNs;
      };
      try{
        f=await fs.open(staged,'wx',0o600);
        created=await f.stat({bigint:true});
        this.grant(id,'export');
        await unchanged(g);
        this.grant(id,'export');
        await f.writeFile(text,'utf8');
        await f.sync();
        await f.close();
        f=null;
        await unchanged(g);
        if(!await stillStaged())return no;
        this.grant(id,'export');
        try{await fs.link(staged,target);}
        catch(e){if(e.code==='EEXIST')return {ok:false,error:'exists'};throw e;}
        return {ok:true};
      }finally{
        if(f)await f.close().catch(()=>{});
        if(created)try{
          await unchanged(g);
          if(await stillStaged())await fs.unlink(staged);
        }catch{/* Never clean up an ambiguous path or block a retry at the final name. */}
      }
      });
    }catch{return no;}
  }
}
module.exports={VaultGrants,names};
