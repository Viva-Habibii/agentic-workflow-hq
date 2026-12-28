import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {activate} from '../extension.js';
test('actual package manifest and exported mount register exactly one native Canvas page',()=>{
 const manifest=JSON.parse(readFileSync(new URL('../canvas-extension.json',import.meta.url),'utf8'));
 const ids=[];let clean=0;
 const stop=activate({apiVersion:'1',registerPage(id,fn){ids.push(id);assert.equal(typeof fn,'function');return ()=>{clean++}}});
 assert.deepEqual(ids,manifest.contributes.pages.map(p=>p.id));assert.equal(manifest.entrypoint,'extension.js');
 stop();assert.equal(clean,1);
 assert.throws(()=>activate({apiVersion:'2',registerPage:()=>assert.fail('unsupported registration')}),/Host API 1/);
});
