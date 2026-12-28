"""Builds a small synthetic Hermes home for the tests and the preview: python fixtures.py <new folder>

Everything in it is made up. The folder must not exist yet; an existing one is refused before anything is written."""
import json
import sqlite3
import sys
import time
from contextlib import closing
from datetime import datetime
from pathlib import Path

SESSION_COLS = ("id", "title", "source", "model", "started_at", "ended_at", "last_activity_at", "input_tokens", "output_tokens",
                "cache_read_tokens", "cache_write_tokens", "reasoning_tokens", "api_call_count", "actual_cost_usd",
                "estimated_cost_usd", "message_count", "hidden", "created_source")


def state_db(path, sessions, messages):
    """sessions: dicts with any of SESSION_COLS. messages: (session, role, content, tool_calls, tool_name, timestamp, tool_call_id)."""
    path.parent.mkdir(parents=True, exist_ok=True)
    with closing(sqlite3.connect(path)) as con:
        con.executescript("""
        CREATE TABLE sessions (id TEXT PRIMARY KEY, title TEXT, source TEXT, model TEXT, started_at REAL, ended_at REAL,
          last_activity_at REAL, input_tokens INT, output_tokens INT, cache_read_tokens INT, cache_write_tokens INT,
          reasoning_tokens INT, api_call_count INT, actual_cost_usd REAL, estimated_cost_usd REAL, message_count INT, hidden INT,
          created_source TEXT);
        CREATE TABLE messages (id INTEGER PRIMARY KEY, session_id TEXT, role TEXT, content TEXT, tool_calls TEXT,
          tool_name TEXT, timestamp REAL, tool_call_id TEXT);""")
        for row in sessions:
            row = {"message_count": 1, "source": "cli", "created_source": "cli", "model": "test/model", **row}
            con.execute(f"INSERT INTO sessions VALUES ({','.join('?' * len(SESSION_COLS))})", [row.get(c) for c in SESSION_COLS])
        con.executemany("INSERT INTO messages (session_id,role,content,tool_calls,tool_name,timestamp,tool_call_id) VALUES (?,?,?,?,?,?,?)",
                        [tuple(m) + (None,) * (7 - len(m)) for m in messages])
        con.commit()


def call(tool, call_id=None, **args):
    out = {"function": {"name": tool, "arguments": json.dumps(args)}}
    return {"id": call_id, **out} if call_id else out


def log_line(t, sid, n, tin, tout, cached=0):
    stamp = datetime.fromtimestamp(t).strftime("%Y-%m-%d %H:%M:%S")
    return (f"{stamp},123 INFO [{sid}] agent: API call #{n}: model=test/model provider=test in={tin} out={tout} "
            f"total={tin + tout} latency=1.5s cache={cached}/{tin}\n")


def add_log(path, lines):
    path.parent.mkdir(parents=True, exist_ok=True)
    with open(path, "a", encoding="utf-8", newline="\n") as fh:
        fh.writelines(lines)


def config(home, enabled=("agentic-workflow-hq",), disabled=(), show=None, full=None):
    settings = "".join(f"        {k}: {json.dumps(v)}\n" for k, v in (("show_agents", show), ("full_transcripts", full)) if v is not None)
    entry = f"  entries:\n    agentic-workflow-hq:\n      settings:\n{settings}" if settings else ""
    (home / "config.yaml").write_text(
        f"model: test/model\nplugins:\n  enabled: {json.dumps(list(enabled))}\n  disabled: {json.dumps(list(disabled))}\n{entry}", encoding="utf-8")


def kanban(home):
    con = sqlite3.connect(home / "kanban.db")
    con.executescript("""
    CREATE TABLE tasks (id TEXT PRIMARY KEY, title TEXT, status TEXT, assignee TEXT, started_at REAL, created_at REAL, workspace_path TEXT);
    CREATE TABLE task_runs (task_id TEXT, profile TEXT, started_at REAL);
    CREATE TABLE task_links (parent_id TEXT, child_id TEXT);
    CREATE TABLE task_events (id INTEGER PRIMARY KEY, task_id TEXT, kind TEXT, payload TEXT, created_at REAL);""")
    return con



def admit(con, card, db, sid, t):
    con.execute("INSERT INTO task_events (task_id,kind,payload,created_at) VALUES (?,'owner_admitted',?,?)",
                (card, json.dumps({"db": str(db), "session_id": sid}), t))


def profile(home, name, title):
    folder = home / "profiles" / name
    folder.mkdir(parents=True)
    (folder / "profile.yaml").write_text(f"ui_meta:\n  hermes-bots:\n    title: {title}\n", encoding="utf-8")
    config(folder)
    return folder


def build(home, now=None):
    """Two agents: "default" finished a carded job three hours ago; "builder two" (a name with a space) is working now."""
    home = Path(home).absolute()
    home.mkdir(parents=True)  # refuses an existing folder, before anything is written
    now = now or time.time()
    old = now - 3 * 3600
    config(home, show="builder two")

    todos = {"todos": [{"content": "write code", "status": "completed"}, {"content": "test", "status": "in_progress"}]}
    notes = "# Done\n- built the thing\n# Next\n1. test it on every OS\n"
    state_db(home / "state.db",
             [dict(id="s1", title="Build the office", started_at=old - 60, last_activity_at=old, input_tokens=200, output_tokens=60,
                   cache_read_tokens=80, cache_write_tokens=20, reasoning_tokens=5, api_call_count=2, estimated_cost_usd=0.01, message_count=6)],
             [("s1", "user", "Please build it. API_KEY=supersecret99", None, None, old - 60),
              ("s1", "assistant", "", json.dumps([call("write_file", "t1", path="PROGRESS.md", content=notes)]), None, old - 50),
              ("s1", "tool", '{"bytes_written": 58}', None, "write_file", old - 45, "t1"),
              ("s1", "assistant", "", json.dumps([call("kanban_heartbeat", note="halfway there")]), None, old - 40),
              ("s1", "tool", json.dumps(todos), None, "todo", old - 30),
              ("s1", "assistant", "All done.", None, None, old)])
    # Two rounds: new input 70 + 150 = 220 = input 200 + cache writes 20; output 20 + 40 = 60.
    add_log(home / "logs" / "agent.log", [log_line(old - 55, "s1", 1, 100, 20, 30), log_line(old - 20, "s1", 2, 200, 40, 50)])

    with closing(kanban(home)) as kb:
        kb.executemany("INSERT INTO tasks VALUES (?,?,?,?,?,?,?)", [
            ("c0", "Plan it", "done", "default", old - 900, old - 900, None),
            ("c1", "Build it", "done", "default", old - 60, old - 800, None),
            ("c2", "Ship it", "todo", "builder two", None, old - 700, None)])
        kb.execute("INSERT INTO task_runs VALUES ('c1','default',?)", (old - 60,))
        kb.executemany("INSERT INTO task_links VALUES (?,?)", [("c0", "c1"), ("c1", "c2")])
        admit(kb, "c1", home / "state.db", "s1", old - 60)
        kb.commit()

    folder = profile(home, "builder two", "Builder Two")
    state_db(folder / "state.db",
             [dict(id="s2", title="Live job", started_at=now - 30, last_activity_at=now - 5, input_tokens=10, output_tokens=2,
                   api_call_count=1, message_count=2)],
             [("s2", "user", "go", None, None, now - 30),
              ("s2", "assistant", "", json.dumps([call("terminal", command="ls ~/project")]), None, now - 5)])
    return home


def demo(home, now=None):
    """The two agents above plus three more, so the preview shows every status. "writer" can be read in full, the others not."""
    now = now or time.time()
    home = build(home, now)
    config(home, show="all", full="writer")
    with closing(sqlite3.connect(home / "kanban.db")) as kb:
        for name, title, age, card in [("writer", "Writer", 900, "Draft the release notes"), ("reviewer", "Reviewer", 4000, None),
                                       ("night shift", "Night Shift", 3 * 86400, None)]:
            folder = profile(home, name, title)
            t, sid = now - age, f"{name}-1"
            state_db(folder / "state.db",
                     [dict(id=sid, title=f"{title}'s last job", started_at=t - 600, last_activity_at=t, input_tokens=52000, output_tokens=6100,
                           cache_read_tokens=310000, api_call_count=9)],
                     [(sid, "user", "Take a look, please.", None, None, t - 600), (sid, "assistant", "Here is what I found.", None, None, t)])
            add_log(folder / "logs" / "agent.log", [log_line(t - 600 + i * 60, sid, i + 1, 40000 + i * 900, 300 + i * 90, 34000) for i in range(9)])
            if card:
                kb.execute("INSERT INTO tasks VALUES (?,?,?,?,?,?,?)", ("d1", card, "blocked", name, t - 600, t - 700, None))
                kb.execute("INSERT INTO task_runs VALUES ('d1',?,?)", (name, t - 600))
                admit(kb, "d1", folder / "state.db", sid, t - 600)
                kb.execute("INSERT INTO task_events (task_id,kind,created_at) VALUES ('d1','blocked',?)", (t,))
        kb.commit()
    return home


if __name__ == "__main__":
    if len(sys.argv) != 2:
        sys.exit("usage: python fixtures.py <new folder>")
    try:
        print("synthetic Hermes home:", demo(sys.argv[1]))
    except FileExistsError:
        sys.exit("That folder already exists. Give the name of a new one; nothing was written.")
