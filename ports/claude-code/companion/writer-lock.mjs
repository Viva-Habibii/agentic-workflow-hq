import fs from 'node:fs';
import os from 'node:os';
import {randomUUID} from 'node:crypto';

function busy(label){
  return Object.assign(Error(label+' write already in progress; retry or see README for owner-confirmed recovery.'),{status:409});
}
export function lockWriter(file,label){
  let fd;
  try{fd=fs.openSync(file,'wx',0o600)}
  catch(e){if(e.code==='EEXIST')throw busy(label);throw e}
  const release=()=>{fs.closeSync(fd);fs.unlinkSync(file)};
  try{fs.writeFileSync(fd,JSON.stringify({v:1,pid:process.pid,host:os.hostname(),token:randomUUID()}))}
  catch(e){release();throw e}
  return release;
}
function readVerifiedOwner(file){
  let st;
  try{st=fs.lstatSync(file)}catch(e){if(e.code==='ENOENT')return null;throw e}
  if(!st.isFile()||st.isSymbolicLink()||st.size<2||st.size>512)throw Error('Cannot verify lock owner; leave this lock untouched and see README.');
  let data,owner;
  try{data=fs.readFileSync(file,'utf8');owner=JSON.parse(data)}catch{throw Error('Cannot verify lock owner; leave this lock untouched and see README.')}
  if(owner?.v!==1||!Number.isSafeInteger(owner.pid)||owner.pid<1||owner.pid>2147483647||
    owner.host!==os.hostname()||!/^[a-f0-9-]{36}$/.test(owner.token))
    throw Error('Cannot verify local lock owner; leave this lock untouched and see README.');
  return {data,pid:owner.pid};
}
export function recoverWriterLock(file){
  // Only the explicit owner CLI calls recovery. A dedicated guard prevents two
  // recoverers from deleting an intervening writer's newly acquired lock.
  const release=lockWriter(file+'.recovery','Lock recovery');
  try{
    const owner=readVerifiedOwner(file);
    if(!owner)return false;
    try{process.kill(owner.pid,0)}
    catch(e){
      if(e.code!=='ESRCH')throw Error('Cannot verify that the writer has exited; no lock was removed.');
      const current=readVerifiedOwner(file);
      if(current?.data!==owner.data)throw Error('Writer lock changed during recovery; no lock was removed.');
      fs.unlinkSync(file);
      return true;
    }
    throw Error('The lock owner is still running or its PID has been reused; no lock was removed.');
  }finally{release()}
}
