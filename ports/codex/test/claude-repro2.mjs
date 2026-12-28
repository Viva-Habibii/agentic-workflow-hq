// Codex-only extraction of the Claude review's repro2.mjs header matrix.
import assert from "node:assert/strict";
import {mask} from "../src/store.mjs";
const leaks=[];
for(const label of ["","RSA ","EC ","OPENSSH "])for(const complete of [true,false]){
  const fixture="-----BEGIN "+label+"PRIVATE KEY-----\nFAKEBODY123"+(complete?"\n-----END "+label+"PRIVATE KEY-----":"");
  const leak=mask(fixture).includes("FAKEBODY123");
  console.log(label+"PRIVATE KEY ("+(complete?"complete":"cut off")+") leaks -> codex",leak);
  if(leak)leaks.push([label,complete]);
}
assert.deepEqual(leaks,[]);
