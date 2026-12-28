"""The preview server: made-up data unless asked, a key for all data, this computer only."""
import json
import re
import subprocess
import sys
import unittest
import urllib.error
import urllib.request

import support
import fixtures
import serve


class Preview(support.HomeTest):
    def setUp(self):
        super().setUp()
        fixtures.build(self.home)
        self.api.use_home(self.home)
        self.app = serve.make_app(self.api, "the-key", 8765)

    def ask(self, path, host="127.0.0.1:8765", **headers):
        return support.get(self.app, path, headers={"host": host, **{k.replace("_", "-"): v for k, v in headers.items()}})

    def test_data_needs_the_key(self):
        for path in (serve.API + "/state", serve.API + "/desk/default", serve.API + "/recap", serve.API + "/workflow", "/api/anything"):
            for headers in ({}, {"x_agentic_workflow_hq_key": ""}, {"x_agentic_workflow_hq_key": "the-kez"}, {"cookie": "key=the-key"}):
                status, _, body = self.ask(path, **headers)
                self.assertEqual(status, 401)
                self.assertNotIn(b"Build", body)
        self.assertEqual(self.ask(serve.API + "/state", x_agentic_workflow_hq_key="the-key")[0], 200)

    def test_other_host_names_are_turned_away(self):
        for host in ("evil.example", "evil.example:8765", "127.0.0.1", "127.0.0.1:1", "0.0.0.0:8765", ""):
            for path in ("/", serve.API + "/state"):
                self.assertEqual(self.ask(path, host=host, x_agentic_workflow_hq_key="the-key")[0], 421, host)

    def test_no_api_browser(self):
        for path in ("/docs", "/redoc", "/openapi.json", "/docs/oauth2-redirect"):
            self.assertEqual(self.ask(path)[0], 404)

    def test_the_page_holds_no_data_and_no_key(self):
        for path in ("/", "/sdk.js", "/react.js", "/plugin.js"):
            status, headers, body = self.ask(path)
            self.assertEqual(status, 200)
            self.assertNotIn(b"the-key", body)
            self.assertEqual((headers["cache-control"], headers["x-content-type-options"], headers["referrer-policy"]), ("no-store", "nosniff", "no-referrer"))
            self.assertIn("default-src 'none'", headers["content-security-policy"])
            # Only embedded original art may load as an image; no remote image origin.
            self.assertIn("img-src data:;", headers["content-security-policy"])
            self.assertNotIn("img-src *", headers["content-security-policy"])
            self.assertNotIn("access-control-allow-origin", headers)
            # Nothing here loads by itself. The two ${id} addresses are the office TV's: a player frame or an
            # external link, built only after a channel is picked. The preview still has CSP.
            allowed = [b"https://www.youtube.com/@NBCNews/live", b"https://www.youtube.com/@ABCNews/live", b"https://www.youtube.com/@SkyNews/live", b"https://www.youtube.com/@markets/live", b"https://www.youtube.com/@YahooFinance/live", b"https://www.youtube.com/@aljazeeraenglish/live", b"https://www.youtube.com/@dwnews/live", b"https://www.tradingview.com/markets/", b"https://www.youtube-nocookie.com/embed/${id}", b"https://www.youtube.com/watch?v=${id}", b"https://www.youtube.com/t/terms", b"https://policies.google.com/privacy"] if path == "/plugin.js" else []
            self.assertEqual([u for u in re.findall(rb"https?://[^\s'\"\x60]+", body) if u != b"http://www.w3.org/2000/svg"], allowed)

    def serve(self, *args):
        """Runs serve.py for real on a free port: (what it printed, address, key)."""
        run = subprocess.Popen([sys.executable, "-B", str(support.HERE / "serve.py"), "0", *args], stdout=subprocess.PIPE, text=True)
        self.addCleanup(run.stdout.close)
        self.addCleanup(run.wait)
        self.addCleanup(run.kill)
        line = run.stdout.readline()
        return line, *re.search(r"(http://127\.0\.0\.1:\d+)/#(\S+)", line).groups()

    def fetch(self, address, key):
        request = urllib.request.Request(address + serve.API + "/state", headers={"X-Agentic-Workflow-HQ-Key": key})
        try:
            with urllib.request.build_opener(urllib.request.ProxyHandler({})).open(request, timeout=20) as answer:
                return answer.status, json.load(answer)
        except urllib.error.HTTPError as exc:
            with exc:
                return exc.code, None

    def test_made_up_agents_by_default(self):
        line, address, key = self.serve()
        self.assertIn("Made-up agents", line)
        self.assertEqual(self.fetch(address, "wrong")[0], 401)
        status, data = self.fetch(address, key)
        self.assertEqual((status, len(data["agents"])), (200, 5))

    def test_forms_only_with_made_up_agents(self):
        # The preview's stand-in for Hermes must never sit in front of real data.
        for args, forms in (((), True), (("--real", str(self.home)), False)):
            _, address, _ = self.serve(*args)
            with urllib.request.urlopen(address + "/sdk.js", timeout=10) as answer:
                self.assertEqual("host.request" in answer.read().decode(), forms, args)

    def test_another_folder_only_when_named(self):
        line, address, key = self.serve("--real", str(self.home))
        self.assertIn("YOUR REAL HERMES DATA", line)
        self.assertEqual([a["name"] for a in self.fetch(address, key)[1]["agents"]], [a["name"] for a in self.state()["agents"]])


if __name__ == "__main__":
    unittest.main()
