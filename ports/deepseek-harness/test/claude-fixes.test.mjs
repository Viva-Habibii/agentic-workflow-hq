import test from 'node:test'
import assert from 'node:assert/strict'
import {applyCommand, fresh, markdown, mask} from '../src/board.js'

const tx = (s, op, fields = {}) => applyCommand(s, {op, expected:s.revision, ...fields})
const keyBody = 'SYNTHETICKEYBODY123'
const forms = ['', 'RSA ', 'EC ', 'OPENSSH ']

function checkRecords(text, probe) {
  const forbid = value => assert.ok(!value.includes(probe), 'synthetic secret must not survive')
  forbid(mask(text))
  let s = tx(fresh(), 'recording', {value:true})
  s = tx(s, 'reference', {name:'Fixture.md', body:text, confirm:true})
  s = tx(s, 'create', {title:'Fictional card', assignee:'Fixture'})
  s = tx(s, 'move', {id:s.cards[0].id, cardRev:1, lane:'review'})
  s = tx(s, 'close', {id:s.cards[0].id, cardRev:2, evidence:text, confirm:true})
  assert.equal(s.notes.length, 2)
  for (const n of s.notes) {
    forbid(JSON.stringify(n))
    forbid(markdown(n))
  }
  forbid(s.cards[0].history.at(-1).detail)
}

for (const kind of forms) for (const cut of [false, true]) {
  const type = kind + 'PRIVATE KEY'
  test(type + (cut ? ' cut off' : ' complete') + ' is masked in copies and receipts', () => {
    const secret = '-----BEGIN '+type+'-----\n'+keyBody+(cut?'':'\n-----END '+type+'-----\nKeep this line')
    checkRecords(secret, keyBody)
    assert.equal(mask(secret), '[redacted private key]'+(cut?'':'\nKeep this line'))
  })
}

test('JSON password redaction survives escapes and leaves sibling fields intact', () => {
  const secret=JSON.stringify({password:'SYNTHETIC_JSON_PASSWORD "quotes" \\slash', label:'keep'})
  checkRecords(secret,'SYNTHETIC_JSON_PASSWORD')
  assert.deepEqual(JSON.parse(mask(secret)), {password:'[redacted]',label:'keep'})
})
test('existing Bearer, GitHub PAT and AWS token redactions stay effective', () => {
  checkRecords('Bearer FAKEbearer123456789','FAKEbearer')
  checkRecords('github_pat_FAKEFAKEFAKEFAKEFAKE1234','FAKEFAKEFAKE')
  checkRecords('AKIAFAKEFAKEFAKE1234','AKIAFAKE')
})
