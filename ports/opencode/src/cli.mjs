#!/usr/bin/env node
import {startOffice} from './server.mjs'
import {dataFor} from './store.mjs'
import {isAbsolute} from 'node:path'
const argv=process.argv.slice(2)
const help='Usage: node src/cli.mjs --workspace <absolute path> [--vault <existing Agentic Brain directory>] [--data <absolute test/state dir>]\nUse the printed owner link in a browser or paste it in the OpenCode Desktop Agentic HQ panel. Do not share the link.'
if(argv.includes('--help')){console.log(help);process.exit(0)}
const opts=Object.create(null)
for(let i=0;i<argv.length;i+=2){
 const k=argv[i], value=argv[i+1]
 if(!['--workspace','--vault','--data'].includes(k)||Object.hasOwn(opts,k)||!value||!isAbsolute(value)){console.error(help);process.exit(2)}
 opts[k]=value
}
if(!opts['--workspace']){console.error(help);process.exit(2)}
try{
 const running=await startOffice({directory:opts['--data']||dataFor(opts['--workspace']),vault:opts['--vault']})
 console.log('OpenCode HQ owner link (private, this process only): '+running.url)
 for(const sig of ['SIGINT','SIGTERM'])process.once(sig,async()=>{await running.close();process.exit(0)})
}catch(e){console.error('OpenCode HQ: '+e.message);process.exitCode=1}
