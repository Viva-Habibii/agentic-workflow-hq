// DeepSeek-only projection of Claude's repro.mjs, with original fixtures and probes.
import {mask} from '../src/board.js'
const BEGIN='-----BEGIN PRIVATE KEY-----', END='-----END PRIVATE KEY-----'
const S={pem:BEGIN+'\nMIIFAKEFAKEBODY\n'+END, pemCut:BEGIN+'\nMIIFAKEFAKEBODY', bearer:'Bearer FAKEbearer123456789',
  json:'{"password": "FAKEjsonpw99"}', pat:'github_pat_FAKEFAKEFAKEFAKEFAKE1234', akia:'AKIAFAKEFAKEFAKE1234'}
const probe={pem:'FAKEFAKEBODY',pemCut:'FAKEFAKEBODY',bearer:'FAKEbearer',json:'FAKEjsonpw',pat:'FAKEFAKEFAKE',akia:'AKIAFAKE'}
const leaks=Object.entries(S).filter(([k,v])=>mask(v).includes(probe[k])).map(([k])=>k)
console.log('mask', 'deepseek'.padEnd(12), 'leaks:', leaks.join(',')||'-')
if(leaks.length)process.exitCode=1
