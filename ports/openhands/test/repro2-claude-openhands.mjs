// OpenHands-only adaptation of Claude's repro2.mjs header matrix, plus requested cutoffs.
import { mask } from '../src/core.mjs';
for(const label of ['', 'RSA ', 'EC ', 'OPENSSH ']){
 const k='-----BEGIN '+label+'PRIVATE '+'KEY-----\nFAKEBODY123';
 const full=mask(k+'\n-----END '+label+'PRIVATE '+'KEY-----').includes('FAKEBODY');
 const cutoff=mask(k).includes('FAKEBODY');
 console.log('header "'+label+'PRIVATE KEY" leaks -> openhands',full,'cutoff',cutoff);
 if(full||cutoff)process.exitCode=1;
}
