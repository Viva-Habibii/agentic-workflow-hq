import test from "node:test";
import assert from "node:assert/strict";
import { initial, markdown, mask, transition } from "../src/core.mjs";

function records(text) {
  const apply = (s, op, fields) => transition(s, { op, revision: s.revision, ...fields });
  let state = apply(initial(), "recording", { enabled: true, confirm: true });
  state = apply(state, "import", { name: "selected-fictional.md", text, confirm: true });
  state = apply(state, "create", { title: "Synthetic card" });
  state = apply(state, "close", { id: state.cards[0].id, evidence: text, confirm: true });
  return state.records;
}

const marker = "[redacted private key]";
const payload = "FAKEORCASYNTHETICKEYBODY";
for (const type of ["PRIVATE KEY", "RSA PRIVATE KEY", "EC PRIVATE KEY", "OPENSSH PRIVATE KEY"]) {
  for (const complete of [true, false]) {
    test(type + " " + (complete ? "complete" : "cut off") + " masked in Brain copies and exports", () => {
      const input = "ordinary prefix\n-----BEGIN " + type + "-----\n" + payload +
        (complete ? "\n-----END " + type + "-----\nordinary suffix" : "");
      assert.equal(mask(input), "ordinary prefix\n" + marker + (complete ? "\nordinary suffix" : ""));
      const saved = records(input);
      assert.equal(saved.length, 2);
      for (const record of saved) {
        assert.match(record.body, /\[redacted private key\]/);
        assert.ok(!record.body.includes(payload));
        assert.ok(!markdown(record).includes(payload));
      }
    });
  }
}

for (const [name, sample, probe] of [
  ["Bearer", "Bearer FAKEbearer123456789", "FAKEbearer"],
  ["JSON password", '{"password": "FAKEjsonpw99"}', "FAKEjsonpw"],
  ["GitHub fine-grained PAT", "github_pat_FAKEFAKEFAKEFAKEFAKE1234", "FAKEFAKEFAKE"],
  ["AWS access ID", "AKIAFAKEFAKEFAKE1234", "AKIAFAKE"],
]) {
  test(name + " stays masked in imported and completed Brain notes", () => {
    assert.ok(!mask(sample).includes(probe));
    for (const record of records(sample)) {
      assert.match(record.body, /\[redacted(?: token)?\]/);
      assert.ok(!markdown(record).includes(probe));
    }
  });
}
test("complete adjacent keys redact independently without consuming surrounding prose", () => {
  const pem = type => "-----BEGIN " + type + "-----\n" + payload + "\n-----END " + type + "-----";
  assert.equal(mask(pem("PRIVATE KEY") + "\nkeep this\n" + pem("RSA PRIVATE KEY") + "\nkeep that"),
    marker + "\nkeep this\n" + marker + "\nkeep that");
});
