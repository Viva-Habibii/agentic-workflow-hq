// OpenClaw slice of Claude repro.mjs; uses fictional inputs, no other repositories.
import {resolve} from 'node:path'
import {pathToFileURL} from 'node:url'
const root=resolve(process.argv[2]||resolve(import.meta.dirname,'..'))
const imp=file=>import(pathToFileURL(resolve(root,file)).href)
const {mask}=await imp('src/store.js'),{maskText}=await imp('src/adapter.js')
const BEGIN='-----BEGIN '+'PRIVATE KEY-----', END='-----END '+'PRIVATE KEY-----'
const S={pem:BEGIN+'\nMIIFAKEFAKEBODY\n'+END,pemCut:BEGIN+'\nMIIFAKEFAKEBODY',bearer:'Bearer FAKEbearer123456789',json:'{"password": "FAKEjsonpw99"}',pat:'github_pat_FAKEFAKEFAKEFAKEFAKE1234',akia:'AKIAFAKEFAKEFAKE1234'}
const probe={pem:'FAKEFAKEBODY',pemCut:'FAKEFAKEBODY',bearer:'FAKEbearer',json:'FAKEjsonpw',pat:'FAKEFAKEFAKE',akia:'AKIAFAKE'}
for(const [n,f] of Object.entries({openclaw:mask,'openclaw-browser':v=>maskText({redact:s=>s},v)})){
 const leaks=Object.keys(S).filter(k=>f(S[k]).includes(probe[k]))
 console.log('mask',n.padEnd(16),'leaks:',leaks.join(',')||'-')
 if(leaks.length)process.exitCode=1
}
