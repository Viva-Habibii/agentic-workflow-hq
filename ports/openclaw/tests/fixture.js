import plugin from '/bundle.js'
const callbacks=new Set(),events=new Map(),values=new Map(),signal=new AbortController(),roots=[]
const native=new URL(location.href).searchParams.get('mode')==='native'
let nativeStatus='review',nativeRevision=1
const host={apiVersion:1,pluginId:'agentic-workflow-hq-openclaw',signal:signal.signal,basePath:'',connection:{connected:true,canRead:true,canWrite:true,canAdmin:true},redact:s=>s,agents:{rows:[{id:'alpha',name:'Alpha'},{id:'beta',name:'Beta'}],scopeId:null},
 recoveryStorage:{assertCurrent(){if(signal.signal.aborted)throw Error('retired')},getItem:k=>values.get(k)??null,setItem:(k,v)=>values.set(k,v),removeItem:k=>values.delete(k)},
 subscribe(cb){callbacks.add(cb);return()=>callbacks.delete(cb)},onEvent(e,cb){events.set(e,cb);return()=>events.delete(e)},
 sessions:{observe(q,cb){cb({result:{sessions:[{agentId:'alpha',key:'agent:alpha:fixture',displayName:'Synthetic work',hasActiveRun:true,inputTokens:11,outputTokens:3,updatedAt:Date.now()},{agentId:'beta',key:'agent:beta:fixture',displayName:'Synthetic rest',hasActiveRun:false,updatedAt:Date.now()}],hasMore:false},loading:false,error:null});return{dispose(){},refresh:async()=>{}}},open(p){window.fixture.opened=p}},
 ui:{registerPage(p){roots.push(p);return()=>{}},registerNavigation(n){window.fixture.nav=n;return()=>{}},showToast(t){window.fixture.lastToast=t}},
 request:async(m,p)=>{
  if(m==='workboard.cards.list'){if(!native)throw Error('Unknown method workboard.cards.list');return{revision:nativeRevision,cards:[{id:'native-card',status:nativeStatus,title:'Native review',agentId:'alpha',updatedAt:nativeRevision}]}}
  if(m!=='plugins.sessionAction')throw Error('Unexpected fixture call')
  return fetch('/action',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(p)}).then(r=>r.json())
 }
}
window.fixture={host,opened:null,nav:null,scope(id){host.agents.scopeId=id;for(const f of [...callbacks])f()},retire(){signal.abort()},nativeStatus(status){nativeStatus=status;++nativeRevision},dispose:null}
plugin.activate(host)
const page=roots[0],view=page.mount(document.querySelector('#root'),{host,signal:signal.signal,presented:true,props:{},mountDefault:()=>()=>{}})
window.fixture.dispose=()=>view.dispose()
