import test from "node:test";
import assert from "node:assert/strict";
import {initial, transition, markdown, mask} from "../src/core.mjs";

const step=(s,op,more={})=>transition(s,{revision:s.revision,op,...more});
const rec=(sample)=>{
 let s=step(initial(),"recording",{enabled:true,confirm:true});
 s=step(s,"import",{name:"fixture.md",text:sample,confirm:true});
 s=step(s,"create",{title:"fixture"});
 return step(s,"close",{id:s.cards[0].id,confirm:true,evidence:sample});
};
for (const [kind,input] of [
 ["spaces", "fictional before FAKEPASSWORDTAIL"],
 ["punctuation", "fictional,;% FAKEPASSWORDTAIL"],
 ["escaped quote and slash", 'fictional"\\ FAKEPASSWORDTAIL']
]) test("entire "+kind+" JSON password masked; neighboring field unchanged",()=>{
 const obj={password:input,safe:"keep this"}, txt=JSON.stringify(obj);
 const expected=JSON.stringify({...obj,password:"[redacted]"});
 assert.equal(mask(txt),expected);
 for(const r of rec(txt).records){assert.equal(r.body,expected);assert.ok(!markdown(r).includes("FAKEPASSWORDTAIL"));}
});
test("credential label followed by Bearer has no clear token in selected and completion records",()=>{
 for(const r of rec("token: Bearer FAKEbearer123456789").records){assert.ok(!r.body.includes("FAKEbearer"));assert.ok(!markdown(r).includes("FAKEbearer"));}
});
test("new card fields, edit history and completion audit never store known key or token values",()=>{
 const pem="-----BEGIN PRIVATE KEY-----\nFAKEPEMBODY",json=JSON.stringify({password:"fictional FAKEPASSWORDTAIL"}), token="Bearer FAKEbearer123456789";
 for (const recording of [true,false]) {
  let s=initial(); if(recording)s=step(s,"recording",{enabled:true,confirm:true});
  s=step(s,"create",{title:json,description:pem,assignee:token});
  assert.doesNotMatch(JSON.stringify(s),/FAKEPEMBODY|FAKEPASSWORDTAIL|FAKEbearer/);
  s=step(s,"edit",{id:s.cards[0].id,title:"updated "+json,description:"updated "+pem,assignee:"updated "+token});
  s=step(s,"close",{id:s.cards[0].id,evidence:pem,confirm:true});
  assert.doesNotMatch(JSON.stringify(s),/FAKEPEMBODY|FAKEPASSWORDTAIL|FAKEbearer/);
  assert.equal(s.cards[0].history.length,3); assert.equal(s.cards[0].id,"AHQ-0001");
 }
});
test("a newly appended edit audit does not copy secret bytes from legacy fields; old event untouched",()=>{
 let s=step(initial(),"create",{title:"Legacy"});
 s.cards[0].description="Bearer FAKEbearer123456789";s.cards[0].history[0].detail="legacy fixture unchanged";
 const n=step(s,"edit",{id:s.cards[0].id,title:"New"});
 assert.equal(s.cards[0].description,"Bearer FAKEbearer123456789");
 assert.deepEqual(n.cards[0].history[0],s.cards[0].history[0]);
 assert.doesNotMatch(JSON.stringify(n.cards[0].history.at(-1)),/FAKEbearer/);
});