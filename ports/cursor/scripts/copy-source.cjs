'use strict';
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const {spawnSync}=require('node:child_process');
const target=path.join(__dirname,'..'), source=process.argv[2];
const pinned='dffacc52ad63c8ddf6c2a31952c5d909ebe8cf56',renderer='agentic-workflow-hq/desktop/plugin.js';
if(!source||!path.isAbsolute(source))throw Error('Supply the authorized absolute Hermes source checkout');
const read=f=>{
  const r=spawnSync('git',['-C',source,'cat-file','blob',pinned+':'+f],{maxBuffer:16*1024*1024});
  if(r.status!==0||!r.stdout.length)throw Error('Pinned source Git blob could not be read');
  return r.stdout;
};
const raw=read(renderer);
const blob=crypto.createHash('sha1').update('blob '+raw.length+'\0').update(raw).digest('hex');
if(blob!=='017920637402d2ea69e01f217abbb77849b0fe27')throw Error('Unexpected pinned renderer blob hash');
const dest=path.join(target,'upstream',renderer);
fs.mkdirSync(path.dirname(dest),{recursive:true});fs.writeFileSync(dest,raw);
fs.writeFileSync(path.join(target,'LICENSE'),read('LICENSE'));
console.log('Copied raw pinned renderer Git blob '+blob+' and exact license.');
