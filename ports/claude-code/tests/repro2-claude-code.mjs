// Claude review repro2.mjs complete-header matrix, extended to this port and truncated headers.
import assert from 'node:assert/strict';
import {redact} from '../companion/store.mjs';
for(const label of ['','RSA ','EC ','OPENSSH ']){
  const prefix='-----BEGIN '+label+'PRIVATE KEY-----\nFAKEBODY123';
  const complete=redact(prefix+'\n-----END '+label+'PRIVATE KEY-----').includes('FAKEBODY');
  const truncated=redact(prefix).includes('FAKEBODY');
  console.log('header "'+label+'PRIVATE KEY" leaks -> claude-code complete',complete,'truncated',truncated);
  assert.equal(complete,false); assert.equal(truncated,false);
}
