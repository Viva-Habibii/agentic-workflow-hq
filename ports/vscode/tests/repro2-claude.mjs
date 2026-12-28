// VS Code-specific adaptation of the PEM matrix in Claude's repro2.mjs.
import assert from 'node:assert/strict';
import store from '../src/board-store.cjs';
for(const type of ['', 'RSA ', 'EC ', 'OPENSSH ']){
  for(const cut of [false,true]){
    const k='-----BEGIN '+type+'PRIVATE KEY-----\nFAKEBODY123'+(cut?'':'\n-----END '+type+'PRIVATE KEY-----');
    const leak=store.mask(k).includes('FAKEBODY123');
    console.log('header '+type+'PRIVATE KEY ('+(cut?'cut off':'complete')+') leaks -> vscode',leak);
    assert.equal(leak,false);
  }
}
