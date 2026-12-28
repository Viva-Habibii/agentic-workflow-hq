import { readFileSync, readdirSync, rmSync, mkdtempSync, statSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { fileURLToPath } from "node:url";
import { tmpdir } from "node:os";
import { join } from "node:path";
import assert from "node:assert/strict";
import "./build.mjs";

const root=fileURLToPath(new URL("../",import.meta.url)), plugin=join(root,"dist","plugin");
const {version}=JSON.parse(readFileSync(join(plugin,"orca-plugin.json"),"utf8"));
const zip=join(root,"dist",`Agentic-HQ-Orca-${version}-local.zip`);
const top=["orca-plugin.json","LICENSE","README.md","src","ui"];
function tar(args){
 const r=spawnSync("tar",args,{encoding:"utf8",windowsHide:true});
 if(r.error||r.status!==0)throw r.error||new Error(r.stderr);
 return r.stdout;
}
function members(path,prefix=""){
 return readdirSync(path,{withFileTypes:true}).flatMap(f=>f.isDirectory()?members(join(path,f.name),prefix+f.name+"/"):[prefix+f.name]).sort();
}
const sha=p=>createHash("sha256").update(readFileSync(p)).digest("hex");
const scratch=mkdtempSync(join(tmpdir(),"orca-hq-archive-"));
try{
 tar(["-a","-cf",zip,"-C",plugin,...top]);
 tar(["-xf",zip,"-C",scratch]);
 const expected=members(plugin);
 assert.equal(expected.length,11);
 assert.deepEqual(members(scratch),expected);
 for(const file of expected)assert.equal(sha(join(plugin,file)),sha(join(scratch,file)),file);
 const meta={zip:zip.split(/[\\/]/).at(-1),files:expected,bytes:statSync(zip).size,sha256:sha(zip)};
 console.log(JSON.stringify(meta,null,2));
}finally{rmSync(scratch,{recursive:true,force:true});}
