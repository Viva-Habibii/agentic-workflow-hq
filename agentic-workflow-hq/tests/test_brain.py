"""Agentic Brain: synthetic durable completion records; no live Hermes home or vault."""
import json
import sqlite3
import types
import sys
from contextlib import closing
from pathlib import Path
from support import HomeTest, unittest
from fixtures import config


class Brain(HomeTest):
    def setUp(self):
        super().setUp()
        self.home.mkdir()
        config(self.home)
        self.db = self.home / "kanban.db"
        with closing(sqlite3.connect(self.db)) as c:
            c.executescript("""
            CREATE TABLE tasks(id TEXT PRIMARY KEY,title TEXT,status TEXT,assignee TEXT,project_id TEXT,workspace_kind TEXT,workspace_path TEXT);
            CREATE TABLE task_events(id INTEGER PRIMARY KEY,task_id TEXT,kind TEXT,payload TEXT,created_at REAL,run_id INTEGER);
            CREATE TABLE task_runs(id INTEGER PRIMARY KEY,task_id TEXT,profile TEXT,outcome TEXT,summary TEXT);
            CREATE TABLE task_links(parent_id TEXT,child_id TEXT);
            """)
            c.commit()
        module=types.ModuleType("plugins.plugin_storage")
        def data_dir(name):
            p=self.home/"plugin-data"/name;p.mkdir(parents=True,exist_ok=True);return p
        module.plugin_data_dir=data_dir
        old=sys.modules.get("plugins.plugin_storage")
        sys.modules["plugins.plugin_storage"]=module
        self.addCleanup(lambda: sys.modules.pop("plugins.plugin_storage",None) if old is None else sys.modules.__setitem__("plugins.plugin_storage",old))
    def add(self, task="t_one", owner="default", title="Sensitive private title", summary="private outcome password=do-not-store", project="Studio", root=r"C:\Approved\project", run_owner=None, receipt="spawned"):
        with closing(sqlite3.connect(self.db)) as c:
            c.execute("INSERT OR REPLACE INTO tasks VALUES (?,?,'done',?,?, 'dir',?)",(task,title,owner,project,root))
            run=c.execute("INSERT INTO task_runs(task_id,profile,outcome,summary) VALUES (?,?,'completed',?)",(task,run_owner or owner,summary)).lastrowid
            if receipt:
                c.execute("INSERT INTO task_events(task_id,kind,payload,created_at,run_id) VALUES (?,'claimed','{}',998,?)",(task,run))
                c.execute("INSERT INTO task_events(task_id,kind,payload,created_at,run_id) VALUES (?,?, '{}',999,?)",(task,receipt,run))
            eid=c.execute("INSERT INTO task_events(task_id,kind,payload,created_at,run_id) VALUES (?,'completed',?,1000,?)",(task,json.dumps({"summary":summary,"artifacts":[r"C:\Approved\project\output.md"]}),run)).lastrowid
            c.commit()
        return eid
    def set(self, **kw):
        return self.api._brain_config({"enabled":True,"agents":["default"],"titles":False,"summary":False,"workspace":False,"backfill":False,**kw})
    def snap(self):
        return self.api._brain_snapshot()
    def sync(self):
        return self.api._brain_sync()
    def notes(self):
        return sorted(self.home.glob("plugin-data/agentic-workflow-hq/agentic-brain-v1/records/*.md"))
    def test_off_is_read_only_and_enable_does_not_backfill(self):
        self.add()
        self.assertFalse(self.snap()["enabled"])
        self.assertFalse((self.home/"plugin-data").exists())
        self.assertTrue(self.set()["enabled"])
        self.assertEqual(self.sync()["records"],[])
        self.assertEqual(self.notes(),[])
    def test_new_completed_event_writes_actual_immutable_markdown_once(self):
        self.set(); self.add()
        data=self.sync(); self.assertEqual(len(data["records"]),1)
        r=data["records"][0]; self.assertEqual(r["task"],"t_one"); self.assertEqual(r["project"],"Studio")
        self.assertEqual(r["provenance"],"completed run");self.assertEqual(r["agent"],"default")
        self.assertNotIn("Sensitive private title",json.dumps(data)); self.assertNotIn("private outcome",json.dumps(data));self.assertNotIn("Approved",json.dumps(data))
        paths=self.notes(); self.assertEqual(len(paths),1)
        before=paths[0].read_bytes();self.assertIn(b"t_one",before);self.assertNotIn(b"private outcome",before)
        self.assertEqual(len(self.sync()["records"]),1);self.assertEqual(self.notes(),paths);self.assertEqual(paths[0].read_bytes(),before)
        # New plugin load, same persistent data, no duplicate.
        from support import load
        self.api=load();self.assertEqual(len(self.sync()["records"]),1);self.assertEqual(self.notes(),paths)
    def test_reopen_reclose_and_ownership_mismatch(self):
        self.set();self.add();self.assertEqual(len(self.sync()["records"]),1)
        with closing(sqlite3.connect(self.db)) as c:
            c.execute("UPDATE tasks SET status='ready' WHERE id='t_one'");c.commit()
        self.assertEqual(self.snap()["records"][0]["status"],"ready")
        self.add();self.assertEqual(len(self.sync()["records"]),2);self.assertEqual(len(self.notes()),2)
        self.add(task="t_wrong",run_owner="other");self.assertEqual(len(self.sync()["records"]),2)
        with closing(sqlite3.connect(self.db)) as c:
            c.execute("UPDATE tasks SET assignee='other' WHERE id='t_one'");c.commit()
        self.assertEqual(self.snap()["records"],[])
    def test_explicit_fields_are_masked_and_paths_declared_not_touched(self):
        self.set(titles=True,summary=True,workspace=True);self.add()
        r=self.sync()["records"][0];self.assertIn("Sensitive private title",r["title"]);self.assertNotIn("do-not-store",r["summary"])
        self.assertEqual(r["workspace"]["provenance"],"declared workspace")
        self.assertEqual(r["artifacts"][0]["provenance"],"reported artifact")
        self.assertNotIn("verified touched",json.dumps(r))
    def test_opted_backfill_and_real_links_only(self):
        self.add("t_a");self.add("t_b")
        with closing(sqlite3.connect(self.db)) as c:
            c.execute("INSERT INTO task_links VALUES('t_a','t_b')");c.execute("INSERT INTO task_links VALUES('secret','t_b')");c.commit()
        self.set(backfill=True)
        data=self.sync();self.assertEqual(len(data["records"]),2)
        self.assertEqual(data["links"],[["t_a","t_b"]]);self.assertNotIn("secret",json.dumps(data))
    def test_new_capture_grants_and_fields_do_not_retroactively_capture_backlog(self):
        from fixtures import profile
        profile(self.home,"worker","Worker")
        config(self.home,show="worker",full="worker")
        self.set()
        self.add("t_pending_main");self.add("t_pending_worker",owner="worker")
        self.set(agents=["default","worker"],titles=True,summary=True,workspace=True)
        self.add("t_new_worker",owner="worker")
        records={r["task"]:r for r in self.sync()["records"]}
        self.assertEqual(set(records),{"t_pending_main","t_new_worker"})
        for field in ("title","summary","workspace","artifacts"):
            self.assertNotIn(field,records["t_pending_main"])
            self.assertIn(field,records["t_new_worker"])
        self.assertNotIn("_owner_identity",json.dumps(records))
    def test_reused_profile_name_cannot_reveal_old_identity_records(self):
        from fixtures import profile
        from unittest.mock import patch
        profile(self.home,"worker","Worker")
        config(self.home,show="worker",full="worker")
        self.set(agents=["worker"],readers=["worker"],titles=True)
        self.add("t_old",owner="worker");self.sync()
        original=self.api._brain_agent_identity
        with patch.object(self.api,"_brain_agent_identity",side_effect=lambda v,p:"new-test-identity" if p=="worker" else original(v,p)):
            self.set(agents=["worker"],readers=["worker"],titles=True)
            self.assertEqual(self.snap()["records"],[])
            self.add("t_new",owner="worker")
            self.assertEqual([r["task"] for r in self.sync()["records"]],["t_new"])
            self.active="worker"
            result=json.loads(self.api._brain_tool_search({"query":"title"}))
            self.assertEqual([r["task"] for r in result["matches"]],["t_new"])

    def test_board_replaced_pauses_and_does_not_replay(self):
        self.set();self.add();self.sync()
        with closing(sqlite3.connect(self.db)) as c:
            c.execute("DELETE FROM task_events");c.commit()
        self.add("t_new")
        data=self.sync();self.assertEqual(data["warning"],"board changed");self.assertEqual(len(self.notes()),1)
    def test_hook_uses_committed_evidence_and_ignores_unenabled_or_named_board(self):
        self.api._brain_observe(task_id="t_one",board="default",profile_name="default",assignee="default",run_id=1,summary="secret")
        self.assertFalse((self.home/"plugin-data").exists())
        self.set();self.add()
        self.api._brain_observe(task_id="t_one",board="other",profile_name="default",assignee="default",run_id=1,summary="secret")
        self.assertEqual(self.notes(),[])
        self.api._brain_observe(task_id="t_one",board="default",profile_name="default",assignee="default",run_id=1,summary="secret")
        self.assertEqual(len(self.notes()),1);self.assertNotIn(b"secret",self.notes()[0].read_bytes())


    def test_duplicate_event_same_run_is_one_record_and_batch_is_bounded(self):
        self.set()
        self.add("t_a")
        with closing(sqlite3.connect(self.db)) as c:
            c.execute("INSERT INTO task_events(task_id,kind,payload,created_at,run_id) VALUES('t_a','completed','{}',1001,1)")
            c.commit()
        for i in range(25):
            self.add("t_"+str(i))
        first=self.sync();self.assertTrue(first["more"]);self.assertEqual(len(first["records"]),20)
        final=self.sync();self.assertEqual(len(final["records"]),26);self.assertEqual(len(self.notes()),26);self.assertFalse(final["more"])
    def test_real_preview_cannot_enable_and_invalid_settings_create_no_folders(self):
        from fastapi import HTTPException
        with self.assertRaises(HTTPException): self.set(agents=["unknown"])
        self.assertFalse((self.home/"plugin-data").exists())
        self.api.use_home(self.home)
        self.assertFalse(self.api._brain_snapshot()["available"]);self.assertFalse(self.set()["available"])
        self.assertFalse((self.home/"plugin-data").exists())
    def test_agent_read_requires_explicit_grant_and_selected_note_copy(self):
        self.set();self.add("t_a");self.sync()
        self.assertFalse(self.api._brain_tool_enabled())
        self.assertIn("error",json.loads(self.api._brain_tool_search({"query":"Studio"})))
        self.set(readers=["default"])
        self.assertTrue(self.api._brain_tool_enabled())
        found=json.loads(self.api._brain_tool_search({"query":"Studio"}))["matches"]
        self.assertEqual(len(found),1)
        read=json.loads(self.api._brain_tool_read({"id":found[0]["id"]}))
        self.assertEqual(read["record"]["task"],"t_a")
        self.assertNotIn("private outcome",json.dumps(read))
        imported=self.api._brain_import({"confirmed":True,"title":"Technical memo","text":"Richer test evidence. password=hide-me","readers":["default"]})
        self.assertEqual(len(imported["imports"]),1);rid=imported["imports"][0]["id"]
        read=json.loads(self.api._brain_tool_read({"id":rid}))
        self.assertIn("Richer test evidence",read["record"]["text"]);self.assertNotIn("hide-me",json.dumps(read))
        self.assertEqual(len(self.api._brain_import({"confirmed":True,"title":"Technical memo","text":"Richer test evidence. password=hide-me","readers":["default"]})["imports"]),1)
        self.set(readers=[]);self.assertFalse(self.api._brain_tool_enabled())
    def test_named_reader_only_own_record_and_explicit_shared_copy(self):
        from fixtures import profile
        profile(self.home,"worker","Worker")
        config(self.home,show="worker",full="worker")
        self.set(agents=["default","worker"],readers=["default","worker"],titles=True,summary=True)
        self.add("t_main",title="Private main note");self.add("t_worker",owner="worker",title="Worker note");self.sync()
        self.api._brain_import({"confirmed":True,"title":"Common handbook","text":"shared test fixture","readers":["worker"]})
        self.active="worker"
        self.assertTrue(self.api._brain_tool_enabled())
        matches=json.loads(self.api._brain_tool_search({"query":"note"}))["matches"]
        self.assertEqual({r["task"] for r in matches if r.get("task")},{"t_worker"})
        self.assertEqual(len(json.loads(self.api._brain_tool_search({"query":"handbook"}))["matches"]),1)
        self.assertNotIn("Private main note",json.dumps(matches))
        config(self.home,show="worker",full="")
        self.assertFalse(self.api._brain_tool_enabled())


    def test_documented_host_registration_dispatches_real_handlers_and_skill(self):
        import importlib.util
        from support import PLUGIN
        self.set(readers=["default"]);self.add("t_a");self.sync()
        name="agentic_brain_fixture_plugin"
        spec=importlib.util.spec_from_file_location(name,PLUGIN/"__init__.py",submodule_search_locations=[str(PLUGIN)])
        package=importlib.util.module_from_spec(spec);sys.modules[name]=package
        self.addCleanup(lambda:[sys.modules.pop(k,None) for k in list(sys.modules) if k==name or k.startswith(name+".")])
        spec.loader.exec_module(package)
        tools, observers, skills={}, {}, {}
        ctx=types.SimpleNamespace(register_tool=lambda **v:tools.update({v["name"]:v}), register_hook=lambda n,fn:observers.update({n:fn}), register_skill=lambda n,p:skills.update({n:p}))
        package.register(ctx)
        self.assertEqual(set(observers),{"kanban_task_completed","on_kanban_dispatch_tick"})
        self.assertTrue(skills["agentic-brain"].is_file())
        self.assertTrue(tools["agentic_brain_search"]["check_fn"]())
        result=json.loads(tools["agentic_brain_search"]["handler"]({"query":"Studio"}))
        self.assertEqual(result["matches"][0]["task"],"t_a")
        self.assertEqual(json.loads(tools["agentic_brain_read"]["handler"]({"id":result["matches"][0]["id"]}))["record"]["task"],"t_a")
        self.add("t_b");observers["on_kanban_dispatch_tick"](board="default",dry_run=False)
        self.assertEqual(len(self.notes()),2)


    def test_import_rejects_replaced_reader_until_fresh_exact_grant(self):
        from fixtures import profile
        from unittest.mock import patch
        from fastapi import HTTPException
        profile(self.home,"worker","Worker")
        config(self.home,show="worker",full="worker")
        self.set(agents=["worker"],readers=["worker"])
        original=self.api._brain_agent_identity
        body={"confirmed":True,"title":"Synthetic confidential memo","text":"selected copy","readers":["worker"]}
        with patch.object(self.api,"_brain_agent_identity",side_effect=lambda v,p:"new-fixture-identity" if p=="worker" else original(v,p)):
            with self.assertRaises(HTTPException): self.api._brain_import(body)
            self.assertEqual(self.notes(),[])
            self.set(agents=["worker"],readers=["worker"])
            self.active="worker"
            self.assertEqual(json.loads(self.api._brain_tool_search({"query":"confidential"}))["matches"],[])
            self.active="default"
            self.api._brain_import(body)
            self.active="worker"
            self.assertEqual(len(json.loads(self.api._brain_tool_search({"query":"confidential"}))["matches"]),1)

    def test_import_stores_markup_as_literal_without_active_embeds(self):
        self.set(readers=["default"])
        source='![[private-note]]\n![remote](https://example.invalid/image.png)\n<img src="https://example.invalid/pixel">\n~~~\nend'
        data=self.api._brain_import({"confirmed":True,"title":"Fixture","text":source,"readers":["default"]})
        path=next(self.home.glob("plugin-data/agentic-workflow-hq/agentic-brain-v1/records/import-*.md"))
        before=path.read_bytes()
        text=before.decode()
        for line in source.splitlines():self.assertIn("\n    "+line+"\n",text)
        key=data["imports"][0]["id"]
        self.assertEqual(json.loads(self.api._brain_tool_read({"id":key}))["record"]["text"],source)
        self.api._brain_import({"confirmed":True,"title":"Fixture","text":source,"readers":["default"]})
        self.assertEqual(path.read_bytes(),before)

    def test_import_pauses_when_default_board_anchor_changes(self):
        from fastapi import HTTPException
        self.set();self.add();self.sync()
        before=self.notes()
        with closing(sqlite3.connect(self.db)) as c:
            c.execute("DELETE FROM task_events");c.commit()
        self.assertEqual(self.snap()["warning"],"board changed")
        with self.assertRaises(HTTPException):
            self.api._brain_import({"confirmed":True,"title":"Fixture","text":"selected copy","readers":[]})
        self.assertEqual(self.notes(),before)


    def test_manual_terminal_transition_is_not_worker_attribution(self):
        self.set()
        self.add("manual",receipt=None)
        self.assertEqual(self.sync()["records"],[])
        self.add("spawned",receipt="spawned")
        self.add("admitted",receipt="owner_admitted")
        self.add("spawned",receipt=None)  # same task, different run: prior receipt is not proof
        records=self.sync()["records"]
        self.assertEqual({r["task"] for r in records},{"spawned","admitted"})
        self.assertEqual({r["execution"]["kind"] for r in records},{"spawned","owner_admitted"})
        self.assertTrue(all(r["execution"]["event"]<r["event"] for r in records))
        self.assertEqual(len(self.notes()),2)
        self.assertTrue(all("Worker launch/admission receipt" in path.read_text() for path in self.notes()))

if __name__=="__main__":
    unittest.main()
