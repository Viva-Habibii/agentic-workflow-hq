'use strict';
const fs=require('node:fs');
const path=require('node:path');
const zlib=require('node:zlib');
const crypto=require('node:crypto');
const {execFileSync}=require('node:child_process');
const root=path.resolve(__dirname,'..');
const check=(...args)=>execFileSync(process.execPath,args,{cwd:root,stdio:'inherit'});
const output=path.join(root,'dist','agentic-workflow-hq-obsidian-0.1.1.zip');
if(fs.existsSync(output))throw Error('Existing distribution will not be overwritten.');
check('tools/build.cjs');check('--test','tests/port.test.cjs');
const names=['manifest.json','main.js','styles.css','LICENSE'];
function crc32(bytes){let r=0xffffffff;for(const v of bytes){r^=v;for(let i=0;i<8;i++)r=(r>>>1)^((r&1)?0xedb88320:0);}return (r^0xffffffff)>>>0;}
const local=[],index=[];
let size=0,centralSize=0;
for(const filename of names){
  const raw=fs.readFileSync(path.join(root,filename)), data=zlib.deflateRawSync(raw,{level:9});
  const name=Buffer.from(filename),crc=crc32(raw),date=0x0021; // 1980-01-01, deterministic
  const h=Buffer.alloc(30);h.writeUInt32LE(0x04034b50);h.writeUInt16LE(20,4);h.writeUInt16LE(8,8);h.writeUInt16LE(date,12);
  h.writeUInt32LE(crc,14);h.writeUInt32LE(data.length,18);h.writeUInt32LE(raw.length,22);h.writeUInt16LE(name.length,26);
  const ix=Buffer.alloc(46);ix.writeUInt32LE(0x02014b50);ix.writeUInt16LE(20,4);ix.writeUInt16LE(20,6);ix.writeUInt16LE(8,10);ix.writeUInt16LE(date,14);
  ix.writeUInt32LE(crc,16);ix.writeUInt32LE(data.length,20);ix.writeUInt32LE(raw.length,24);
  ix.writeUInt16LE(name.length,28);ix.writeUInt32LE(size,42);
  local.push(h,name,data);index.push(ix,name);size+=h.length+name.length+data.length;centralSize+=ix.length+name.length;
}
const end=Buffer.alloc(22);end.writeUInt32LE(0x06054b50);end.writeUInt16LE(names.length,8);end.writeUInt16LE(names.length,10);end.writeUInt32LE(centralSize,12);end.writeUInt32LE(size,16);
const archive=Buffer.concat([...local,...index,end]);
fs.mkdirSync(path.dirname(output),{recursive:true});
fs.writeFileSync(output,archive,{flag:'wx'});
console.log('Built',path.basename(output),archive.length,'bytes',crypto.createHash('sha256').update(archive).digest('hex'));
