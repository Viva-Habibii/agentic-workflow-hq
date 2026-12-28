import test from 'node:test';
import assert from 'node:assert/strict';
import { applyBoard, createBoard, mask, noteMarkdown, selectedMarkdown } from '../src/core.mjs';

const update = (b, a) => applyBoard(b, {consentEpoch: b.consentEpoch, ...a});

function redactedAcrossCapture(value, marker, replacement = '[redacted]') {
  let b = update(createBoard(), {type: 'recording', enabled: true, confirmed: true});
  b = update(b, {type: 'create', title: 'Fixture', description: value});
  const c = b.cards[0];
  b = update(b, {type: 'close', id: c.id, revision: c.revision, confirmed: true, evidence: value});
  b = update(b, {type: 'reference', name: 'fixture.md', confirmed: true, text: value});
  for (const output of [mask(value), selectedMarkdown(value), c.description, ...b.notes.map(noteMarkdown)]) {
    assert.ok(!output.includes(marker), 'synthetic secret material must not survive masking');
    assert.ok(output.includes(replacement), 'masked output must contain an explicit redaction');
  }
}

for (const type of ['', 'RSA ', 'EC ', 'OPENSSH ']) {
  for (const complete of [true, false]) {
    test((complete ? 'complete ' : 'truncated ') + type + 'PRIVATE KEY redacts in board and notes', () => {
      const label = type + 'PRIVATE KEY';
      const value = 'Before\n-----BEGIN ' + label + '-----\nMIIFAKEFAKEBODY' +
        (complete ? '\n-----END ' + label + '-----\nAfter' : '');
      redactedAcrossCapture(value, 'FAKEFAKEBODY', '[redacted private key]');
      assert.equal(mask(value), 'Before\n[redacted private key]' + (complete ? '\nAfter' : ''));
    });
  }
}

test('bare Bearer authorization value masks independently of a header', () => {
  redactedAcrossCapture('Before\nBearer FAKEbearer123456789\nAfter', 'FAKEbearer');
  assert.equal(mask('Bearer x'), 'Bearer [redacted]');
  assert.equal(mask('Authorization: Bearer FAKEbearer123456789'), 'Authorization: Bearer [redacted]');
  assert.equal(mask('Bearer FAKEbearer_+./~==; next'), 'Bearer [redacted]; next');
});
test('GitHub fine-grained token masks even without an assignment', () => {
  redactedAcrossCapture('Before (github_pat_FAKEFAKEFAKEFAKEFAKE1234) After', 'FAKEFAKEFAKE');
  assert.equal(mask('github_pat_testing_with_underscores123'), '[redacted]');
});
test('quoted JSON password masks with surrounding JSON and escaped content preserved safely', () => {
  redactedAcrossCapture('{"password": "FAKEjsonpw99"}', 'FAKEjsonpw');
  assert.equal(mask('{"password": "x"}'), '{"password": "[redacted]"}');
  const input = JSON.stringify({password: 'fake"internal\\\\part', other: 'preserve me'});
  const expected = JSON.stringify({password: '[redacted]', other: 'preserve me'});
  assert.equal(mask(input), expected);
  assert.equal(mask(expected), expected);
  assert.equal(mask('{"password": "cut-off'), '{"password": "[redacted]"');
});

test('credential labels do not consume Bearer before its token can be masked', () => {
  for (const input of ['token: Bearer DEMOonlySensitive', 'secret="bEaReR DEMOonlySensitive"', 'api-key=Bearer DEMOonlySensitive']) {
    redactedAcrossCapture(input, 'DEMOonlySensitive');
  }
});
