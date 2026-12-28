'use strict';
const fs=require('node:fs'),path=require('node:path'),zlib=require('node:zlib'),crypto=require('node:crypto');
const {spawnSync}=require('node:child_process');
const root=path.join(__dirname,'..');
const manifest=JSON.parse(fs.readFileSync(path.join(root,'package.json'),'utf8'));
if(!/^[a-z0-9-]+$/.test(manifest.name)||!/^[0-9]+\.[0-9]+\.[0-9]+$/.test(manifest.version))throw Error('Unexpected local manifest identity');
const output=path.join(root,'package-output',manifest.name+'-'+manifest.version+'.vsix');
if(fs.existsSync(output))throw Error('Local candidate already exists; preserve or move it before creating another.');
const run=spawnSync(process.execPath,[path.join(root,'scripts','derive.cjs')],{stdio:'inherit'});if(run.status!==0)throw Error('Renderer derivation failed');
const types='<?xml version="1.0" encoding="utf-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">'
 +[['json','application/json'],['vsixmanifest','text/xml'],['cjs','application/javascript'],['mjs','application/javascript'],['css','text/css'],['md','text/markdown']]
 .map(([e,t])=>'<Default Extension="'+e+'" ContentType="'+t+'"/>').join('')+'<Override PartName="/extension/LICENSE" ContentType="text/plain"/></Types>';
const vsix='<?xml version="1.0" encoding="utf-8"?><PackageManifest Version="2.0.0" xmlns="http://schemas.microsoft.com/developer/vsx-schema/2011">'
 +'<Metadata><Identity Id="'+manifest.name+'" Version="'+manifest.version+'" Language="en-US" Publisher="agentic-workflow-hq"/>'
 +'<DisplayName>Agentic Workflow Headquarters for Cursor</DisplayName><Description xml:space="preserve">Independent Cursor office, local Kanban and Agentic Brain.</Description>'
 +'<Categories>Other</Categories><Properties><Property Id="Microsoft.VisualStudio.Code.Engine" Value="^1.85.0"/>'
 +'<Property Id="Microsoft.VisualStudio.Code.ExtensionKind" Value="ui"/><Property Id="Microsoft.VisualStudio.Code.ExecutesCode" Value="true"/></Properties></Metadata>'
 +'<Installation><InstallationTarget Id="Microsoft.VisualStudio.Code"/></Installation><Dependencies/><Assets>'
 +'<Asset Type="Microsoft.VisualStudio.Code.Manifest" Path="extension/package.json" Addressable="true"/>'
 +'<Asset Type="Microsoft.VisualStudio.Services.Content.Details" Path="extension/README.md" Addressable="true"/>'
 +'<Asset Type="Microsoft.VisualStudio.Services.Content.License" Path="extension/LICENSE" Addressable="true"/></Assets></PackageManifest>';
const files=[['[Content_Types].xml',Buffer.from(types)],['extension.vsixmanifest',Buffer.from(vsix)]];
for(const f of ['package.json','README.md','HANDOFF.md','LICENSE','media/office.mjs','media/panel.mjs','media/panel.css','src/extension.cjs','src/core.cjs','src/hook.cjs']){
  files.push(['extension/'+f,fs.readFileSync(path.join(root,f))]);
}
const tab=Uint32Array.from({length:256},(_,i)=>{for(let b=0;b<8;b++)i=(i>>>1)^(i&1?0xedb88320:0);return i>>>0});
const crc32=buf=>{let c=0xffffffff;for(const b of buf)c=(c>>>8)^tab[(c^b)&255];return (c^0xffffffff)>>>0};
const locals=[], centrales=[];let offset=0;
for(const [name,raw] of files){
  const filename=Buffer.from(name),packed=zlib.deflateRawSync(raw,{level:9}),crc=crc32(raw);
  const local=Buffer.alloc(30), central=Buffer.alloc(46),dosDate=((2026-1980)<<9)|(12<<5)|28;
  local.writeUInt32LE(0x04034b50,0);local.writeUInt16LE(20,4);local.writeUInt16LE(2048,6);local.writeUInt16LE(8,8);
  local.writeUInt16LE(dosDate,12);local.writeUInt32LE(crc,14);local.writeUInt32LE(packed.length,18);local.writeUInt32LE(raw.length,22);local.writeUInt16LE(filename.length,26);
  central.writeUInt32LE(0x02014b50,0);central.writeUInt16LE(20,4);central.writeUInt16LE(20,6);central.writeUInt16LE(2048,8);central.writeUInt16LE(8,10);
  central.writeUInt16LE(dosDate,14);central.writeUInt32LE(crc,16);central.writeUInt32LE(packed.length,20);central.writeUInt32LE(raw.length,24);central.writeUInt16LE(filename.length,28);central.writeUInt32LE(offset,42);
  offset+=local.length+filename.length+packed.length;
  locals.push(local,filename,packed);centrales.push(central,filename);
}
const catalog=Buffer.concat(centrales),end=Buffer.alloc(22);
end.writeUInt32LE(0x06054b50,0);end.writeUInt16LE(files.length,8);end.writeUInt16LE(files.length,10);
end.writeUInt32LE(catalog.length,12);end.writeUInt32LE(offset,16);
const archive=Buffer.concat([...locals,catalog,end]);
let cursor=0;
for(const [name,source] of files){
  if(archive.readUInt32LE(cursor)!==0x04034b50)throw Error('Invalid archive');
  const header=cursor+30, names=archive.readUInt16LE(cursor+26), size=archive.readUInt32LE(cursor+18), slice=archive.subarray(header+names,header+names+size);
  const data=zlib.inflateRawSync(slice);
  if(archive.subarray(header,header+names).toString()!==name||!data.equals(source)||crc32(data)!==archive.readUInt32LE(cursor+14))throw Error('VSIX content round-trip failed');
  cursor=header+names+size;
}
if(cursor!==offset)throw Error('Invalid directory offset');
fs.mkdirSync(path.dirname(output),{recursive:true});
fs.writeFileSync(output,archive,{flag:'wx'});
console.log('VSIX entries: '+files.length+'; all verified through ZIP deflate round-trip.');
console.log('SHA-256 '+crypto.createHash('sha256').update(archive).digest('hex'));
console.log(output);
