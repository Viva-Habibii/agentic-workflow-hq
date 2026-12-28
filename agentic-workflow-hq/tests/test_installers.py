"""Install, update and uninstall, run for real against temporary folders and a fake hermes command.
Uses the .ps1 scripts on Windows (every PowerShell found) and the .sh scripts elsewhere. Standard library only."""
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

import support

RUNTIME = ["__init__.py", "plugin.yaml", "dashboard/manifest.json", "dashboard/plugin_api.py", "desktop/plugin.js", "skills/agentic-brain/SKILL.md"]
WINDOWS = os.name == "nt"
CONFIG = "model: x\nsecret_key: synthetic-only\nplugins:\n  enabled:\n    - other\n  disabled: []\n"

# Knows exactly the calls the installers may make, and edits config.yaml like Hermes does.
MOCK = r'''
import json, os, re, sys
home, mode, args = os.environ["HERMES_HOME"], os.environ.get("MOCK_MODE", "ok"), sys.argv[1:]
with open(os.environ["MOCK_LOG"], "a") as fh:
    fh.write(json.dumps([home, args]) + "\n")
if args == ["--version"]:
    sys.exit(9 if mode == "broken" else 0)
if args[:3] != ["-p", "default", "plugins"] or args[3] not in ("enable", "disable") or args[4:] != ["agentic-workflow-hq"]:
    sys.exit("unexpected call: %r" % args)
print("note on stderr", file=sys.stderr)
if mode == "fail":
    sys.exit(3)
if mode != "lie":
    # Hermes looks the plugin up first, for disable too
    if not os.path.isfile(os.path.join(home, "plugins", "agentic-workflow-hq", "plugin.yaml")):
        sys.exit("plugin not found")
    path = os.path.join(home, "config.yaml")
    raw = open(path, newline="", encoding="latin-1").read()  # byte for byte: every line keeps its own end
    eol = "\r\n" if "\r\n" in raw else "\n"
    text = re.sub(r"(?m)^ +- agentic-workflow-hq\r?\n", "", raw)
    name = "enabled" if args[3] == "enable" else "disabled"
    found = re.search(r"(?m)^(?:\xef\xbb\xbf)?plugins:[ \t]*(?:#[^\n]*|\r)?\n(?:(?:[ \t#][^\n]*|\r)?\n)*(?:[ \t#][^\n]*$)?", text)
    if found:
        part = re.sub(r"(?m)^(  %s:) \[\](?=[ \t]*(?:#[^\r\n]*)?\r?$)" % name, r"\1", found.group())
        part = part.replace("  enabled: [other]", "  enabled: [other, agentic-workflow-hq]") if args[3] == "enable" else part
        part, done = re.subn(r"(?m)^(  %s:[ \t]*(?:&\w+)?[ \t]*(?:#[^\r\n]*)?)(\r?\n)" % name, r"\1\2    - agentic-workflow-hq\2", part)
        if not done and not re.search(r"(?m)^ +%s:" % name, part):
            part = re.sub(r"^([^\n]*?)(\r?\n)", r"\1\2  %s:\2    - agentic-workflow-hq\2" % name, part)
        text = text[:found.start()] + part + text[found.end():]
    # What somebody else changes in the meantime
    if mode == "someone-else-writes":
        text += "their_setting: 1" + eol
    if mode == "lookalike":
        text = re.sub(r"(    - x)(\r?\n)", r"\1\2    - agentic-workflow-hq\2", text)
    if mode == "scalar":
        text = text.replace("model: x", "model: y")
    if mode == "twice":
        text = re.sub(r"(    - agentic-workflow-hq\r?\n)", r"\1\1", text)
    if mode == "reindent":
        text = re.sub(r"(?m)^  enabled:\n    - agentic-workflow-hq\n", "", text)
        text = re.sub(r"(?m)^( +)", r"\1\1", text) + "    enabled:\n      - agentic-workflow-hq\n"
    if mode == "new-comment":
        text = re.sub(r"(?m)^(  enabled:)[^\r\n]*", r"\1  # written meanwhile", text)
    open(path, "w", newline="", encoding="latin-1").write(text)
    open(os.environ["MOCK_LOG"] + ".written", "w", newline="", encoding="latin-1").write(text)
sys.exit(3 if mode in ("write-then-fail", "someone-else-writes", "lookalike", "scalar", "twice", "new-comment", "reindent") else 0)
'''


class Installers:
    shell = None

    def setUp(self):
        folder = tempfile.TemporaryDirectory(prefix="agentic workflow headquarters ")
        self.addCleanup(folder.cleanup)
        self.tmp = Path(folder.name).resolve()
        self.home = self.tmp / "my hermes home"
        self.home.mkdir()
        self.config = self.home / "config.yaml"
        self.config.write_bytes(CONFIG.encode())
        self.dst, self.desk = self.home / "plugins" / "agentic-workflow-hq", self.home / "desktop-plugins" / "agentic-workflow-hq"
        self.log = self.tmp / "calls.txt"
        self.release = self.tmp / "the download"
        shutil.copytree(support.REPO / "installer", self.release / "installer")
        for f in [*("agentic-workflow-hq/" + r for r in RUNTIME), *(n + e for n in ("install", "update", "uninstall") for e in (".ps1", ".sh"))]:
            (self.release / f).parent.mkdir(parents=True, exist_ok=True)
            shutil.copy(support.REPO / f, self.release / f)
        self.cli = self.make_cli(self.tmp / "tools")
        system = [r"C:\Windows\System32", r"C:\Windows"] if WINDOWS else ["/usr/local/bin", "/usr/bin", "/bin", "/usr/sbin", "/sbin"]
        self.env = {"PATH": os.pathsep.join(system), "HERMES_HOME": str(self.home), "HERMES_BIN": str(self.cli), "MOCK_LOG": str(self.log),
                    "HOME": str(self.tmp), "USERPROFILE": str(self.tmp), "LOCALAPPDATA": str(self.tmp / "local"), "TEMP": str(self.tmp), "TMPDIR": str(self.tmp)}
        # PSModuleAnalysisCachePath: CI runners set a warm PowerShell cache; without it every launch scans all modules again
        for name in ("SystemRoot", "SystemDrive", "PATHEXT", "COMSPEC", "WINDIR", "ProgramFiles", "PSModuleAnalysisCachePath"):
            if name in os.environ:
                self.env[name] = os.environ[name]
        self.assertIsNone(shutil.which("hermes", path=self.env["PATH"]), "a real hermes is in a system folder; not testing here")

    def make_cli(self, folder):
        folder.mkdir(parents=True, exist_ok=True)
        (folder / "mock.py").write_text(MOCK)
        path = folder / ("hermes.cmd" if WINDOWS else "hermes")
        path.write_text(f'@"{sys.executable}" "%~dp0mock.py" %*\n' if WINDOWS else f'#!/bin/sh\nexec "{sys.executable}" "$(dirname "$0")/mock.py" "$@"\n')
        path.chmod(0o755)
        return path

    def run_script(self, name, *args, **env):
        merged = {k: v for k, v in {**self.env, **env}.items() if v is not None}
        if WINDOWS:
            cmd = [self.shell, "-NoProfile", "-NonInteractive", "-ExecutionPolicy", "RemoteSigned", "-File", str(self.release / f"{name}.ps1")]
            cmd += ["-FilesOnly" if a == "--files-only" else a for a in args]
        else:
            cmd = [self.shell, str(self.release / f"{name}.sh"), *args]
        got = subprocess.run(cmd, env=merged, cwd=self.tmp, capture_output=True, text=True, timeout=120, stdin=subprocess.DEVNULL)
        # PowerShell 5.1 wraps its error text at the window's width
        return got.returncode, re.sub(r"\s+", " ", got.stdout + got.stderr)

    def ok(self, name, *args, **env):
        code, out = self.run_script(name, *args, **env)
        self.assertEqual(code, 0, out)
        self.assertIn(f"{name.upper()}-DONE", out)
        return out

    def refused(self, name, *args, **env):
        """Runs it, expects a failure, and expects every file in the Hermes home to be as before."""
        before = self.files()
        code, out = self.run_script(name, *args, **env)
        self.assertNotEqual(code, 0, out)
        self.assertNotIn("-DONE", out)
        self.assertEqual(self.files(), before, out)
        return out

    def files(self):
        return {str(p.relative_to(self.home)): p.read_bytes() for p in self.home.rglob("*") if p.is_file()}

    def calls(self):
        return [json.loads(line) for line in self.log.read_text().splitlines()] if self.log.exists() else []

    def installed(self, folder):
        return sorted(p.relative_to(folder).as_posix() for p in folder.rglob("*") if p.is_file())

    def redirect(self, target, at):
        at.parent.mkdir(parents=True, exist_ok=True)
        if WINDOWS:
            import _winapi
            _winapi.CreateJunction(str(target), str(at))
        else:
            os.symlink(target, at)

    def old_install(self):
        """Version 1.0.0 as its own installer left it, enabled."""
        for f in [*RUNTIME, "tests/fixtures.py", "tests/serve.py", "tests/test_api.py", "tests/test_fixtures.py", "dashboard/__pycache__/plugin_api.cpython-311.pyc"]:
            (self.dst / f).parent.mkdir(parents=True, exist_ok=True)
            (self.dst / f).write_text("old " + f)
        (self.dst / "plugin.yaml").write_text("name: agentic-workflow-hq\nversion: 1.0.0\n")
        self.desk.mkdir(parents=True)
        (self.desk / "plugin.js").write_text("export default {\n  id: 'agentic-workflow-hq',\n}\n")
        self.config.write_text(CONFIG.replace("    - other\n", "    - other\n    - agentic-workflow-hq\n"))

    # install

    def test_install(self):
        out = self.ok("install")
        self.assertEqual(self.installed(self.dst), sorted(RUNTIME))
        self.assertEqual(self.installed(self.desk), ["plugin.js"])
        for f in RUNTIME:
            self.assertEqual((self.dst / f).read_bytes(), (self.release / "agentic-workflow-hq" / f).read_bytes())
        self.assertEqual(self.calls(), [[str(self.home), ["--version"]], [str(self.home), ["-p", "default", "plugins", "enable", "agentic-workflow-hq"]]])
        self.assertIn("- other", self.config.read_text())
        self.assertIn("Restart Hermes", out)
        saved = list((self.home / "agentic-workflow-hq-backups").rglob("*"))
        self.assertEqual([p.name for p in saved if p.is_file()], ["config.yaml"])
        self.assertEqual(next(p for p in saved if p.is_file()).read_bytes(), CONFIG.encode())
        self.assertNotIn("synthetic-only", out)

    def test_the_backup_is_private(self):
        self.ok("install")
        folder = self.home / "agentic-workflow-hq-backups"
        for p in [folder, *folder.rglob("*")]:
            if WINDOWS:
                acl = subprocess.run([r"C:\Windows\System32\icacls.exe", str(p)], capture_output=True, text=True).stdout
                self.assertEqual(acl.count(":("), 3, acl)  # you, SYSTEM and administrators
            else:
                self.assertEqual(p.stat().st_mode & 0o077, 0, p)
        if WINDOWS:  # and that must not leak onto the installed files
            of = lambda p: subprocess.run([r"C:\Windows\System32\icacls.exe", str(p)], capture_output=True, text=True).stdout.replace(str(p), "")
            (self.home / "plugins" / "x").write_text("")
            self.assertEqual(sorted(of(self.dst / "plugin.yaml").split("\n")[0].split()), sorted(of(self.home / "plugins" / "x").split("\n")[0].split()))
        else:
            self.assertEqual((self.dst / "plugin.yaml").stat().st_mode & 0o044, 0o044)

    def test_a_backup_folder_that_others_can_open(self):
        folder = self.home / "agentic-workflow-hq-backups"
        folder.mkdir()
        if WINDOWS:
            subprocess.run([r"C:\Windows\System32\icacls.exe", str(folder), "/grant", "*S-1-1-0:(OI)(CI)R"], capture_output=True, check=True)
        else:
            folder.chmod(0o777)
        self.ok("install")
        self.ok("update")
        runs = list(folder.iterdir())
        self.assertEqual(len(runs), 2)
        for p in [q for run in runs for q in (run, *run.rglob("*"))]:
            if WINDOWS:
                acl = subprocess.run([r"C:\Windows\System32\icacls.exe", str(p), "/findsid", "*S-1-1-0"], capture_output=True, text=True).stdout
                self.assertNotIn(str(p), acl)
            else:
                self.assertEqual(p.stat().st_mode & 0o077 if p in runs else 0, 0, p)

    def test_changes_that_someone_else_made_to_the_configuration_stay(self):
        code, out = self.run_script("install", MOCK_MODE="someone-else-writes")
        self.assertNotEqual(code, 0)
        self.assertIn("their_setting: 1", self.config.read_text())
        self.assertEqual(self.config.read_bytes(), CONFIG.encode() + (b"their_setting: 1\r\n" if b"\r\n" in CONFIG.encode() else b"their_setting: 1\n"))
        self.assertIn("other changes were kept", out)
        self.assertNotIn("Everything was put back", out)
        self.assertFalse(self.dst.exists() or self.desk.exists())
        saved = [p for p in (self.home / "agentic-workflow-hq-backups").rglob("config.yaml")]
        self.assertEqual([p.read_bytes() for p in saved], [CONFIG.encode()])

    def saved_configs(self):
        return [p.read_bytes() for p in (self.home / "agentic-workflow-hq-backups").rglob("config.yaml")]

    def test_a_failed_install_takes_out_only_its_own_line(self):
        keep = CONFIG + "other_tool:\n  keep:\n    - x\n"
        windows_file = "\ufeff" + keep.replace("\n", "\r\n") + "# no line end"
        for mode, text, old, new in (("lookalike", keep, "    - x\n", "    - x\n    - agentic-workflow-hq\n"), ("scalar", keep, "model: x", "model: y"),
                                     ("scalar", windows_file, "model: x", "model: y"),
                                     ("scalar", "model: x\nplugins:\n  enabled: []\n  disabled: []\n", "model: x", "model: y")):
            with self.subTest((mode, text)):
                shutil.rmtree(self.home / "agentic-workflow-hq-backups", ignore_errors=True)
                self.config.write_bytes(text.encode())
                code, out = self.run_script("install", MOCK_MODE=mode)
                self.assertNotEqual(code, 0, out)
                self.assertEqual(self.config.read_bytes(), text.replace(old, new).encode(), out)
                self.assertIn("other changes were kept", out)
                self.assertIn("Do not copy the whole backup", out)
                self.assertEqual(self.saved_configs(), [text.encode()])
                self.assertFalse(self.dst.exists() or self.desk.exists())

    def test_an_empty_list_comes_back_as_it_was(self):
        self.config.write_bytes(b"plugins:\r\n  enabled: []  # none yet\r\n  disabled: []\r\n")
        self.assertIn("Everything was put back", self.refused("install", MOCK_MODE="write-then-fail"))
        self.assertEqual(self.written(), b"plugins:\r\n  enabled:  # none yet\r\n    - agentic-workflow-hq\r\n  disabled: []\r\n")

    def written(self):
        """What the fake hermes left in config.yaml, before the installer touched it again."""
        return Path(str(self.log) + ".written").read_bytes()

    def failed(self, text, mode="write-then-fail"):
        self.config.write_bytes(text.encode("utf-8"))
        shutil.rmtree(self.home / "agentic-workflow-hq-backups", ignore_errors=True)
        code, out = self.run_script("install", MOCK_MODE=mode)
        self.assertNotEqual(code, 0, out)
        self.assertFalse(self.dst.exists() or self.desk.exists())
        self.assertEqual(self.saved_configs(), [text.encode("utf-8")])
        return out

    def left_alone(self, text, mode="write-then-fail"):
        out = self.failed(text, mode)
        self.assertEqual(self.config.read_bytes(), self.written(), out)
        for words in ("left as it is", "remove the line - agentic-workflow-hq", "write enabled: []", "Do not copy the whole backup"):
            self.assertIn(words, out)
        self.assertNotIn("plugins disable agentic-workflow-hq", out)  # Hermes cannot do that without the files
        return out

    def test_another_section_that_ends_in_plugins(self):
        # A byte order mark, both line ends, other letters and no last line end all stay.
        text = "\ufeffplugins:\r\n  enabled: []  # main \u00e9\n  disabled: []\r\nother_plugins:\n  enabled: []  # other\r\nmodel: x\r\nlast: \u00e9"
        self.assertIn("other changes were kept", self.failed(text, "scalar"))
        self.assertEqual(self.config.read_bytes(), text.replace("model: x", "model: y").encode("utf-8"))

    def test_a_list_that_was_already_empty(self):
        text = "model: x\nplugins:\n  enabled:\n  disabled: []\n"
        self.failed(text, "scalar")
        self.assertEqual(self.config.read_bytes(), text.replace("model: x", "model: y").encode())

    def test_a_header_comment_that_changed_meanwhile(self):
        self.left_alone("plugins:\n  enabled: []  # old\n  disabled: []\n", "new-comment")
        self.assertIn(b"# written meanwhile", self.config.read_bytes())

    def test_an_empty_list_that_cannot_be_proven(self):
        for text in ("plugins:\n  disabled: []\n", "plugins:\n  disabled: []\nother_plugins:\n  enabled: []\n"):
            with self.subTest(text):
                self.left_alone(text)

    def test_shapes_that_are_left_alone(self):
        for shape in ("  enabled: [other]\n", "  enabled: &mine\n    - other\n", "  \"enabled\":\n    - other\n", "  enabled:\n    -\tother\n",
                      "  enabled:\n    - other\n  disabled: &off []\n"):
            with self.subTest(shape):
                self.left_alone("plugins:\n" + shape)

    def break_the_write(self):
        if WINDOWS:
            with open(self.release / "installer" / "common.ps1", "a") as fh:
                fh.write("\nfunction Write-InPlace($File, [byte[]]$Bytes) { $File.SetLength(5); throw 'no space left' }\n")
            return {}
        shim = self.tmp / "shim"
        shim.mkdir()
        (shim / "cat").write_text('#!/bin/sh\ncase "$1" in *.prepared) head -c 5 "$1"; exit 1 ;; esac\nPATH="${PATH#*:}" exec cat "$@"\n')
        (shim / "cat").chmod(0o755)
        return {"PATH": str(shim) + ":" + self.env["PATH"]}

    def test_a_write_that_did_not_finish(self):
        env = self.break_the_write()
        code, out = self.run_script("install", MOCK_MODE="scalar", **env)
        self.assertNotEqual(code, 0, out)
        for words in ("may be incomplete", "config.yaml.prepared", "How it was before"):
            self.assertIn(words, out)
        self.assertNotIn("left as it is", out)
        self.assertEqual(len(self.config.read_bytes()), 5)
        prepared = next((self.home / "agentic-workflow-hq-backups").rglob("config.yaml.prepared"))
        self.assertEqual(prepared.read_bytes(), CONFIG.replace("model: x", "model: y").encode())
        self.assertEqual(self.saved_configs(), [CONFIG.encode()])

    def test_the_permissions_of_the_configuration_stay(self):
        def rights():
            if not WINDOWS:
                return self.config.stat().st_mode
            return subprocess.run([r"C:\Windows\System32\icacls.exe", str(self.config)], capture_output=True, text=True).stdout
        if WINDOWS:
            subprocess.run([r"C:\Windows\System32\icacls.exe", str(self.config), "/grant", "*S-1-1-0:R"], capture_output=True, check=True)
        else:
            self.config.chmod(0o604)
        before = rights()
        self.failed(CONFIG, "scalar")
        self.assertEqual(self.config.read_bytes(), CONFIG.replace("model: x", "model: y").encode())
        self.assertEqual(rights(), before)

    def test_what_cannot_be_proven_is_left_alone(self):
        for mode, text, wrote in (("write-then-fail", "plugins:\n  enabled: [other]\n", "plugins:\n  enabled: [other, agentic-workflow-hq]\n"),
                                  ("twice", CONFIG, CONFIG.replace("  enabled:\n", "  enabled:\n" + "    - agentic-workflow-hq\n" * 2))):
            with self.subTest(mode):
                shutil.rmtree(self.home / "agentic-workflow-hq-backups", ignore_errors=True)
                self.config.write_bytes(text.encode())
                code, out = self.run_script("install", MOCK_MODE=mode)
                self.assertNotEqual(code, 0, out)
                self.assertEqual(self.config.read_bytes(), wrote.encode(), out)
                self.assertEqual(self.saved_configs(), [text.encode()])
                for words in ("left as it is", "remove the line - agentic-workflow-hq", "Do not copy the whole backup"):
                    self.assertIn(words, out)

    # the plugin under its old name

    def test_install_refuses_what_is_already_there(self):
        self.dst.mkdir(parents=True)
        (self.dst / "mine.txt").write_text("mine")
        self.assertIn("already installed", self.refused("install"))
        shutil.rmtree(self.dst)
        self.desk.mkdir(parents=True)
        (self.desk / "plugin.js").write_text("someone else's plugin")
        self.assertIn("already installed", self.refused("install"))
        self.assertFalse(self.dst.exists())
        self.assertEqual(self.calls(), [])

    def test_failed_activation_puts_everything_back(self):
        for mode in ("fail", "write-then-fail", "lie"):
            with self.subTest(mode):
                self.assertIn("INSTALL FAILED. Everything was put back", self.refused("install", MOCK_MODE=mode))
                self.assertFalse(self.dst.exists() or self.desk.exists())
        self.ok("install")  # and it can simply be tried again

    def test_missing_or_broken_command(self):
        self.assertIn("was not found", self.refused("install", HERMES_BIN=None))
        self.assertIn("does not work", self.refused("install", MOCK_MODE="broken"))
        self.refused("install", HERMES_BIN=str(self.tmp / "nope"))
        self.assertFalse(self.dst.exists())
        out = self.ok("install", "--files-only", HERMES_BIN=None)
        self.assertIn("NOT SWITCHED ON YET", out)
        self.assertEqual(self.config.read_bytes(), CONFIG.encode())

    def test_the_command_of_this_home_wins_over_path(self):
        self.make_cli(self.home / "bin")
        other = self.make_cli(self.tmp / "other")
        (other.parent / "mock.py").write_text("raise SystemExit(7)")
        self.ok("install", HERMES_BIN=None, PATH=str(other.parent) + os.pathsep + self.env["PATH"])

    def test_the_command_on_path(self):
        self.ok("install", HERMES_BIN=None, PATH=str(self.cli.parent) + os.pathsep + self.env["PATH"])

    def test_disabled_stays_disabled(self):
        for text in ("plugins:\n  enabled: [other]\n  disabled: [a, 'agentic-workflow-hq'] # off\n", "plugins:\n  disabled:\n  - \"agentic-workflow-hq\"  # off\n  enabled:\n  - other\n",
                     "plugins:\r\n    disabled:\r\n        - agentic-workflow-hq\r\nother: 1\r\n"):
            with self.subTest(text):
                self.config.write_bytes(text.encode())
                self.assertIn("stays that way", self.ok("install"))
                self.assertEqual(self.config.read_bytes(), text.encode())
                self.assertNotIn("enable", str(self.calls()))
                self.assertIn("is: disabled", self.ok("update"))
                self.ok("uninstall")
                self.assertEqual(self.config.read_bytes(), text.encode())
                self.assertFalse(self.dst.exists())

    def test_a_plugins_section_that_cannot_be_read_is_not_switched_on(self):
        for text in ("plugins: {disabled: [agentic-workflow-hq]}\n", '"plugins":\n  disabled:\n    - agentic-workflow-hq\n'):
            with self.subTest(text):
                self.config.write_text(text)
                self.assertIn("cannot read", self.refused("install"))
        self.assertNotIn("enable", str(self.calls()))

    def test_a_plugins_section_that_cannot_be_read_counts_as_possibly_on(self):
        self.old_install()
        self.config.write_text("plugins: {enabled: [agentic-workflow-hq]}\n")
        self.refused("uninstall", MOCK_MODE="fail")  # it has to try to switch it off before removing anything
        self.assertIn("is: unclear", self.ok("update"))

    def test_lookalikes_in_the_configuration(self):
        text = "other:\n  disabled: [agentic-workflow-hq]\nplugins:\n  enabled:\n    - agentic-workflow-hq-extra\n  entries:\n    x:\n      disabled:\n        - agentic-workflow-hq\n"
        self.config.write_text(text)
        self.ok("install")
        self.assertIn("    - agentic-workflow-hq\n    - agentic-workflow-hq-extra", self.config.read_text())

    # where it goes

    def test_places_that_are_refused(self):
        for bad in ("relative/home", str(self.tmp / "missing"), str(self.home) + "/../my hermes home", "\\\\203.0.113.9\\share", "//203.0.113.9/share"):
            with self.subTest(bad):
                self.refused("install", HERMES_HOME=bad)
        self.config.unlink()
        self.assertIn("config.yaml", self.refused("install"))
        self.assertEqual(self.calls(), [])

    def test_redirected_folders_are_refused(self):
        outside = self.tmp / "outside"
        outside.mkdir()
        (outside / "keep.txt").write_text("keep")
        for name in ("plugins", "desktop-plugins", "agentic-workflow-hq-backups"):
            with self.subTest(name):
                self.redirect(outside, self.home / name)
                for script in ("install", "update", "uninstall"):
                    self.assertIn("link to another place", self.refused(script))
                (os.rmdir if WINDOWS else os.unlink)(self.home / name)
        self.redirect(self.home, self.tmp / "alias")
        self.assertIn("link to another place", self.refused("install", HERMES_HOME=str(self.tmp / "alias")))
        self.assertEqual([p.name for p in outside.iterdir()], ["keep.txt"])

    def test_a_link_inside_the_installed_folder(self):
        self.old_install()
        outside = self.tmp / "outside"
        outside.mkdir()
        (outside / "test_api.py").write_text("keep")
        shutil.rmtree(self.dst / "tests")
        self.redirect(outside, self.dst / "tests")
        for script in ("update", "uninstall"):
            code, out = self.run_script(script)
            self.assertNotEqual(code, 0, out)
        self.assertEqual((outside / "test_api.py").read_text(), "keep")
        self.assertEqual((self.dst / "plugin.yaml").read_text(), "name: agentic-workflow-hq\nversion: 1.0.0\n")

    def test_a_named_profile_leads_to_the_shared_folder(self):
        profile = self.home / "profiles" / "work"
        profile.mkdir(parents=True)
        (profile / "config.yaml").write_text("a: 1\n")
        self.ok("install", HERMES_HOME=str(profile))
        self.assertTrue(self.dst.exists())
        self.assertFalse((profile / "plugins").exists())

    def test_the_default_place(self):
        home = self.tmp / "local" / "hermes-x" if WINDOWS else self.tmp / ".hermes-x"
        home.mkdir(parents=True)
        (home / "config.yaml").write_text(CONFIG)
        self.ok("install", HERMES_HOME=None, HERMES_DATA_DIR_SUFFIX="-x")
        self.assertTrue((home / "plugins" / "agentic-workflow-hq" / "plugin.yaml").exists())

    def test_special_characters_in_the_path(self):
        odd = self.tmp / "it's [a] $home & (b)"
        self.home.rename(odd)
        self.home, self.config = odd, odd / "config.yaml"
        self.dst, self.desk = odd / "plugins" / "agentic-workflow-hq", odd / "desktop-plugins" / "agentic-workflow-hq"
        env = dict(HERMES_HOME=str(odd))
        self.ok("install", **env), self.ok("update", **env)
        self.assertEqual(self.installed(self.dst), sorted(RUNTIME))
        self.ok("uninstall", **env)
        self.assertFalse(self.dst.exists() or self.desk.exists())

    def test_an_incomplete_download(self):
        self.ok("install")
        (self.release / "agentic-workflow-hq" / "desktop" / "plugin.js").unlink()
        self.assertIn("Not found" if WINDOWS else "Expected a file", self.refused("update"))

    # update

    def test_update_from_the_first_version(self):
        self.old_install()
        (self.dst / "notes").mkdir()
        (self.dst / "notes" / "my file.txt").write_text("mine")
        (self.dst / "tests" / "my_test.py").write_text("mine too")
        (self.desk / ".hermes-package.json").write_text('{"package": "agentic-workflow-hq"}')
        config = self.config.read_bytes()
        out = self.ok("update")
        self.assertIn("from 1.0.0 to 1.0.0", out)
        self.assertEqual(self.installed(self.dst), sorted([*RUNTIME, "notes/my file.txt", "tests/my_test.py"]))
        self.assertEqual(self.installed(self.desk), [".hermes-package.json", "plugin.js"])
        self.assertEqual((self.dst / "notes" / "my file.txt").read_text(), "mine")
        self.assertEqual((self.desk / "plugin.js").read_bytes(), (self.dst / "desktop" / "plugin.js").read_bytes())
        self.assertEqual(self.config.read_bytes(), config)
        self.assertEqual(self.calls(), [])
        self.assertIn("Until then the old one keeps running", out)
        saved = next((self.home / "agentic-workflow-hq-backups").glob("*/old-plugin"))
        self.assertEqual((saved / "tests" / "serve.py").read_text(), "old tests/serve.py")

    def test_hidden_files_come_along_on_both_sides(self):
        self.old_install()
        mine = [self.dst / ".env.local", self.dst / "notes" / "hidden.txt", self.dst / ".cache" / "deep" / "x", self.desk / ".mine", self.desk / "sub" / "hidden.js"]
        for p in mine:
            p.parent.mkdir(parents=True, exist_ok=True)
            p.write_text("mine: " + p.name)
        if WINDOWS:
            for p in [*mine, self.dst / ".cache"]:
                subprocess.run([r"C:\Windows\System32\attrib.exe", "+h", str(p)], check=True)
        out = self.ok("update")
        for p in mine:
            self.assertEqual(p.read_text() if p.exists() else None, "mine: " + p.name, p)
            self.assertIn(p.name, out)

    @unittest.skipIf(WINDOWS, "needs a replaceable mv command")
    def test_an_update_that_left_a_file_of_yours_behind_is_undone(self):
        self.old_install()
        shim = self.tmp / "shim"
        shim.mkdir()  # someone saves a file at the very last moment, after the update looked for your files
        (shim / "mv").write_text('#!/bin/sh\nPATH="${PATH#*:}"; case "$1" in */plugins/agentic-workflow-hq) echo late > "$1/late.txt" ;; esac; mv "$@"\n')
        (shim / "mv").chmod(0o755)
        code, out = self.run_script("update", PATH=str(shim) + ":" + self.env["PATH"])
        self.assertNotEqual(code, 0, out)
        self.assertIn("did not come along: late.txt", out)
        self.assertEqual((self.dst / "late.txt").read_text(), "late\n")
        self.assertFalse((self.home / "agentic-workflow-hq-backups").exists() and list((self.home / "agentic-workflow-hq-backups").glob("*/old-plugin")))

    @unittest.skipUnless(WINDOWS, "PowerShell")
    def test_a_kept_file_that_is_missing_or_different_is_noticed(self):
        for name in ("old", "now"):
            (self.tmp / name).mkdir()
            (self.tmp / name / "same.txt").write_text("same")
        (self.tmp / "old" / "gone.txt").write_text("x")
        (self.tmp / "old" / "other.txt").write_text("x")
        (self.tmp / "now" / "other.txt").write_text("y")
        for name, fine in (("same.txt", True), ("gone.txt", False), ("other.txt", False)):
            done = subprocess.run(["powershell", "-NoProfile", "-ExecutionPolicy", "Bypass", "-Command",
                                   f"$ErrorActionPreference = 'Stop'; . '{support.REPO / 'installer' / 'common.ps1'}'; Assert-Kept '{self.tmp / 'old'}' '{self.tmp / 'now'}' @('{name}')"],
                                  env=self.env, capture_output=True, text=True, stdin=subprocess.DEVNULL)  # not the caller's PSModulePath: from PowerShell 7, 5.1 loses Get-FileHash
            self.assertEqual(done.returncode == 0, fine, name + done.stderr)
        self.assertIn("Assert-Kept (Join-Path $backup 'old-plugin') $dst $kept", (support.REPO / "update.ps1").read_text())

    def test_an_update_that_was_cut_off(self):
        self.old_install()
        saved = self.home / "agentic-workflow-hq-backups" / "20260101-000000-000-1"
        saved.mkdir(parents=True)
        self.dst.rename(saved / "old-plugin")
        self.desk.rename(saved / "old-page")
        for half in (False, True):  # stopped between the move and the copy, or in the middle of the copy
            if half:
                (self.dst / "dashboard").mkdir(parents=True)
                (self.dst / "dashboard" / "plugin_api.py").write_text("half")
            for script in ("update", "uninstall"):
                out = self.refused(script)
                self.assertIn(saved.name, out.replace(" ", ""))
                self.assertIn("Move old-plugin back", out)
        shutil.rmtree(self.dst)
        (saved / "old-plugin").rename(self.dst)
        (saved / "old-page").rename(self.desk)
        self.ok("update")

    def test_plugin_yaml_is_placed_last(self):
        text = {".ps1": (support.REPO / "update.ps1").read_text(), ".sh": (support.REPO / "update.sh").read_text()}
        self.assertLess(text[".sh"].index("place page"), text[".sh"].index("place plugin"))
        self.assertIn("@(@('page', $desk), @('plugin', $dst))", text[".ps1"])
        self.ok("install")
        others = [p for p in self.dst.rglob("*") if p.is_file()] + [self.desk / "plugin.js"]
        born = lambda p: p.stat().st_ctime_ns
        self.assertEqual(max(map(born, others)), born(self.dst / "plugin.yaml"))

    @unittest.skipIf(WINDOWS, "needs a replaceable find command")
    def test_a_folder_that_cannot_be_read_completely(self):
        self.old_install()
        shim = self.tmp / "shim"
        shim.mkdir()
        for only in ("-print0", "-print"):  # says what it found, then fails, like a folder without permission
            (shim / "find").write_text(f'#!/bin/sh\nPATH="${{PATH#*:}}"; find "$@"\nfor last; do :; done\n[ "$last" != {only} ]\n')
            (shim / "find").chmod(0o755)
            for script in ("update", "uninstall"):
                self.assertIn("Could not look at", self.refused(script, PATH=str(shim) + ":" + self.env["PATH"]))
        self.assertEqual(self.calls(), [])  # nothing was switched off either

    def test_update_puts_back_a_missing_page(self):
        self.old_install()
        shutil.rmtree(self.desk)
        self.ok("update")
        self.assertEqual(self.installed(self.desk), ["plugin.js"])

    def test_update_only_touches_agentic_workflow_hq(self):
        self.assertIn("not installed", self.refused("update"))
        self.old_install()
        (self.desk / "plugin.js").write_text("export default { id: 'another' }")
        self.assertIn("left alone", self.refused("update"))
        self.assertIn("left alone", self.refused("uninstall"))
        (self.desk / "plugin.js").write_text("export default {\n  id: 'agentic-workflow-hq',\n}\n")
        (self.dst / "plugin.yaml").write_text("name: agentic-workflow-hq-fork\n")
        self.assertIn("left alone", self.refused("update"))
        self.assertIn("left alone", self.refused("uninstall"))

    def test_a_failed_update_brings_the_old_version_back(self):
        self.old_install()
        if WINDOWS:
            with open(self.desk / "plugin.js"):  # in use: the plugin moves, the page cannot
                out = self.refused("update")
        else:
            shim = self.tmp / "shim"
            shim.mkdir()
            # copying fails for the page, after the plugin itself was already replaced
            (shim / "cp").write_text('#!/bin/sh\nfor last; do :; done\ncase "$last" in */desktop-plugins/*) exit 1 ;; esac\nPATH="${PATH#*:}" exec cp "$@"\n')
            (shim / "cp").chmod(0o755)
            out = self.refused("update", PATH=str(shim) + ":" + self.env["PATH"])
        self.assertIn("UPDATE FAILED. The version you had is back", out)
        self.ok("update")

    @unittest.skipIf(WINDOWS, "needs a replaceable copy command")
    def test_a_copy_that_comes_out_wrong(self):
        shim = self.tmp / "shim"
        shim.mkdir()
        (shim / "cp").write_text('#!/bin/sh\nPATH="${PATH#*:}"; cp "$@" || exit 1\nfor last; do :; done\ncase "$last" in */plugin.js) echo x >> "$last" ;; esac\n')
        (shim / "cp").chmod(0o755)
        self.assertIn("does not match", self.refused("install", PATH=str(shim) + ":" + self.env["PATH"]))
        self.old_install()
        self.assertIn("does not match", self.refused("update", PATH=str(shim) + ":" + self.env["PATH"]))

    # uninstall

    def test_uninstall(self):
        self.ok("install")
        self.log.unlink()
        out = self.ok("uninstall")
        self.assertFalse(self.dst.exists() or self.desk.exists())
        self.assertEqual(self.calls(), [[str(self.home), ["-p", "default", "plugins", "disable", "agentic-workflow-hq"]]])
        self.assertIn("agentic-workflow-hq-backups", out)
        self.assertIn("- other", self.config.read_text())

    def test_uninstall_can_be_run_again_after_it_stopped_halfway(self):
        self.old_install()
        (self.desk / "mine.txt").write_text("mine")
        stuck = self.dst / "tests" / "serve.py"
        if WINDOWS:
            with open(stuck):
                code, out = self.run_script("uninstall")
        else:
            stuck.parent.chmod(0o555)
            shim = self.tmp / "shim"  # in alphabetical order plugin.yaml comes before the file that is stuck
            shim.mkdir()
            (shim / "find").write_text('#!/bin/sh\nPATH="${PATH#*:}"; find "$@" | sort -z\n')
            (shim / "find").chmod(0o755)
            code, out = self.run_script("uninstall", PATH=str(shim) + ":" + self.env["PATH"])
            stuck.parent.chmod(0o755)
        self.assertNotEqual(code, 0, out)
        self.assertIn("run this again", out.lower())
        self.assertFalse((self.desk / "plugin.js").exists())
        self.assertTrue(stuck.exists() and (self.dst / "plugin.yaml").exists())
        self.ok("uninstall")
        self.assertFalse(self.dst.exists())
        self.assertEqual(self.installed(self.desk), ["mine.txt"])

    def test_uninstall_leaves_your_own_files(self):
        self.old_install()
        (self.dst / "tests" / "mine.py").write_text("mine")
        (self.desk / ".hermes-package.json").write_text('{"package": "something-else"}')
        out = self.ok("uninstall")
        self.assertEqual(self.installed(self.dst), ["tests/mine.py"])
        self.assertEqual(self.installed(self.desk), [".hermes-package.json"])
        self.assertIn("mine.py", out)

    def test_uninstall_stops_when_it_cannot_switch_off(self):
        self.old_install()
        for env in (dict(MOCK_MODE="fail"), dict(MOCK_MODE="lie"), dict(HERMES_BIN=None)):
            self.refused("uninstall", **env)
        self.ok("uninstall", "--files-only", HERMES_BIN=None)
        self.assertFalse(self.dst.exists() or self.desk.exists())


if WINDOWS:
    for name in ("powershell", "pwsh"):
        if shutil.which(name):
            globals()[name.title()] = type(name.title(), (Installers, unittest.TestCase), {"shell": shutil.which(name)})
else:
    Bash = type("Bash", (Installers, unittest.TestCase), {"shell": "/bin/bash" if sys.platform == "darwin" else shutil.which("bash")})


class Twins(unittest.TestCase):
    def test_both_sets_install_the_same_files(self):
        ps = (support.REPO / "installer" / "common.ps1").read_text()
        sh = (support.REPO / "installer" / "common.sh").read_text()
        for win, unix in (("RuntimeFiles", "runtime_files"), ("OldFiles", "old_files")):
            a = re.findall(r"'([^']+)'", re.search(rf"^\${win} = (.+)$", ps, re.M).group(1))
            b = re.search(rf'^{unix}="(.+)"$', sh, re.M).group(1).split()
            self.assertEqual([x.replace("\\", "/") for x in a], b)
            if win == "RuntimeFiles":
                self.assertEqual(b, RUNTIME)


if __name__ == "__main__":
    unittest.main()
