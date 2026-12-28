import assert from 'node:assert/strict';
import obs from '../core.js';

// Port-scoped adaptation of the header matrix from Claude review repro2.mjs.
const leaks=[];
for(const label of ['','RSA ','EC ','OPENSSH '])for(const complete of [true,false]){
  const type=label+'PRIVATE KEY';
  const key='-----BEGIN '+type+'-----\nFAKEBODY123'+(complete?'\n-----END '+type+'-----':'');
  const leaked=obs.prepareNote(key).text.includes('FAKEBODY123');
  const name=type+(complete?' complete':' cut off');
  console.log(name+':',leaked?'leaks':'masked');
  if(leaked)leaks.push(name);
}
assert.deepEqual(leaks,[]);
