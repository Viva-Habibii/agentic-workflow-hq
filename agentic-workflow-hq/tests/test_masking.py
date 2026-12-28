"""Secret masking. All credentials below are made up. Key material is assembled in code so scanners don't flag this file."""
import base64
import time
import unittest

import support

api = support.load()
B, E = "-----BEGIN ", "-----END "


def block(kind, body="c3ludGhldGljLWtleS1ib2R5LWxpbmUtb25l\nbm90LWEtcmVhbC1rZXktbGluZS10d28="):
    return f"{B}{kind}-----\n{body}\n{E}{kind}-----"


BASIC = base64.b64encode(b"bob:pw1").decode()
CARD = "4111 1111 1111 1111"  # the well-known test number

# (text, the parts that must be gone)
SECRETS = [
    # The review's list: cards, numeric tokens, short Basic and Bearer, Token scheme, GitLab, quoted passphrase, PGP.
    (f"card {CARD} exp 12/30", ["4111", "1111"]), ("4111111111111111", ["4111"]), ("5500-0000-0000-0004", ["5500"]),
    ("3782 822463 10005", ["3782", "822463"]), ("paid 12 4111 1111 1111 1111 3", ["1111"]),
    ("token: 483920175563", ["483920175563"]), ("access_token=99887766", ["99887766"]), ('{"token": 99887766}', ["99887766"]),
    ("Authorization: Bearer abc1", ["abc1"]), ("Bearer abc1", ["abc1"]), (f"Basic {BASIC}", [BASIC]), (f"authorization: basic {BASIC}", [BASIC]),
    ("Authorization: Token 0a1b2c3d4e", ["0a1b2c3d4e"]), ("curl -H 'Authorization: Token 0a1b2c3d'", ["0a1b2c3d"]),
    ("glpat-" + "AbCdEf1234567890xyzq", ["AbCdEf123"]), ('password = "correct horse battery staple"', ["correct", "horse", "staple"]),
    (block("PGP PRIVATE KEY BLOCK"), ["c3ludGhl", "bm90LWEt"]), (block("OPENSSH PRIVATE KEY"), ["c3ludGhl", "bm90LWEt"]),
    (block("RSA PRIVATE KEY").replace("\n", "\n- "), ["c3ludGhl", "bm90LWEt"]),
    (f"{B}EC PRIVATE KEY-----\nc3ludGhldGljLWtleQ", ["c3ludGhl"]), (f"c3ludGhldGljLWtleQ\n{E}RSA PRIVATE KEY-----\nafter", ["c3ludGhl"]),
    ("PuTTY-User-Key-File-3: ssh-ed25519\nPrivate-Lines: 1\nc3ludGhl", ["c3ludGhl"]),
    # Kept from the first version.
    ("sk-proj-abcdefghijklmnop1234", ["abcdefghijklmnop"]), ("Authorization: Bearer abcdef123456789012", ["abcdef1234567"]),
    ("API_KEY=supersecret99", ["supersecret"]), ("password: hunter2hunter2", ["hunter2"]), ('{"token": "abc123def456"}', ["abc123def456"]),
    ("https://me:pw123456@host/x", ["pw123456"]), ("AKIA" + "IOSFODNN7EXAMPLE", ["IOSFODNN7"]),
    ("aws_secret_access_key=wJalrXUtnFEMIK7MDENGbPxRfiCY", ["wJalrXUtn"]), ('"Authorization": "abcdefghijklmnop123"', ["abcdefghijklmnop"]),
    ("AccountKey=abcdefghijklmnopqrstuvwxyz0123456789==", ["qrstuvwxyz"]),
    # Labels, quoting and multiline values.
    ("password: correct horse battery", ["correct", "horse", "battery"]), ("pwd=x", ["=x"]), ("DB_PASS=abc", ["abc"]),
    ('password="a\\"b c"', ["b c"]), ('"password": "line one\nline two"', ["line one", "line two"]),
    ('secret = """first\nsecond"""', ["first", "second"]), ("client_secret: |\n  first line\n  second line\nname: ok", ["first line", "second line"]),
    ("passwords: [alpha, beta]", ["alpha", "beta"]), ("x --password hunter2 y", ["hunter2"]), ("curl -u bob:hunter2 http://x", ["hunter2"]),
    ("the password is hunter2", ["hunter2"]), ("<password>hunter2</password>", ["hunter2"]), ("| password | hunter2 |", ["hunter2"]),
    ("verification code: 123456", ["123456"]), ("userPassword: hunter2", ["hunter2"]), ("const apiKey = 'zz11yy22'", ["zz11yy22"]),
    ("Cookie: sid=abc123; theme=dark", ["abc123"]), ("Set-Cookie: sid=abc123", ["abc123"]), ("private_key_passphrase: hunter2", ["hunter2"]),
    # Connection strings and URLs.
    ("Server=db;User=sa;Password=p@ss w0rd;Encrypt=yes", ["p@ss", "w0rd"]), ("postgres://app:p@ss/w0rd@db:5432/x", ["p@ss", "w0rd"]),
    ("redis://:hunter2@cache:6379", ["hunter2"]), ("https://0123456789abcdef0123@github.com/x", ["0123456789abcdef"]),
    ("https://x.blob/?sv=1&sig=abcDEF123%2B", ["abcDEF123"]),
    # Providers.
    ("ghp_" + "A1b2C3d4E5f6G7h8I9j0", ["A1b2C3d4"]), ("github_pat_" + "11AAAAAAA0abcdefghij", ["abcdefghij"]),
    ("xoxb-" + "123456789012-abcdefghij", ["abcdefghij"]), ("AIza" + "SyA1234567890abcdefghijklmnopqrstuv", ["abcdefghij"]),
    ("sk_live_" + "abcdefghij123456", ["abcdefghij"]), ("eyJ" + "hbGciOiJIUzI1.eyJzdWIiOiIxMjM0.c2lnbmF0dXJl", ["c2lnbmF0"]),
    ("123456789:" + "AAabcdefghijklmnopqrstuvwxyz0123456", ["abcdefghij"]), ("hf_" + "abcdefghijklmnopqrst", ["abcdefghij"]),
    ("https://hooks.slack.com/services/" + "T000/B000/abcdefgh", ["abcdefgh"]),
    ("https://discord.com/api/webhooks/" + "123/abcdefgh", ["abcdefgh"]),
    # No label sign, a short option, a plain "key", and no label at all.
    ("password hunter2", ["hunter2"]), ("my passphrase Tr0ub4dor&3 ok", ["Tr0ub4dor"]), ("api key zz11yy22", ["zz11yy22"]),
    ("mysql -phunter2 shop", ["hunter2"]), ("mysqldump -h db -u root -p'hunter 2' shop", ["hunter 2"]), ("mariadb -u root -phunter2", ["hunter2"]),
    ("sshpass -p hunter2 ssh me@host", ["hunter2"]), ("sshpass -phunter2 ssh me@host", ["hunter2"]),
    ("key: zz11yy22xx33ww44", ["zz11yy22"]), ('"key": "zz11yy22-xx33ww44"', ["zz11yy22", "xx33ww44"]),
    ("sent Zq1" + "aB3dE5fG7h" * 3 + " to it", ["aB3dE5fG7h"]),
    # Hidden characters and colour codes can't split a secret.
    ("pass\u200bword: hunter2", ["hunter2"]), ("\x1b[31mtoken\x1b[0m=99887766", ["99887766"]),
]

# Ordinary text that must come through exactly as it is.
PLAIN = [
    "input_tokens=83362 commit 36ccb42ab99a", "sorted(rows, key=lambda r: r.n)", "max_tokens: 4096", "total tokens: 12,345",
    "token_count=512, token_limit=9000", "def login(user, password: str) -> bool:", "password = None", "if token == expected:",
    "API_KEY=$OPENAI_API_KEY", 'os.environ["HOME"]', "2026-12-21 18:57:03,123 INFO done", "order 1234567890123456 shipped",
    "pi = 3.14159265358979", "https://example.com:8080/a?b=c", "git@github.com:someone/repo.git", "ls ~/project && echo ok",
    "The keyboard has 104 keys: good", "basic understanding of it", "monkey: banana", "commit 0123456789abcdef0123456789abcdef01234567",
    "Reading tokens.py", "tokenizer = load()", "a secretary: Kim", "pinned: yes",
    "password reset is done", "password sha256 hash", "key: name", "key: 42", "key = row.id", "mysql -u root -p shop", "mysql -h db -P 3306",
    "mkdir -p a1b2c3", "3f2504e0-4f89-11d3-9a0c-0305e82c3301", "api key rotation next week",
]


class Masking(unittest.TestCase):
    def test_secrets_are_hidden(self):
        for text, parts in SECRETS:
            with self.subTest(text[:40]):
                out = api.mask(text)
                self.assertIn(api.HIDDEN, out)
                for part in parts:
                    self.assertNotIn(part, out)

    def test_ordinary_text_is_kept(self):
        for text in PLAIN:
            with self.subTest(text):
                self.assertEqual(api.mask(text), text)

    def test_text_around_a_secret_is_kept(self):
        self.assertEqual(api.mask("API_KEY=zz11 python run.py"), "API_KEY=[hidden] python run.py")
        self.assertEqual(api.mask('{"token": "zz11", "name": "Ann"}'), '{"token": [hidden], "name": "Ann"}')
        self.assertEqual(api.mask("card 4111 1111 1111 1111 ok"), "card [hidden] ok")
        self.assertIn("name: ok", api.mask("client_secret: |\n  first line\nname: ok"))

    def test_masking_twice_changes_nothing(self):
        for text, _ in SECRETS:
            once = api.mask(text)
            with self.subTest(text[:40]):
                self.assertEqual(api.mask(once), once)

    def test_a_secret_cut_by_the_length_limit_is_not_shown(self):
        for shown in range(1, 60):  # the limit falls on every position inside the secret
            text = "x " * ((api.FIELD_MAX - shown) // 2) + "sk-proj-" + "Q7" * 40
            self.assertNotIn("Q7Q7", api.clean(text, api.FIELD_MAX))
        for limit in range(5, 40):
            self.assertNotIn("hunter", api.clean("my password: hunter2hunter2 and more", limit))

    def test_invisible_characters_and_command_line_passwords(self):
        for text in ["pass\u00adword: hunter2longvalue9", "pass\u2066word: hunter2longvalue9", "token\u180e: hunter2longvalue9",
                     "password is: hunter2", "redis-cli -a hunter2", "redis-cli -h db --pass hunter2", "curl -ume:hunter2 x",
                     "card 4111\u20111111\u20111111\u20111111"]:
            out = api.clean(text)
            self.assertNotIn("hunter2", out, repr(text))
            self.assertNotIn("1111", out, repr(text))

    def test_nested_tool_arguments(self):
        args = {"env": {"MY_TOKEN": "zz11yy22", "HOME": "/x"}, "headers": [{"Authorization": "Basic abc"}], "n": 5,
                "deep": {"list": ["password: hunter2"]}}
        out = str(api._mask_args(args))
        for part in ("zz11yy22", "Basic abc", "hunter2"):
            self.assertNotIn(part, out)
        self.assertIn("/x", out)

    def test_hostile_input_stays_fast(self):
        n = api.FIELD_MAX
        for text in ["a" * n, "1 " * (n // 2), "password" * (n // 8), "://" * (n // 3), '"' * n, "\\" * n, "-u " * (n // 3), "<" * n,
                     "password: '" * (n // 11), "| " * (n // 2), "-" * n, "A" * 70 + "\n" * 1000, "://a:" * (n // 5), "token=[" * (n // 7),
                     "-----BEGIN PRIVATE KEY" * (n // 22), "eyJ" * (n // 3), "a.b-" * (n // 4), "secret: |\n" * (n // 10),
                     "password " * (n // 9), "mysql " * (n // 6), "mysql -p'" * (n // 9), "sshpass -p " * (n // 11), "key: " * (n // 5),
                     "aB" * (n // 2), "key: " + "a" * n]:
            start = time.perf_counter()
            api.mask(text)
            self.assertLess(time.perf_counter() - start, 1.5, text[:20])


if __name__ == "__main__":
    unittest.main()
