import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import {fileURLToPath} from 'node:url';
import {randomBytes,timingSafeEqual} from 'node:crypto';
import {Board} from './board.mjs';

const home=fileURLToPath(new URL('../ui/',import.meta.url));
const ui=new Map(Object.entries({'/':'index.html','/main.js':'main.js','/office.js':'office.js','/host.js':'host.js','/board-ui.js':'board-ui.js','/styles.css':'styles.css'}));
const securityHeaders={'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer',
  'Cross-Origin-Resource-Policy':'same-origin','X-Frame-Options':'DENY',
  'Content-Security-Policy':"default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; connect-src 'self'; img-src 'self' data:; media-src data:; frame-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'"};
const mime={'.js':'text/javascript; charset=utf-8','.html':'text/html; charset=utf-8','.css':'text/css; charset=utf-8'};
function reply(res,code,data,type='application/json; charset=utf-8',extra={}){
  res.writeHead(code,{...securityHeaders,'Content-Type':type,...extra});
  res.end(type.startsWith('application/json')?JSON.stringify(data):data);
}
function same(a,b){
  if(typeof a!=='string'||a.length!==b.length)return false;
  const aa=Buffer.from(a),bb=Buffer.from(b);
  return aa.length===bb.length&&timingSafeEqual(aa,bb);
}
async function body(req){
  if(!String(req.headers['content-type']||'').startsWith('application/json'))throw Object.assign(Error('Expected JSON'),{status:415});
  let n=0;const chunks=[];
  for await(const chunk of req){
    n+=chunk.length;
    if(n>102400)throw Object.assign(Error('Request too large'),{status:413});
    chunks.push(chunk);
  }
  const out=JSON.parse(Buffer.concat(chunks).toString('utf8'));
  if(!out||typeof out!=='object'||Array.isArray(out))throw Error('Expected an object');
  return out;
}
const sum=()=>({input:0,output:0,cached:0,calls:0,reasoning:0,cost:0,partial:true});
const convert=a=>({profile:a.id,name:a.label,status:a.status,activity:a.activity,tokens:sum(),steps:null});
function state(store){
  return {privacy:1,version:'1.0.0',now:Math.floor(Date.now()/1000),brainGrant:store.consent().brainEpoch,agents:store.observed().map(convert),today:sum(),manage:[],full:[],recap:false,workflow:false};
}
function desk(a){
  return {privacy:1,agent:convert(a),full:false,now:Math.floor(Date.now()/1000),note:a.activity,
    session:null,sessions:[],feed:[],chain:{cards:[],branches:false,more:false},todos:[],problems:[],rounds:{items:[],total:0}};
}
export async function start(store,{port=0,secret=randomBytes(24).toString('base64url')}={}){
  const board=new Board(store);
  let host='';
  const server=http.createServer(async(req,res)=>{
    try{
      if(!host||req.headers.host!==host)return reply(res,421,{error:'Loopback host required'});
      const origin=req.headers.origin;
      if(origin&&origin!=='http://'+host)return reply(res,403,{error:'Cross-origin request denied'});
      const requestUrl=new URL(req.url,'http://'+host);
      if(requestUrl.origin!=='http://'+host)return reply(res,403,{error:'Invalid origin'});
      const p=requestUrl.pathname, method=req.method;
      if(p.startsWith('/api/')){
        if(!same(req.headers['x-ahq-session'],secret))return reply(res,401,{error:'Open the exact URL printed by the companion'});
        if(method==='GET'){
          if(p==='/api/state')return reply(res,200,state(store));
          if(p==='/api/config'){
            const c=store.consent();
            return reply(res,200,{revision:c.revision,observe:c.observe,brain:c.brain,titles:c.titles,fixture:store.fixture});
          }
          if(p==='/api/board')return reply(res,200,board.snapshot());
          if(p==='/api/agentic-brain')return reply(res,200,board.brain());
          const note=/^\/api\/note\/([a-f0-9]{32})$/.exec(p);
          if(note){
            const c=store.consent(),grant=req.headers['x-ahq-brain-grant'];
            if(!c.brain)return reply(res,404,{error:'Note unavailable'});
            if(!grant||grant!==c.brainEpoch)return reply(res,409,{error:'Recording permission changed; reopen Agentic Brain and confirm export again'});
            const md=store.download(note[1]);
            if(store.consent().brainEpoch!==grant)return reply(res,409,{error:'Recording permission changed before export'});
            if(md===null)return reply(res,404,{error:'Note unavailable'});
            // Hide the internal inline index metadata from exported Markdown copies.
            return reply(res,200,md.replace(/^<!-- ahq-record-v1:[a-zA-Z0-9_-]+ -->\n/,''),'text/markdown; charset=utf-8',
              {'Content-Disposition':'attachment; filename="ahq-'+note[1]+'.md"'});
          }
          const profile=/^\/api\/desk\/([a-f0-9]{32})$/.exec(p);
          if(profile){
            const a=store.observed().find(row=>row.id===profile[1]);
            return a?reply(res,200,desk(a)):reply(res,404,{error:'Unknown agent'});
          }
        }
        if(method==='POST'){
          const data=await body(req);
          if(p==='/api/config'){
            const c=store.configure(data,true);
            return reply(res,200,{revision:c.revision,observe:c.observe,brain:c.brain,titles:c.titles,fixture:store.fixture,brainNotice:c.brainNotice});
          }
          if(p==='/api/board')return reply(res,200,board.mutate(data));
          if(p==='/api/agentic-brain/sync'){board.reconcile();return reply(res,200,board.brain())}
          if(p==='/api/agentic-brain/confirm'){store.confirm(data,true);return reply(res,200,board.brain())}
          if(p==='/api/agentic-brain/import'){store.importNote(data,true);return reply(res,200,board.brain())}
        }
        return reply(res,404,{error:'This capability is unavailable'});
      }
      const file=ui.get(p);
      if(method!=='GET'||!file)return reply(res,404,{error:'Not found'});
      return reply(res,200,fs.readFileSync(path.join(home,file)),mime[path.extname(file)]);
    }catch(e){
      if(res.headersSent||res.destroyed)return;
      const raw=String(e?.message||'');
      const publicMessage=e?.code||e instanceof SyntaxError?'Local action could not be completed':raw.slice(0,220);
      reply(res,e?.status||400,{error:publicMessage});
    }
  });
  server.requestTimeout=15000;
  server.headersTimeout=10000;
  server.keepAliveTimeout=3000;
  server.maxConnections=20;
  await new Promise((resolve,reject)=>{
    server.once('error',reject);
    server.listen({host:'127.0.0.1',port},()=>{
      server.off('error',reject);
      host='127.0.0.1:'+server.address().port;resolve();
    });
  });
  return {server,base:'http://'+host,url:'http://'+host+'/#'+secret,secret,board};
}
