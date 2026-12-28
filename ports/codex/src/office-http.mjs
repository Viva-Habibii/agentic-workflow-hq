import http from "node:http";
import { randomBytes, timingSafeEqual } from "node:crypto";
import { readFile } from "node:fs/promises";
import { officeSource } from "./office-source.mjs";
import { addRecord, changeSettings, desks, markdown, ownerView, readStore, SafeError, shareRecord } from "./store.mjs";
import { boardView, mutateBoard } from "./board.mjs";

const publicRoot=new URL("../public/",import.meta.url);
const assets={ "/":"index.html", "/app.mjs":"app.mjs", "/style.css":"style.css" };
const zero=()=>({input:0,output:0,cached:0,calls:0,reasoning:0,cost:0});
const headers={"Cache-Control":"no-store","X-Content-Type-Options":"nosniff","Referrer-Policy":"no-referrer","Cross-Origin-Resource-Policy":"same-origin",
  "Content-Security-Policy":"default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; connect-src 'self'; img-src 'self' data: blob:; frame-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
  "X-Frame-Options":"DENY"};
const reply=(res,status,type,data)=>{res.writeHead(status,{...headers,"Content-Type":type});res.end(data);};
const json=(res,status,data)=>reply(res,status,"application/json; charset=utf-8",JSON.stringify(data));
async function post(req){
  if(!/^application\/json(?:;|$)/.test(req.headers["content-type"]||"")) throw new SafeError("JSON required.");
  const pieces=[];let n=0;
  for await(const chunk of req){n+=chunk.length;if(n>80_000)throw new SafeError("Request too large.");pieces.push(chunk);}
  let result;try{result=JSON.parse(Buffer.concat(pieces).toString("utf8"));}catch{throw new SafeError("Invalid JSON.");}
  if(!result||typeof result!=="object"||Array.isArray(result)) throw new SafeError("An object is required.");
  return result;
}
export async function startOffice({root,port=0,demo=false}){
  const token=randomBytes(32).toString("hex"), office=officeSource();
  const methods={
    "/settings":async body=>changeSettings(root,body),
    "/board":async body=>mutateBoard(root,body),
    "/reference":async body=>addRecord(root,{...body,kind:"reference"}),
    "/grant":async body=>shareRecord(root,body.id,body.shared)
  };
  const types={".mjs":"text/javascript; charset=utf-8",".css":"text/css; charset=utf-8"};
  let addr;
  const server=http.createServer(async(req,res)=>{
    const expected="127.0.0.1:"+addr.port, origin="http://"+expected;
    if(req.headers.host!==expected) return json(res,421,{error:"Use the printed loopback address."});
    if(req.headers.origin&&req.headers.origin!==origin) return json(res,403,{error:"Cross-origin request denied."});
    try {
      const url=new URL(req.url,origin), p=url.pathname;
      if(req.method==="GET"&&p==="/office.mjs") return reply(res,200,types[".mjs"],office);
      if(req.method==="GET"&&Object.hasOwn(assets,p)) return reply(res,200,p==="/"?"text/html; charset=utf-8":types[p.endsWith(".css")?".css":".mjs"],await readFile(new URL(assets[p],publicRoot)));
      if(!p.startsWith("/api/")) return json(res,404,{error:"Not found."});
      const key=req.headers["x-hq-owner"];
      if(typeof key!=="string"||!/^[0-9a-f]{64}$/.test(key)||!timingSafeEqual(Buffer.from(key),Buffer.from(token))) return json(res,401,{error:"Open the private address printed by the local companion."});
      const d=await readStore(root);
      if(req.method==="POST"){
        if(req.headers.origin!==origin) return json(res,403,{error:"Local origin required."});
        if(!d) return json(res,409,{error:"Initialize a local HQ store first."});
        const action=p.slice(4);
        if(!Object.hasOwn(methods,action))return json(res,404,{error:"Local action unavailable."});
        return json(res,200,await methods[action](await post(req)));
      }
      if(req.method!=="GET") return json(res,405,{error:"Method not allowed."});
      const visible=desks(d);
      if(p==="/api/owner") return json(res,200,{...ownerView(d),board:boardView(d),demo});
      if(p==="/api/state") return json(res,200,{version:"1.0.0",privacy:1,full:[],manage:[],workflow:false,recap:false,now:Date.now()/1000,today:{...zero(),partial:true},
        agents:visible.map(x=>({profile:x.id,name:x.name,status:x.status,activity:x.activity,tokens:zero(),attention:x.status==="blocked"?{waiting:"Codex requested a decision"}:{}}))});
      if(p.startsWith("/api/desk/")){
        const a=visible.find(x=>x.id===p.slice("/api/desk/".length));
        if(!a) return json(res,404,{error:"Unknown agent"});
        return json(res,200,{version:"1.0.0",privacy:1,full:false,codexMetadata:true,agent:{...a,profile:a.id}});
      }
      if(p.startsWith("/api/export/")){
        const r=d?.records.find(x=>x.id===p.slice("/api/export/".length));
        if(!r)return json(res,404,{error:"Record unavailable."});
        return json(res,200,{filename:"ahq-codex-"+r.id+".md",markdown:markdown(r)});
      }
      return json(res,404,{error:"Not found."});
    }catch(e){return json(res,e instanceof SafeError?409:500,{error:e instanceof SafeError?e.message:"Local data unavailable."});}
  });
  server.requestTimeout=10_000;server.headersTimeout=5000;server.keepAliveTimeout=2000;
  addr=await new Promise((resolve,reject)=>{server.once("error",reject);server.listen(port,"127.0.0.1",()=>resolve(server.address()));});
  return {server,token,url:"http://127.0.0.1:"+addr.port,open:"http://127.0.0.1:"+addr.port+"/#"+token};
}
