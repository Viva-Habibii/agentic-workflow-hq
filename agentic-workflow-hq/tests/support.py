"""Shared by the tests: loads the plugin, plays the part of Hermes, and keeps everything away from a real Hermes home."""
import asyncio
import importlib.util
import json
import os
import sys
import tempfile
import types
import unittest
from pathlib import Path

HERE = Path(__file__).resolve().parent
PLUGIN = HERE.parent
REPO = PLUGIN.parent
sys.dont_write_bytecode = True
sys.path.insert(0, str(HERE))

_real = [Path.home() / ".hermes", Path.home() / "AppData" / "Local" / "hermes"]
for _var, _sub in (("HERMES_HOME", ""), ("LOCALAPPDATA", "hermes")):
    if os.environ.get(_var):
        _real.append(Path(os.environ[_var]) / _sub)
REAL_HOMES = [os.path.normcase(os.path.abspath(p)) for p in _real]
for _var in ("HERMES_HOME", "HERMES_BIN", "HERMES_DATA_DIR_SUFFIX"):
    os.environ.pop(_var, None)


def _guard(event, args):
    """Any attempt by this process to open or list something in a real Hermes home stops the test."""
    if event in ("open", "os.listdir", "os.scandir", "sqlite3.connect", "os.remove", "os.rename", "os.mkdir", "shutil.rmtree"):
        for arg in args[:2]:
            if isinstance(arg, (str, bytes, os.PathLike)):
                text = os.path.normcase(os.path.abspath(os.fsdecode(arg)))
                if any(text == h or text.startswith(h + os.sep) for h in REAL_HOMES):
                    raise RuntimeError("a test touched the real Hermes home")


sys.addaudithook(_guard)


def load(path=PLUGIN / "dashboard" / "plugin_api.py"):
    spec = importlib.util.spec_from_file_location("ohq_api", path)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def get(app, path, query="", headers=(), method="GET"):
    """One HTTP request straight into an ASGI app: (status, headers, body). No socket, no extra test package."""
    sent = []

    async def receive():
        return {"type": "http.request", "body": b"", "more_body": False}

    async def send(message):
        sent.append(message)

    raw = [(k.lower().encode(), v.encode()) for k, v in dict(headers).items()]
    scope = {"type": "http", "asgi": {"version": "3.0"}, "http_version": "1.1", "method": method, "scheme": "http", "path": path,
             "raw_path": path.encode(), "root_path": "", "query_string": query.encode(), "headers": raw,
             "client": ("127.0.0.1", 1), "server": ("127.0.0.1", 80)}
    asyncio.run(app(scope, receive, send))
    body = b"".join(m.get("body", b"") for m in sent if m["type"] == "http.response.body")
    return sent[0]["status"], {k.decode(): v.decode() for k, v in sent[0]["headers"]}, body


class HomeTest(unittest.TestCase):
    """A fresh temp folder, a freshly loaded plugin, and a stand-in for Hermes's own "where is my home" module."""

    def setUp(self):
        tmp = tempfile.TemporaryDirectory(prefix="agentic workflow headquarters ")
        self.addCleanup(tmp.cleanup)
        self.tmp = Path(tmp.name).resolve()
        self.home = self.tmp / "hermes home"
        self.api = load()
        self.active = "default"
        hermes = types.ModuleType("hermes_constants")
        hermes.get_default_hermes_root = lambda: self.home
        hermes.get_hermes_home = lambda: self.home if self.active == "default" else self.home / "profiles" / self.active
        sys.modules["hermes_constants"] = hermes
        self.addCleanup(sys.modules.pop, "hermes_constants", None)

    def request(self, path, query="", fresh=True):
        from fastapi import FastAPI
        if fresh:
            self.api._recent.clear()
        app = FastAPI()
        app.include_router(self.api.router)
        status, headers, body = get(app, path, query)
        return status, json.loads(body), headers

    def state(self):
        status, data, _ = self.request("/state")
        self.assertEqual(status, 200, data)
        return data

    def desk(self, who="default", session=None):
        status, data, _ = self.request("/desk/" + who, "session=" + session if session else "")
        self.assertEqual(status, 200, data)
        return data
