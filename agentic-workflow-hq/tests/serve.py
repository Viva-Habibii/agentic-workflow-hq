"""A preview of Agentic Workflow Headquarters outside Hermes, for this computer only.

    python serve.py                      made-up agents, kept in a temporary folder
    python serve.py --real <folder>      your own Hermes home, read-only

It listens on 127.0.0.1 and prints an address with a key. The key is made for this run and works until
you stop the preview; without it nobody gets any data."""
import argparse
import hmac
import importlib.util
import secrets
import socket
import sys
import tempfile
from pathlib import Path

sys.dont_write_bytecode = True

import uvicorn
from fastapi import FastAPI
from fastapi.responses import HTMLResponse, JSONResponse, Response

BASE = Path(__file__).resolve().parent.parent
API = "/api/plugins/agentic-workflow-hq"
SDK = "export const ROUTES_AREA='routes',SIDEBAR_NAV_AREA='nav',PALETTE_AREA='palette';export const host={navigate(){}}"
# Only with made-up agents: lets you look at the forms. It creates and saves nothing.
SDK_DEMO = SDK + """
const fixed=(v)=>({get:()=>v,listen:()=>()=>{}})
host.state={gatewayProfile:fixed('default'),connectionId:fixed(null),focusedSessionOwner:fixed({profile:'default',connectionId:'local'})}
host.request=async(method,params)=>{
  if(method==='profiles.list') return {profiles:[{name:'default'}]}
  if(method==='profiles.describe') return {name:params.name,description:'A made-up agent',soul:'You are a made-up agent.',model:{provider:'example',default:'model-a'}}
  if(method==='model.options') return {providers:[{slug:'example',name:'Example',models:['model-a','model-b']},{slug:'openai-codex',authenticated:true,usage:{accounts:[{state:'ready',windows:[{scope:'account',label:'weekly',used_percent:25,resets_at:Math.floor(Date.now()/1000)+7200}]},{state:'needs_sign_in'},{state:'stale',stale:true}]}}]}
  throw new Error('This is only a preview. It works inside Hermes.')
}"""
REACT = """export const useRef=(v)=>({current:v});export const effects=[];export const useSyncExternalStore=(_,get)=>get();export const useEffect=(f)=>effects.push(f);
export const jsx=(type,props)=>({type,props})"""
PAGE = """<!doctype html><html lang=en><meta charset=utf-8><title>Agentic Workflow Headquarters preview</title>
<style>html,body,#r{margin:0;height:100%}</style><div id=r></div>
<script type=importmap nonce="NONCE">{"imports":{"@hermes/plugin-sdk":"/sdk.js","react":"/react.js","react/jsx-runtime":"/react.js"}}</script>
<script type=module nonce="NONCE">
import plugin from '/plugin.js'; import {effects} from '/react.js'
const headers={'X-Agentic-Workflow-HQ-Key':location.hash.slice(1)}
const regs=[]; const ctx={register:(r)=>regs.push(r), rest:async(p,o={})=>{const x=await fetch('/api/plugins/agentic-workflow-hq'+p,{headers:{...headers,...(o.body===undefined?{}:{'Content-Type':'application/json'})},method:o.method||'GET',...(o.body===undefined?{}:{body:JSON.stringify(o.body)})}); if(!x.ok) throw new Error(x.status+': '+await x.text()); return x.json()}}
plugin.register(ctx)
const el=regs.find(r=>r.id==='page').render(); const view=el.type(el.props)
const div=document.createElement('div'); div.style.cssText='position:relative;width:100%;height:100%'; document.getElementById('r').append(div)
view.props.ref.current=div; effects.forEach(f=>f())
</script></html>"""


def make_app(api, key, port, sdk=SDK):
    app = FastAPI(docs_url=None, redoc_url=None, openapi_url=None)
    app.include_router(api.router, prefix=API)
    nonce = secrets.token_urlsafe(16)
    script = lambda body: Response(body, media_type="text/javascript")
    app.get("/")(lambda: HTMLResponse(PAGE.replace("NONCE", nonce)))
    app.get("/sdk.js")(lambda: script(sdk))
    app.get("/react.js")(lambda: script(REACT))
    app.get("/plugin.js")(lambda: script((BASE / "desktop" / "plugin.js").read_text(encoding="utf-8")))

    @app.middleware("http")
    async def guard(request, call_next):
        # The Host check stops a website that points its own name at 127.0.0.1.
        if request.headers.get("host") not in (f"127.0.0.1:{port}", f"localhost:{port}"):
            answer = JSONResponse({"detail": "Wrong host"}, 421)
        elif request.url.path.startswith("/api") and not hmac.compare_digest(request.headers.get("x-agentic-workflow-hq-key", "").encode(), key.encode()):
            answer = JSONResponse({"detail": "Open the address that serve.py printed"}, 401)
        else:
            answer = await call_next(request)
        answer.headers.update({
            "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff", "Referrer-Policy": "no-referrer",
            "Content-Security-Policy": f"default-src 'none'; script-src 'self' 'nonce-{nonce}'; style-src 'unsafe-inline'; connect-src 'self'; img-src data:; "
                                       "base-uri 'none'; form-action 'none'; frame-ancestors 'none'"})
        return answer
    return app


def main():
    args = argparse.ArgumentParser(description="Preview Agentic Workflow Headquarters on this computer, with made-up agents unless --real is given.")
    args.add_argument("port", nargs="?", type=int, default=8765)
    mode = args.add_mutually_exclusive_group()
    mode.add_argument("--real", metavar="HERMES_HOME", type=Path, help="show this Hermes home instead of made-up agents")
    args = args.parse_args()
    with tempfile.TemporaryDirectory(prefix="agentic-workflow-hq-preview-") as folder:
        if args.real:
            home = args.real.absolute()
        else:
            import support  # noqa: F401  from here on this process refuses to open a real Hermes home
            import fixtures
            home = Path(folder).resolve() / "home"
            fixtures.demo(home)
        spec = importlib.util.spec_from_file_location("ohq_api", BASE / "dashboard" / "plugin_api.py")
        api = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(api)
        api.use_home(home, brain_demo=not args.real)
        key = secrets.token_urlsafe(24)
        with socket.socket() as sock:
            sock.bind(("127.0.0.1", args.port))
            sock.listen()  # the address is printed before uvicorn starts: an early connection must wait, not be refused
            port = sock.getsockname()[1]
            print(f"{'YOUR REAL HERMES DATA' if args.real else 'Made-up agents'}: http://127.0.0.1:{port}/#{key}\nCtrl+C stops it.", flush=True)
            uvicorn.Server(uvicorn.Config(make_app(api, key, port, SDK if args.real else SDK_DEMO), log_level="warning", access_log=False)).run(sockets=[sock])


if __name__ == "__main__":
    main()
