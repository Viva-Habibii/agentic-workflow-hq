"""Every panel's data against the synthetic home, and the builder's own safety."""
import unittest

import support
import fixtures


class Panels(support.HomeTest):
    def setUp(self):
        super().setUp()
        fixtures.build(self.home)

    def test_floor(self):
        by = {a["profile"]: a for a in self.state()["agents"]}
        self.assertEqual(list(by), ["default", "builder two"])
        self.assertEqual((by["default"]["status"], by["builder two"]["status"]), ("idle", "working"))
        self.assertEqual((by["builder two"]["name"], by["builder two"]["activity"]), ("Builder Two", "Running a command"))

    def test_desk(self):
        fixtures.config(self.home, show="builder two", full="builder two")
        d = self.desk()
        self.assertEqual([r["fresh"] for r in d["rounds"]["items"]], [70, 150])
        self.assertEqual([c["title"] for c in d["chain"]["cards"]], ["Plan it", "Build it", "Ship it"])
        self.assertEqual([c["current"] for c in d["chain"]["cards"]], [False, True, False])
        self.assertEqual(d["note"], "halfway there")
        self.assertEqual([t["status"] for t in d["todos"]], ["completed", "in_progress"])
        self.assertEqual(d["progress"], {"behind": False, "sections": [{"name": "Done", "items": ["built the thing"]},
                                                                      {"name": "Next", "items": ["test it on every OS"]}]})
        self.assertEqual(d["feed"][0]["text"], "Please build it. API_KEY=[hidden]")
        self.assertEqual(self.desk("builder two")["feed"][-1]["text"], "ls ~/project")

    def test_round_numbers_add_up_to_the_session_totals(self):
        d = self.desk()
        rows, total = d["rounds"]["items"], d["session"]["tokens"]
        self.assertEqual((len(rows), total["calls"]), (2, 2))  # a comparison of nothing would pass too
        self.assertEqual((sum(r["fresh"] for r in rows), sum(r["output"] for r in rows)), (total["input"], total["output"]))
        self.assertEqual((total["input"], total["output"]), (220, 60))


class Builder(support.HomeTest):
    def test_refuses_an_existing_folder(self):
        self.home.mkdir()
        (self.home / "mine.txt").write_text("keep me")
        for build in (fixtures.build, fixtures.demo):
            with self.assertRaises(FileExistsError):
                build(self.home)
        self.assertEqual([p.name for p in self.home.iterdir()], ["mine.txt"])

    def test_demo_shows_every_status(self):
        fixtures.demo(self.home)
        self.assertEqual({a["status"] for a in self.state()["agents"]}, {"working", "blocked", "idle", "away"})


if __name__ == "__main__":
    unittest.main()
