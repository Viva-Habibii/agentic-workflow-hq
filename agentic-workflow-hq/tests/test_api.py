"""Access rules, safe file access, bad data, logs, daily totals and job chains. Synthetic data only."""
import json
import os
import re
import sqlite3
import threading
import time
import unittest
from contextlib import closing
from datetime import datetime, timedelta
from pathlib import Path
from unittest import mock

import support
import fixtures
from fixtures import add_log, admit, call, config, kanban, log_line, state_db


def link(target, at):
    """A redirect: a junction on Windows (no admin rights needed), a symlink elsewhere."""
    if os.name == "nt" and Path(target).is_dir():
        import _winapi
        _winapi.CreateJunction(str(target), str(at))
    else:
        try:
            os.symlink(target, at)
        except OSError:
            raise unittest.SkipTest("this Windows account may not create file symlinks") from None


class Access(support.HomeTest):
    def setUp(self):
        super().setUp()
        fixtures.build(self.home)

    def shown(self):
        return [a["profile"] for a in self.state()["agents"]]

    def test_workflow_pickup_age_needs_native_transition_and_no_active_run(self):
        with closing(sqlite3.connect(self.home/"kanban.db")) as con:
            con.execute("ALTER TABLE tasks ADD COLUMN current_run_id INTEGER")
            con.execute("ALTER TABLE task_runs ADD COLUMN status TEXT")
            con.execute("UPDATE tasks SET status='ready' WHERE id='c1'")
            con.execute("INSERT INTO task_events(task_id,kind,created_at) VALUES ('c1','promoted',?)",(time.time()-1000,))
            con.commit()
        result=self.request("/workflow")[1]["waitingForPickup"]
        self.assertEqual(result["ready"],1)
        with closing(sqlite3.connect(self.home/"kanban.db")) as con:
            con.execute("UPDATE task_runs SET status='running' WHERE task_id='c1'")
            con.commit()
        self.assertEqual(self.request("/workflow")[1]["waitingForPickup"]["ready"],0)

    def test_stuck_shows_under_the_default_failure_limit_of_two(self):
        def stuck():
            return next(x for x in self.state()["agents"] if x["profile"] == "default")["attention"]["stuck"]

        def board(*statements):
            with closing(sqlite3.connect(self.home / "kanban.db")) as con:
                for sql in statements:
                    con.execute(sql)
                con.commit()

        board("ALTER TABLE tasks ADD COLUMN block_kind TEXT", "ALTER TABLE tasks ADD COLUMN consecutive_failures INTEGER",
              "ALTER TABLE tasks ADD COLUMN max_retries INTEGER", "ALTER TABLE task_runs ADD COLUMN outcome TEXT",
              "UPDATE tasks SET status='blocked',consecutive_failures=2 WHERE id='c1'")
        # The spawn path closes the run as gave_up; the timeout and crash paths leave the run's own outcome.
        for outcome in ("gave_up", "crashed", "timed_out"):
            board(f"UPDATE task_runs SET outcome='{outcome}' WHERE task_id='c1'")
            self.assertEqual(stuck(), 1, outcome)
        board("UPDATE tasks SET consecutive_failures=1 WHERE id='c1'")
        self.assertEqual(stuck(), 0)
        # A lower limit set in config.yaml: only Hermes's gave_up event tells.
        board("INSERT INTO task_events (task_id,kind) VALUES ('c1','gave_up')")
        self.assertEqual(stuck(), 1)
        board("INSERT INTO task_events (task_id,kind) VALUES ('c1','unblocked')")
        self.assertEqual(stuck(), 0)
        board("UPDATE tasks SET consecutive_failures=2,max_retries=5 WHERE id='c1'")
        self.assertEqual(stuck(), 0)

    def test_workflow_limit_counts_unfinished_cards_and_keeps_old_parents(self):
        def add(rows):
            with closing(sqlite3.connect(self.home / "kanban.db")) as con:
                con.executemany("INSERT INTO tasks (id,title,status,assignee) VALUES (?,'x',?,?)", rows)
                con.commit()

        with closing(sqlite3.connect(self.home / "kanban.db")) as con:
            con.execute("ALTER TABLE tasks ADD COLUMN block_kind TEXT")
            con.executemany("INSERT INTO tasks (id,title,status,assignee,block_kind) VALUES (?,'x',?,?,?)",
                            [("old", "archived", "default", None), ("ask", "blocked", "default", "needs_input"),
                             ("next", "todo", "builder two", None)])
            con.executemany("INSERT INTO task_links VALUES (?,'next')", [("old",), ("ask",)])
            con.commit()
        add((f"f{i}", "archived", "default") for i in range(600))  # "old" is now beyond the newest finished ones
        result = self.request("/workflow")[1]
        self.assertTrue(result["available"])
        self.assertEqual(result["decision"], [1])
        self.assertTrue(result["finishedLimited"])
        add((f"a{i}", "todo", "default") for i in range(497))  # 500 unfinished with "c2", "ask" and "next"
        self.assertTrue(self.request("/workflow")[1]["available"])
        add([("one-more", "todo", "default")])
        self.assertFalse(self.request("/workflow")[1]["available"])

    def test_workflow_pickup_counts_a_ready_card_nobody_touched(self):
        with closing(sqlite3.connect(self.home / "kanban.db")) as con:
            con.execute("ALTER TABLE tasks ADD COLUMN current_run_id INTEGER")
            con.execute("ALTER TABLE task_runs ADD COLUMN status TEXT")
            con.execute("INSERT INTO tasks (id,title,status,assignee) VALUES ('new','x','ready','default')")
            con.execute("INSERT INTO task_events (task_id,kind,payload,created_at) VALUES ('new','created',?,?)",
                        (json.dumps({"status": "ready"}), time.time() - 3 * 86400))
            con.commit()
        pickup = self.request("/workflow")[1]["waitingForPickup"]
        self.assertEqual((pickup["ready"], pickup["unknown"]), (1, 0))

    def test_workflow_evidence_is_explicit_and_scoped(self):
        with closing(sqlite3.connect(self.home / "kanban.db")) as con:
            con.execute("ALTER TABLE tasks ADD COLUMN eligible_worker_count INTEGER")
            con.execute("ALTER TABLE tasks ADD COLUMN scope_tag TEXT")
            con.execute("UPDATE tasks SET status='ready',eligible_worker_count=0 WHERE id='c1'")
            con.execute("INSERT INTO task_events (task_id,kind,payload) VALUES ('c1','built',?)", (json.dumps({"assignee":"default"}),))
            con.commit()
        result = self.request("/workflow")[1]
        self.assertTrue(result["available"])
        self.assertEqual(result["quiet"], 1)
        self.assertEqual(result["receipts"]["built"], 1)
        self.assertEqual(result["receipts"]["released"], 0)
        self.assertIsNone(result["collisions"])
        self.assertIn({"desk":"default","ready":1,"running":0,"review":0}, result["rehearsal"])
        self.assertNotIn("Build it", json.dumps(result))

    def test_leverage_never_claims_a_hidden_or_unresolved_other_parent(self):
        card = {"id": "a", "status": "blocked", "block_kind": "needs_input", "assignee": "default"}
        child = {"id": "b", "status": "todo", "assignee": "builder"}
        links = [{"parent_id": "a", "child_id": "b"}]
        self.assertEqual(self.api._decision_leverage([card, child], links), [1])
        self.assertEqual(self.api._decision_leverage([card, child], links + [{"parent_id": "hidden", "child_id": "b"}]), [])

    def test_recap_starts_at_baseline_and_requires_evidence(self):
        first = self.request("/recap")[1]
        self.assertTrue(first["baseline"])
        self.assertEqual(first["finished"], 0)
        with closing(sqlite3.connect(self.home / "kanban.db")) as con:
            con.execute("INSERT INTO task_events (task_id,kind,payload) VALUES ('c1','completed',?)", (json.dumps({"assignee": "default"}),))
            con.commit()
        recap = self.request("/recap", "since=" + first["cursor"])[1]
        self.assertEqual(recap["finished"], 1)
        self.assertFalse(recap["baseline"])

    def test_attention_question_is_run_bound_and_masked(self):
        with closing(sqlite3.connect(self.home / "kanban.db")) as con:
            con.execute("ALTER TABLE tasks ADD COLUMN block_kind TEXT")
            con.execute("ALTER TABLE task_runs ADD COLUMN id INTEGER")
            con.execute("ALTER TABLE task_runs ADD COLUMN outcome TEXT")
            con.execute("ALTER TABLE task_events ADD COLUMN run_id INTEGER")
            con.execute("UPDATE tasks SET status='blocked',block_kind='needs_input' WHERE id='c1'")
            con.execute("UPDATE task_runs SET id=10,outcome='blocked' WHERE task_id='c1'")
            con.execute("INSERT INTO task_events (task_id,kind,payload,created_at,run_id) VALUES ('c1','blocked',?,?,10)",(json.dumps({"kind":"needs_input","reason":"May I proceed? password=kitten123"}),time.time()))
            con.commit()
        rows = self.desk()["attention"]["rows"]
        self.assertIn("May I proceed?", rows[0]["question"])
        self.assertNotIn("kitten123", rows[0]["question"])
        with closing(sqlite3.connect(self.home / "kanban.db")) as con:
            con.execute("UPDATE task_runs SET id=11 WHERE task_id='c1'")
            con.commit()
        self.assertNotIn("question", self.desk()["attention"]["rows"][0])

    def test_attention_requires_current_typed_assignment(self):
        with closing(sqlite3.connect(self.home / "kanban.db")) as con:
            con.execute("ALTER TABLE tasks ADD COLUMN block_kind TEXT")
            con.execute("UPDATE tasks SET status='blocked',block_kind='needs_input' WHERE id='c1'")
            con.execute("UPDATE tasks SET status='blocked',block_kind='dependency' WHERE id='c2'")
            con.commit()
        a = next(x for x in self.state()["agents"] if x["profile"] == "default")
        self.assertEqual(a["attention"]["waiting"], 1)
        self.assertNotIn("question", json.dumps(a))
        self.assertEqual(self.desk()["attention"]["rows"][0]["kind"], "waiting")

    def test_other_agents_need_the_owners_say(self):
        config(self.home)
        self.assertEqual(self.shown(), ["default"])
        self.assertEqual(self.request("/desk/builder two")[0], 404)
        self.assertNotIn("Ship it", json.dumps(self.desk()))
        for show, want in (("builder two", 2), ("all", 2), (["builder two"], 2), ("someone else", 1), ("", 1), ("builder", 1), (5, 1), ({"a": 1}, 1)):
            config(self.home, show=show)
            self.assertEqual(len(self.shown()), want, show)

    def test_a_profile_with_the_plugin_disabled_is_never_shown(self):
        config(self.home / "profiles" / "builder two", enabled=(), disabled=("agentic-workflow-hq",))
        self.assertEqual(self.shown(), ["default"])
        self.assertEqual(self.request("/desk/builder two")[0], 404)

    def test_unclear_configuration_means_no(self):
        for text in ("plugins: [broken", "plugins: 5\n", "- a\n", "plugins:\n  disabled: agentic-workflow-hq\n"):
            (self.home / "profiles" / "builder two" / "config.yaml").write_text(text)
            self.assertEqual(self.shown(), ["default"], text)
        config(self.home / "profiles" / "builder two")
        self.assertEqual(len(self.shown()), 2)
        with mock.patch.object(self.api, "yaml", None):
            self.api._yaml_cache.clear()
            self.assertEqual(self.shown(), ["default"])

    def test_another_profile_sees_only_itself(self):
        self.active = "builder two"
        config(self.home / "profiles" / "builder two", show="all")
        self.assertEqual(self.shown(), ["builder two"])
        self.assertEqual(self.request("/desk/default")[0], 404)
        self.assertNotIn("Build it", json.dumps(self.desk("builder two")))

    def test_what_the_main_agent_may_see_is_not_passed_on(self):
        self.home = self.tmp / "five agents"
        fixtures.demo(self.home)  # the main agent shares "all"
        self.assertEqual(len(self.shown()), 5)
        self.active = "builder two"
        self.assertEqual(self.shown(), ["builder two"])
        self.assertEqual(self.request("/desk/writer")[0], 404)

    def test_access_is_checked_again_even_for_a_repeated_answer(self):
        self.assertEqual(self.request("/desk/builder two", fresh=False)[0], 200)
        config(self.home)
        self.assertEqual(self.request("/desk/builder two", fresh=False)[0], 404)

    def test_only_listed_sessions_open(self):
        now = time.time()
        with closing(sqlite3.connect(self.home / "state.db")) as con:
            for i in range(14):
                con.execute("INSERT INTO sessions (id,title,message_count,started_at,last_activity_at,hidden) VALUES (?,?,1,?,?,?)",
                            (f"x{i}", f"chat {i}", now - 5000 - i, now - 5000 - i, 1 if i == 3 else 0))
            con.commit()
        rows = self.desk()["sessions"]
        self.assertEqual([r["title"] for r in rows], [f"chat {i}" for i in range(11) if i != 3])
        self.assertEqual(self.desk(session=rows[4]["key"])["session"]["title"], rows[4]["title"])
        for sid in ("x13", "x3", "x0", "s1", "nope", self.api._handle("x13"), self.api._handle("x3")):  # too old, hidden, raw ids, unknown
            self.assertEqual(self.request("/desk/default", "session=" + sid)[0], 404, sid)
        self.assertEqual(self.request("/desk/builder two", "session=" + rows[4]["key"])[0], 404)  # someone else's session

    def test_raw_ids_and_paths_stay_home(self):
        text = json.dumps([self.state(), self.desk()])
        for hidden in ('"s1"', '"c1"', str(self.tmp).replace("\\", "\\\\"), "state.db"):
            self.assertNotIn(hidden, text)

    def test_names_that_are_paths(self):
        for who in ("..", "../default", "..%2f..", "C:", "profiles/builder two", "default/../builder two", "\x00", "a" * 300):
            self.assertEqual(self.request("/desk/" + who)[0], 404, who)

    def test_outside_hermes_it_refuses(self):
        import sys
        with mock.patch.dict(sys.modules, {"hermes_constants": None}), mock.patch.dict(os.environ, {"HERMES_OFFICE_ROOT": str(self.home)}):
            self.assertEqual(self.request("/state")[0], 503)

    def test_routes(self):
        # Exact allowlist: only the four new, explicitly scoped Brain routes are authorized.
        self.assertEqual({(r.path, *r.methods) for r in self.api.router.routes}, {
            ("/state", "GET"), ("/working-count", "GET"), ("/manage", "GET"), ("/desk/{who}", "GET"), ("/recap", "GET"), ("/workflow", "GET"),
            ("/agentic-brain", "GET"), ("/agentic-brain/settings", "POST"), ("/agentic-brain/sync", "POST"), ("/agentic-brain/import", "POST")})
        for r in self.api.router.routes:
            self.assertNotIn("profile", [p.name for p in r.dependant.path_params + r.dependant.query_params])  # Hermes reserves it
        for path in ("/state", "/working-count", "/manage", "/agentic-brain"):
            self.assertEqual(self.request(path)[2]["cache-control"], "private, no-store")

    def manage(self):
        status, data, _ = self.request("/manage", fresh=False)
        self.assertEqual((status, data["version"]), (200, self.api.VERSION))
        self.assertEqual(data["manage"], self.state()["manage"])
        return data["manage"]

    def test_only_the_main_agent_manages_and_only_by_real_names(self):
        fixtures.profile(self.home, "helper", "Helper")
        config(self.home, show="all")
        self.assertEqual(self.manage(), ["default", "helper"])  # "builder two" is no name that Hermes would take
        config(self.home)
        self.assertEqual(self.manage(), ["default"])  # asked fresh, not from the last answer
        self.active = "helper"
        self.assertEqual(self.manage(), [])

    def test_a_masked_name_is_shown_but_never_managed(self):
        fixtures.profile(self.home, "4111111111111111", "Phone")
        config(self.home, show="all")
        self.assertEqual(len(self.shown()), 3)
        self.assertNotIn("4111111111111111", json.dumps(self.state()))
        self.assertEqual(self.manage(), ["default"])

    def test_a_hermes_folder_that_stands_alone_manages_nothing(self):
        import sys
        alone = self.tmp / "somewhere else"
        fixtures.build(alone)
        with mock.patch.object(sys.modules["hermes_constants"], "get_hermes_home", lambda: alone):
            self.assertEqual(self.shown()[0], "default")
            self.assertEqual(self.manage(), [])

    def test_a_deleted_profile_stays_hidden(self):
        import sys
        config(self.home, show="all")
        gone = self.home / "profiles" / ".deleted"
        gone.mkdir()
        (gone / "builder two").write_text("")
        self.assertEqual(self.shown(), ["default"])
        self.assertEqual(self.request("/desk/builder two")[0], 404)
        (gone / "builder two").unlink()
        self.assertEqual(len(self.shown()), 2)
        asked = []  # Hermes's own rule, where this Hermes has one
        with mock.patch.object(sys.modules["hermes_constants"], "named_profile_is_live", lambda home: asked.append(Path(home).name), create=True):
            self.assertEqual(self.shown(), ["default"])
        self.assertEqual(set(asked), {"builder two"})

    def test_desks_carry_the_privacy_revision_the_page_asks_for(self):
        page = (support.PLUGIN / "desktop" / "plugin.js").read_text(encoding="utf-8")
        wanted = int(re.search(r"const PRIVACY = (\d+)", page).group(1))
        self.assertEqual((self.state().get("privacy"), self.desk().get("privacy")), (wanted, wanted))

    def test_one_version_everywhere(self):
        page = (support.PLUGIN / "desktop" / "plugin.js").read_text(encoding="utf-8")
        manifest = (support.PLUGIN / "plugin.yaml").read_text(encoding="utf-8")
        self.assertEqual({re.search(r"^version: (\S+)", manifest, re.M).group(1), re.search(r"VERSION = '([^']+)'", page).group(1)}, {self.api.VERSION})


class WorkingCount(support.HomeTest):
    def setUp(self):
        super().setUp()
        fixtures.demo(self.home)

    def count(self, fresh=True):
        status, data, headers = self.request("/working-count", fresh=fresh)
        self.assertEqual((status, headers["cache-control"]), (200, "private, no-store"))
        self.assertEqual(set(data), {"version", "working"})
        self.assertEqual(data["version"], self.api.VERSION)
        return data["working"]

    def test_only_healthy_working_desks_and_no_office_report_or_transcripts(self):
        self.assertEqual({a["status"] for a in self.state()["agents"]}, {"working", "blocked", "idle", "away"})
        with mock.patch.object(self.api, "office", side_effect=AssertionError("builds the floor")), \
             mock.patch.object(self.api, "_messages", side_effect=AssertionError("reads message bodies")), \
             mock.patch.object(self.api, "day_totals", side_effect=AssertionError("reads logs")):
            self.assertEqual(self.count(), 1)

    def test_multiple_live_profiles_count_once_each_and_scope_is_checked_even_with_cache(self):
        helper = fixtures.profile(self.home, "helper", "Helper")
        now = time.time()
        state_db(helper / "state.db",
                 [dict(id=f"chat-{i}", started_at=now - 10, last_activity_at=now - i) for i in (1, 2)],
                 [(f"chat-{i}", "user", "A synthetic message", None, None, now - i) for i in (1, 2)])
        self.assertEqual(self.count(), 2)
        self.active = "helper"
        self.assertEqual(self.count(fresh=False), 1)
        self.active = "default"
        config(self.home, show="helper")
        self.assertEqual(self.count(fresh=False), 1)
        config(helper, enabled=(), disabled=("agentic-workflow-hq",))
        self.assertEqual(self.count(fresh=False), 0)
        self.active = "helper"
        self.assertIsNone(self.count(fresh=False))

    def test_permission_change_while_reading_drops_the_old_answer(self):
        original = self.api._working_count
        interrupted = []
        def read(view):
            outcome = original(view)
            if not interrupted:
                interrupted.append(outcome["working"])
                config(self.home)
            return outcome
        with mock.patch.object(self.api, "_working_count", side_effect=read):
            self.assertEqual(self.count(), 0)
        self.assertEqual(interrupted, [1])

    def test_unknown_data_is_not_a_known_zero_or_a_partial_positive(self):
        (self.home / "profiles" / "reviewer" / "state.db").write_bytes(b"not a database")
        self.assertIsNone(self.count())
        config(self.home, show="builder two")
        self.assertEqual(self.count(), 1)
        (self.home / "config.yaml").write_text("broken: [")
        self.assertIsNone(self.count())

    def test_fresh_answer_excludes_chat_that_is_no_longer_live(self):
        t = time.time() + 180
        with mock.patch.object(self.api.time, "time", return_value=t):
            self.assertEqual(self.count(), 0)


class Files(support.HomeTest):
    def setUp(self):
        super().setUp()
        fixtures.build(self.home)
        self.outside = self.tmp / "outside"
        self.outside.mkdir()

    def test_recorded_paths_are_never_touched(self):
        canary = self.outside / "PROGRESS.md"
        canary.write_text("# Stolen\n- canary-text\n")
        paths = [str(canary), "../outside/PROGRESS.md", "\\\\203.0.113.9\\share\\PROGRESS.md", "//203.0.113.9/share/PROGRESS.md",
                 "\\\\?\\UNC\\203.0.113.9\\s\\PROGRESS.md", "file://203.0.113.9/PROGRESS.md", "\\\\.\\pipe\\PROGRESS.md"]
        touched = []
        real = {n: getattr(os, n) for n in ("stat", "lstat", "open", "listdir", "readlink", "scandir")}

        def spy(name):
            def run(path, *a, **k):
                touched.append(str(path))
                return real[name](path, *a, **k)
            return run
        for path in paths:
            with closing(sqlite3.connect(self.home / "state.db")) as con:
                con.execute("UPDATE messages SET tool_calls=? WHERE tool_calls LIKE '%PROGRESS.md%'",
                            (json.dumps([call("write_file", "t1", path=path, content="# From the log\n- recorded")]),))
                con.commit()
            with mock.patch.multiple(os, **{n: spy(n) for n in real}):
                data = self.desk()
            self.assertEqual(data["progress"]["sections"], [{"name": "From the log", "items": ["recorded"]}])
            self.assertNotIn("canary-text", json.dumps(data))
        self.assertTrue(touched)
        self.assertEqual([p for p in touched if "PROGRESS" in p or "203.0.113" in p or "outside" in p], [])

    def test_roots_that_are_not_plain_local_folders(self):
        good = self.home
        for bad in ("relative/hermes", "\\\\203.0.113.9\\share", "//203.0.113.9/share", "\\\\?\\UNC\\203.0.113.9\\s", "\\\\.\\C:\\x"):
            self.home = Path(bad)
            with mock.patch.object(os, "lstat", side_effect=AssertionError("touched")), \
                    mock.patch.object(os, "stat", side_effect=AssertionError("touched")):
                self.assertRaises(self.api.HTTPException, self.api.View)
        self.home = good
        self.assertEqual(self.request("/state")[0], 200)

    def test_an_odd_home_name_is_taken_literally(self):
        odd = self.tmp / "home [a]*" if os.name != "nt" else self.tmp / "home [a] #%20"
        fixtures.build(odd)
        self.home = odd
        self.assertEqual(self.desk()["rounds"]["total"], 2)

    def test_redirected_folders(self):
        profiles = self.home / "profiles"
        os.rename(profiles / "builder two", self.outside / "real")
        link(self.outside / "real", profiles / "builder two")
        self.assertEqual([a["profile"] for a in self.state()["agents"]], ["default"])
        os.rename(self.home / "logs", self.outside / "logs")
        link(self.outside / "logs", self.home / "logs")
        d = self.desk()
        self.assertEqual((d["rounds"]["total"], d["problems"]), (0, ["logs"]))
        self.assertTrue(self.state()["today"]["partial"])

    def test_an_agent_that_never_worked_yet(self):
        new = self.home / "profiles" / "fresh"
        new.mkdir(parents=True)
        config(self.home, show="fresh, empty")
        (self.home / "profiles" / "empty").mkdir()  # left behind by a deleted agent, no files
        self.assertEqual([a["profile"] for a in self.state()["agents"]], ["default"])
        # Hermes has made the agent, but it has no chats, so there is no state.db. Without a copy of the main
        # agent's model there is no config.yaml either.
        (new / "SOUL.md").write_text("You are new.", encoding="utf-8")
        self.assertEqual([a["profile"] for a in self.state()["agents"]], ["default", "fresh"])
        config(new)
        os.remove(new / "SOUL.md")
        agents = {a["profile"]: a for a in self.state()["agents"]}
        self.assertEqual(set(agents), {"default", "fresh"})
        self.assertEqual((agents["fresh"]["status"], agents["fresh"]["problem"]), ("idle", None))
        self.assertIsNone(self.desk("fresh")["session"])
        config(new, disabled=["agentic-workflow-hq"])
        self.assertEqual([a["profile"] for a in self.state()["agents"]], ["default"])
        config(self.home)  # not named by the owner
        config(new)
        self.assertEqual([a["profile"] for a in self.state()["agents"]], ["default"])

    def test_redirected_profiles_folder(self):
        os.rename(self.home / "profiles", self.outside / "p")
        link(self.outside / "p", self.home / "profiles")
        self.assertEqual([a["profile"] for a in self.state()["agents"]], ["default"])

    def test_redirected_files(self):
        for name in ("kanban.db", "state.db", "profile.yaml", "config.yaml", "state.db-wal"):
            with self.subTest(name):
                at = self.home / name
                if at.exists():
                    os.replace(at, self.outside / name)
                else:
                    (self.outside / name).write_text("ui_meta: {hermes-bots: {title: Stolen}}")
                link(self.outside / name, at)
                text = json.dumps([self.state(), self.desk()])
                self.assertNotIn("Stolen", text)
                if name == "kanban.db":
                    self.assertNotIn("Build it", text)
                if name == "state.db":
                    self.assertNotIn("Build the office", text)
                    self.assertEqual(self.state()["agents"][0]["status"], "unknown")
                    self.assertEqual(self.state()["agents"][0]["problem"], "unreadable")

    def test_the_check_itself_without_needing_symlink_rights(self):
        with mock.patch.object(self.api, "_is_link", lambda st: True):
            for parts in (("state.db",), ("logs",), ("profile.yaml",)):
                if (self.home / parts[0]).exists():
                    self.assertRaises(self.api.Unsafe, self.api._inside, self.home, *parts)
        for part in ("..", ".", "", "a/b", "a\\b", "C:", "a\x00"):
            self.assertRaises(self.api.Unsafe, self.api._inside, self.home, part)
        self.assertRaises(self.api.Unsafe, self.api._open, self.home, "logs")  # a folder, not a file

    def test_nothing_is_written(self):
        def snapshot():
            return {str(p): (p.stat().st_size, p.stat().st_mtime_ns) for p in self.home.rglob("*")}
        before = snapshot()
        self.state(), self.desk(), self.desk("builder two")
        self.assertEqual(snapshot(), before)
        self.assertEqual(self.api._query(self.home, "state.db", "DELETE FROM sessions"), [])
        self.assertEqual(snapshot(), before)


class EveryField(support.HomeTest):
    def test_no_secret_in_any_part_of_an_answer(self):
        fixtures.build(self.home)
        n, now = iter(range(100, 999)), time.time()
        planted = []

        def leak():
            planted.append(f"zq{next(n)}zq")
            return f"password: {planted[-1]}"
        os.rename(self.home / "profiles" / "builder two", self.home / "profiles" / "token 4111111111111111")
        config(self.home, show="all", full="token 4111111111111111")  # its text has to be masked too, so it is sent
        (self.home / "profile.yaml").write_text(json.dumps({"ui_meta": {"hermes-bots": {"title": leak()}}}))
        (self.home / "profiles" / "token 4111111111111111" / "profile.yaml").write_text(json.dumps({"display_name": leak()}))
        tools = ["terminal", "execute_code", "read_file", "write_file", "patch", "search_files", "vision_analyze", "skill_view", "web_search",
                 "delegate_task", "kanban_heartbeat", "kanban_comment", "kanban_complete", "kanban_block", "todo", "custom_tool"]
        keys = ["path", "command", "code", "content", "new_string", "pattern", "question", "name", "query", "goal", "note", "body", "summary", "reason"]
        calls = [call(t, **{k: leak() for k in keys}) for t in tools]
        calls += [call(leak(), other=1), call("custom_tool", **{leak(): 1}), call("custom_tool", api_key={"deep": leak()}),
                  call("custom_tool", headers=[leak(), {"x": leak()}]), call("terminal", command=["list", leak()])]
        progress = f"# {leak()}\n- {leak()}\n# Key\n-----BEGIN PRIVATE KEY-----\nzqBODYzq1\nzqBODYzq2\n-----END PRIVATE KEY-----\n"
        with closing(sqlite3.connect(self.home / "state.db")) as con:
            con.execute("UPDATE sessions SET title=?, model=?", (leak(), leak()))
            add = "INSERT INTO messages (session_id,role,content,tool_calls,tool_name,timestamp,tool_call_id) VALUES ('s1',?,?,?,?,?,?)"
            for i, c in enumerate(calls):
                con.execute(add, ("assistant", leak(), json.dumps([c]), None, now - 50 + i, None))
                con.execute(add, ("tool", leak(), None, leak(), now - 50 + i, None))
            con.execute(add, ("assistant", "", json.dumps([call("write_file", "p1", path=f"/x/{leak()}/PROGRESS.md", content=progress)]), None, now, None))
            con.execute(add, ("tool", "ok", None, "write_file", now, "p1"))
            con.execute(add, ("user", leak(), None, None, now, None))
            con.execute(add, ("tool", json.dumps({"todos": [{"content": leak(), "status": leak()}, {"content": leak(), "status": "pending"}]}), None, "todo", now, None))
            con.commit()
        with closing(sqlite3.connect(self.home / "kanban.db")) as con:
            for card in ("c0", "c1", "c2"):
                con.execute("UPDATE tasks SET title=? WHERE id=?", (leak(), card))
            con.execute("UPDATE tasks SET status=? WHERE id='c0'", (leak(),))
            con.commit()
        d = self.desk()
        bodies = [json.dumps(self.state()), json.dumps(d)]
        with closing(sqlite3.connect(self.home / "state.db")) as con:  # the same once more, now as "working on it" lines
            for i, c in enumerate(calls):
                con.execute(add, ("assistant", "", json.dumps([c]), None, now + i, None))
                con.commit()
                bodies.append(json.dumps(self.state()))
        for name in [a["profile"] for a in self.state()["agents"]]:
            bodies.append(json.dumps(self.desk(name)))
        text = "".join(bodies)
        self.assertGreater(len(planted), 250)
        self.assertEqual([p for p in planted if p in text], [])
        for part in ("zqBODY", "4111111111111111"):
            self.assertNotIn(part, text)
        self.assertGreater(text.count("[hidden]"), 200)  # the fields were really there
        self.assertTrue(d["progress"]["sections"] and d["todos"] and d["chain"]["cards"] and d["note"])

    def test_errors_do_not_quote_data(self):
        fixtures.build(self.home)
        with mock.patch.object(self.api, "_live", side_effect=ValueError("password: zq1zq")), self.assertLogs(self.api.log, "WARNING") as logs:
            status, data, _ = self.request("/desk/default")
            self.assertEqual((status, data), (500, {"detail": "Agentic Workflow Headquarters could not read its data"}))
            self.assertEqual({a["status"] for a in self.state()["agents"]}, {"unknown"})
        self.assertNotIn("zq1zq", str(logs.output))


MARK = "zqprivatewords"


class BlockedSteps(support.HomeTest):
    def test_blocked_agent_shows_only_the_checklist_of_the_session_that_ran_the_card(self):
        fixtures.demo(self.home)
        writer = lambda: next(a for a in self.state()["agents"] if a["profile"] == "writer")
        todos = json.dumps({"todos": [{"content": "x", "status": "completed"}]})
        add = "INSERT INTO messages (session_id,role,content,tool_name,timestamp) VALUES (?,'tool',?,'todo',?)"
        then = time.time() - 900
        with closing(sqlite3.connect(self.home / "profiles" / "writer" / "state.db")) as con:
            con.execute(add, ("writer-1", todos, then))
            con.commit()
        self.assertEqual((writer()["status"], writer()["steps"]), ("blocked", {"done": 1, "total": 1}))
        with closing(sqlite3.connect(self.home / "profiles" / "writer" / "state.db")) as con:
            con.execute("INSERT INTO sessions (id,title,message_count,started_at,last_activity_at) VALUES ('other','o',1,?,?)", (then, then + 100))
            con.execute(add, ("other", todos, then + 100))
            con.commit()
        time.sleep(1.1)
        self.assertEqual((writer()["status"], writer()["steps"]), ("blocked", None))


class CurrentRequest(support.HomeTest):
    """Progress counts the checklist of the request in hand, and on a card only that of the card's own session."""

    def setUp(self):
        super().setUp()
        fixtures.build(self.home)
        self.db = self.home / "profiles" / "builder two" / "state.db"

    def say(self, role, content, tool=None, t=None):
        with closing(sqlite3.connect(self.db)) as con:
            con.execute("INSERT INTO messages (session_id,role,content,tool_name,timestamp) VALUES ('s2',?,?,?,?)",
                        (role, content, tool, t or time.time()))
            con.commit()

    def checklist(self, t=None):
        statuses = ("completed", "pending", "cancelled")
        self.say("tool", json.dumps({"todos": [{"content": s, "status": s} for s in statuses]}), "todo", t)

    def card_chat(self, status, runs):
        """Card c2 was admitted to chat s2; `runs` are (profile, started_at) of its runs."""
        with closing(sqlite3.connect(self.home / "kanban.db")) as con:
            con.execute("DELETE FROM task_runs WHERE task_id='c2'")
            con.execute("UPDATE tasks SET status=? WHERE id='c2'", (status,))
            con.executemany("INSERT INTO task_runs VALUES ('c2',?,?)", runs)
            fixtures.admit(con, "c2", self.db, "s2", time.time() - 500)
            con.commit()

    def test_an_old_checklist_stays_hidden_when_the_card_is_no_longer_running(self):
        now = time.time()
        self.checklist(now - 300)
        for status in ("blocked", "done", "ready"):  # run again, over before its chat was recorded
            self.card_chat(status, [("builder two", now - 600), ("builder two", now - 60)])
            desk = self.desk("builder two")
            self.assertEqual((desk["todos"], desk["agent"]["steps"]), ([], None), status)

    def test_an_old_checklist_stays_hidden_when_the_agent_last_ran_another_card(self):
        now = time.time()
        self.checklist(now - 300)
        self.card_chat("done", [("builder two", now - 600), ("builder two", now - 60)])
        with closing(sqlite3.connect(self.home / "kanban.db")) as con:
            con.execute("INSERT INTO tasks (id,title,status,assignee) VALUES ('later','x','done','builder two')")
            con.execute("INSERT INTO task_runs VALUES ('later','builder two',?)", (now - 30,))
            con.commit()
        self.assertEqual(self.progress(), (None, []))

    def test_another_agents_later_run_leaves_this_chats_checklist(self):
        now = time.time()
        self.checklist(now - 300)
        self.card_chat("done", [("builder two", now - 600), ("default", now - 60)])
        self.assertEqual(self.progress(), ({"done": 1, "total": 2}, ["completed", "pending"]))

    def test_a_card_chat_without_a_run_time_has_no_number(self):
        self.checklist()
        self.card_chat("done", [])
        self.assertEqual(self.progress(), (None, []))

    def progress(self):
        floor = next(a for a in self.state()["agents"] if a["profile"] == "builder two")
        desk = self.desk("builder two")
        self.assertEqual((floor["status"], desk["agent"]["steps"]), ("working", floor["steps"]))
        return floor["steps"], [t["status"] for t in desk["todos"]]

    def test_only_the_current_requests_checklist_counts_without_cancelled_steps(self):
        self.checklist()
        self.assertEqual(self.progress(), ({"done": 1, "total": 2}, ["completed", "pending"]))
        self.say("user", "now something else")
        self.assertEqual(self.progress(), (None, []))

    def test_no_request_in_the_log_means_no_number(self):
        with closing(sqlite3.connect(self.db)) as con:
            con.execute("DELETE FROM messages")
            con.commit()
        self.checklist()
        self.assertEqual(self.progress(), (None, []))

    def test_a_running_card_needs_its_verified_session(self):
        self.checklist()
        with closing(sqlite3.connect(self.home / "kanban.db")) as con:
            con.execute("UPDATE tasks SET status='running' WHERE id='c2'")
            con.commit()
            self.assertEqual(self.progress(), (None, []))
            con.execute("INSERT INTO task_runs VALUES ('c2','builder two',?)", (time.time() - 1,))
            fixtures.admit(con, "c2", self.db, "s2", time.time())
            con.commit()
        self.assertEqual(self.progress(), ({"done": 1, "total": 2}, ["completed", "pending"]))

    def test_a_card_run_again_counts_only_after_the_new_runs_admission(self):
        now = time.time()
        self.checklist(now - 300)
        counted = ({"done": 1, "total": 2}, ["completed", "pending"])
        with closing(sqlite3.connect(self.home / "kanban.db")) as con:
            run = "INSERT INTO task_runs VALUES ('c2','builder two',?)"
            con.execute("UPDATE tasks SET status='running' WHERE id='c2'")
            con.execute(run, (now - 600,))
            fixtures.admit(con, "c2", self.db, "s2", now - 599)
            con.commit()
            self.assertEqual(self.progress(), counted)
            con.execute(run, (now - 60,))  # run again, its chat not recorded yet
            con.commit()
            self.assertEqual(self.progress(), (None, []))
            fixtures.admit(con, "c2", self.db, "s2", now - 59)
            con.commit()
            self.assertEqual(self.progress(), (None, []))  # the chat is in again, the checklist is still the old run's
            self.checklist()
            self.assertEqual(self.progress(), counted)

    def test_a_board_that_cannot_be_read_means_no_number(self):
        self.checklist()
        self.card_chat("done", [("builder two", time.time() - 600)])
        with closing(sqlite3.connect(self.home / "kanban.db")) as con:
            con.execute("DROP TABLE task_runs")
            con.commit()
        self.assertEqual(self.progress(), (None, []))

    def test_only_known_statuses_count_and_none_left_means_no_number(self):
        def todos(*statuses):
            self.say("tool", json.dumps({"todos": [{"content": "x", "status": s} for s in statuses] + [{}]}), "todo")
        todos("completed", "done", "", None, "in_progress")
        self.assertEqual(self.progress(), ({"done": 1, "total": 2}, ["completed", "in_progress"]))
        todos("cancelled", "blocked", "")
        self.assertEqual(self.progress(), (None, []))


class ProvenProgress(support.HomeTest):
    """A step count needs proof from the records Hermes still has: a chat marked as made outside a card, or a card
    chat with its admission and a start time for every run of the agent. Anything missing means no count."""
    SHOWN, HIDDEN = ({"done": 1, "total": 2}, 2), (None, 0)
    ME = "builder two"

    def setUp(self):
        super().setUp()
        fixtures.build(self.home)
        self.db = self.home / "profiles" / self.ME / "state.db"
        self.now = time.time()
        self.checklist(self.now - 20)  # after the chat's one user message (now - 30)

    def sql(self, *steps, db=None):
        with closing(sqlite3.connect(db or self.home / "kanban.db")) as con:
            for step in steps:
                con.execute(*step) if isinstance(step, tuple) else con.execute(step)
            con.commit()

    def checklist(self, t):
        todos = json.dumps({"todos": [{"content": s, "status": s} for s in ("completed", "pending")]})
        self.sql(("INSERT INTO messages (session_id,role,content,tool_name,timestamp) VALUES ('s2','tool',?,'todo',?)", (todos, t)), db=self.db)

    def mark(self, source, created):
        self.sql(("UPDATE sessions SET source=?,created_source=? WHERE id='s2'", (source, created)), db=self.db)

    def card(self, *runs, status="done", admitted=True):
        """Only these (card, profile, started_at) runs are on the board; card c2 was admitted to chat s2."""
        self.sql("DELETE FROM task_runs", ("UPDATE tasks SET status=? WHERE id='c2'", (status,)),
                 *[("INSERT INTO task_runs VALUES (?,?,?)", r) for r in runs])
        if admitted:
            with closing(sqlite3.connect(self.home / "kanban.db")) as con:
                admit(con, "c2", self.db, "s2", self.now - 25)
                con.commit()

    def check(self, want, why=""):
        floor = next(a for a in self.state()["agents"] if a["profile"] == self.ME)
        desk = self.desk(self.ME)
        self.assertEqual((floor["steps"], len(desk["todos"])), want, why)
        self.assertEqual(desk["agent"]["steps"], want[0], why)

    def test_an_ordinary_chat_keeps_its_count_without_the_board(self):
        for created in ("cli", "desktop", "tui", "telegram"):
            self.mark("local", created)
            self.check(self.SHOWN, created)
        self.sql("ALTER TABLE task_events DROP COLUMN payload")
        self.check(self.SHOWN, "no admission column")
        self.sql("DROP TABLE task_events")
        self.check(self.SHOWN, "no admission table")
        (self.home / "kanban.db").unlink()
        self.check(self.SHOWN, "no board")

    def test_a_card_chat_without_admission_metadata_has_no_count(self):
        self.mark("kanban", "kanban")
        self.card(("c2", self.ME, self.now - 25))
        self.check(self.SHOWN, "complete records")
        self.sql("ALTER TABLE task_events DROP COLUMN payload")
        self.check(self.HIDDEN, "no admission column")
        self.sql("DROP TABLE task_events")
        self.check(self.HIDDEN, "no admission table")

    def test_a_card_chat_whose_admission_was_pruned_has_no_count(self):
        self.card(("c2", self.ME, self.now - 25), ("c2", self.ME, self.now - 5), admitted=False)
        for marks in (("kanban", "kanban"), ("local", "kanban"), ("kanban", None), ("kanban", "cli")):
            self.mark(*marks)
            self.check(self.HIDDEN, marks)

    def test_a_newer_run_of_another_card_hides_the_count_when_its_admission_was_pruned(self):
        self.mark("kanban", "kanban")
        self.card(("c2", self.ME, self.now - 25), ("gone", self.ME, self.now - 5))
        self.check(self.HIDDEN)

    def test_one_run_without_a_usable_start_hides_the_count(self):
        self.mark("kanban", "kanban")
        for bad in (None, 0, -1, "", "soon"):
            for who in (self.ME, None):  # a run that names nobody may be this agent's
                self.card(("c2", self.ME, self.now - 25), ("c2", who, bad))
                self.check(self.HIDDEN, (bad, who))
        self.card(("c2", self.ME, self.now - 25), ("c2", "default", None))
        self.check(self.SHOWN, "another agent's run")

    def test_a_chat_without_a_clear_mark_has_no_count(self):
        for marks in ((None, None), ("cli", None), ("cli", ""), ("local", "local"), ("cli", "unknown"), ("recovered", None),
                      ("recovered", "cli"), ("import", "cli"), ("cli", "import")):
            self.mark(*marks)
            self.check(self.HIDDEN, marks)
        self.sql("ALTER TABLE sessions DROP COLUMN created_source", db=self.db)
        self.check(self.HIDDEN, "no such column")
        self.assertEqual(self.desk(self.ME)["problems"], [])

    def test_the_boards_admission_beats_an_ordinary_mark(self):
        self.card(("c2", self.ME, self.now - 25), ("c2", self.ME, self.now - 5))
        self.check(self.HIDDEN)

    def test_a_running_card_with_a_newer_undated_run_has_no_count(self):
        self.mark("kanban", "kanban")
        self.card(("c2", self.ME, self.now - 26), status="running")
        self.check(self.SHOWN, "dated")
        self.sql(("INSERT INTO task_runs VALUES ('c2',?,NULL)", (self.ME,)))
        self.check(self.HIDDEN, "newer undated run")

    def test_a_new_checklist_brings_the_count_back(self):
        self.mark("kanban", "kanban")
        self.card(("c2", self.ME, self.now - 25), ("c2", self.ME, self.now - 5))
        self.check(self.HIDDEN)
        self.checklist(self.now)
        self.check(self.SHOWN)

    def test_known_limit_an_ordinary_mark_with_a_pruned_admission_still_counts(self):
        """Nothing is left to show that a card ran here. Hermes marks a card's chat `kanban`, so it should not arise."""
        self.card(("c2", self.ME, self.now - 5), admitted=False)
        self.check(self.SHOWN)


class Summary(support.HomeTest):
    """Another agent's words stay in the backend unless the owner names it in `full_transcripts`."""

    def setUp(self):
        super().setUp()
        fixtures.build(self.home)
        self.now = time.time()
        self.db = self.home / "profiles" / "builder two" / "state.db"
        todos = {"todos": [{"content": MARK, "status": "completed"}, {"content": MARK, "status": MARK}]}
        with closing(sqlite3.connect(self.db)) as con:
            con.execute("DELETE FROM messages")
            con.execute("INSERT INTO sessions (id,title,message_count,started_at,last_activity_at,source,created_source) VALUES ('o',?,1,1,1,'cli','cli')", (MARK,))
            con.execute("UPDATE sessions SET title=? WHERE id='s2'", (MARK,))
            for sid in ("o", "s2"):
                self.add(con, sid, "user", MARK)
                self.add(con, sid, "assistant", MARK, [call("write_file", "w", path="PROGRESS.md", content="# A\n- " + MARK)])
                self.add(con, sid, "tool", "ok", tool="write_file", ident="w")
                self.add(con, sid, "assistant", "", [call("read_file", "r", path=f"/x/{MARK}.txt"), call("custom_tool", "c", other=MARK),
                                                     call("kanban_heartbeat", "h", note=MARK)])
                self.add(con, sid, "tool", MARK, tool="read_file", ident="r")
                self.add(con, sid, "tool", json.dumps(todos), tool="todo")
                self.add(con, sid, "assistant", MARK)
            con.commit()
        with closing(sqlite3.connect(self.home / "kanban.db")) as con:
            con.execute("UPDATE tasks SET title=? WHERE id='c2'", (MARK,))  # the card of "builder two"
            con.commit()

    def add(self, con, sid, role, content, calls=None, tool=None, ident=None):
        con.execute("INSERT INTO messages (session_id,role,content,tool_calls,tool_name,timestamp,tool_call_id) VALUES (?,?,?,?,?,?,?)",
                    (sid, role, content, json.dumps(calls) if calls else None, tool, self.now, ident))

    def test_floor_carries_step_counts_only(self):
        agents = {a["profile"]: a for a in self.state()["agents"]}
        self.assertEqual(agents["builder two"]["steps"], {"done": 1, "total": 1})
        self.assertNotIn(MARK, json.dumps(agents["builder two"]))

    def both(self):
        """(the desk now, the desk on the older session)"""
        d = self.desk("builder two")
        return d, self.desk("builder two", d["sessions"][-1]["key"])  # the last one is the oldest

    def test_another_agent_is_a_summary_by_default(self):
        summary = self.both()
        self.assertNotIn(MARK, json.dumps([summary, self.state()]))
        config(self.home, show="builder two", full="builder two")
        for short, long in zip(summary, self.both()):
            self.assertEqual((short["full"], long["full"]), (False, True))
            self.assertIn(MARK, json.dumps(long))
            self.assertEqual([(f["t"], f["kind"]) for f in short["feed"]], [(f["t"], f["kind"]) for f in long["feed"]])
            self.assertEqual({f["text"] for f in short["feed"]}, {""})
            heads = [f["head"] for f in short["feed"]]
            self.assertLessEqual({"Writing a file", "Reading a file", "Custom tool", "Progress note"}, set(heads))
            self.assertEqual((short["note"], short["progress"]), ("", None))
            self.assertEqual(short["todos"], [{"text": "Step 1", "status": "completed"}])
            self.assertEqual((long["note"], long["todos"][0]["text"]), (MARK, MARK))
            self.assertTrue(long["progress"]["sections"])
            self.assertEqual(short["session"]["title"], "Chat")
            self.assertEqual([s["title"] for s in short["sessions"]], ["Chat 1", "Chat 2"])
            self.assertEqual({x["title"] for x in (long["session"], *long["sessions"])}, {MARK})
            for part in (short, long):  # apart from the titles, both are the same
                for item in (part["session"], *part["sessions"]):
                    del item["title"]
            for key in ("session", "rounds", "chain", "sessions"):
                self.assertEqual(short[key], long[key], key)
            self.assertEqual((short["agent"]["status"], short["agent"]["tokens"]), (long["agent"]["status"], long["agent"]["tokens"]))

    def test_its_card_on_the_main_agents_screen_has_no_title_either(self):
        self.assertEqual([c["title"] for c in self.desk()["chain"]["cards"]], ["Plan it", "Build it", "Task"])
        config(self.home, show="builder two", full="builder two")
        self.assertEqual([c["title"] for c in self.desk()["chain"]["cards"]], ["Plan it", "Build it", MARK])

    def test_a_summary_desk_names_no_card_in_its_job_steps(self):
        with closing(sqlite3.connect(self.home / "kanban.db")) as con:
            con.execute("UPDATE tasks SET status='running' WHERE id='c2'")
            con.execute("INSERT INTO task_runs VALUES ('c2','builder two',?)", (self.now - 1,))
            fixtures.admit(con, "c2", self.db, "s2", self.now)
            con.commit()
        # "default" is the open agent, so its cards may be read in full, but not on a summary screen
        desk = self.desk("builder two")
        self.assertEqual((desk["full"], [c["title"] for c in desk["chain"]["cards"]]), (False, ["Task"] * 3))
        config(self.home, show="builder two", full="builder two")
        self.assertEqual([c["title"] for c in self.desk("builder two")["chain"]["cards"]], ["Plan it", "Build it", MARK])

    def test_the_line_on_the_floor_holds_no_words_either(self):
        for role, content, calls, tool, want in (
                ("assistant", MARK, None, None, "Writing an answer"),
                ("assistant", "", [call("kanban_heartbeat", note=MARK)], None, "Progress note"),
                ("assistant", "", [call("read_file", path=f"/x/{MARK}")], None, "Reading a file"),
                ("assistant", "", [call("patch", path=f"/x/{MARK}")], None, "Editing a file"),
                ("assistant", "", [call("vision_analyze", image_url=f"/x/{MARK}")], None, "Looking at a file"),
                ("tool", MARK, None, "terminal", "Checking the terminal result"),
                ("user", MARK, None, None, "Reading the request")):
            with closing(sqlite3.connect(self.db)) as con:
                self.add(con, "s2", role, content, calls, tool)
                con.commit()
            floor, desk = self.state()["agents"][1], self.desk("builder two")["agent"]
            self.assertEqual((floor["activity"], desk["activity"]), (want, want))

    def test_the_floor_holds_no_words_even_of_a_full_agent(self):
        config(self.home, show="builder two", full="builder two")
        for who, db, sid in (("builder two", self.db, "s2"), ("default", self.home / "state.db", "s1")):
            for content, calls, floor, desk in (
                    (MARK, None, "Writing an answer", MARK),
                    ("", [call("kanban_heartbeat", note=MARK)], "Progress note", "Progress note: " + MARK)):
                with closing(sqlite3.connect(db)) as con:
                    self.add(con, sid, "assistant", content, calls)
                    con.execute("UPDATE sessions SET last_activity_at=?, ended_at=NULL WHERE id=?", (self.now, sid))
                    con.commit()
                state = self.state()
                shown = next(a for a in state["agents"] if a["profile"] == who)
                self.assertEqual((shown["status"], shown["activity"]), ("working", floor), who)
                self.assertNotIn(MARK, json.dumps(state), who)
                self.assertEqual(self.desk(who)["agent"]["activity"], desk, who)

    def test_only_a_shown_agent_that_is_named(self):
        for full in ("all", ["all"], "default", "builder", "", 5, {"builder two": 1}):
            config(self.home, show="all", full=full)
            d = self.desk("builder two")
            self.assertFalse(d["full"], full)
            self.assertNotIn(MARK, json.dumps([d, self.state()]), full)
        for full in ("x, builder two", ["builder two"]):
            config(self.home, show="all", full=full)
            self.assertTrue(self.desk("builder two")["full"], full)
        config(self.home, full="builder two")  # named for full text, but not shown
        self.assertEqual(self.request("/desk/builder two")[0], 404)
        self.assertNotIn(MARK, json.dumps(self.state()))

    def test_every_agent_reads_itself_in_full(self):
        self.assertTrue(self.desk()["full"])
        self.assertIn("API_KEY", self.desk()["feed"][0]["text"])
        self.active = "builder two"
        config(self.home / "profiles" / "builder two", show="all", full="default")
        d = self.desk("builder two")
        self.assertTrue(d["full"])
        self.assertIn(MARK, json.dumps(d))
        self.assertEqual(self.request("/desk/default")[0], 404)

    def test_switching_full_text_off_works_at_once(self):
        config(self.home, show="builder two", full="builder two")
        self.assertIn(MARK, json.dumps(self.request("/desk/builder two", fresh=False)[1]))
        config(self.home, show="builder two")
        self.assertNotIn(MARK, json.dumps(self.request("/desk/builder two", fresh=False)[1]))

    def test_a_profile_called_all_is_never_named_by_that_word(self):
        fixtures.profile(self.home, "all", "All")
        config(self.home, show="builder two", full="all")
        self.assertEqual([a["profile"] for a in self.state()["agents"]], ["default", "builder two"])
        config(self.home, show="all", full="all")
        self.assertEqual(self.state()["full"], ["default"])
        for who in ("all", "builder two"):
            self.assertFalse(self.desk(who)["full"], who)

    def test_the_page_is_told_whose_full_text_is_allowed_now(self):
        for show, full, want in (("all", None, ["default"]), ("builder two", "builder two", ["default", "builder two"]), (None, "builder two", ["default"])):
            config(self.home, show=show, full=full)
            for path in ("/state", "/manage"):
                self.assertEqual(self.request(path, fresh=False)[1]["full"], want, (path, show, full))

    def test_permission_taken_back_while_the_answer_is_made(self):
        for show, want in (("builder two", 200), (None, 404)):
            config(self.home, show="builder two", full="builder two")
            made = []

            def desk(*args, build=self.api.desk):
                made.append(build(*args))
                config(self.home, show=show)
                return made[-1]

            with mock.patch.object(self.api, "desk", desk):
                status, data, _ = self.request("/desk/builder two")
            self.assertIn(MARK, json.dumps(made[0]))  # the text was read, but does not leave
            self.assertEqual(status, want)
            self.assertNotIn(MARK, json.dumps(data))
            self.assertNotIn(MARK, json.dumps([d for _, d in self.api._recent.values()]))

    def test_permission_taken_back_just_before_an_answer_is_reused(self):
        config(self.home, show="builder two", full="builder two")
        self.assertIn(MARK, json.dumps(self.request("/desk/builder two")[1]))
        looks = []

        def view(*args, real=self.api.View):
            looks.append(1)
            if len(looks) == 2:
                config(self.home, show="builder two")
            return real(*args)

        with mock.patch.object(self.api, "View", view), mock.patch.object(self.api.time, "monotonic", return_value=next(iter(self.api._recent.values()))[0]):
            status, data, _ = self.request("/desk/builder two", fresh=False)
        self.assertEqual((status, data["full"]), (200, False))
        self.assertNotIn(MARK, json.dumps(data))

    def test_settings_that_keep_changing_give_no_answer(self):
        turns = []

        def desk(*args, build=self.api.desk):
            turns.append(1)
            data = build(*args)
            config(self.home, show="builder two", full="builder two" if len(turns) % 2 else None)
            return data

        config(self.home, show="builder two")
        with mock.patch.object(self.api, "desk", desk):
            status, data, _ = self.request("/desk/builder two")
        self.assertEqual((status, len(turns)), (503, 2))
        self.assertNotIn(MARK, json.dumps(data))


class BadData(support.HomeTest):
    def setUp(self):
        super().setUp()
        fixtures.build(self.home)

    def test_malformed_tool_calls(self):
        raws = ["null", "5", "{", "[null]", "[5]", '[{"function":null}]', '[{"function":5}]', '[{"function":{"name":null,"arguments":null}}]',
                '[{"function":{"name":7,"arguments":"["}}]', '[{"function":{"name":"terminal","arguments":"[1]"}}]', "[" * 5000,
                '[{"function":{"name":"write_file","arguments":{"path":5,"content":null}}}]']
        with closing(sqlite3.connect(self.home / "state.db")) as con:
            for raw in raws:
                con.execute("INSERT INTO messages (session_id,role,content,tool_calls,timestamp) VALUES ('s1','assistant',NULL,?,?)", (raw, time.time()))
                con.commit()
                self.state(), self.desk()
            con.execute("INSERT INTO messages (session_id,role,content,tool_calls,timestamp) VALUES ('s1','assistant','x',?,'soon')",
                        (json.dumps([call("terminal", command="z" * 300_000)]),))
            con.execute("INSERT INTO messages (session_id,role,content,timestamp) VALUES ('s1','user',?,1)", (b"\xff\xfe\x00raw",))
            con.execute("INSERT INTO messages (session_id,role,content,tool_name,timestamp) VALUES ('s1','tool','{\"todos\": [5, null, {}]}','todo',1)")
            con.commit()
        d = self.desk()
        self.assertIn("(too long to show)", [f["text"] for f in d["feed"]])
        self.assertEqual(d["todos"], [])

    def test_a_result_follows_its_own_call(self):
        with closing(sqlite3.connect(self.home / "state.db")) as con:
            con.execute("DELETE FROM messages")
            add = "INSERT INTO messages (session_id,role,content,tool_calls,timestamp,tool_call_id) VALUES ('s1',?,?,?,1,?)"
            con.execute(add, ("assistant", "", json.dumps([call("terminal", "a", command="one"), call("terminal", "b", command="two")]), None))
            for ident in ("b", "a", "gone"):
                con.execute(add, ("tool", "result " + ident, None, ident))
            con.commit()
        self.assertEqual([f["text"] for f in self.desk()["feed"]], ["one", "result a", "two", "result b", "result gone"])

    def test_empty_and_missing(self):
        for name in ("state.db", "kanban.db"):
            os.remove(self.home / name)
        a = self.state()["agents"][0]
        self.assertEqual((a["status"], a["problem"]), ("away", None))
        d = self.desk()
        self.assertEqual((d["session"], d["feed"], d["sessions"], d["chain"]["cards"], d["progress"]), (None, [], [], [], None))
        for p in ("logs/agent.log", "config.yaml"):
            os.remove(self.home / p)
        self.assertEqual(len(self.state()["agents"]), 1)

    def test_a_damaged_database_is_not_an_empty_one(self):
        (self.home / "state.db").write_bytes(b"not a database at all " * 50)
        by = {a["profile"]: a for a in self.state()["agents"]}
        self.assertEqual((by["default"]["status"], by["default"]["problem"]), ("unknown", "unreadable"))
        self.assertEqual(by["builder two"]["status"], "working")
        self.assertIn("unreadable", self.desk()["problems"])

    def test_a_locked_database_says_so_and_does_not_hang(self):
        con = sqlite3.connect(self.home / "state.db", isolation_level=None)
        self.addCleanup(con.close)
        con.execute("BEGIN EXCLUSIVE")
        start = time.perf_counter()
        a = self.state()["agents"][0]
        self.assertEqual((a["status"], a["problem"]), ("unknown", "busy"))
        self.assertLess(time.perf_counter() - start, 4)
        con.execute("ROLLBACK")
        self.assertEqual(self.state()["agents"][0]["status"], "idle")

    def test_an_older_database_layout(self):
        with closing(sqlite3.connect(self.home / "state.db")) as con:
            con.execute("ALTER TABLE sessions DROP COLUMN hidden")
            con.execute("ALTER TABLE messages DROP COLUMN tool_call_id")
            con.commit()
        d = self.desk()
        self.assertEqual((d["session"]["title"], d["problems"], d["progress"]), ("Build the office", [], None))

    def test_display_name(self):
        name = lambda: self.state()["agents"][0]["name"]
        for text, want in (("ui_meta: {hermes-bots: {title: ''}}\nsecret_field: zz\n", "Hermes"), ("display_name: Ann\n", "Ann"),
                           ("ui_meta: 5\n", "Hermes"), ("a: [", "Hermes"), ("display_name: 'a\n  b'\n", "a b"), ("!!python/object:os.system x", "Hermes")):
            (self.home / "profile.yaml").write_text(text)
            self.assertEqual(name(), want, text)


class Progress(support.HomeTest):
    def check(self, steps):
        """steps: (tool, args, result)"""
        rows = []
        for i, (tool, args, result) in enumerate(steps):
            rows += [("p", "assistant", "", json.dumps([call(tool, f"t{i}", path="a/PROGRESS.md", **args)]), None, i)]
            rows += [("p", "tool", result, None, tool, i, f"t{i}")] if result is not None else []
        self.home.mkdir()
        state_db(self.home / "state.db", [dict(id="p", started_at=1)], rows)
        return self.desk()["progress"]

    def test_edits_are_replayed(self):
        got = self.check([("write_file", {"content": "# A\n- one\n- two"}, "ok"), ("patch", {"old_string": "one", "new_string": "1"}, '{"success": true}')])
        self.assertEqual(got, {"behind": False, "sections": [{"name": "A", "items": ["1", "two"]}]})

    def test_failed_or_unfinished_writes_do_not_count(self):
        got = self.check([("write_file", {"content": "# A\n- real"}, "ok"), ("write_file", {"content": "# B\n- no"}, '{"error": "denied"}'),
                          ("write_file", {"content": "# C\n- no"}, "Error: denied"), ("write_file", {"content": "# D\n- no"}, None)])
        self.assertEqual(got["sections"], [{"name": "A", "items": ["real"]}])

    def test_an_edit_it_cannot_follow_is_marked(self):
        self.assertTrue(self.check([("write_file", {"content": "# A\n- x"}, "ok"), ("patch", {"old_string": "gone", "new_string": "y"}, "ok")])["behind"])

    def test_an_edit_alone_shows_nothing(self):
        self.assertIsNone(self.check([("patch", {"old_string": "a", "new_string": "b"}, "ok")]))


class Logs(support.HomeTest):
    def setUp(self):
        super().setUp()
        self.home.mkdir()
        self.noon = datetime.now().replace(hour=12, minute=0, second=0, microsecond=0).timestamp()
        self.day = datetime.fromtimestamp(self.noon).strftime("%Y-%m-%d")
        self.log = self.home / "logs" / "agent.log"

    def totals(self):
        return self.api.day_totals(self.home, self.day)

    def test_a_session_across_midnight_counts_only_todays_calls(self):
        midnight = datetime.fromtimestamp(self.noon).replace(hour=0).timestamp()
        add_log(self.log, [log_line(midnight - 60, "s", 1, 1000, 100), log_line(midnight - 1, "s", 2, 1000, 100), log_line(midnight, "s", 3, 70, 7, 20)])
        state_db(self.home / "state.db", [dict(id="s", started_at=midnight - 60, last_activity_at=midnight, input_tokens=2050, output_tokens=207)], [])
        self.assertEqual(self.totals(), ({"input": 50, "output": 7, "cached": 20, "calls": 1}, False))
        with mock.patch.object(self.api.time, "time", return_value=self.noon):
            self.assertEqual(self.state()["today"], {"input": 50, "output": 7, "cached": 20, "calls": 1, "partial": False})
        self.assertEqual(len(self.api.rounds(self.home, "s")["items"]), 3)

    def test_only_new_lines_are_read(self):
        add_log(self.log, [log_line(self.noon + i, "s", i + 1, 10, 1) for i in range(500)])
        self.api.rounds(self.home, "s")
        entry = next(iter(self.api._logs.values()))
        with mock.patch.object(self.api._Log, "add", autospec=True, side_effect=self.api._Log.add) as add:
            self.api.rounds(self.home, "s")
            self.assertEqual(add.call_count, 0)
            add_log(self.log, [log_line(self.noon + 501, "s", 501, 10, 1)])
            self.assertEqual(self.api.rounds(self.home, "s")["total"], 501)
            self.assertEqual(add.call_count, 1)
        self.assertIs(entry, next(iter(self.api._logs.values())))

    def test_a_half_written_line_waits(self):
        line = log_line(self.noon, "s", 1, 10, 1)
        add_log(self.log, [line[:60]])
        self.assertEqual(self.totals()[0]["calls"], 0)
        add_log(self.log, [line[60:]])
        self.assertEqual(self.totals()[0]["calls"], 1)

    def test_rotation_and_truncation(self):
        add_log(self.log, [log_line(self.noon, "s", 1, 10, 1)])
        self.assertEqual(self.totals()[0]["calls"], 1)
        os.rename(self.log, str(self.log) + ".1")
        add_log(self.log, [log_line(self.noon + 5, "s", 2, 10, 1)])
        self.assertEqual(self.totals()[0]["calls"], 2)
        self.assertEqual([r["n"] for r in self.api.rounds(self.home, "s")["items"]], [1, 2])
        self.assertTrue(self.totals()[1])  # the oldest file starts today, so earlier ones may be gone
        os.remove(str(self.log) + ".1")
        self.log.write_text(log_line(self.noon + 9, "z", 1, 5, 1), encoding="utf-8")  # emptied and reused
        self.assertEqual((self.totals()[0]["calls"], self.api.rounds(self.home, "s")["total"]), (1, 0))

    def test_bad_records_are_skipped(self):
        good = log_line(self.noon, "s", 1, 10, 1)
        add_log(self.log, [good.replace(self.day, "2026-99-99"), good.replace("12:00:00", "99:99:99"), "API call #\n", "x" * 200_000 + "\n",
                           good.replace("in=10", "in=99999999999999999999"), good, "\x00\ufffd API call #1: \n"])
        with open(self.log, "ab") as fh:
            fh.write(b"\xff\xfe\xfa\n")
        self.assertEqual(self.totals()[0]["calls"], 1)

    def test_calls_without_usage_mark_the_total_partial(self):
        add_log(self.log, [log_line(self.noon, "s", 1, 10, 1).replace("in=10 out=1", "in=? out=?")])
        self.assertEqual(self.totals(), ({"input": 0, "output": 0, "cached": 0, "calls": 1}, True))

    def test_a_day_the_logs_do_not_cover_is_marked_partial(self):
        session = lambda at: state_db(self.home / "state.db", [dict(id="s", started_at=at, last_activity_at=at, message_count=2)], [])
        self.assertEqual(self.totals(), ({"input": 0, "output": 0, "cached": 0, "calls": 0}, False))  # nothing happened
        add_log(self.log, [log_line(self.noon, "s", 1, 10, 1)])  # the first log of a new agent
        session(self.noon + 1)
        self.assertFalse(self.totals()[1])
        os.remove(self.home / "state.db")
        session(self.noon - 3600)  # work before the one log that is left begins
        self.assertTrue(self.totals()[1])
        os.remove(self.log)
        self.assertEqual(self.totals(), ({"input": 0, "output": 0, "cached": 0, "calls": 0}, True))
        add_log(self.log, [log_line(self.noon - 86400, "s", 1, 10, 1), log_line(self.noon, "s", 2, 10, 1)])
        self.assertFalse(self.totals()[1])  # reaches back to before today

    def test_one_answer_reads_only_so_much_of_the_logs(self):
        for agents in (1, 20):
            home = self.tmp / f"team of {agents}"
            home.mkdir()
            homes = [home, *(fixtures.profile(home, f"agent{i}", f"Agent {i}") for i in range(1, agents))]
            config(home, show="all")
            for h in homes:
                add_log(h / "logs" / "agent.log", [log_line(self.noon + i, "s", i + 1, 10, 1) for i in range(200)])
            self.home, size = home, (home / "logs" / "agent.log").stat().st_size
            read = []
            refresh = self.api._Log.refresh

            def counted(entry, fh, upto):
                at = entry.offset
                refresh(entry, fh, upto)
                read[-1] += entry.offset - at

            with mock.patch.object(self.api, "ANSWER_BYTES", size // 2), mock.patch.object(self.api._Log, "refresh", counted), \
                    mock.patch.object(self.api.time, "time", return_value=self.noon + 300):
                for _ in range(3 * agents):
                    read.append(0)
                    today = self.state()["today"]
                    self.assertEqual(today["partial"], today["calls"] < 200 * agents)
                    if not today["partial"]:
                        break
            self.assertEqual(today["calls"], 200 * agents)
            self.assertLess(max(read), size // 2 + 1000, agents)
            self.assertGreater(len(read), agents)

    def test_one_endless_record_does_not_break_the_budget(self):
        first, last = log_line(self.noon, "s", 1, 10, 1), log_line(self.noon + 1, "s", 2, 10, 1)
        self.log.parent.mkdir()
        # the tail of the long record looks like a call, and is not one
        self.log.write_bytes((first.rstrip("\n") + "\n" + "x" * 1_000_000 + first.rstrip("\n") + "\n" + last.rstrip("\n") + "\n").encode())
        size, ends, read = self.log.stat().st_size, [], self.api._Log.refresh

        def refresh(entry, fh, upto):
            at = entry.offset
            read(entry, fh, upto)
            ends.append((entry.offset - at, fh.tell() - at))

        with mock.patch.object(self.api, "ANSWER_BYTES", 200_000), mock.patch.object(self.api._Log, "refresh", refresh), \
                mock.patch.object(self.api.time, "time", return_value=self.noon + 300):
            for _ in range(20):
                today = self.state()["today"]
                if not today["partial"]:
                    break
        self.assertEqual((today["calls"], today["partial"]), (2, False))
        self.assertLessEqual(max(map(max, ends)), 200_000 + self.api.LINE_MAX)
        self.assertGreater(len(ends), size // (200_000 + self.api.LINE_MAX))

    def counted(self, total):
        """Adds up every byte taken from a log file, headers included."""
        real = self.api._open

        class Counted:
            def __init__(self, fh):
                self.fh = fh

            def __getattr__(self, name):
                return getattr(self.fh, name)

            def __enter__(self):
                return self

            def __exit__(self, *exc):
                self.fh.close()

            def read(self, *args):
                data = self.fh.read(*args)
                total[-1] += len(data)
                return data

            def readline(self, *args):
                data = self.fh.readline(*args)
                total[-1] += len(data)
                return data

        def opened(root, *parts):
            fh = real(root, *parts)
            return Counted(fh) if fh and parts[0] == "logs" else fh

        return mock.patch.object(self.api, "_open", opened)

    def team(self, agents, tail):
        homes = [self.home, *(fixtures.profile(self.home, f"agent{i}", f"Agent {i}") for i in range(1, agents))]
        config(self.home, show="all")
        for h in homes:
            add_log(h / "logs" / "agent.log", [log_line(self.noon, "s", 1, 10, 1), "x" * tail])
        return [h / "logs" / "agent.log" for h in homes]

    def test_unfinished_lines_count_and_starve_nobody(self):
        for grows in (0, 10):  # a line that stays unfinished, and one that is still being written
            self.home = self.tmp / f"tails {grows}"
            self.home.mkdir()
            logs, read, allowance = self.team(20, self.api.LINE_MAX - 1 - grows * 40), [], 200_000
            with mock.patch.object(self.api, "ANSWER_BYTES", allowance), self.counted(read), \
                    mock.patch.object(self.api.time, "time", return_value=self.noon + 300):
                for _ in range(20):
                    read.append(0)
                    today = self.state()["today"]
                    if not today["partial"]:
                        break
                    for path in logs:
                        add_log(path, ["x" * grows])
            self.assertEqual((today["calls"], today["partial"]), (20, False), grows)
            self.assertLessEqual(max(read), allowance + self.api.LINE_MAX + 1000, grows)
            self.assertLess(sum(read), 20 * (self.api.LINE_MAX + 2000), grows)  # each byte of a tail is read once
            add_log(logs[-1], ["\n", log_line(self.noon + 1, "s", 2, 10, 1)])
            with mock.patch.object(self.api.time, "time", return_value=self.noon + 300):
                self.assertEqual(self.state()["today"]["calls"], 21)

    def test_the_second_try_gets_no_second_allowance(self):
        add_log(self.log, [log_line(self.noon + i, "s", i + 1, 10, 1) for i in range(3000)])
        config(self.home)
        read, tries, office = [0], [], self.api.office

        def changed(view):
            data = office(view)
            tries.append(data["today"])
            if len(tries) == 1:
                fixtures.profile(self.home, "helper", "Helper")
                config(self.home, show="helper")
            return data

        with mock.patch.object(self.api, "ANSWER_BYTES", 100_000), mock.patch.object(self.api, "office", changed), self.counted(read), \
                mock.patch.object(self.api.time, "time", return_value=self.noon + 4000):
            today = self.state()["today"]
        self.assertEqual(len(tries), 2)
        self.assertLessEqual(read[0], 100_000 + 1000)
        self.assertTrue(today["partial"] and 0 < today["calls"] < 3000, today)
        with mock.patch.object(self.api.time, "time", return_value=self.noon + 4000):
            today = self.state()["today"]
        self.assertEqual((today["calls"], today["partial"]), (3000, False))

    def test_a_jump_onto_the_start_of_a_line_keeps_it(self):
        line = log_line(self.noon, "s", 1, 10, 1)
        add_log(self.log, [line] * 10)
        with mock.patch.object(self.api, "READ_MAX", 3 * len(line)):
            self.assertEqual((self.totals()[0]["calls"], self.totals()[1]), (3, True))

    def test_a_file_emptied_and_filled_past_the_old_end_is_read_anew(self):
        def lines(sid, numbers):
            return "".join(log_line(self.noon + n, sid, n, 10, 1) for n in numbers)

        same = lines("same", (1, 2))  # longer than the 200 bytes at the start that are compared
        self.log.parent.mkdir()
        self.log.write_bytes((same + lines("old", range(3, 6))).encode())
        self.assertEqual(self.totals()[0]["calls"], 5)
        self.log.write_bytes((same + lines("new", range(3, 9))).encode())
        self.assertEqual((self.totals()[0]["calls"], self.api.rounds(self.home, "old")["total"]), (8, 0))
        add_log(self.log, [lines("new", [9])])
        self.assertEqual(self.totals()[0]["calls"], 9)
        half = lines("new", [10])
        add_log(self.log, [half[:50]])
        self.assertEqual(self.totals()[0]["calls"], 9)
        add_log(self.log, [half[50:]])
        os.rename(self.log, str(self.log) + ".1")
        add_log(self.log, [lines("new", [11])])
        self.assertEqual((self.totals()[0]["calls"], self.api.rounds(self.home, "new")["total"]), (11, 9))

    def test_memory_and_first_read_are_bounded(self):
        add_log(self.log, [log_line(self.noon + i, f"s{i}", 1, 10, 1) for i in range(300)])
        add_log(self.log, [log_line(self.noon + i, "big", i + 1, 10, 1) for i in range(400)])
        got = self.api.rounds(self.home, "big")
        self.assertEqual((len(got["items"]), got["total"], got["items"][-1]["n"]), (48, 400, 400))
        entry = next(iter(self.api._logs.values()))
        self.assertEqual((len(entry.sessions), len(entry.sessions["big"][1])), (self.api.SESSIONS_MAX, self.api.ROUNDS_MAX))
        self.api._logs.clear()
        with mock.patch.object(self.api, "READ_MAX", 5000):
            totals, partial = self.totals()
        self.assertTrue(0 < totals["calls"] < 60 and partial)

    def test_other_files_in_the_folder_are_ignored(self):
        add_log(self.log, [log_line(self.noon, "s", 1, 10, 1)])
        for name in ("agent.log.bak", "agent.log.1.gz", "agent.log.old", "xagent.log", "errors.log"):
            add_log(self.home / "logs" / name, [log_line(self.noon, "s", 1, 10, 1)])
        self.assertEqual(self.totals()[0]["calls"], 1)

    def test_a_file_that_vanishes_midway(self):
        add_log(self.log, [log_line(self.noon, "s", 1, 10, 1)])
        with mock.patch.object(os, "listdir", return_value=["agent.log.2", "agent.log.1", "agent.log"]):
            self.assertEqual(self.totals()[0]["calls"], 1)
        with mock.patch.object(self.api.os, "open", side_effect=FileNotFoundError):
            self.assertEqual(self.totals()[0]["calls"], 0)


class Cards(support.HomeTest):
    def setUp(self):
        super().setUp()
        self.home.mkdir()
        self.now = time.time()
        self.con = kanban(self.home)
        self.addCleanup(self.con.close)

    def cards(self, ids, links, status="done", who="default"):
        self.con.executemany("INSERT INTO tasks VALUES (?,?,?,?,?,?,NULL)", [(i, i, status, who, self.now, self.now) for i in ids])
        self.con.executemany("INSERT INTO task_links VALUES (?,?)", links)
        self.con.commit()

    def chain(self, card):
        got = self.api._chain(self.api.View(), card, True)
        return [c["title"] for c in got["cards"]], got["branches"], got["more"]

    def test_straight(self):
        self.cards("abc", [("a", "b"), ("b", "c")])
        self.assertEqual(self.chain("b"), (["a", "b", "c"], False, False))

    def test_a_shared_parent_appears_once(self):
        self.cards("fedx", [("f", "d"), ("f", "e"), ("d", "x"), ("e", "x")])
        titles, branches, more = self.chain("x")
        self.assertEqual(sorted(titles), ["d", "e", "f", "x"])
        self.assertEqual((titles[0], titles[-1], branches, more), ("f", "x", True, False))

    def test_never_more_than_the_limit(self):
        kids = [f"k{i:02}" for i in range(80)]
        self.cards(["p", *kids], [("p", k) for k in kids])
        titles, branches, more = self.chain("p")
        self.assertEqual((len(titles), len(set(titles)), titles[0], branches, more), (12, 12, "p", True, True))
        line = [f"l{i:02}" for i in range(30)]
        self.cards(line, list(zip(line, line[1:])))
        titles, _, more = self.chain("l15")
        self.assertEqual((len(titles), "l15" in titles, more), (12, True, True))

    def test_a_loop_ends(self):
        self.cards("ab", [("a", "b"), ("b", "a"), ("a", "a")])
        titles, branches, _ = self.chain("a")
        self.assertEqual((sorted(titles), branches), (["a", "b"], True))  # no "card 1 of 2": there is no first one

    def test_someone_elses_card_is_only_a_step(self):
        self.cards("a", [])
        self.cards(["secret plan"], [("secret plan", "a")], who="other")
        got = self.api._chain(self.api.View(), "a", True)["cards"]
        self.assertEqual(got[0], {"title": "Another agent's card", "status": "", "assignee": "", "current": False})

    def test_a_card_that_went_to_a_hidden_agent_is_that_agents_business(self):
        fixtures.profile(self.home, "helper", "Helper")
        self.cards(["secret plan"], [], status="running", who="helper")
        self.con.execute("INSERT INTO task_runs VALUES ('secret plan','default',?)", (self.now,))
        self.session(self.home / "state.db", age=3600)
        admit(self.con, "secret plan", self.home / "state.db", "s", self.now)
        self.con.commit()
        self.assertNotIn("secret plan", json.dumps([self.state(), self.desk()]))
        config(self.home, show="helper")  # a summary: that there is a card, not what it is called
        self.assertNotIn("secret plan", json.dumps([self.state(), self.desk(), self.desk("helper")]))
        self.assertEqual([c["title"] for c in self.desk()["chain"]["cards"]], ["Task"])
        config(self.home, show="helper", full="helper")  # may be named now, but it is still not what the main agent is on
        self.assertIn("secret plan", json.dumps(self.desk()))
        self.assertEqual({a["profile"]: a["status"] for a in self.state()["agents"]}, {"default": "idle", "helper": "working"})

    def test_a_card_without_a_session_does_not_match_a_desk_without_one(self):
        self.cards("a", [], status="done")
        self.con.execute("INSERT INTO task_runs VALUES ('a','default',?)", (self.now,))
        self.con.commit()
        self.assertEqual(self.desk()["chain"]["cards"], [])

    def session(self, db, age=60):
        state_db(self.home / "state.db", [dict(id="s", title="mine", started_at=1, last_activity_at=self.now - age)], [])
        admit(self.con, "a", db, "s", self.now)
        self.con.commit()

    def test_a_session_belongs_to_the_exact_database(self):
        self.cards("a", [], status="running")
        self.con.execute("INSERT INTO task_runs VALUES ('a','default',?)", (self.now - 1,))
        self.session(self.tmp / "elsewhere" / self.home.name / "state.db")  # same folder name, another place
        self.assertEqual(self.desk()["chain"]["cards"], [])
        admit(self.con, "a", self.home / "state.db", "s", self.now)
        self.con.commit()
        self.assertEqual(len(self.desk()["chain"]["cards"]), 1)

    def test_blocked_counts_from_when_it_got_blocked(self):
        self.cards("a", [], status="blocked")
        self.con.execute("UPDATE tasks SET started_at=?", (self.now - 86400,))
        self.con.execute("INSERT INTO task_runs VALUES ('a','default',?)", (self.now - 86400,))
        self.session(self.home / "state.db", age=3600)
        event = "INSERT INTO task_events (task_id,kind,created_at) VALUES ('a',?,?)"
        self.con.execute(event, ("blocked", self.now - 80000))
        self.con.commit()
        self.assertEqual(self.state()["agents"][0]["status"], "idle")
        self.con.execute(event, ("unblocked", self.now - 70000))
        self.con.execute(event, ("blocked", self.now - 600))
        self.con.commit()
        self.assertEqual(self.state()["agents"][0]["status"], "blocked")


class Sharing(support.HomeTest):
    def test_windows_polling_together_share_one_answer(self):
        fixtures.build(self.home)
        with mock.patch.object(self.api, "office", side_effect=self.api.office) as office:
            for _ in range(5):
                self.request("/state", fresh=False)
            self.assertEqual(office.call_count, 1)
        for i in range(40):
            self.request("/desk/default", f"session=x{i}", fresh=False)
        self.assertLessEqual(len(self.api._recent), 16)

    def test_the_same_question_is_worked_on_once_and_another_does_not_wait(self):
        fixtures.build(self.home)
        gate, inside, office = threading.Event(), threading.Event(), self.api.office
        calls = []

        def slow(view):
            calls.append(1)
            inside.set()
            gate.wait(20)
            return office(view)

        with mock.patch.object(self.api, "office", slow):
            asks = [threading.Thread(target=lambda: self.request("/state", fresh=False)) for _ in range(4)]
            for t in asks:
                t.start()
            self.assertTrue(inside.wait(20))
            other = []
            desk = threading.Thread(target=lambda: other.append(self.request("/desk/default", fresh=False)[0]))
            desk.start()
            desk.join(10)
            answered = list(other)
            gate.set()
            for t in [*asks, desk]:
                t.join(20)
        self.assertEqual((answered, len(calls)), ([200], 1))
        self.assertEqual(self.api._turns, {})

    def test_twenty_locked_databases_do_not_add_up(self):
        for agents in (1, 20):
            home = self.home = self.tmp / f"locked {agents}"
            home.mkdir()
            homes = [home, *(fixtures.profile(home, f"agent{i}", f"Agent {i}") for i in range(1, agents))]
            config(home, show="all")
            locks = []
            for h in homes:
                state_db(h / "state.db", [dict(id="s", started_at=time.time())], [])
                con = sqlite3.connect(h / "state.db", isolation_level=None)
                con.execute("BEGIN EXCLUSIVE")
                locks.append(con)
            try:
                start = time.monotonic()
                self.assertEqual(len(self.state()["agents"]), agents)
                self.assertLess(time.monotonic() - start, 8, agents)  # one second for the first, a tenth for each other
            finally:
                for con in locks:
                    con.close()

    def test_free_databases_are_read_although_many_others_are_locked(self):
        self.home.mkdir(exist_ok=True)
        config(self.home, show="all")
        locks = []
        for i in range(9):  # more than the five after which nothing is waited for any more, with free ones after them
            db = fixtures.profile(self.home, f"agent{i}", f"Agent {i}") / "state.db"
            state_db(db, [dict(id="s", started_at=time.time(), last_activity_at=time.time())], [])
            if i < 7:
                con = sqlite3.connect(db, isolation_level=None)
                con.execute("BEGIN EXCLUSIVE")
                locks.append(con)
        try:
            got = {a["profile"]: a["problem"] for a in self.state()["agents"]}
        finally:
            for con in locks:
                con.close()
        self.assertEqual({got[f"agent{i}"] for i in range(7)}, {"busy"})
        self.assertEqual({got["agent7"], got["agent8"]}, {None})

    def test_the_guard_against_a_real_home_works(self):
        for home in support.REAL_HOMES:
            with self.assertRaises(RuntimeError):
                open(os.path.join(home, "config.yaml"))
            with self.assertRaises(RuntimeError):
                sqlite3.connect(os.path.join(home, "state.db"))


if __name__ == "__main__":
    unittest.main()
