'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { openStore, acceptHook, MAX_AGE, literal } = require('../src/core.cjs');
const fixture = (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cursor-hq-test-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const root = path.join(dir, 'workspace'), other = path.join(dir, 'other');
  fs.mkdirSync(root); fs.mkdirSync(other);
  const store = openStore(path.join(dir, 'storage'), root);
  return { dir, root, other, store };
};
const hook = (root, name, generation = 'gen-one', fields = {}) => ({
  hook_event_name: name, conversation_id: 'fixture-session', generation_id: generation,
  workspace_roots: [root], ...fields
});
test('Cursor hook observation is off by default and workspace-scoped', t => {
  const {root, other, store} = fixture(t);
  assert.equal(acceptHook(store, hook(root, 'beforeSubmitPrompt'), 120000), false);
  store.setConsent('observe', true);
  assert.equal(acceptHook(store, hook(other, 'beforeSubmitPrompt'), 120000), false);
  assert.equal(acceptHook(store, {...hook(root, 'beforeSubmitPrompt'), workspace_roots:[root,other]}, 120000), false);
  assert.equal(acceptHook(store, hook(root, 'beforeSubmitPrompt', 'gen-one', {prompt:'NEVER SAVED', transcript_path:'NEVER SAVED', user_email:'NEVER SAVED'}), 120000), true);
  const output = fs.readdirSync(store.events).map(p => fs.readFileSync(path.join(store.events,p),'utf8')).join('');
  assert.doesNotMatch(output, /NEVER SAVED|fixture-session|gen-one|transcript|email/);
  assert.equal(store.activity(120001)[0].status, 'working');
});
test('stop is terminal for observation but never records work commitment or completion', t => {
  const {root, store} = fixture(t);
  store.setConsent('observe', true); store.setConsent('recording', true);
  acceptHook(store, hook(root, 'beforeSubmitPrompt'), 120000);
  acceptHook(store, hook(root, 'stop', 'gen-one', {status:'completed'}), 121000);
  acceptHook(store, hook(root, 'beforeSubmitPrompt'), 122000); // late same generation
  assert.equal(store.activity(123000)[0].status, 'idle');
  assert.deepEqual(store.brain().records, []);
  acceptHook(store, hook(root, 'beforeSubmitPrompt', 'gen-two'), 124000);
  acceptHook(store, hook(root, 'stop', 'gen-one', {status:'aborted'}), 125000); // delayed old turn
  assert.equal(store.activity(126000)[0].status, 'working');
  assert.equal(store.activity(126000 + MAX_AGE)[0].status, 'unknown');
  store.setConsent('observe', false);
  assert.deepEqual(store.activity(126001), []);
});
test('explicit owner completion creates a durable linked Markdown record once, without backfill',t => {
  const {store} = fixture(t);
  const old = store.addTask('Old explicit task');
  store.complete(old.id, 'Recorded prior to opt-in');
  store.setConsent('recording',true);
  const task = store.addTask('Verify Cursor port');
  const receipt = store.complete(task.id,'Proved with a synthetic test');
  assert.equal(store.complete(task.id,'Must not replace it').id,receipt.id);
  const data = store.brain();
  assert.equal(data.records.length,1);
  assert.equal(data.records[0].task,task.id);
  assert.equal(data.records[0].provenance,'owner-confirmed local task');
  assert.notEqual(data.records[0].agent,'default');
  const md = fs.readFileSync(path.join(store.completions,task.id+'.md'),'utf8');
  assert.match(md,/Verify Cursor port/); assert.match(md,/Proved with a synthetic test/);
  store.setConsent('recording',false);
  assert.deepEqual(store.brain().records,[]);
  assert.ok(fs.existsSync(path.join(store.completions,task.id+'.md')));
});
test('selected Obsidian import is inert, bounded and export is exclusive and scoped',t => {
  const {store, dir} = fixture(t);
  const vault = path.join(dir,'Vault'), target = path.join(vault,'Agentic Brain');
  fs.mkdirSync(target,{recursive:true});
  const source = path.join(vault,'Reference.md');
  fs.writeFileSync(source,'# Heading\n\n<script>alert(0)</script>\n[[link]]\nAPI_KEY=abcdefghijklmnop\n');
  assert.throws(() => store.importNote(source),/enable/i);
  store.setConsent('recording',true);
  const ref = store.importNote(source);
  assert.equal(store.importNote(source).id,ref.id);
  assert.equal(store.brain().imports.length,1);
  assert.equal(ref.text.includes('abcdefghijklmnop'),false);
  assert.equal(store.exportNotes(target).written,1);
  assert.equal(store.exportNotes(target).existing,1);
  assert.throws(() => store.exportNotes(vault),/dedicated/i);
  const file=path.join(target,fs.readdirSync(target)[0]);
  assert.match(fs.readFileSync(file,'utf8'),/    # Heading\n    \n    <script>/);
  fs.writeFileSync(file,'owner edit');
  const report = store.exportNotes(target);
  assert.equal(report.conflicts,1);
  assert.equal(fs.readFileSync(file,'utf8'),'owner edit');
  assert.match(fs.readFileSync(source,'utf8'),/API_KEY=abcdefghijklmnop/);
  assert.equal(literal('a\n    b'), '    a\n        b');
  store.setConsent('recording', false);
  assert.throws(() => store.exportNotes(target),/enable/i);
});
test('registered hook script reads bounded stdio, never prompts onward and fails open without a configured workspace',t=>{
  const {dir} = fixture(t);
  const r = spawnSync(process.execPath,[path.join(__dirname,'../src/hook.cjs'),path.join(dir,'missing.json')],{encoding:'utf8',input:'{"sensitive":"never echo"}'});
  assert.equal(r.status,0);assert.equal(r.stdout.trim(),'{}');assert.equal(r.stderr,'');
});

test('local board stable IDs, assignment/status/audit and explicit close/reopen persist',t=>{
  const {root,dir,store}=fixture(t);
  store.setConsent('recording',true);
  const task=store.addTask('New card',{description:'Check exact APIs',project:'Cursor'});
  assert.equal(task.status,'backlog');
  assert.throws(()=>store.changeTask(task.id,{status:'done'}),/explicit/i);
  store.changeTask(task.id,{status:'ready',assignee:'Reviewer'});
  store.changeTask(task.id,{status:'in_progress'});
  store.changeTask(task.id,{status:'blocked',evidence:'A precise blocker'});
  store.changeTask(task.id,{status:'review',title:'Check the host bridge',evidence:'Synthetic host run passed'});
  const first=store.complete(task.id,'Owner approved the result');
  const persistent=openStore(path.join(dir,'storage'),root);
  assert.equal(persistent.tasks()[0].id,task.id);
  assert.equal(persistent.tasks()[0].status,'done');
  assert.equal(persistent.tasks()[0].assignee,'Reviewer');
  assert.deepEqual(persistent.tasks()[0].history.map(e=>e.type),['created','updated','updated','updated','updated','closed']);
  assert.equal(persistent.brain().records[0].agent,'Reviewer');
  persistent.reopen(task.id,'Owner saw a missing edge');
  assert.equal(persistent.tasks()[0].status,'ready');
  const second=persistent.complete(task.id,'Fixed and independently verified');
  assert.notEqual(first.id,second.id);
  assert.equal(persistent.brain().records.length,2);
});
