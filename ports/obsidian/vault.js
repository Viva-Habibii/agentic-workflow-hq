'use strict';
const fs=require('node:fs/promises');
const path=require('node:path');
const {randomUUID}=require('node:crypto');
const {TFile,TFolder}=require('obsidian');
const {notePath}=require('./core');
const OUTPUT='Agentic Brain';
const fail=message=>{throw new Error(message)};
const nativeEquals=(a,b)=>process.platform==='win32'?a.toLowerCase()===b.toLowerCase():a===b;
// Only local FileSystemAdapter geometry is accepted. Resolve each exact component; never list a folder.
// Native Vault API supplies the selected note, but rejecting links prevents a scope from silently growing.
async function exact(vault,relative,kind){
  if(typeof vault.adapter?.getBasePath!=='function')fail('This vault has no supported desktop filesystem adapter.');
  const base=path.resolve(vault.adapter.getBasePath()), canonical=await fs.realpath(base);
  if(!nativeEquals(base,canonical))fail('A linked vault root is not supported for scoped access.');
  let target=base;
  for (const part of relative.split('/')){
    target=path.join(target,part);
    const st=await fs.lstat(target);
    if(st.isSymbolicLink()||!nativeEquals(await fs.realpath(target),target))fail('Linked folders or notes cannot be included in a scoped operation.');
  }
  const st=await fs.stat(target);
  if(kind==='file'?!st.isFile():!st.isDirectory())fail('The selected path is not the expected file type.');
  return {target,st};
}
function visible(p){return p.split('/').every(s=>s.toLowerCase()!==OUTPUT.toLowerCase());}
async function chooseReadScope(vault,value){
  const selected=notePath(value);
  if(!visible(selected)||!(vault.getAbstractFileByPath(selected) instanceof TFolder))fail('Choose an existing visible vault folder other than Agentic Brain.');
  await exact(vault,selected,'dir');return selected;
}
async function readSelected(vault,scope,relative,permitted){
  if(!scope||typeof permitted!=='function'||!permitted())fail('Current note read permission or scope changed.');
  const name=notePath(relative,true);
  if(!visible(name))fail('Agentic Brain export folders cannot be imported.');
  const full=notePath(scope+'/'+name,true);
  const file=vault.getAbstractFileByPath(full);
  if(!(file instanceof TFile)||file.path!==full)fail('No exact Markdown note found at that path.');
  const {st}=await exact(vault,full,'file');
  if(st.size>64000)fail('The selected note exceeds the local size cap.');
  if(file.path!==full)fail('The selected note changed during authorization.');
  if(!permitted())fail('Current note read permission or scope changed.');
  const text=await vault.read(file);
  const latest=await exact(vault,full,'file');
  if(file.path!==full||latest.st.dev!==st.dev||latest.st.ino!==st.ino||latest.st.size!==st.size||latest.st.mtimeMs!==st.mtimeMs)fail('The selected note changed during read; review it again.');
  if(typeof text!=='string'||!text.trim()||text.length>16000)fail('The selected note is empty or exceeds 16,000 characters.');
  return {title:name.split('/').at(-1).slice(0,-3),text};
}
async function enableOutput(vault){
  if(!(vault.getAbstractFileByPath(OUTPUT) instanceof TFolder))fail('Create or choose the existing top-level Agentic Brain folder in Obsidian first. No folders are created automatically.');
  await exact(vault,OUTPUT,'dir');
}
async function writeExclusive(vault,file,permitted){
  if(!/^(?:hq-[a-z0-9-]+-[0-9]+|ref-[a-z0-9-]+)\.md$/i.test(file.name)||typeof file.text!=='string'||file.text.length>48000)fail('Invalid generated file.');
  const dir=await exact(vault,OUTPUT,'dir');
  if(!permitted())fail('Current export permission or record scope changed.');
  const filename=path.join(dir.target,file.name);
  const staged=path.join(dir.target,'.ahq-export-'+randomUUID()+'.tmp');
  const h=await fs.open(staged,'wx',0o600);
  let owned;
  const sameFile=st=>owned&&st.isFile()&&st.dev===owned.dev&&st.ino===owned.ino;
  try{
    try{
      owned=await h.stat({bigint:true});
      await h.writeFile(file.text,'utf8');
      await h.sync();
    }finally{await h.close();}
    const current=await exact(vault,OUTPUT,'dir');
    if(!nativeEquals(current.target,dir.target)||current.st.dev!==dir.st.dev||current.st.ino!==dir.st.ino
      ||!sameFile(await fs.lstat(staged,{bigint:true})))fail('Export folder or staged file changed.');
    // Publish only a complete file, and never replace an existing destination.
    if(!permitted())fail('Current export permission or record scope changed.');
    try{await fs.link(staged,filename);}
    catch(e){if(e.code==='EEXIST')return {ok:false,conflict:true};throw e;}
    return {ok:true};
  }finally{
    // Never unlink a destination; remove only the uniquely staged file we still own.
    const remaining=await fs.lstat(staged,{bigint:true}).catch(e=>{if(e.code!=='ENOENT')throw e;return null;});
    if(remaining&&sameFile(remaining))await fs.unlink(staged);
  }
}
module.exports={chooseReadScope,readSelected,enableOutput,writeExclusive,OUTPUT};
