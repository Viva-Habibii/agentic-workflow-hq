import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync,statSync } from "node:fs";
import { createHash } from "node:crypto";
import "../scripts/build.mjs";
const dir=new URL("../dist/plugin/",import.meta.url);
const load=file=>readFileSync(new URL(file,dir),"utf8");
const manifest=JSON.parse(load("orca-plugin.json"));
test("standalone v2 desktop manifest hooks both surfaces and requests only three capabilities",()=>{
 assert.equal(manifest.manifestVersion,2);assert.equal(manifest.pluginApi,1);
 assert.equal(manifest.execution,"trusted-worker");assert.equal(manifest.engines.orca,">=1.4.248");
 assert.deepEqual(manifest.capabilities.map(c=>c.kind),["workspace:read","agent:read","storage:own"]);
 assert.equal(manifest.contributes.customEditors[0].frame,"isolated");
 assert.deepEqual(manifest.contributes.customEditors[0].extensions,[manifest.contributes.newFiles[0].extension]);
 assert.equal(manifest.contributes.customEditors[0].entry,manifest.contributes.panels[0].entry);
 assert.equal(manifest.contributes.taskSources,undefined);assert.equal(manifest.contributes.mcpServers,undefined);
 for(const f of [manifest.main,manifest.contributes.panels[0].entry])assert.ok(load(f));
});
test("strict offline entry, no Hermes React runtime, no impossible embedded TV playback",()=>{
 assert.match(load("ui/index.html"),/connect-src 'none'; frame-src 'none'/);
 assert.doesNotMatch(load("ui/office.mjs"),/from ['"](?:@hermes|react)/);
 assert.match(load("ui/office.mjs"), /Orca sandbox forbids remote frames.*\n\s+id = null/);
 assert.ok(statSync(new URL("ui/office.mjs",dir)).size<16*1024*1024);
});
test("authored worker does not open filesystem, network or child processes",()=>{
 const main=load("src/main.mjs");
 assert.match(main,/workspace\.readContext/);assert.match(main,/storage\.set/);
 assert.doesNotMatch(main,/node:(?:fs|http|child_process)|\bfetch\s*\(/);
});
test("preserved raw reviewed source has exact original digest",()=>{
 const gitBlob=readFileSync(new URL("../upstream/hermes-office.mjs",import.meta.url));
 assert.equal(createHash("sha256").update(gitBlob).digest("hex"),"2805124edc24032f6b01310f403ab262e65c07d576cea869160c0f3535208fab");
});
