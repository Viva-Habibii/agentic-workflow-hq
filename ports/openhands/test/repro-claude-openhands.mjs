// OpenHands-only adaptation of Claude's repro.mjs. Uses the same fictional inputs and probes.
import { mask } from '../src/core.mjs';
const BEGIN='-----BEGIN '+'PRIVATE KEY-----', END='-----END '+'PRIVATE KEY-----';
const S={pem:BEGIN+'\nMIIFAKEFAKEBODY\n'+END, pemCut:BEGIN+'\nMIIFAKEFAKEBODY', bearer:'Bearer FAKEbearer123456789', json:'{"password": "FAKEjsonpw99"}', pat:'github_pat_FAKEFAKEFAKEFAKEFAKE1234', akia:'AKIAFAKEFAKEFAKE1234'};
const probe={pem:'FAKEFAKEBODY',pemCut:'FAKEFAKEBODY',bearer:'FAKEbearer',json:'FAKEjsonpw',pat:'FAKEFAKEFAKE',akia:'AKIAFAKE'};
const leaks=Object.entries(S).filter(([k,v])=>mask(v).includes(probe[k])).map(([k])=>k);
console.log('mask','openhands'.padEnd(12),'leaks:',leaks.join(',')||'-');
process.exitCode=leaks.length?1:0;
