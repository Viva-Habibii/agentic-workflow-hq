import assert from 'node:assert/strict';
import obs from '../core.js';

// Port-scoped adaptation of the Claude review's repro.mjs; method names unchanged.
const BEGIN='-----BEGIN PRIVATE KEY-----',END='-----END PRIVATE KEY-----';
const values={
  pem:BEGIN+'\nMIIFAKEFAKEBODY\n'+END,
  pemCut:BEGIN+'\nMIIFAKEFAKEBODY',
  bearer:'Bearer FAKEbearer123456789',
  json:'{"password": "FAKEjsonpw99"}',
  pat:'github_pat_FAKEFAKEFAKEFAKEFAKE1234',
  akia:'AKIAFAKEFAKEFAKE1234'
};
const probes={pem:'FAKEFAKEBODY',pemCut:'FAKEFAKEBODY',bearer:'FAKEbearer',json:'FAKEjsonpw',pat:'FAKEFAKEFAKE',akia:'AKIAFAKE'};
const leaks=Object.keys(values).filter(k=>obs.prepareNote(values[k]).text.includes(probes[k]));
console.log('mask obsidian     leaks:', leaks.join(',')||'-');
let s=obs.fresh();s=obs.transact(s,{type:'recording',expected:0,record:true,summaries:true});
s=obs.transact(s,{type:'new',title:'Synthetic task'});
s=obs.transact(s,{type:'close',id:s.cards[0].id,rev:1,confirm:true,evidence:values.pem});
const leaked=s.records[0].markdown.includes('FAKEFAKEBODY');
console.log('obsidian completion markdown contains key body:',leaked);
assert.deepEqual(leaks,[]);assert.equal(leaked,false);
