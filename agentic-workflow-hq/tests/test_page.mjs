// The page itself, run in Node against a tiny stand-in for the browser. Run: node test_page.mjs
// Answers arrive when a test says so, which is how slow and out-of-order answers are tested.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { afterEach, test } from 'node:test'
import { fileURLToPath } from 'node:url'

const file = process.env.AGENTIC_WORKFLOW_HQ_PAGE || join(dirname(fileURLToPath(import.meta.url)), '..', 'desktop', 'plugin.js')

// ---- the stand-in browser ----
class Node {
  constructor(tag) { Object.assign(this, { tag, attrs: {}, childNodes: [], parent: null, on: {}, style: {}, dataset: {}, scrollTop: 0, scrollHeight: 0, clientHeight: 0 }) }
  get children() { return this.childNodes.filter((c) => c instanceof Node) }
  setAttribute(k, v) { this.attrs[k] = String(v); if (k === 'value') this._value = String(v) }
  getAttribute(k) { return this.attrs[k] ?? null }
  addEventListener(k, f, capture = false) { (this.on[k] ??= []).push([f, !!capture]) }
  // as in a browser: capturing listeners from the outside in, then the target, then bubbling back out
  fire(k, event = {}) {
    let stopped = false
    const e = { target: this, preventDefault() {}, stopPropagation() { stopped = true }, ...event }
    const up = []
    for (let n = this.parent; n; n = n.parent) up.push(n)
    const run = (n, capture) => { for (const [f, c] of n.on[k] || []) if (capture === undefined || c === capture) f(e) }
    for (const n of [...up].reverse()) if (!stopped) run(n, true)
    if (!stopped) run(this)
    for (const n of up) if (!stopped) run(n, false)
  }
  append(...kids) { for (const k of kids) { k?.remove?.(); if (k instanceof Node) k.parent = this; this.childNodes.push(k instanceof Node ? k : String(k)) } }
  prepend(...kids) { const old = this.childNodes; this.childNodes = []; this.append(...kids); this.childNodes.push(...old.filter((k) => !kids.includes(k))) }
  replaceChildren(...kids) { for (const k of this.children) k.parent = null; this.childNodes = []; this.append(...kids) }
  remove() { if (this.parent) { this.parent.childNodes = this.parent.childNodes.filter((c) => c !== this); this.parent = null } }
  focus() { document.activeElement = this }
  closest(cls) { return `.${this.attrs.class}` === cls ? this : this.parent?.closest(cls) ?? null }
  get textContent() { return this.childNodes.map((c) => (c instanceof Node ? c.textContent : c)).join('') }
  set textContent(v) { this.replaceChildren(...(v === '' ? [] : [v])) }
  set className(v) { this.attrs.class = v }
  get classList() { return { toggle: (c, on) => { const all = new Set((this.attrs.class || '').split(' ')); on ? all.add(c) : all.delete(c); this.attrs.class = [...all].join(' ') } } }
  // like a real <select>: only a value that one of its options has can be set
  get value() { return this.tag === 'select' ? (this._value ?? this.children[0]?.value ?? '') : (this._value ?? '') }
  // like a browser: a one-line box drops line breaks
  set value(v) { this._value = this.tag === 'input' ? String(v).replace(/[\r\n]/g, '') : this.tag === 'select' && !this.children.some((o) => o.value === v) ? '' : v }
  all(test) { return this.children.flatMap((c) => [...(test(c) ? [c] : []), ...c.all(test)]) }
  cls(name) { return this.all((n) => (n.attrs.class || '').split(' ').includes(name)) }
}

let timers = []
const listeners = {}
globalThis.document = { createElement: (t) => new Node(t), createElementNS: (_, t) => new Node(t), hidden: false, addEventListener: (k, f) => { listeners[k] = f }, removeEventListener: (k, f) => { if (listeners[k] === f) delete listeners[k] } }
globalThis.window = { addEventListener: (k, f) => { listeners[k] = f }, removeEventListener: (k, f) => { if (listeners[k] === f) delete listeners[k] } }
let onFrame = null // a test runs frames itself, with the times it chooses
let frameTime = 1000
globalThis.requestAnimationFrame = (f) => { onFrame = f; return 1 }
globalThis.cancelAnimationFrame = () => { onFrame = null }
globalThis.setTimeout = (f, ms) => { const t = { f, ms }; timers.push(t); return t }
globalThis.clearTimeout = (t) => { timers = timers.filter((x) => x !== t) }

const host = globalThis.officeHost = { navigate() {} } // what the page gets from Hermes Desktop; the forms' tests add to it
const code = readFileSync(file, 'utf8')
  .replace("from '@hermes/plugin-sdk'", `from 'data:text/javascript,export const ROUTES_AREA="r",SIDEBAR_NAV_AREA="n",PALETTE_AREA="p",host=globalThis.officeHost'`)
  .replace("from 'react/jsx-runtime'", `from 'data:text/javascript,export const jsx=(type,props)=>({type,props})'`)
  .replace("from 'react'", `from 'data:text/javascript,export const useRef=(current)=>({current}),useEffect=()=>{},useSyncExternalStore=(_,get)=>get()'`)
const page = await import('data:text/javascript;base64,' + Buffer.from(code).toString('base64'))
const VERSION = code.match(/VERSION = '([^']+)'/)?.[1]

// ---- made-up answers ----
const NOW = 1_800_000_000
const tokens = { input: 1000, output: 100, cached: 50, reasoning: 0, calls: 3, cost: 0 }
const agent = (profile, more = {}) => ({ profile, name: `Agent ${profile}`, status: 'working', problem: null, activity: 'Busy', tokens, ...more })
// Only the office of the main agent can add agents and set them up. The backend says so, and names which.
const state = (agents = [agent('a'), agent('b')], today = {}) =>
  ({ version: VERSION, privacy: 1, now: NOW, agents, full: agents.map((a) => a.profile), manage: agents.some((a) => a.profile === 'default') ? agents.map((a) => a.profile) : [], today: { input: 1, output: 2, cached: 3, calls: 4, partial: false, ...today } })
const desk = (who, more = {}) => ({
  privacy: 1, now: NOW, agent: agent(who), session: { key: `key${who}`, title: `Title ${who}`, model: 'm', tokens },
  feed: [{ t: NOW, kind: 'tool', head: 'Running a command', text: `command ${who}` }, { t: NOW, kind: 'result', head: 'Result', text: `result ${who}` }],
  rounds: { items: [{ t: NOW, n: 1, turn: 1, fresh: 5, cached: 0, output: 5, latency: 1 }], total: 1 },
  chain: { cards: [], branches: false, more: false }, note: '', progress: null, todos: [], cards: [],
  sessions: [{ key: `key${who}`, title: `Title ${who}`, last: NOW - 60 }, { key: 'old', title: 'Older chat', last: NOW - 7200 }], problems: [], full: true, ...more,
})

let stop = null
afterEach(() => { stop?.(); stop = null; timers = []; document.hidden = false; delete window.matchMedia; delete window.hermesDesktop; delete window.ResizeObserver; delete host.request; delete host.notify; delete host.state })
// One of the values that Hermes Desktop keeps up to date for a plugin.
const atom = (value) => { const on = new Set(); return { get: () => value, set(v) { value = v; for (const f of on) f(v) }, listen(f) { on.add(f); return () => on.delete(f) }, on } }
const settle = async () => { for (let i = 0; i < 20; i++) await null }

async function start(first = state(), more = {}) {
  const root = new Node('div')
  const asked = []
  let office = null // the latest /state that arrived
  const rest = (path, options) => {
    if (path === '/manage') { app.checks++; return Promise.resolve(app.manage ? app.manage() : { version: office.version, manage: office.manage }) }
    return new Promise((yes, no) => asked.push({ path, options, yes: (v) => { if (path === '/state') office = v; yes(v); return settle() }, no: (m) => { no(new Error(m)); return settle() } }))
  }
  const app = {
    root, asked, checks: 0,
    pending: (part) => asked.filter((a) => a.path.includes(part)).at(-1),
    // the three-second timers
    async tick() { const due = timers.filter((t) => t.ms === 3000); timers = timers.filter((t) => t.ms !== 3000); for (const t of due) t.f(); await settle() },
    async open(who) { root.cls('ohq-desk').find((n) => n.attrs['data-profile'] === who).fire('click'); await settle() },
    async pick(value) { const p = root.all((n) => n.tag === 'select')[0]; p.value = value; p.fire('change'); await settle() },
    text: () => root.childNodes[0].childNodes.slice(1).map((n) => n.textContent).join('\n'), // without the style sheet
    error: () => root.cls('ohq-err')[0],
    glass: () => root.cls('ohq-win-body')[0]?.textContent,
    picker: () => root.all((n) => n.tag === 'select')[0],
  }
  const heard = {}
  app.hear = (type) => heard[type]?.({ type, payload: { written: ['full_transcripts'] } })
  app.heard = heard
  stop = page.mountOffice(root, { rest, onEvent: (type, f) => { heard[type] = f; return () => delete heard[type] }, ...more })
  if (first) await app.pending('/state').yes(first)
  return app
}

// ---- switching ----
test('An unreadable share preference fails closed', async () => {
  const app = await start(state(), { storage: { get() { throw Error('unreadable') } } })
  assert.match(app.text(), /Desk 1/)
  assert.doesNotMatch(app.text(), /Agent a/)
})

test('Share immediately removes private details and drops late desk replies', async () => {
  const app = await start()
  await app.open('a')
  const late = app.pending('/desk/a')
  const button = app.root.all(n => n.textContent === 'Screen share privacy' && n.tag === 'button')[0]
  button.fire('click')
  assert.doesNotMatch(app.text(), /Agent a|Agent b|command a/)
  await late.yes(desk('a'))
  await app.pending('/state').yes(state())
  assert.match(app.text(), /Desk 1/)
  assert.doesNotMatch(app.text(), /Agent a|Agent b|command a/)
  const count = app.asked.length
  app.root.cls('ohq-desk')[0].fire('click')
  assert.equal(app.asked.length, count)
  button.fire('click')
  assert.doesNotMatch(app.text(), /Agent a/)
  await app.pending('/state').yes(state())
  assert.match(app.text(), /Agent a/)
})
test('workflow insights announce unavailable evidence and read-only impact', async () => {
  const app = await start({ ...state(), workflow: true })
  app.root.all(n=>n.tag==='button'&&n.textContent==='Insights')[0].fire('click')
  await app.pending('/workflow').yes({ available:true, decision:[3], quiet:null, receipts:null, collisions:null, rehearsal:[{desk:'a',ready:2,running:1,review:0}] })
  assert.match(app.text(), /One input could unblock work assigned to 3 other visible desks/)
  assert.match(app.text(), /No declared scope tags/)
  const select=app.root.all(n=>n.tag==='select')[0]
  select.value='0';select.fire('change')
  assert.match(app.text(), /2 ready, 1 running, 0 review-stage assignments/)
  assert.match(app.text(), /No reassignment/)
})

test('usage only keeps current, unambiguous account quota windows', () => {
  const reset = Date.now() + 60000
  const w = { scope: 'account', label: 'weekly', used_percent: 72, resets_at: reset }
  const provider = { slug: 'openai-codex', authenticated:true, usage: { windows: [w] } }
  assert.deepEqual(page.usageWindows({ providers: [provider] }), [{ name: 'Codex', label: 'weekly', used: 72, resets: reset }])
  assert.equal(page.usageWindows({ providers: [{ ...provider, slug: 'anthropic' }] }).length, 0)
  assert.equal(page.usageWindows({ providers: [{ ...provider, authenticated:false }] }).length, 0)
  assert.equal(page.usageWindows({ providers: [{ ...provider, usage:{windows:[{...w,label:'Session'}]} }] })[0].label,'session')
  assert.equal(page.usageWindows({ providers: [{ ...provider, usage:{windows:[w],last_known:{}} }] }).length,0)
  assert.equal(page.usageWindows({ providers: [{ ...provider, usage: { windows: [w, w] } }] }).length, 0)
  assert.equal(page.usageWindows({ providers: [{ ...provider, usage: { windows: [{ ...w, scope: 'model' }] } }] }).length, 0)
})

test('usage reads the labels and Claude providers Hermes really sends', () => {
  const reset = new Date(Date.now() + 60000).toISOString()
  const win = (label, scope = 'account') => ({ scope, label, used_percent: 40, resets_at: reset })
  const usage = { windows: [win('Current session'), win('Current week'), win('Opus week', 'model')] }
  const names = (provider) => page.usageWindows({ providers: [provider] }).map((w) => w.name + ' ' + w.label)
  // as Hermes sends them: no auth_type on a signed-in Anthropic row, external_process on the Claude Code one
  const anthropic = { slug: 'anthropic', authenticated: true, usage }
  const claudeCode = { slug: 'claude-subscription-directsdk-experimental', authenticated: true, auth_type: 'external_process', usage }
  assert.deepEqual(names(anthropic), ['Claude current session', 'Claude current week'])
  assert.deepEqual(names(claudeCode), ['Claude Code current session', 'Claude Code current week'])
  assert.deepEqual(names({ ...anthropic, auth_type: 'api_key' }), [])
  assert.deepEqual(names({ ...claudeCode, authenticated: false }), [])
  assert.equal(page.usageWindows({ providers: [anthropic, claudeCode] }).length, 4)
})

test('usage says which signed-in provider returned nothing usable', () => {
  const providers = [
    { slug: 'openai-codex', authenticated: true },
    { slug: 'claude-subscription-directsdk-experimental', authenticated: true, usage_pending: true },
    { slug: 'anthropic', authenticated: false },
    { slug: 'openrouter', authenticated: true },
  ]
  assert.deepEqual(page.usageNotes({ providers }, []), [
    'Codex: no current, unambiguous subscription limit was returned.',
    'Claude Code: Hermes is still reading the limit. Close this and check again shortly.',
  ])
  assert.deepEqual(page.usageNotes({ providers }, [{ name: 'Codex' }, { name: 'Claude Code' }]), [])
  assert.deepEqual(page.usageNotes({ providers: [] }, []), ['No current, unambiguous subscription limit was returned.'])
})

// Screen box of an SVG group: its polygons and the plant's rotated leaves.
const screenBox = (node) => {
  const points = node.all((n) => n.tag === 'polygon').flatMap((n) => n.attrs.points.split(' ').map((p) => p.split(',').map(Number)))
  if (node.attrs.class==='ohq-floor-plant') {
    const [,x,y,scale]=node.attrs.transform.match(/translate\(([^,]+),([^)]+)\) scale\(([^)]+)\)/).map(Number)
    for(const [px,py] of [[-25,-24],[25,10],[0,0]])points.push([x+px*scale,y+py*scale])
    // Conservative control-point hull of each Bezier leaf. Rotation cannot move a
    // curve outside its control hull, so this checks the entire new sculpted blade.
    for(const leaf of node.cls('ohq-leaf')){
      const deg=Number(leaf.attrs.transform.match(/rotate\(([^)]+)\)/)[1]),a=deg*Math.PI/180
      const numbers=leaf.children[0].attrs.d.match(/-?\d+(?:\.\d+)?/g).map(Number)
      for(let i=0;i<numbers.length;i+=2){
        const [px,py]=numbers.slice(i,i+2)
        points.push([x+scale*(px*Math.cos(a)-py*Math.sin(a)),y+scale*(-24+px*Math.sin(a)+py*Math.cos(a))])
      }
    }
  }
  const xs = points.map((p) => p[0]), ys = points.map((p) => p[1])
  return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)]
}

test('no potted plant is drawn over the paper bin, at any office size', async () => {
  for (let team = 1; team <= 16; team++) {
    const app = await start(state(Array.from({ length: team }, (_, i) => agent('p' + i, { status: 'idle' }))))
    run(1)
    const bin = screenBox(app.root.cls('ohq-office-bin')[0])
    const plants = app.root.cls('ohq-floor-plant')
    assert.equal(plants.length, 2)
    for (const plant of plants.map(screenBox))
      assert.ok(bin[2] <= plant[0] || bin[0] >= plant[2] || bin[3] <= plant[1] || bin[1] >= plant[3], `team ${team}: bin ${bin} under plant ${plant}`)
    stop()
  }
})

test('recap baseline is not marked seen until the user clicks', async () => {
  const app = await start({ ...state(), recap: true })
  await app.pending('/recap').yes({ available: true, cursor: 'baseline', baseline: true })
  app.root.all(n => n.tag === 'button' && n.textContent.startsWith('Recap'))[0].fire('click')
  await app.pending('/recap').yes({ available: true, cursor: 'next', finished: 2, waiting: 1, stuck: 0 })
  assert.match(app.text(), /Finished since last seen: 2/)
  app.root.all(n => n.tag === 'button' && n.textContent === 'Mark seen')[0].fire('click')
  app.root.all(n => n.tag === 'button' && n.textContent.startsWith('Recap'))[0].fire('click')
  assert.match(app.pending('/recap').path, /since=next$/)
})

test('attention badges and summary detail do not show question words', async () => {
  const app = await start(state([agent('a', { attention: { waiting: 2, stuck: 1 } })]))
  assert.match(app.text(), /Waiting on you: 2.*Repeated failures: 1/)
  await app.open('a')
  await app.pending('/desk/a').yes(desk('a', { full: false, attention: { rows: [{ kind: 'waiting', question: 'PRIVATE QUESTION' }, { kind: 'stuck', count: 3, causeCode: 'timeout' }] } }))
  assert.match(app.text(), /Input requested 1: view in Kanban/)
  assert.match(app.text(), /timed out/)
  assert.doesNotMatch(app.text(), /PRIVATE QUESTION/)
})

test('opening another computer wipes the first one at once and ignores its late answer', async () => {
  const app = await start()
  await app.open('a')
  const slow = app.pending('/desk/a')
  await slow.yes(desk('a'))
  assert.match(app.glass(), /command a/)
  await app.tick()
  const late = app.pending('/desk/a')
  assert.notEqual(late, slow)
  await app.open('b')
  assert.doesNotMatch(app.root.cls('ohq-veil')[0].textContent, /command a|result a|Title a/)
  assert.ok(app.pending('/desk/b')) // asked for right away, without waiting for the slow one
  await app.pending('/desk/b').yes(desk('b'))
  await late.yes(desk('a'))
  assert.match(app.glass(), /command b/)
  assert.doesNotMatch(app.root.cls('ohq-veil')[0].textContent, /command a|Title a/)
})

test('the cursor moves for a new step only, never on its own', async () => {
  const app = await start()
  const cursor = () => app.root.cls('ohq-cursor')[0].attrs.class
  await app.open('a')
  await app.pending('/desk/a').yes(desk('a'))
  const first = cursor()
  assert.match(first, /step-/)
  await app.tick()
  await app.pending('/desk/a').yes(desk('a'))
  assert.equal(cursor(), first) // nothing new: it stays where it is
  await app.tick()
  await app.pending('/desk/a').yes(desk('z'))
  assert.notEqual(cursor(), first)
})

test('a, b and back to a: the first answer for a is not shown', async () => {
  const app = await start()
  await app.open('a')
  const first = app.pending('/desk/a')
  await app.open('b')
  await app.open('a')
  const second = app.pending('/desk/a')
  assert.notEqual(first, second)
  await second.yes(desk('a', { note: 'fresh note' }))
  await first.yes(desk('a', { note: 'outdated note' }))
  assert.match(app.text(), /fresh note/)
  assert.doesNotMatch(app.text(), /outdated note/)
})

test('another session: the old screen goes away, also when both look alike', async () => {
  const app = await start()
  await app.open('a')
  await app.pending('/desk/a').yes(desk('a'))
  await app.pick('old')
  assert.doesNotMatch(app.glass(), /command a/)
  assert.match(app.pending('/desk/a').path, /\?session=old$/)
  const same = [{ t: NOW, kind: 'tool', head: 'Running a command', text: 'command X' }, { t: NOW, kind: 'result', head: 'Result', text: 'result Y' }]
  await app.pending('session=old').yes(desk('a', { feed: same, session: { key: 'old', title: 'Older chat', model: '', tokens } }))
  assert.match(app.glass(), /command X.*result Y/) // same time, heading and length as before
  assert.equal(app.picker().value, 'old')
})

test('the monitor follows text that changes without changing length', async () => {
  const app = await start()
  await app.open('a')
  await app.pending('/desk/a').yes(desk('a'))
  await app.tick()
  await app.pending('/desk/a').yes(desk('a', { feed: [{ t: NOW, kind: 'tool', head: 'Running a command', text: 'command z' }, { t: NOW, kind: 'result', head: 'Result', text: 'result z' }] }))
  assert.match(app.glass(), /command z.*result z/)
})

test('a session that dropped off the list goes back to the live one and says so', async () => {
  const app = await start()
  await app.open('a')
  await app.pending('/desk/a').yes(desk('a'))
  await app.pick('old')
  await app.pending('session=old').no('404: {"detail":"Session not in the recent list"}')
  const next = app.pending('/desk/a')
  assert.doesNotMatch(next.path, /session=/)
  await next.yes(desk('a'))
  assert.match(app.text(), /no longer in the recent list/)
  assert.equal(app.picker().value, '')
})

test('closing drops the answer that was on its way, and stops asking', async () => {
  const app = await start()
  await app.open('a')
  const late = app.pending('/desk/a')
  listeners.keydown({ key: 'Escape' })
  await late.yes(desk('a'))
  assert.equal(app.root.cls('ohq-pc').length, 0)
  const count = app.asked.filter((x) => x.path.includes('/desk')).length
  await app.tick()
  assert.equal(app.asked.filter((x) => x.path.includes('/desk')).length, count)
})

test('leaving the page stops everything', async () => {
  const app = await start()
  await app.open('a')
  const late = app.pending('/desk/a')
  stop()
  await late.yes(desk('a'))
  assert.equal(timers.filter((t) => t.ms === 3000).length, 0)
  assert.equal(app.root.childNodes.length, 0)
  assert.equal(listeners.keydown, undefined)
})

// ---- access and errors ----
for (const [name, message, says] of [['the plugin is off for this agent', '404: {"detail":"Plugin not found"}', /not switched on/], ['signed out', '401: {"detail":"Unauthorized"}', /Sign in/]])
  for (const from of ['/state', '/desk/a'])
    test(`${name}, noticed by ${from}: nothing stays on screen`, async () => {
      const app = await start()
      await app.open('a')
      await app.pending('/desk/a').yes(desk('a'))
      await app.tick()
      await app.pending(from).no(message)
      assert.doesNotMatch(app.text(), /Agent a|command a|Title a/)
      assert.match(app.error().textContent, says)
      if (from !== '/state') {
        await app.pending('/state').yes(state()) // asked before Hermes said no
        assert.doesNotMatch(app.text(), /Agent a/)
      }
      await app.tick()
      await app.pending('/state').yes(state())
      assert.match(app.text(), /Agent a/)
      assert.equal(app.error().style.display, 'none')
    })

test('an agent that is no longer shared closes its computer', async () => {
  const app = await start()
  await app.open('b')
  await app.pending('/desk/b').yes(desk('b'))
  await app.tick()
  await app.pending('/state').yes(state([agent('a')]))
  assert.doesNotMatch(app.text(), /command b|Agent b/)
})

test('a passing error keeps the picture, says it may be old, and recovers', async () => {
  const app = await start()
  await app.tick()
  await app.pending('/state').no('500: busy')
  assert.match(app.text(), /Agent a/)
  assert.match(app.error().textContent, /may be old/)
  await app.tick()
  await app.pending('/state').yes(state())
  assert.equal(app.error().style.display, 'none')
})

test('one request at a time, however slow the answers are', async () => {
  const app = await start()
  await app.open('a')
  await app.tick()
  const count = app.asked.length
  for (let i = 0; i < 5; i++) await app.tick()
  assert.equal(app.asked.length, count)
})

test('nothing is asked while the window is hidden', async () => {
  const app = await start()
  document.hidden = true
  const count = app.asked.length
  await app.tick()
  await app.tick()
  assert.equal(app.asked.length, count)
})

test('a page and a backend from different versions ask for a restart', async () => {
  const app = await start({ ...state(), version: '0.0.1' })
  assert.match(app.error().textContent, /Restart Hermes/)
})

// ---- labels that must not go stale ----
test('the sign on the wall and the top of the page carry the full name', async () => {
  const app = await start()
  const signs = app.root.all((n) => n.tag === 'text').map((n) => n.textContent)
  assert.ok(signs.includes('Agentic Workflow') && signs.includes('Headquarters'), signs.join(' | '))
  assert.equal(app.root.all((n) => n.tag === 'h1')[0].textContent, 'Agentic Workflow Headquarters')
})

test('premium wall details keep exact name, readable translucent tag and detailed analog numerals',async()=>{
  const app=await start();const sign=app.root.cls('ohq-wall-sign')[0],clock=app.root.cls('ohq-wall-clock')[0];assert.equal(sign.attrs['aria-label'],'Agentic Workflow Headquarters');assert.deepEqual(sign.all(n=>n.tag==='text').map(n=>n.textContent),['Agentic Workflow','Headquarters']);assert.equal(clock.all(n=>n.tag==='text').length,12);assert.deepEqual(clock.all(n=>n.tag==='text').map(n=>n.textContent),['12','1','2','3','4','5','6','7','8','9','10','11']);const glass=app.root.cls('ohq-glass-surface');assert.equal(glass.length,2);assert.ok(glass.every(n=>Number(n.attrs['fill-opacity'])>=.75&&Number(n.attrs['fill-opacity'])<.85));assert.ok(app.root.cls('ohq-tag').every(n=>n.all(x=>x.tag==='text').length>=2))
})

test('session names and ages and the wall clock stay current', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: new Date(2030, 0, 1, 3, 0) })
  const app = await start()
  const from = (n, axis) => Math.round((n.attrs[axis + 2] - n.attrs[axis + 1]) * 10) / 10 + 0
  const hands = () => app.root.all((n) => n.tag === 'line' && n.attrs.stroke === '#222833').map((n) => [from(n, 'x'), from(n, 'y')])
  assert.deepEqual(hands(), [[8, 0], [0, -12.5]])
  await app.open('a')
  await app.pending('/desk/a').yes(desk('a'))
  const options = app.picker().children
  assert.match(options[1].textContent, /Title a \(1m ago\)/)
  await app.tick()
  t.mock.timers.setTime(new Date(2030, 0, 1, 6, 30).getTime())
  await app.pending('/state').yes(state())
  await app.pending('/desk/a').yes(desk('a', { now: NOW + 600,
    sessions: [{ key: 'keya', title: 'Renamed', last: NOW - 60 }, { key: 'old', title: 'Older chat', last: NOW - 7200 }] }))
  assert.match(options[1].textContent, /Renamed \(11m ago\)/)
  assert.equal(app.picker().children[1], options[1]) // the same element, so an open menu stays open
  assert.deepEqual(hands()[1], [0, 12.5])
})

// ---- what the numbers and lists claim ----
test('the daily total says what it is', async () => {
  const app = await start()
  assert.match(app.text(), /Today(?!,)/)
  assert.doesNotMatch(app.text(), /Sessions active today/)
  await app.tick()
  await app.pending('/state').yes(state(undefined, { partial: true }))
  assert.match(app.text(), /Today, at least/)
})

test('compact toolbar keeps owner daily detail on Usage and clears it on privacy switch', async () => {
  hermes()
  const app = await twoAgents()
  const usage=app.root.all(n=>n.tag==='button'&&n.textContent==='Usage')[0]
  const detail=app.root.cls('ohq-usage-detail')[0]
  assert.equal(usage.attrs['aria-describedby'],detail.attrs.id)
  assert.equal(app.root.cls('ohq-today').length,0)
  assert.match(detail.textContent,/Today:.*Cached.*Rounds/)
  usage.focus()
  await app.tick(); await app.pending('/state').yes(state([agent('default'),agent('b')],{input:2345,partial:true}))
  assert.equal(document.activeElement,usage)
  assert.match(detail.textContent,/Today, at least/)
  const share=app.root.all(n=>n.tag==='button'&&n.textContent==='Screen share privacy')[0]
  share.fire('click'); assert.equal(detail.textContent,''); assert.equal(share.attrs['aria-pressed'],'true')
  await app.pending('/state').yes(state([agent('default'),agent('b')]))
  assert.equal(detail.textContent,''); assert.doesNotMatch(app.text(),/Today:|Today, at least/)
})

test('a limited list of rounds says so', async () => {
  const app = await start()
  await app.open('a')
  const items = Array.from({ length: 48 }, (_, i) => ({ t: NOW + i, n: i + 353, turn: 1, fresh: 5, cached: 0, output: 5, latency: 1 }))
  await app.pending('/desk/a').yes(desk('a', { rounds: { items, total: 400 } }))
  assert.match(app.text(), /Latest 48 of 400 rounds/)
  assert.equal(app.root.all((n) => n.tag === 'tr').length, 49)
})

test('job steps: a line is counted, a branch or a cut-off list is not', async () => {
  const app = await start()
  await app.open('a')
  const cards = ['one', 'two', 'three'].map((title, i) => ({ title, status: 'done', assignee: 'a', current: i === 1 }))
  await app.pending('/desk/a').yes(desk('a', { chain: { cards, branches: false, more: false } }))
  assert.match(app.text(), /card 2 of 3/)
  await app.tick()
  await app.pending('/desk/a').yes(desk('a', { chain: { cards, branches: true, more: true } }))
  assert.doesNotMatch(app.text(), /card 2 of 3/)
  assert.match(app.text(), /3 linked cards shown, there are more/)
})

test('an agent whose data cannot be read is not shown as on a break', async () => {
  const app = await start(state([agent('a', { status: 'unknown', problem: 'unreadable' }), agent('b')]))
  assert.match(app.text(), /No data1/)
  assert.match(app.text(), /Its data cannot be read/)
  await app.open('a')
  await app.pending('/desk/a').yes(desk('a', { session: null, feed: [], sessions: [], rounds: { items: [], total: 0 }, problems: ['unreadable'] }))
  assert.match(app.text(), /could not be read/)
})

test('text from a log is never markup', async () => {
  assert.doesNotMatch(code, /innerHTML|outerHTML|insertAdjacentHTML|document\.write|eval\(|new Function/)
  const app = await start()
  await app.open('a')
  await app.pending('/desk/a').yes(desk('a', { note: '<img src=x onerror=alert(1)>' }))
  assert.equal(app.root.all((n) => n.tag === 'img').length, 0)
  assert.match(app.text(), /<img src=x/)
})

test('the page restricts all external destinations to the deliberate TV allowlist', () => {
  assert.doesNotMatch(code, /fetch\(|XMLHttpRequest|WebSocket|sendBeacon|EventSource|localStorage/)
  assert.doesNotMatch(code, /<script|createElement\('script'|webview|autoplay=1/)
  assert.equal(code.match(/window\.hermesDesktop/g).length, 1) // the one internal function, in one place
  assert.deepEqual([...code.matchAll(/https?:\/\/[^\s'"`]+/g)].map((m) => m[0]), ["http://www.w3.org/2000/svg","https://www.youtube.com/@NBCNews/live","https://www.youtube.com/@ABCNews/live","https://www.youtube.com/@SkyNews/live","https://www.youtube.com/@markets/live","https://www.youtube.com/@YahooFinance/live","https://www.youtube.com/@aljazeeraenglish/live","https://www.youtube.com/@dwnews/live","https://www.tradingview.com/markets/","https://www.youtube-nocookie.com/embed/${id}","https://www.youtube.com/watch?v=${id}","https://www.youtube.com/t/terms","https://policies.google.com/privacy"])
})

test('original sound controller is opt-in, bounded, and closes all voices', () => {
  let calls=0, closed=0, stopped=0, created=0
  const param={setValueAtTime(){},linearRampToValueAtTime(){},exponentialRampToValueAtTime(){}}
  const ctx={ state:'running', currentTime:0, destination:{}, createOscillator(){created++;return {frequency:param,connect(){},disconnect(){},start(){},stop(){stopped++}}},createGain(){return {gain:param,connect(){},disconnect(){}}},close(){closed++} }
  const sound=page.arcadeAudio(()=>{calls++;return ctx})
  sound.play('paddle');assert.equal(calls,0);assert.equal(created,0)
  assert.equal(sound.enable(),true);sound.play('paddle');sound.play('paddle');assert.equal(created,1)
  sound.play('target');assert.equal(created,2)
  document.hidden=true;sound.play('bumper');assert.equal(created,2);document.hidden=false
  sound.dispose();assert.equal(closed,1);assert.equal(stopped,4);sound.play('loss');assert.equal(created,2)
  assert.equal(page.arcadeAudio(()=>null).enable(),false)
})
test('ping pong spin follows the simulated shot and point feedback follows the score', () => {
  const m=page.newMatch(2);Object.assign(m,{next:1,wait:0});page.rally(m,.01,()=>.5)
  m.ball.angular=7
  const old=m.ball.spin;page.rally(m,.03,()=>.5)
  assert.notEqual(m.ball.spin,old)
  page.point(m,0);assert.equal(m.lastPoint,0);assert.equal(m.pointAge,0)
  page.rally(m,.1,()=>.5);assert.ok(m.pointAge>.09)
})
test('each game reports simulation-triggered sound events without producing audio itself', () => {
  const pin=page.newPinball();page.pinLaunch(pin);assert.ok(pin.effects.includes('plunger'))
  const match=page.newMatch(0);Object.assign(match,{next:1,wait:0});page.rally(match,.01,()=>.5)
  assert.ok(match.effects.includes('paddle'));page.point(match,0);assert.ok(match.effects.includes('point'))
})
test('pinball fixed-step launch, drain and scoring are real simulation', () => {
  const m=page.newPinball(), n=page.newPinball()
  page.pinLaunch(m);page.pinLaunch(n)
  assert.equal(m.inLane,true)
  for(let i=0;i<360;i++)page.stepPinball(m,1/120)
  for(let i=0;i<180;i++)page.stepPinball(n,1/60)
  assert.equal(m.score,n.score)
  assert.equal(m.balls,n.balls)
  const lane=page.newPinball();page.pinLaunch(lane);for(let i=0;i<400&&lane.inLane;i++)page.stepPinball(lane,.01);assert.equal(lane.inLane,false)
  const target=page.newPinball();target.ready=false;target.x=0;target.y=2.339;target.vy=3
  page.stepPinball(target,.01);assert.equal(target.score,200);assert.equal(target.targets[1],true)
  const lost=page.newPinball()
  lost.ready=false;lost.y=-0.09;lost.vy=-1
  page.stepPinball(lost,.01);assert.equal(lost.balls,2);assert.equal(lost.ready,true)
})

test('ambient paper toss is occasional, deterministic, and cleans up misses and hits',()=>{
 const g=page.lounge(24.8,4).groups.find(g=>g.kind==='ball'),spot=g.spots[0],a={spot,path:[],goal:spot,seated:false,working:false};spot.who=a;g.at=0;
 const early=page.play(g,.3),flight=page.play(g,1.1),late=page.play(g,3);
 assert.equal(early.ball,null);assert.ok(early.fun.get(a).reach>0);assert.ok(flight.ball.every(Number.isFinite));assert.equal(late.ball,null);
 assert.deepEqual(flight.ball,page.play(g,1.1).ball);assert.equal(page.play(g,6).ball,null);
 a.working=true;assert.equal(page.play(g,1.1).ball,null);a.working=false;a.seated=true;assert.equal(page.play(g,1.1).ball,null);a.seated=false;a.path=[[0,0]];assert.equal(page.play(g,1.1).ball,null)
})

test('pinball enters through the actual compact office, bin is not playable, and Share closes pinball', async () => {
  const app=await start(state([agent('a',{status:'idle'})]))
  run(1)
  const pin=app.root.cls('ohq-pinball')[0]
  assert.ok(pin);pin.fire('click')
  assert.ok(app.root.cls('ohq-game').length)
  assert.match(app.text(), /ORBITAL/)
  assert.ok(app.root.all(n=>n.attrs['aria-label']==='Arcade sound').length)
  app.root.all(n=>n.attrs['aria-label']==='Arcade sound')[0].fire('click') // no AudioContext in the synthetic browser; graceful
  listeners.keydown({key:'Escape'})
  assert.equal(app.root.cls('ohq-game').length,0)
  const bin=app.root.cls('ohq-office-bin')[0];assert.ok(bin);assert.equal(bin.attrs.tabindex,undefined);assert.equal(bin.attrs.role,undefined);
  bin.fire('click');bin.fire('keydown',{key:'Enter'});assert.equal(app.root.cls('ohq-game').length,0);
  assert.equal(app.root.all(n=>n.attrs['aria-label']==='Play paper toss').length,0);
  pin.fire('click');assert.ok(app.root.cls('ohq-game').length)
  app.root.all(n=>n.tag==='button'&&n.textContent==='Screen share privacy')[0].fire('click')
  assert.equal(app.root.cls('ohq-game').length,0)
})

// ---- the office TV ----
const tvButton = (app, text) => app.root.all((n) => n.tag === 'button' && n.textContent === text)[0]
const tvFrames = (app) => app.root.all((n) => n.tag === 'iframe')
const tvPress = async (app, text) => { tvButton(app, text).fire('click'); await settle();const opt=tvButton(app,'Enable office sound and play');if(opt){opt.fire('click');await settle()} }
let hostCalls = 0
const bridge = (origin = 'http://127.0.0.1:4567') => { hostCalls = 0; window.hermesDesktop = { getEmbedHostOrigin: async () => { hostCalls++; return origin } } }
const tvOn = async (app, channel = 'Bloomberg') => { app.root.cls('ohq-tv-hit')[0].fire('click'); await tvPress(app, channel) }
// nine desks, so that the lounge has a ping pong table as well
const TV_STATE = () => ({ ...state([agent('default'), ...Array.from({ length: 8 }, (_, i) => agent(`a${i}`))]), recap: true, workflow: true })

test('a YouTube link gives its video id, and nothing else does', () => {
  const id = 'QB5BNdBFujE'
  for (const text of [id, ` ${id} `, `https://www.youtube.com/watch?v=${id}&t=3`, `https://youtu.be/${id}?si=x`, `https://youtube.com/live/${id}`, `https://m.youtube.com/embed/${id}`, `https://www.youtube-nocookie.com/embed/${id}`])
    assert.equal(page.youtubeId(text), id, text)
  for (const text of [`https://evil.example/watch?v=${id}`, `https://youtube.com.evil.example/live/${id}`, `javascript:alert("${id}")`, 'short', `https://youtu.be/${id}x`, 'https://www.youtube.com/@markets/live', '', null, undefined])
    assert.equal(page.youtubeId(text), null, String(text))
})

test('the news frame is locked, goes through the local host, and is refused without one', async () => {
  const attrs = await page.newsFrame('QB5BNdBFujE', 'file:', async () => 'http://127.0.0.1:4567')
  assert.deepEqual(attrs, {
    sandbox: 'allow-scripts allow-same-origin allow-presentation allow-popups allow-popups-to-escape-sandbox',
    src: 'http://127.0.0.1:4567/youtube/QB5BNdBFujE', allow: 'autoplay; encrypted-media; fullscreen; picture-in-picture',
    allowfullscreen: '', referrerpolicy: 'strict-origin-when-cross-origin',
  })
  assert.equal((await page.newsFrame('QB5BNdBFujE', 'https:')).src, 'https://www.youtube-nocookie.com/embed/QB5BNdBFujE')
  for (const getOrigin of [undefined, () => { throw Error('gone') }, async () => { throw Error('gone') }, async () => 'http://evil.example:80', async () => 'http://127.0.0.1', async () => 'http://127.0.0.1:1@evil.example', async () => undefined])
    assert.equal(await page.newsFrame('QB5BNdBFujE', 'file:', getOrigin), null)
})

test('nothing is loaded before a channel is picked, and picking one makes one locked frame', async () => {
  bridge()
  const opened = []
  const app = await start(state(), { os: { openExternal: (x) => opened.push(x) } })
  app.root.cls('ohq-tv-hit')[0].fire('click')
  await settle()
  assert.equal(tvFrames(app).length, 0)
  assert.equal(hostCalls, 0)
  assert.match(app.text(), /Nothing loads before you pick/)
  await tvPress(app, 'Bloomberg')
  assert.equal(tvFrames(app).length, 1)
  assert.equal(tvFrames(app)[0].attrs.src, 'http://127.0.0.1:4567/youtube/QB5BNdBFujE')
  assert.doesNotMatch(tvFrames(app)[0].attrs.allow, /camera|microphone/)
  assert.ok(tvFrames(app)[0].attrs.sandbox)
  assert.equal(opened.length, 0)
  await tvPress(app, 'Open on YouTube')
  assert.deepEqual(opened, ['https://www.youtube.com/@markets/live'])
  await tvPress(app, 'Channels')
  assert.equal(tvFrames(app).length, 0)
  await tvPress(app, 'DW News')
  assert.equal(tvFrames(app).length, 1)
  assert.match(tvFrames(app)[0].attrs.src, /LuKwFajn37U$/)
})

test('NBC, ABC, Sky and Markets only open outside, and only when asked', async () => {
  bridge()
  const opened = []
  const app = await start(state(), { os: { openExternal: (x) => opened.push(x) } })
  app.root.cls('ohq-tv-hit')[0].fire('click')
  for (const [name, open] of [['NBC News', 'Open on YouTube'], ['ABC News', 'Open on YouTube'], ['Sky News', 'Open on YouTube'], ['Markets', 'Open TradingView']]) {
    await tvPress(app, name)
    assert.equal(tvFrames(app).length, 0, name)
    assert.equal(opened.length, 0, name)
    await tvPress(app, open)
    assert.equal(opened.pop(), page.TV_CHANNELS.find((c) => c[0] === name)[1])
    await tvPress(app, 'Channels')
  }
  assert.equal(hostCalls, 0)
  assert.equal(page.TV_CHANNELS.length, 8)
})

test('every way of turning the TV off removes the frame', async () => {
  const ways = {
    Off: (app) => tvButton(app, 'Off').fire('click'),
    Escape: () => listeners.keydown({ key: 'Escape' }),
    'a monitor': (app) => app.root.cls('ohq-desk')[0].fire('click'),
    'a form': (app) => app.root.cls('ohq-add')[0].fire('click'),
    'ping pong': (app) => app.root.cls('ohq-pong')[0].fire('click'),
    pinball: (app) => app.root.cls('ohq-pinball')[0].fire('click'),
    'While you were away': (app) => app.root.all(n=>n.tag==='button'&&n.textContent.startsWith('Recap'))[0].fire('click'),
    'Workflow insights': (app) => tvButton(app, 'Insights').fire('click'),
    'the privacy switch': (app) => tvButton(app, 'Screen share privacy').fire('click'),
    'hiding the window': () => hideWindow(true),
    'leaving the page': () => stop(),
  }
  for (const [name, way] of Object.entries(ways)) {
    bridge()
    hermes() // opening a form needs a Hermes that lets this window manage agents
    const app = await start(TV_STATE())
    await tvOn(app)
    const root = app.root
    assert.equal(tvFrames(app).length, 1, name)
    run(1) // the lounge's furniture is put into the drawing with the first picture
    way(app)
    await settle()
    assert.equal(root.all((n) => n.tag === 'iframe').length, 0, name)
    stop?.(); stop = null; timers = []; document.hidden = false
  }
})

test('Off pressed while the player address is still on its way leaves no player', async () => {
  let answer
  window.hermesDesktop = { getEmbedHostOrigin: () => new Promise((yes) => { answer = yes }) }
  const app = await start()
  await tvOn(app)
  tvButton(app, 'Off').fire('click')
  answer('http://127.0.0.1:4567')
  await settle()
  assert.equal(tvFrames(app).length, 0)
  // and a second pick overtakes the first: one frame, the later channel
  const answers = []
  window.hermesDesktop = { getEmbedHostOrigin: () => new Promise((yes) => answers.push(yes)) }
  await tvOn(app)
  await tvPress(app, 'Channels')
  await tvPress(app, 'DW News')
  for (const yes of answers.reverse()) yes('http://127.0.0.1:4567')
  await settle()
  assert.equal(tvFrames(app).length, 1)
  assert.match(tvFrames(app)[0].attrs.src, /LuKwFajn37U$/)
})

test('an agent joining or a lost connection leaves the same player running', async () => {
  bridge()
  const app = await start()
  await tvOn(app)
  const [frame] = tvFrames(app)
  await app.tick()
  await app.pending('/state').yes(state([agent('a'), agent('b'), agent('c')]))
  assert.equal(app.root.cls('ohq-desk').length, 3)
  assert.equal(tvFrames(app)[0], frame)
  await app.tick()
  await app.pending('/state').no('Timed out')
  assert.equal(tvFrames(app)[0], frame)
})

test('without the internal player function the TV says so and still opens YouTube', async () => {
  const opened = []
  const app = await start(state(), { os: { openExternal: (x) => opened.push(x) } })
  await tvOn(app, 'Yahoo Finance')
  assert.equal(tvFrames(app).length, 0)
  assert.match(app.text(), /could not start in this version of Hermes/)
  await tvPress(app, 'Open on YouTube')
  assert.deepEqual(opened, ['https://www.youtube.com/@YahooFinance/live'])
})

test('a pasted YouTube link plays and is remembered; anything else is refused', async () => {
  bridge()
  const kept = new Map(), opened = []
  const more = { storage: { get: (k, d) => kept.get(k) ?? d, set: (k, v) => kept.set(k, v) }, os: { openExternal: (x) => opened.push(x) } }
  const app = await start(state(), more)
  const paste = async (text) => { app.root.all((n) => n.attrs['aria-label'] === 'YouTube link')[0].value = text; await tvPress(app, 'Use another YouTube link') }
  app.root.cls('ohq-tv-hit')[0].fire('click')
  assert.equal(tvButton(app, 'Play your link'), undefined)
  await paste('https://evil.example/watch?v=abcdefghijk')
  assert.match(app.text(), /That is not a YouTube video link\./)
  assert.equal(tvFrames(app).length, 0)
  assert.equal(hostCalls, 0)
  await paste('https://youtu.be/abcdefghijk')
  assert.equal(kept.get('tv-link'), 'abcdefghijk')
  assert.equal(tvFrames(app)[0].attrs.src, 'http://127.0.0.1:4567/youtube/abcdefghijk')
  await tvPress(app, 'Open on YouTube')
  assert.deepEqual(opened, ['https://www.youtube.com/watch?v=abcdefghijk'])
  await tvPress(app, 'Channels')
  await tvPress(app, 'Play your link')
  assert.equal(tvFrames(app).length, 1)
  kept.set('tv-link', 'javascript:alert(1)')
  await tvPress(app, 'Channels')
  assert.equal(tvButton(app, 'Play your link'), undefined)
})

test('a window too small for a 356 x 200 player gets no frame, also when it shrinks while playing', async () => {
  bridge()
  const app = await start()
  const wrap = app.root.childNodes[0]
  await tvOn(app)
  const [frame] = tvFrames(app)
  assert.deepEqual([frame.attrs.width, frame.attrs.height], ['480', '270'])
  wrap.clientWidth = 430
  onFrame(5000)
  assert.equal(tvFrames(app)[0], frame) // made smaller, not loaded again
  assert.ok(Number(frame.attrs.width) >= 356 && Number(frame.attrs.width) <= 430 - 54)
  assert.ok(Number(frame.attrs.height) >= 200)
  wrap.clientWidth = 400
  onFrame(6000)
  assert.equal(tvFrames(app).length, 0)
  assert.match(app.text(), /too small/)
  assert.ok(tvButton(app, 'Open on YouTube'))
  await tvPress(app, 'Channels')
  await tvPress(app, 'DW News')
  assert.equal(tvFrames(app).length, 0)
})

// Hermes keeps an inactive tab mounted, at the same size, and only hides it.
const hidePane = (app) => { app.root.childNodes[0].checkVisibility = () => false }

test('a pane that Hermes hides loses its player at the next picture', async () => {
  bridge()
  for (const [how, hide] of Object.entries({ invisible: hidePane, marked: (app) => { app.root.childNodes[0].closest = (q) => (q === '[data-pane-hidden]' ? {} : null) } })) {
    const app = await start()
    await tvOn(app)
    onFrame(5000)
    assert.equal(tvFrames(app).length, 1, how)
    hide(app)
    onFrame(6000)
    assert.equal(tvFrames(app).length, 0, how)
    assert.equal(app.root.cls('ohq-tv').length, 0, how)
    stop(); stop = null
  }
})

test('a player address that arrives after the pane was hidden makes no frame, with or without a picture in between', async () => {
  for (const frameBetween of [true, false]) {
    let answer
    window.hermesDesktop = { getEmbedHostOrigin: () => new Promise((yes) => (answer = yes)) }
    const app = await start()
    await tvOn(app)
    hidePane(app)
    if (frameBetween) onFrame(5000)
    answer('http://127.0.0.1:4567')
    await settle()
    assert.equal(tvFrames(app).length, 0)
    assert.equal(app.root.cls('ohq-tv').length, 0)
    stop(); stop = null
  }
})

// The office is at least 560 high. In a shorter pane its lower part is cut off and must not hold the player.
test('the player is sized by what the pane shows, stays inside it, and is left out when that is too little', async (t) => {
  t.after(() => { delete window.getComputedStyle; delete window.innerHeight; delete window.innerWidth })
  bridge()
  const app = await start()
  const wrap = app.root.childNodes[0]
  let height = 620, width = 900, scrollLeft = 0
  wrap.getBoundingClientRect = () => ({ left: -scrollLeft, top: 8, right: 900 - scrollLeft, bottom: 8 + Math.max(560, height) })
  wrap.parentElement = { parentElement: null, clientLeft: 0, clientTop: 0, get clientWidth() { return width }, get clientHeight() { return height }, getBoundingClientRect: () => ({ left: 0, top: 8, right: width, bottom: 8 + height }) }
  Object.assign(window, { getComputedStyle: () => ({ overflowX: 'auto', overflowY: 'auto' }), innerHeight: 800, innerWidth: 1000 })
  await tvOn(app)
  const [frame] = tvFrames(app)
  const panel = app.root.cls('ohq-tv')[0]
  assert.deepEqual([frame.attrs.width, frame.attrs.height, panel.style.bottom], ['480', '270', '12px'])
  width = 500; scrollLeft = 125
  onFrame(4000)
  assert.equal(tvFrames(app)[0], frame)
  assert.equal(panel.style.left, '137px') // anchor 12px inside the visible pane, not the scrolled office
  assert.equal(panel.style.width, '476px')
  width = 900; scrollLeft = 0
  height = 440
  onFrame(5000)
  assert.equal(tvFrames(app)[0], frame)
  assert.equal(panel.style.bottom, '132px') // 120 of the office is below the pane
  assert.equal(panel.style.maxHeight, '416px')
  assert.ok(Number(frame.attrs.height) >= 200 && Number(frame.attrs.height) <= 440 - 200)
  height = 380
  onFrame(6000)
  assert.equal(tvFrames(app).length, 0)
  assert.match(app.text(), /too small/)
  assert.ok(tvButton(app, 'Open on YouTube'))
  await tvPress(app, 'Channels')
  await tvPress(app, 'DW News')
  assert.equal(tvFrames(app).length, 0)
})

test('people on a break fill the couch while the TV is on: 1, 3 and 5 of them put 1, 3 and 3 on it', () => {
  const { rows, W } = floor(9)
  for (const [n, on] of [[0, 0], [1, 1], [3, 3], [5, 3]]) {
    const { groups } = page.lounge(W, rows)
    const couch = groups.find((g) => g.kind === 'tv')
    page.seat(groups, people(n), 7, couch)
    assert.equal(couch.spots.filter((p) => p.who).length, on, `${n} people`)
  }
})

// ---- the immersive office: the sky ----
test('the sky is valid at every hour of every month, dark at night and light at noon', () => {
  for (let month = 0; month < 12; month++)
    for (let hour = 0; hour < 24; hour++)
      for (const minute of [0, 30, 59]) {
        const look = page.sky(new Date(2030, month, 15, hour, minute))
        assert.equal(look.colors.length, 3)
        for (const c of look.colors) assert.match(c, /^#[0-9a-f]{6}$/)
        assert.ok(look.dark >= 0 && look.dark <= 1, `dark ${look.dark}`)
        assert.ok(['clear', 'cloudy', 'rain', 'snow'].includes(look.weather), look.weather)
      }
  assert.equal(page.sky(new Date(2030, 5, 15, 0, 0)).dark, 1)
  assert.equal(page.sky(new Date(2030, 5, 15, 12, 0)).dark, 0)
})

test('weather holds for the whole hour, and it only snows from December to February', () => {
  const seen = new Set()
  for (let day = 0; day < 730; day++)
    for (let hour = 0; hour < 24; hour++) {
      const at = (minute) => new Date(2030, 0, 1 + day, hour, minute)
      const { weather } = page.sky(at(0))
      assert.equal(page.sky(at(47)).weather, weather)
      const winter = [11, 0, 1].includes(at(0).getMonth())
      if (weather === 'snow') assert.ok(winter, `snow on ${at(0).toDateString()}`)
      if (weather === 'rain') assert.ok(!winter, `rain on ${at(0).toDateString()}`)
      seen.add(weather)
    }
  assert.deepEqual([...seen].sort(), ['clear', 'cloudy', 'rain', 'snow'])
})

// ---- the immersive office: the lounge ----
// the same numbers as layout() in the page
const floor = (team) => {
  const cols = team <= 6 ? 3 : 4
  const rows = Math.ceil(team / cols)
  const deskW = 0.6 + cols * 4.3
  return { cols, rows, W: deskW + 7, D: Math.max(rows * 4.9 + 1.1, 11), corridor: deskW + 0.75 }
}
const people = (n) => Array.from({ length: n }, () => ({ path: [] }))
const groupOf = (groups, person) => groups.find((g) => g.spots.includes(person.spot))

test('any team size can all take a break, each in a spot of their own inside the room', () => {
  for (let team = 1; team <= 40; team++) {
    const { rows, W, D, corridor } = floor(team)
    const { groups } = page.lounge(W, rows)
    const spots = groups.flatMap((g) => g.spots)
    for (const [i, p] of spots.entries()) {
      for (const [x, y] of [p.at, ...p.way]) assert.ok(x > corridor && x < W && y > 0 && y < D, `team ${team}: spot ${x},${y} outside ${W} x ${D}`)
      for (const q of spots.slice(i + 1)) assert.ok(Math.hypot(p.at[0] - q.at[0], p.at[1] - q.at[1]) >= 0.5, `team ${team}: ${p.at} and ${q.at}`)
    }
    for (let round = 0; round < 8; round++) {
      const all = people(team)
      page.seat(groups, all, round)
      assert.ok(all.every((a) => spots.includes(a.spot) && a.spot.who === a), `team ${team}, round ${round}`)
      assert.equal(new Set(all.map((a) => a.spot)).size, team)
    }
  }
})

const sizes = (team, n, round) => {
  const { rows, W } = floor(team)
  const { groups } = page.lounge(W, rows)
  const all = people(n)
  page.seat(groups, all, round)
  return [...new Set(all.map((a) => groupOf(groups, a)))].map((g) => all.filter((a) => groupOf(groups, a) === g).length)
}

test('two or three on a break meet in one group', () => {
  for (let team = 2; team <= 40; team++)
    for (const n of [2, 3].filter((n) => n <= team))
      for (let round = 0; round < 30; round++) assert.deepEqual(sizes(team, n, round), [n], `team ${team}, ${n} on a break, round ${round}`)
})

test('with four or five on a break nobody is left alone', () => {
  for (let team = 4; team <= 40; team++)
    for (const n of [4, 5].filter((n) => n <= team))
      for (let round = 0; round < 30; round++) {
        const got = sizes(team, n, round)
        assert.ok(got.every((size) => size > 1), `team ${team}, ${n} on a break, round ${round}: groups of ${got}`)
      }
})

test('in one round places are kept, a newcomer moves nobody and a leaver frees the spot', () => {
  const { groups } = page.lounge(floor(9).W, floor(9).rows)
  const all = people(4)
  page.seat(groups, all, 7)
  const had = all.map((a) => a.spot)
  page.seat(groups, all, 7)
  assert.ok(all.every((a, i) => a.spot === had[i]))
  const late = { path: [] }
  page.seat(groups, [late, ...all], 7)
  assert.ok(all.every((a, i) => a.spot === had[i]))
  assert.ok(late.spot && !had.includes(late.spot))
  const [gone, ...stayed] = all
  page.seat(groups, [...stayed, late], 7)
  assert.equal(gone.spot.who, null)
  assert.ok(stayed.every((a, i) => a.spot === had[i + 1]))
})

test('someone back at work leaves nothing behind in a spot that two people have used', () => {
  const { groups } = page.lounge(floor(9).W, floor(9).rows)
  const [a, b] = people(2)
  page.seat(groups, [b], 7)
  page.seat(groups, [], 7)
  page.seat(groups, [a], 7)
  assert.equal(a.spot, b.spot)
  page.seat(groups, [b], 7) // a starts working in the same moment as b comes back
  assert.deepEqual(groups.flatMap((g) => g.spots).map((p) => p.who).filter(Boolean), [b])
})

test('a ball flies only with a thrower or two players, stays finite, and walkers take no part', () => {
  const { groups } = page.lounge(floor(9).W, floor(9).rows)
  assert.deepEqual([...new Set(groups.map((g) => g.kind))].sort(), ['ball', 'chat', 'pong', 'sofa', 'tv'])
  const flown = new Set()
  for (const g of groups) {
    for (let taken = 0; taken < 2 ** g.spots.length; taken++)
      for (const walking of [0, taken, taken & 1, taken & 2]) {
        g.spots.forEach((p, i) => { p.who = taken & (1 << i) ? { spot: p, path: walking & (1 << i) ? [[0, 0]] : [] } : null })
        const there = g.spots.filter((p) => p.who && !p.who.path.length)
        const enough = g.kind === 'ball' ? there.length > 0 : g.kind === 'pong' && there.filter((p) => p.mode !== 'fan').length === 2
        for (let step = 0; step <= 600; step++) {
          const { fun, ball } = page.play(g, step / 10)
          for (const a of fun.keys()) assert.equal(a.path.length, 0, `${g.kind}: someone still walking takes part`)
          if (!ball) continue
          assert.ok(enough, `${g.kind}: a ball with ${there.length} there`)
          assert.ok(ball.length === 3 && ball.every(Number.isFinite), `${g.kind}: ball ${ball} at ${step / 10}`)
          flown.add(g.kind)
        }
      }
    for (const p of g.spots) p.who = null
  }
  assert.deepEqual([...flown].sort(), ['ball', 'pong'])
})

// ---- the immersive office: walking ----
const LATER = NOW + 120 // a round in which someone on a break goes to the lounge instead of leaning back
const near = (p, q, by = 0.01) => Math.hypot(p[0] - q[0], p[1] - q[1]) <= by

// An office with one agent to watch; everyone else keeps working. Positions are read back off the drawing.
async function office(team = 2, who = 0, now = LATER) {
  const crew = (status) => ({ ...state(Array.from({ length: team }, (_, i) => agent(`a${i}`, i === who ? { status } : {}))), now })
  const app = await start(crew('working'))
  const { cols, rows, W, corridor } = floor(team)
  const seat = [0.5 + (who % cols) * 4.3 + 2.15, 1 + Math.floor(who / cols) * 4.9 + 2.15]
  const aisle = seat[1] - 2.15 + 3.55
  const spots = page.lounge(W, rows).groups.flatMap((g) => g.spots.map((p) => p.at))
  const rig = () => app.root.cls('ohq-person').find((n) => n.textContent === `Agent a${who}`)
  const where = () => {
    const [sx, sy] = rig().attrs.transform.match(/-?[\d.]+/g).map(Number)
    const a=40*Math.PI/180,xx=Math.cos(a)*1.25,xy=Math.sin(a)*1.25,yx=Math.sin(a)*.49,yy=Math.cos(a)*.49,den=xx*yy+xy*yx
    return [(sx/46*yy+sy/46*xy)/den,(sy/46*xx-sx/46*yx)/den]
  }
  const frames = (n) => Array.from({ length: n }, () => { onFrame((frameTime += 100)); return where() })
  const becomes = async (status) => { await app.tick(); await app.pending('/state').yes(crew(status)) }
  frames(1)
  return { app, seat, aisle, corridor, spots, rig, where, frames, becomes }
}

// every step is short, and among the cubicles it follows the aisle or the way out of one's own desk
function onTheWay(o, path) {
  for (let i = 1; i < path.length; i++) {
    const [p, q] = [path[i - 1], path[i]]
    assert.ok(near(p, q, 0.22), `jumped from ${p} to ${q}`)
    if (q[0] < o.corridor - 0.01) assert.ok(Math.abs(q[1] - o.aisle) < 0.01 || Math.abs(q[0] - o.seat[0]) < 0.01, `through the cubicles at ${q}`)
  }
}

for (const [name, team, who] of [['the front row', 2, 0], ['the second row', 7, 5]])
  test(`a break from ${name}: along the aisle and corridor to the lounge, and back`, async () => {
    const o = await office(team, who)
    assert.ok(near(o.where(), o.seat))
    await o.becomes('idle')
    const out = [o.seat, ...o.frames(400)]
    onTheWay(o, out)
    assert.ok(out.some((p) => Math.abs(p[1] - o.aisle) < 0.01 && p[0] > o.seat[0] + 1 && p[0] < o.corridor - 1), 'not by the aisle')
    assert.ok(out.some((p) => Math.abs(p[0] - o.corridor) < 0.22), 'not by the corridor')
    const there = out.at(-1)
    assert.ok(o.spots.some((s) => near(s, there)), `stopped at ${there}, which is no spot`)
    await o.becomes('working')
    const back = [there, ...o.frames(400)]
    onTheWay(o, back)
    assert.ok(near(back.at(-1), o.seat), `ended at ${back.at(-1)}`)
  })

test('a status that flips halfway turns the walker round without a jump or a short cut', async () => {
  for (const first of [1, 5, 14, 30, 60, 75, 90, 110])
    for (const second of [1, 4, 12, 30, 70]) {
      const o = await office(7, 5)
      const path = [o.where()]
      const go = async (status, n) => { await o.becomes(status); path.push(...o.frames(n)) }
      await go('idle', first)
      await go('working', second)
      await go('idle', second)
      await go('working', 400)
      onTheWay(o, path)
      assert.ok(near(path.at(-1), o.seat), `flip after ${first} and ${second} frames ended at ${path.at(-1)}`)
      stop()
      stop = null
      timers = []
    }
})

test('with reduced motion nobody walks', async () => {
  window.matchMedia = (q) => ({ matches: /reduce/.test(q) })
  const o = await office()
  await o.becomes('idle')
  const [there, again] = o.frames(2)
  assert.ok(o.spots.some((s) => near(s, there)), `first frame at ${there}`)
  assert.deepEqual(again, there)
  await o.becomes('working')
  assert.ok(near(o.frames(1)[0], o.seat))
})

test('switching reduced motion on and off while the page is open is followed at once', async () => {
  const query = { matches: false, on: new Set(), addEventListener: (_, f) => query.on.add(f), removeEventListener: (_, f) => query.on.delete(f) }
  const turn = (on) => { query.matches = on; for (const f of query.on) f({ matches: on }) }
  window.matchMedia = () => query
  const o = await office()
  await o.becomes('idle')
  o.frames(10)
  assert.ok(!o.spots.some((s) => near(s, o.where())), 'on the way')
  turn(true)
  const [there, again] = o.frames(2)
  assert.ok(o.spots.some((s) => near(s, there)), `at ${there}`)
  assert.deepEqual(again, there)
  turn(false)
  await o.becomes('working')
  assert.ok(!near(o.frames(3).at(-1), o.seat)) // walks again
  assert.ok(near(o.frames(400).at(-1), o.seat))
  stop()
  stop = null
  assert.equal(query.on.size, 0)
})

test('with reduced motion the city is drawn once in half a minute, not for a whole second long', async (t) => {
  window.matchMedia = (q) => ({ matches: /reduce/.test(q) })
  let drawn = 0
  const pen = new Proxy({}, { get: (_, k) => () => { if (k === 'clearRect') drawn++; return pen }, set: () => true })
  Node.prototype.getContext = () => pen
  t.mock.timers.enable({ apis: ['Date'], now: 1_800_000_015_000 })
  try {
    const app = await start()
    Object.assign(app.root.cls('ohq-stage')[0].children.find((n) => n.tag === 'canvas'), { clientWidth: 800, clientHeight: 600 })
    onFrame((frameTime += 100))
    const before = drawn
    assert.ok(before > 0)
    t.mock.timers.setTime(1_800_000_030_000) // the first second of the next half minute
    for (let i = 0; i < 20; i++) onFrame((frameTime += 40))
    assert.equal(drawn - before, 1)
  } finally { delete Node.prototype.getContext }
})

test('someone on the TV couch is drawn on top of it, also while getting up', async () => {
  const o = await office(2, 0, NOW + 480)
  await o.becomes('idle')
  const there = o.frames(400).at(-1)
  const { items, groups } = page.lounge(floor(2).W, 1)
  const spot = groups.find((g) => g.kind === 'tv').spots[0]
  assert.ok(near(there, spot.at), `sits at ${there}`)
  // the couch is the furniture right behind the person; it is found in the page by what it looks like
  const looks = (n) => JSON.stringify([n.attrs, n.children.map(looks)])
  const couch = looks(items.filter((it) => it.d < spot.d).sort((p, q) => q.d - p.d)[0].node)
  const onTop = () => {
    const drawn = o.rig().parent.children
    const at = drawn.findIndex((n) => looks(n) === couch)
    return at >= 0 && drawn.indexOf(o.rig()) > at
  }
  assert.ok(onTop(), 'sitting')
  await o.becomes('working')
  o.frames(2)
  assert.ok(!near(o.where(), there))
  assert.ok(onTop(), 'getting up')
})

test('with reduced motion the city is drawn again as soon as the window changes size', async () => {
  window.matchMedia = (q) => ({ matches: /reduce/.test(q) })
  let drawn = 0
  const pen = new Proxy({}, { get: (_, k) => () => { if (k === 'clearRect') drawn++; return pen }, set: () => true })
  Node.prototype.getContext = () => pen
  try {
    const app = await start()
    const canvas = app.root.cls('ohq-stage')[0].children.find((n) => n.tag === 'canvas')
    for (const [clientWidth, clientHeight] of [[0, 0], [800, 600], [500, 600]]) {
      Object.assign(canvas, { clientWidth, clientHeight })
      const before = drawn
      onFrame((frameTime += 100))
      assert.equal(drawn > before, clientWidth > 0, `${clientWidth} wide`)
    }
  } finally { delete Node.prototype.getContext }
})

// ---- the immersive office: the camera ----
async function camera() {
  const app = await start()
  const stage = app.root.cls('ohq-stage')[0]
  Object.assign(stage, { clientWidth: 800, clientHeight: 600, getBoundingClientRect: () => ({ left: 0, top: 0, width: 800, height: 600 }) })
  const svg = stage.children.find((n) => n.tag === 'svg')
  const box = () => svg.attrs.viewBox.split(' ').map(Number)
  const whole = box()
  const wheel = (deltaY, clientX = 400, clientY = 300) => stage.fire('wheel', { deltaY, clientX, clientY })
  const drag = (dx, dy) => {
    stage.fire('pointerdown', { button: 0, clientX: 400, clientY: 300 })
    listeners.pointermove({ buttons: 1, clientX: 400 + dx, clientY: 300 + dy })
  }
  const press = (label) => {
    const button = app.root.all((n) => n.attrs['aria-label'] === label)[0]
    button.fire('pointerdown', { button: 0 })
    button.fire('click')
  }
  const desk = app.root.cls('ohq-desk')[0]
  const opened = () => app.root.cls('ohq-pc').length === 1
  const inside = () => {
    const [x, y, w, h] = box()
    const [X, Y, W, H] = whole
    assert.ok(x >= X - 0.02 && y >= Y - 0.02 && x + w <= X + W + 0.02 && y + h <= Y + H + 0.02, `${box()} leaves ${whole}`)
    assert.ok(W / w > 0.999 && W / w < 6.001, `zoom ${W / w}`)
  }
  return { app, stage, box, whole, wheel, drag, press, desk, opened, inside }
}

test('zoom stays between 1x and 6x and inside the office, and Fit restores it', async () => {
  const c = await camera()
  c.wheel(-200)
  assert.ok(c.box()[2] < c.whole[2])
  for (const [x, y] of [[0, 0], [800, 0], [0, 600], [800, 600]]) for (const d of [-100000, -300, 250, 100000]) { c.wheel(d, x, y); c.inside() }
  c.wheel(-100000)
  assert.ok(Math.abs(c.whole[2] / c.box()[2] - 6) < 0.01)
  c.wheel(100000)
  assert.deepEqual(c.box(), c.whole)
  for (let i = 0; i < 9; i++) { c.press('Zoom in'); c.inside() }
  c.drag(-100000, -100000); c.inside()
  c.drag(100000, 100000); c.inside()
  c.press('Show the whole office')
  assert.deepEqual(c.box(), c.whole)
})

test('a drag moves the view and does not open a computer; a plain click does', async () => {
  const c = await camera()
  c.wheel(-600)
  const before = c.box()
  c.drag(120, 60)
  assert.notDeepEqual(c.box(), before)
  c.desk.fire('click')
  assert.equal(c.opened(), false)
  const moved = c.box()
  c.drag(2, 1) // a shaky hand is still a click
  assert.deepEqual(c.box(), moved)
  c.desk.fire('click')
  assert.equal(c.opened(), true)
})

test('a drag let go outside the office does not swallow the next key press', async () => {
  const c = await camera()
  c.wheel(-600)
  c.drag(120, 60) // no click follows
  c.desk.fire('click', { detail: 0 })
  assert.equal(c.opened(), true)
})

test('a shaky press still counts where nothing can be dragged: the whole office, and the zoom buttons', async () => {
  const c = await camera()
  const zoomIn = c.app.root.all((n) => n.attrs['aria-label'] === 'Zoom in')[0]
  for (let i = 0; i < 2; i++) {
    const before = c.box()
    zoomIn.fire('pointerdown', { button: 0, clientX: 0, clientY: 0 })
    listeners.pointermove({ buttons: 1, clientX: 9, clientY: 0 })
    zoomIn.fire('click')
    assert.ok(c.box()[2] < before[2])
  }
  c.press('Show the whole office')
  c.drag(9, 0)
  c.desk.fire('click')
  assert.equal(c.opened(), true)
})

test('a second finger does not make the view jump', async () => {
  const c = await camera()
  c.wheel(-600)
  const before = c.box()
  c.stage.fire('pointerdown', { button: 0, isPrimary: true, clientX: 400, clientY: 300 })
  c.stage.fire('pointerdown', { button: 0, isPrimary: false, clientX: 700, clientY: 100 })
  listeners.pointermove({ buttons: 1, isPrimary: true, clientX: 401, clientY: 300 })
  listeners.pointermove({ buttons: 1, isPrimary: false, clientX: 500, clientY: 100 })
  assert.deepEqual(c.box(), before)
})

test('a desk reached with the keyboard comes into view, and one already in view moves nothing', async () => {
  const c = await camera()
  c.wheel(-600)
  const before = c.box()
  const focus = (left, byKey) => {
    Object.assign(c.desk, { matches: () => byKey, getBoundingClientRect: () => ({ left, top: 290, width: 20, height: 20 }) })
    c.desk.fire('focusin')
  }
  focus(500, true)
  focus(900, false)
  assert.deepEqual(c.box(), before)
  focus(900, true)
  assert.ok(c.box()[0] > before[0])
})

// ---- the immersive office: resting ----
test('nothing moves while a monitor is open, and it goes on after closing', async () => {
  const o = await office()
  await o.becomes('idle')
  const before = o.frames(5).at(-1)
  await o.app.open('a1')
  assert.deepEqual(o.frames(10).at(-1), before)
  listeners.keydown({ key: 'Escape' })
  assert.ok(!near(o.frames(3).at(-1), before, 0.3))
})

test('leaving the page removes the window listeners and the frame loop', async () => {
  await start()
  assert.ok(listeners.pointermove && listeners.keydown && onFrame)
  stop()
  assert.equal(listeners.pointermove, undefined)
  assert.equal(listeners.keydown, undefined)
  assert.equal(onFrame, null)
})

// ---- ping pong with a visitor ----
const crew = (now, resting = 9) => ({ ...state(Array.from({ length: 9 }, (_, i) => agent(`a${i}`, { status: i < resting ? 'idle' : 'away' }))), now })
const run = (n, ms = 100) => { for (let i = 0; i < n; i++) onFrame((frameTime += ms)) }
const hudOf = (app) => app.root.cls('ohq-hud')[0]

test('clicking the table or anyone at it starts a game that survives new states, and Escape ends it', async () => {
  const app = await start(crew(LATER))
  const hud = () => hudOf(app)
  run(400)
  app.root.cls('ohq-pong')[0].fire('click')
  assert.match(hud().textContent, /Easy.*Medium.*Hard.*Extra hard.*Stop playing \(Esc\)/)
  assert.equal(document.activeElement, app.root.cls('ohq-game')[0])
  run(20)
  assert.match(hud().textContent, /You 0 : 0 Computer.*Your serve/)
  listeners.keydown({ key: ' ' })
  listeners.keyup({ key: ' ' })
  run(400)
  assert.match(hud().textContent, /You \d+ : \d+ Computer|wins? \d+ : \d+/)
  assert.doesNotMatch(hud().textContent, /You 0 : 0/)
  const playing = hud()
  await app.tick(); await app.pending('/state').yes(crew(LATER + 120)) // the next round, in which people change places
  run(1)
  assert.equal(hud(), playing)
  listeners.keydown({ key: '3' })
  run(1)
  assert.match(hud().textContent, /You 0 : 0/)
  assert.equal(app.root.all((n) => n.attrs['aria-pressed'] === 'true')[0].textContent, 'Hard')
  listeners.keydown({ key: 'Escape' })
  assert.equal(hud(), undefined)
  for (const type of ['keyup', 'pointerup', 'pointercancel', 'blur']) assert.equal(listeners[type], undefined)
  // Two play and, in some rounds, others watch: a click on any of them starts a game.
  const table = app.root.cls('ohq-pong')[0]
  let most = 0
  for (let round = 2; round < 30 && most < 3; round++) {
    await app.tick(); await app.pending('/state').yes(crew(LATER + 120 * round, 4))
    run(400)
    let started = 0
    for (const person of app.root.cls('ohq-person')) {
      person.fire('click')
      if (hud()) {
        started++
        listeners.keydown({ key: 'Escape' })
        assert.equal(document.activeElement, table)
      } else listeners.keydown({ key: 'Escape' }) // closes the computer of someone who is not at the table
    }
    most = Math.max(most, started)
  }
  assert.ok(most >= 3, `${most} people at the table could be clicked`)
})

test('the mouse moves the bat, a press winds up and letting go serves', async () => {
  const app = await start(crew(LATER))
  Object.assign(app.root.cls('ohq-stage')[0], { getBoundingClientRect: () => ({ left: 0, top: 0, width: 800, height: 450 }) })
  run(1)
  app.root.cls('ohq-pong')[0].fire('click')
  const game = app.root.cls('ohq-game')[0]
  const bat = () => app.root.cls('ohq-play-bat')[0].attrs.transform.match(/translate\(([^,]+),([^)]+)\)/).slice(1).map(Number)
  run(20)
  listeners.pointermove({ clientX: 500, clientY: 300 })
  run(30)
  const [x, y] = bat() // the picture is 1600 wide around the middle, so twice as fine as this stage
  assert.ok(Math.abs(x - 200) < 3 && Math.abs(y - 150) < 3, `${x}, ${y}`)
  const note = () => hudOf(app).textContent
  game.fire('pointerdown', { button: 2, clientX: 500, clientY: 300 })
  listeners.pointerup({ type: 'pointerup' })
  hudOf(app).fire('pointerdown', { button: 0, clientX: 20, clientY: 20 })
  listeners.pointerup({ type: 'pointerup' })
  run(2)
  assert.match(note(), /Your serve/) // neither the right button nor a press on the controls swings
  game.fire('pointerdown', { button: 0, clientX: 500, clientY: 300 })
  run(5)
  assert.match(note(), /Your serve/)
  listeners.pointerup({ type: 'pointerup' })
  run(1)
  assert.doesNotMatch(note(), /Your serve/)
})

test('with reduced motion a game still moves its ball, but without the flash', async () => {
  const serve = async (reduce) => {
    window.matchMedia = () => ({ matches: reduce })
    const app = await start(crew(LATER))
    run(1)
    app.root.cls('ohq-pong')[0].fire('click')
    run(20)
    const [dot, bat] = [app.root.cls('ohq-play-ball')[0].all((n) => n.tag === 'circle')[0], app.root.cls('ohq-play-bat')[0]]
    const before = dot.attrs.cy
    listeners.keydown({ key: ' ' }); listeners.keyup({ key: ' ' })
    run(3, 20)
    assert.notEqual(dot.attrs.cy, before)
    const flash = bat.all((n) => n.tag === 'circle').at(-1).attrs.opacity
    stop()
    return Number(flash)
  }
  assert.equal(await serve(true), 0)
  assert.ok(await serve(false) > 0)
})

test('the tips show in the first game only, can be closed and called back, and need no storage', async () => {
  const tips = (app) => app.root.cls('ohq-tips')[0]
  const play = (app) => { run(1); app.root.cls('ohq-pong')[0].fire('click') }
  const quit = () => listeners.keydown({ key: 'Escape' })
  const kept = {}
  const broken = () => { throw new Error('no storage') }
  const readBroken = (k, fallback) => k === 'share-private' ? fallback : broken()
  for (const [storage, again] of [[{ get: (k, or) => kept[k] ?? or, set: (k, v) => { kept[k] = v } }, false], [undefined, true], [{ get: readBroken, set: broken }, true]]) {
    let app = await start(crew(LATER), { storage })
    play(app)
    assert.match(tips(app).textContent, /touch the ball: a soft.*Click.*Swipe.*harder.*Hold to wind up.*Keys.*Esc/)
    tips(app).all((n) => n.tag === 'button')[0].fire('click')
    assert.equal(tips(app), undefined)
    const help = app.root.all((n) => n.attrs['aria-label'] === 'How to play' && n.tag === 'button')[0]
    help.fire('click')
    assert.ok(tips(app))
    help.fire('click')
    assert.equal(tips(app), undefined)
    quit(); play(app)
    assert.equal(tips(app), undefined) // the second game
    stop()
    app = await start(crew(LATER), { storage })
    play(app)
    assert.equal(!!tips(app), again) // the next visit
    stop()
  }
})

// The rules, without a page. In metres, from the visitor's end of the table.
const dice = (seed = 1) => () => (seed = (seed * 16807) % 2147483647) / 2147483647
const HIGH = page.newMatch(0).bats[0].z
// A ball on its way to the visitor, met with a bat that does what the test says; gives the match just after the touch.
function meet(act, level = 0) {
  const m = page.newMatch(level)
  Object.assign(m, { next: 1, wait: 0 })
  page.rally(m, 0.001, () => 0.5)
  assert.equal(m.ball.to, 0)
  for (let i = 0; i < 2000 && m.ball?.to === 0 && !m.ball.lost; i++) { act(m, m.ball); page.rally(m, 1 / 120, () => 0.5) }
  return m
}
const cover = (m, b, dx = 0, dz = 0) => { m.want = { x: b.at.x + dx, z: b.z + dz } }
const click = (m, b) => { if (b.y < 0.5) (m.down ? page.letGo : page.windUp)(m) }
const touch = (m, b) => cover(m, b)
const hit = (m, b) => { cover(m, b); click(m, b) }
const swipe = (way) => (m, b) => { cover(m, b, way * (0.12 - b.y) * 2); click(m, b) }
const landing = (b) => { const p = { ...b, v: [...b.v] }; const T = (p.v[2] + Math.sqrt(p.v[2] ** 2 + 2 * p.g * p.z)) / p.g; return [p.x + p.v[0] * T + p.bend * T * T / 2, p.y + p.v[1] * T] }

test('a touch is soft, a click is harder and a swipe with the click harder still', () => {
  const [soft, plain, hard] = [touch, hit, swipe(1)].map((act) => meet(act))
  for (const m of [soft, plain, hard]) assert.equal(m.ball.to, 1)
  assert.equal(soft.shot.swing, false)
  assert.equal(plain.shot.swing, true)
  assert.ok(soft.shot.power < 0.1 && plain.shot.power > 0.3 && hard.shot.power > plain.shot.power + 0.1, [soft, plain, hard].map((m) => m.shot.power).join())
  const speed = (m) => Math.hypot(...m.ball.v.slice(0, 2))
  assert.ok(speed(plain) > speed(soft) * 1.2 && speed(hard) > speed(plain), [soft, plain, hard].map(speed).join())
  // swiping without a click stays soft
  const lazy = meet((m, b) => cover(m, b, (-0.1 - b.y) * 2))
  assert.ok(lazy.shot.swing === false && lazy.shot.power < plain.shot.power / 2)
})

test('the ball goes where the swipe goes, and winding up adds power', () => {
  const [left, right] = [swipe(-1), swipe(1)].map((act) => landing(meet(act).ball))
  assert.ok(right[0] - left[0] > 0.3, `${left} and ${right}`)
  const still = page.stroke(true, 0, [0, 0], 0)
  assert.ok(page.stroke(true, 1, [0, 0], 0).power > still.power)
  assert.ok(page.stroke(true, 0, [0, 2], 0).power > still.power)
  assert.ok(page.stroke(true, 1, [9, 9], 0).power <= 1.0001)
  assert.equal(page.stroke(false, 1, [0, 0], 0).power, 0)
  assert.ok(page.stroke(false, 0, [0, 0], 0.1).side > 0) // the edge of the bat sends it wide
  const m = page.newMatch(0)
  page.windUp(m)
  page.rally(m, 0.35)
  assert.ok(m.loaded > 0.4 && m.loaded < 0.6)
  page.windUp(m) // a key that repeats does not start over
  page.rally(m, 1)
  assert.equal(m.loaded, 1)
})

test('a bat that is somewhere else misses, and the point goes to the computer', () => {
  for (const act of [(m, b) => cover(m, b, 0.4), (m, b) => cover(m, b, 0, 0.35)]) {
    const m = meet(act)
    assert.equal(m.shot?.by, undefined)
    assert.equal(m.ball.lost, true)
    page.rally(m, 1)
    assert.deepEqual(m.score, [0, 1])
  }
})

test('every ball clears the net, comes down on the table and bounces up again', () => {
  const random = dice(3)
  for (const level of [0, 1, 2, 3]) {
    const m = page.newMatch(level)
    let last = null, was = null, serves = 0, shots = 0
    for (let i = 0; i < 40000 && !m.over; i++) {
      const b = m.ball
      if (!b) { m.want = { x: 0, z: HIGH }; if (!m.next && m.wait <= 0) { page.windUp(m); page.letGo(m) } }
      else if (b.to === 0 && !b.lost) hit(m, b)
      page.rally(m, 1 / 240, random)
      const now = m.ball
      if (now && now === was?.ball) {
        if ((was.y - 1.37) * (now.y - 1.37) < 0 && !now.lost) assert.ok(now.z > 0.1525, `level ${level}: ${now.z} high at the net`)
        if (was.up < 0 && now.v[2] > 0 && !now.lost) {
          assert.ok(Math.abs(now.x) <= 0.7625 && now.y >= 0 && now.y <= 2.74)
          if (!now.bounced) { serves++; assert.ok(now.serve && (now.y > 1.37) !== !!now.to) } // a serve comes down on the own side first
        }
      }
      if (now && now !== last) { last = now; shots++ }
      was = now && { ball: now, y: now.y, up: now.v[2] }
    }
    assert.ok(serves >= 11 && shots > serves, `level ${level}: ${serves} serves, ${shots} shots`)
  }
})

test('to 11 with two points between them; the serve changes every two points, and every point from 10 all', () => {
  const m = page.newMatch(0)
  const serves = []
  const give = (winner) => { serves.push(m.next); page.point(m, winner) }
  for (let i = 0; i < 20; i++) give(i % 2)
  assert.deepEqual(serves.slice(0, 8), [0, 0, 1, 1, 0, 0, 1, 1])
  give(0)
  assert.deepEqual([m.score, m.over], [[11, 10], false])
  give(1); give(0); give(1)
  assert.deepEqual(serves.slice(20), [0, 1, 0, 1])
  assert.equal(m.over, false)
  give(1); give(1)
  assert.deepEqual([m.score, m.over], [[12, 14], true])
  const easy = page.newMatch(0)
  for (let i = 0; i < 11; i++) page.point(easy, 0)
  assert.equal(easy.over, true)
})

test('ping pong CPU difficulty shifts old medium/hard/extra down and adds bounded new Extra',()=>{
  assert.deepEqual([0,1,2].map(n=>page.pongSkill(n)),[1/3,2/3,1]);assert.equal(page.pongSkill(3),1.18);assert.ok(page.pongSkill(3,120)===page.pongSkill(3,500)&&page.pongSkill(3,120)<2);assert.ok([1,2,3].every(n=>page.pongSkill(n,60)>page.pongSkill(n-1,60)))
})

test('a match gets faster with time and with the level, and the computer can be beaten', () => {
  const crossing = (level, time) => { const m = Object.assign(page.newMatch(level), { time, next: 1, wait: 0 }); page.rally(m, 0.001, () => 0.5); let n = 0; while (m.ball.y > 0) { page.rally(m, 0.01, () => 0.5); n++ } return n }
  assert.ok(crossing(0, 120) < crossing(0, 0))
  for (const level of [1, 2, 3]) assert.ok(crossing(level, 0) < crossing(level - 1, 0))
  const match = (level, act, frames = 1e5) => {
    const random = dice(5)
    const m = page.newMatch(level)
    for (let i = 0; i < frames && !m.over; i++) {
      const b = m.ball
      if (!b) { m.want = { x: 0, z: HIGH }; if (!m.next && m.wait <= 0) { page.windUp(m); page.letGo(m) } }
      else if (b.to === 0 && !b.lost) act(m, b)
      page.rally(m, 1 / 60, random)
    }
    return m
  }
  for (const level of [0, 1, 2, 3]) {
    const m = match(level, (g, b) => swipe(g.bats[1].x > 0 ? -1 : 1)(g, b)) // away from where the computer stands
    assert.ok(m.over && m.score[0] > m.score[1], `level ${level}: ${m.score}`)
    const idle = match(level, (g) => { g.want = { x: 1, z: 0.6 } }) // someone who does not move: the computer wins
    assert.ok(idle.over && idle.score[1] > idle.score[0], `level ${level}: ${idle.score}`)
  }
  // On the top level soft touches alone win next to nothing.
  assert.ok(match(3, touch, 60 * 240).score[0] < 11)
})

test('with the keys the bat finds the height, moves sideways and hits', () => {
  const m = meet((g, b) => {
    g.held[0] = Math.abs(b.at.x - g.bats[0].x) > 0.03 ? Math.sign(b.at.x - g.bats[0].x) : 0
    g.held[1] = 1
    click(g, b)
  })
  assert.ok(m.shot.by === 0 && m.shot.swing && m.shot.power > 0.6, JSON.stringify(m.shot))
})

test('the pointer and the picture agree on where the bat is', () => {
  for (const cam of [0, 0.2]) for (const [x, z] of [[0, 0.2], [0.7, 0.05], [-0.9, 0.5]]) {
    const at = page.under(cam, ...page.see(cam, x, -0.1, z))
    assert.ok(Math.abs(at.x - x) < 1e-9 && Math.abs(at.z - z) < 1e-9)
  }
  assert.ok(page.see(0, 0, 0, 0)[2] > page.see(0, 0, 2.74, 0)[2] * 2) // nearer is bigger
})

// ---- adding agents and setting them up ----
// A stand-in for the requests of Hermes 1.0.6 to 1.0.8 that the forms use. `trip` lets a test make one of them fail.
function hermes({ agents = {}, show = '', full = '', trip = {} } = {}) {
  const h = { calls: [], notes: [], agents: { default: { description: '', soul: 'main', model: {} }, ...agents }, show, full, trip }
  h.sent = (method) => h.calls.filter((c) => c.method === method).map((c) => c.params)
  host.notify = (n) => h.notes.push(n.message)
  h.window = host.state = { gatewayProfile: atom('default'), connectionId: atom(null), focusedSessionOwner: atom({ connectionId: 'local', profile: 'default' }) }
  host.request = async (method, params, ms) => {
    h.calls.push({ method, params, ms })
    const early = await h.trip[method]?.(params, h)
    if (early) return early
    if (method === 'profiles.list') return { profiles: Object.keys(h.agents).map((name) => ({ name })) }
    if (method === 'profiles.create') { h.agents[params.name] = { description: params.description, soul: params.soul, model: {} }; return { ok: true, name: params.name, warnings: [] } }
    if (method === 'profiles.describe') return { name: params.name, ...structuredClone(h.agents[params.name]) }
    if (method === 'model.options') return { providers: [{ slug: 'acme', name: 'Acme', models: ['small', 'large'] }] }
    if (method === 'profiles.configure') {
      const { name, ...change } = params
      const applied = {}
      for (const k of ['soul', 'description']) if (k in change) { h.agents[name][k] = change[k]; applied[k] = true }
      if (change.model) { h.agents[name].model = { provider: change.provider, default: change.model }; applied.model = true }
      return { ok: true, applied }
    }
    if (method === 'plugins.manage' && params.action === 'list') return { plugins: [{ key: 'other' }, { key: 'agentic-workflow-hq', settings_schema: [{ key: 'show_agents', value: h.show }, { key: 'full_transcripts', value: h.full }] }] }
    if (method === 'plugins.manage' && params.action === 'settings') { h.show = params.values.show_agents; return { ok: true, name: params.key, written: ['show_agents'], plugin: { key: params.key, settings_schema: [{ key: 'show_agents', value: h.show }] } } }
    throw new Error('unexpected request ' + method)
  }
  return h
}
const twoAgents = () => start(state([agent('default'), agent('b')]))
const wait = async () => { for (let i = 0; i < 40; i++) await settle() }
const sheetOf = (app) => ({
  node: () => app.root.cls('ohq-form')[0],
  rows: () => app.root.cls('ohq-agent').map((n) => ({ pick: n.children[0], name: n.all((x) => x.tag === 'input')[1], role: n.all((x) => x.tag === 'input')[2], soul: n.all((x) => x.tag === 'textarea')[0] })),
  ticks: () => app.root.cls('ohq-tick').map((n) => n.children[0]),
  note: () => app.root.cls('ohq-formnote')[0].textContent,
  type(input, value) { input.value = value; input.fire('input') },
  tick(row) { row.pick.checked = true; row.pick.fire('change') },
  async press() { this.node().fire('submit'); await wait() },
})
// Both boxes start unticked. Most tests here are about what happens when the owner ticks them, so they are ticked unless said otherwise.
async function adding({ ticked = true, ...options } = {}) {
  const h = hermes(options)
  const app = await twoAgents()
  app.root.cls('ohq-add')[0].fire('click')
  const sheet = sheetOf(app)
  if (ticked) for (const box of sheet.ticks()) box.checked = true
  return { h, app, sheet }
}

test('Check limits keeps every signed-in provider in view after the on-demand answer', async () => {
  const resets_at = new Date(Date.now() + 60000).toISOString()
  const codex = { slug: 'openai-codex', authenticated: true }
  const claudeCode = { slug: 'claude-subscription-directsdk-experimental', authenticated: true, auth_type: 'external_process', usage: { on_demand: true } }
  const h = hermes({ trip: { 'model.options': (params) => params.picker_usage
    ? { providers: [{ ...claudeCode, usage: { windows: [{ scope: 'account', label: 'Current session', used_percent: 40, resets_at }] } }] }
    : { providers: [codex, claudeCode] } } })
  const app = await twoAgents()
  app.root.all((n) => n.tag === 'button' && n.textContent === 'Usage')[0].fire('click')
  assert.equal(h.sent('model.options').length, 0) // nothing is asked before the button in the panel
  app.root.all((n) => n.tag === 'button' && n.textContent === 'Refresh')[0].fire('click')
  await wait()
  assert.match(app.text(), /Claude Code · current session/)
  assert.match(app.text(), /Codex: no current, unambiguous subscription limit was returned\./)
  assert.doesNotMatch(app.text(), /Claude Code: (no current|Hermes is still)/)
})

test('both choices start unticked, and adding like that copies no keys and writes no setting', async () => {
  const { h, sheet } = await adding({ ticked: false })
  assert.deepEqual(sheet.ticks().map((b) => b.checked), [false, false])
  sheet.tick(sheet.rows()[1])
  await sheet.press()
  const [made] = h.sent('profiles.create')
  assert.deepEqual([made.share_auth, made.mirror_credentials], [false, false])
  assert.deepEqual(writes(h), [])
  assert.deepEqual(h.notes, ['Added: architect. No keys were copied: set up a model for each new agent in Hermes.'])
})

test('a summary is called a summary and says which name unlocks the full text', async () => {
  const app = await start()
  const line = () => app.root.cls('ohq-veil')[0].textContent.includes('Summary only. To read the full text, add b under Settings, Plugins, Agentic Workflow Headquarters, Agents whose full text can be read.')
  await app.open('b')
  await app.pending('/desk/b').yes(desk('b', { full: false, feed: [{ t: NOW, kind: 'tool', head: 'Reading a file', text: '' }] }))
  assert.ok(line())
  assert.match(app.glass(), /Reading a file/) // the monitor lists what was done, so it is not blank
  assert.match(app.root.cls('ohq-veil')[0].textContent, /Reading a file/)
  assert.doesNotMatch(app.root.cls('ohq-veil')[0].textContent, /Reading a file —|Nothing open yet/)
  await app.tick()
  await app.pending('/desk/b').yes(desk('b'))
  assert.ok(!app.root.cls('ohq-veil')[0].textContent.includes('Summary only'))
})

test('the name plate shows progress from checklist steps only, and no percent without one', async () => {
  const app = await start(state([agent('a', { steps: { done: 2, total: 5 } }), agent('b', { steps: null })]))
  const floor = app.text()
  assert.match(floor, /2 of 5 steps/)
  assert.equal(app.root.cls('ohq-progress').length, 1)
  assert.equal(app.root.cls('ohq-progress')[0].attrs.width, '24')
  assert.doesNotMatch(floor, /%/)
})

test('only a blocked agent pulses, keeps its label, and not with reduced motion', async () => {
  const app = await start(state([agent('a'), agent('b', { status: 'blocked' })]))
  assert.equal(app.root.cls('ohq-pulse').length, 1)
  assert.match(app.text(), /Needs help/)
  const css = app.root.childNodes[0].childNodes[0].textContent
  assert.match(css, /\.ohq-pulse\{opacity:0;animation:/) // invisible without the animation
  assert.match(css, /prefers-reduced-motion:reduce\)\{\.ohq \*\{animation:none!important/)
})

test('agents can be added only from the office of the main agent, and only if Hermes can do it', async () => {
  const shown = (app) => app.root.cls('ohq-add')[0].style.display !== 'none'
  assert.equal(shown(await twoAgents()), false) // no host.request
  hermes()
  delete host.request
  assert.equal(shown(await twoAgents()), false)
  hermes()
  assert.equal(shown(await twoAgents()), true)
  const other = await start(state([agent('b')]))
  assert.equal(shown(other), false)
  await other.open('b')
  assert.equal(other.root.cls('ohq-setup').length, 0)
})

test('six examples are offered, none is ticked, and opening the form asks Hermes for nothing', async () => {
  const { h, sheet } = await adding()
  assert.equal(page.EXAMPLES.length, 6)
  assert.equal(new Set(page.EXAMPLES.map((e) => e.name)).size, 6)
  for (const e of page.EXAMPLES) { assert.match(e.name, /^[a-z]+$/); assert.ok(e.role && e.soul.length > 100) }
  assert.deepEqual(sheet.rows().map((r) => r.name.value), ['', ...page.EXAMPLES.map((e) => e.name)])
  assert.ok(sheet.rows().every((r) => !r.pick.checked))
  await sheet.press()
  assert.match(sheet.note(), /Tick an example/)
  assert.deepEqual(h.calls, [])
})

test('the ticked agents are made as typed, and join the ones already shown', async () => {
  const { h, app, sheet } = await adding({ show: 'b, old' })
  const rows = sheet.rows()
  sheet.type(rows[0].name, '  Book Keeper ')
  sheet.type(rows[0].role, 'Counts')
  sheet.type(rows[0].soul, 'You count.')
  sheet.tick(rows[2])
  assert.equal(app.root.cls('ohq-go')[0].textContent, 'Add 2 agents')
  const polls = app.asked.length
  await sheet.press()
  const same = { no_alias: true, share_auth: true, mirror_credentials: true }
  assert.deepEqual(h.sent('profiles.create'), [
    { name: 'book-keeper', description: 'Counts', soul: 'You count.', ...same },
    { name: 'researcher', description: page.EXAMPLES[1].role, soul: page.EXAMPLES[1].soul, ...same },
  ])
  assert.ok(h.calls.filter((c) => c.method === 'profiles.create').every((c) => c.ms >= 60000)) // copying an agent's files can take a while
  assert.equal(h.show, 'b, old, book-keeper, researcher')
  assert.ok(h.sent('plugins.manage').every((p) => p.profile === 'default'))
  assert.equal(sheet.node(), undefined)
  assert.deepEqual(h.notes, ['Added: book-keeper, researcher.'])
  assert.ok(app.asked.length > polls) // the office looks again at once
})

test('adding while the office is just asking for news leaves one question at a time, and the newest answer counts', async () => {
  const { app, sheet } = await adding()
  await app.tick()
  const old = app.pending('/state')
  sheet.tick(sheet.rows()[1])
  await sheet.press()
  await app.pending('/state').yes(state([agent('default'), agent('b'), agent('architect')]))
  await old.yes(state([agent('default'), agent('b')])) // asked before the agent was there
  assert.equal(app.root.cls('ohq-desk').length, 3)
  const before = app.asked.length
  await app.tick()
  assert.equal(app.asked.length - before, 1)
})

test('both promises of the form can be switched off', async () => {
  const { h, sheet } = await adding()
  sheet.tick(sheet.rows()[1])
  for (const box of sheet.ticks()) box.checked = false
  await sheet.press()
  const [made] = h.sent('profiles.create')
  assert.deepEqual([made.share_auth, made.mirror_credentials], [false, false])
  assert.deepEqual(writes(h), [])
})

test('a setting that already shows everyone is left alone', async () => {
  const { h, sheet } = await adding({ show: 'all' })
  sheet.tick(sheet.rows()[1])
  await sheet.press()
  assert.ok(h.agents.architect)
  assert.equal(h.show, 'all')
  assert.equal(h.sent('plugins.manage').filter((p) => p.action === 'settings').length, 0)
})

test('a name that is in the setting already is not added twice', async () => {
  const { h, sheet } = await adding({ show: 'architect, b' }) // left there by an agent that was deleted
  sheet.tick(sheet.rows()[1])
  await sheet.press()
  assert.equal(h.show, 'architect, b')
})

test('the form says what switching off the two choices does not do', async () => {
  const { app } = await adding()
  const [keys, show] = app.root.cls('ohq-tick').map(n=>{const id=n.children[0].attrs['aria-describedby'];const detail=app.root.all(d=>d.tag==='details'&&d.attrs.id===id)[0];assert.ok(detail);return detail.textContent})
  assert.match(keys, /still lets every agent use your main agent's sign-ins/)
  assert.match(show, /already names them or says "all"/)
  assert.match(show, /summary of their work here\. Full text is a separate setting/)
})

test('nothing is added once the office belongs to another agent', async () => {
  const { h, app, sheet } = await adding()
  sheet.tick(sheet.rows()[1])
  await app.tick()
  await app.pending('/state').yes(state([agent('b')]))
  assert.equal(sheet.node(), undefined) // the form went with the office
  assert.match(h.notes.join(), /from your main agent/)
  assert.deepEqual(h.calls, [])
})

test('when the office changes hands halfway, the rest is not added with the wrong keys', async () => {
  let finish
  const { h, app, sheet } = await adding({ trip: { 'profiles.create': (p, me) => new Promise((yes) => { finish = () => { me.agents[p.name] = {}; yes({ ok: true, name: p.name }) } }) } })
  for (const i of [1, 2]) sheet.tick(sheet.rows()[i])
  await sheet.press()
  await app.tick()
  await app.pending('/state').yes(state([agent('b')]))
  finish()
  await wait()
  assert.deepEqual(h.sent('profiles.create').map((p) => p.name), ['architect'])
  assert.equal(sheet.node(), undefined)
  assert.match(h.notes.at(-1), /Added: architect\.\nresearcher: .*from your main agent/)
})

test('a name that cannot work makes nothing', async () => {
  const { h, sheet } = await adding({ agents: { architect: { description: '', soul: '', model: {} } } })
  const rows = sheet.rows()
  for (const [name, says] of [['../up', /cannot be a name/], ['é', /cannot be a name/], ['   ', /a name first/], ['architect', /already have/]]) {
    sheet.type(rows[0].name, name)
    await sheet.press()
    assert.match(sheet.note(), says, name)
  }
  sheet.type(rows[0].name, 'Coder')
  sheet.tick(rows[3])
  await sheet.press()
  assert.match(sheet.note(), /Two of them are called coder/)
  assert.deepEqual(h.sent('profiles.create'), [])
})

test('when one agent is refused, the others are kept and only that one is tried again', async () => {
  let broken = true
  const { h, sheet } = await adding({ trip: { 'profiles.create': (p) => { if (p.name === 'architect' && broken) throw new Error('that name is reserved') } } })
  for (const i of [1, 2]) sheet.tick(sheet.rows()[i])
  await sheet.press()
  assert.match(sheet.note(), /Added: researcher\.\narchitect: that name is reserved/)
  assert.equal(h.show, 'researcher')
  assert.equal(sheet.rows()[2].name.disabled, true)
  broken = false
  await sheet.press()
  assert.deepEqual(h.sent('profiles.create').map((p) => p.name), ['architect', 'researcher', 'architect'])
  assert.equal(h.show, 'researcher, architect')
  assert.equal(sheet.node(), undefined)
})

test('an agent that is there although the answer never came is reported, not counted as added and not shown', async () => {
  const { h, sheet } = await adding({ trip: { 'profiles.create': (p, me) => { me.agents[p.name] = {}; throw new Error('request timed out') } } })
  sheet.tick(sheet.rows()[1])
  await sheet.press()
  assert.match(sheet.note(), /did not confirm any new agent\.\narchitect: request timed out There is an agent with this name now/)
  assert.equal(h.show, '')
  assert.deepEqual(h.sent('plugins.manage').filter((p) => p.action === 'settings'), [])
  await sheet.press()
  assert.equal(h.sent('profiles.create').length, 1) // and it is not tried again by itself
})

test('if Hermes goes silent, the form does not claim that nothing was added', async () => {
  let asked = 0
  const { sheet } = await adding({ trip: { 'profiles.create': () => { throw new Error('gone') }, 'profiles.list': () => { if (asked++) throw new Error('gone') } } })
  sheet.tick(sheet.rows()[1])
  await sheet.press()
  assert.match(sheet.note(), /could not say which agents it has now/)
  assert.doesNotMatch(sheet.note(), /Nothing was added/)
})

test('agents that could not be shown are still reported as added', async () => {
  const { sheet } = await adding({ trip: { 'plugins.manage': (p) => { if (p.action === 'settings') throw new Error('settings are locked.') } } })
  sheet.tick(sheet.rows()[1])
  await sheet.press()
  assert.match(sheet.note(), /Added: architect\.\nIt is not certain that these are in the office: architect\. settings are locked\. The list may or may not have been saved/)
})

test('what Hermes warns about is shown, not swallowed', async () => {
  const { h, sheet } = await adding({ trip: { 'profiles.create': (p, me) => { me.agents[p.name] = {}; return { ok: true, name: p.name, warnings: ['no keys were copied'] } } } })
  sheet.tick(sheet.rows()[1])
  await sheet.press()
  assert.match(sheet.note(), /Added: architect\.\narchitect: no keys were copied/)
  assert.equal(h.show, 'architect')
})

test('the keyboard stays in the form, and goes back to the button after it', async () => {
  hermes()
  const app = await twoAgents()
  const button = app.root.cls('ohq-add')[0]
  const behind = () => ['ohq-top', 'ohq-stage', 'ohq-veil'].map((c) => !!app.root.cls(c)[0].inert)
  button.focus()
  button.fire('click')
  assert.deepEqual(behind(), [true, true, true])
  assert.equal(document.activeElement, sheetOf(app).rows()[0].name)
  await app.tick()
  await app.pending('/state').yes(state([agent('default'), agent('b')]))
  assert.equal(app.root.cls('ohq-add')[0], button) // still the same button after the numbers changed
  listeners.keydown({ key: 'Escape' })
  assert.deepEqual(behind(), [false, false, false])
  assert.equal(document.activeElement, button)
})

test('pressing twice adds once, and the form stays open while Hermes works', async () => {
  let finish
  const { h, sheet } = await adding({ trip: { 'profiles.create': () => new Promise((yes) => { finish = yes }) } })
  sheet.tick(sheet.rows()[1])
  await sheet.press()
  await sheet.press()
  listeners.keydown({ key: 'Escape' })
  assert.match(sheet.note(), /adding architect|throw away/)
  assert.equal(h.sent('profiles.create').length, 1)
  h.agents.architect = {}
  finish({ ok: true, name: 'architect' })
  await wait()
  assert.equal(h.sent('profiles.create').length, 1)
  assert.equal(sheet.node(), undefined)
})

async function settingUp(options = {}) {
  const h = hermes({ agents: { b: { description: 'Builds', soul: 'line one\r\nline two', model: { provider: 'acme', default: 'small' } } }, ...options })
  const app = await twoAgents()
  await app.open('b')
  app.root.cls('ohq-setup')[0].fire('click')
  await wait()
  const sheet = sheetOf(app)
  const find = (tag) => sheet.node().all((n) => n.tag === tag)[0]
  return { h, app, sheet, role: () => find('input'), soul: () => find('textarea'), model: () => find('select') }
}

test('setting an agent up sends only what was changed', async () => {
  const { h, app, sheet, role, soul, model } = await settingUp()
  assert.deepEqual([role().value, soul().value], ['Builds', 'line one\nline two'])
  assert.match(model().children[0].textContent, /Keep: acme · small/)
  assert.deepEqual(h.sent('model.options'), [{ profile: 'b' }])
  sheet.type(role(), 'Builds and tests')
  await sheet.press()
  assert.deepEqual(h.sent('profiles.configure'), [{ name: 'b', description: 'Builds and tests' }])
  assert.equal(sheet.node(), undefined)
  assert.ok(app.root.cls('ohq-pc')[0]) // the computer behind it is still open
})

test('saving without a change sends nothing', async () => {
  const { h, sheet } = await settingUp()
  await sheet.press()
  assert.deepEqual(h.sent('profiles.configure'), [])
  assert.equal(sheet.node(), undefined)
})

test('a role of several lines survives saving something else', async () => {
  const role = 'Plans the work.\nChecks it too. '
  const { h, sheet, soul } = await settingUp({ agents: { b: { description: role, soul: 's', model: {} } } })
  await sheet.press()
  assert.deepEqual(h.sent('profiles.configure'), [])
  const again = await settingUp({ agents: { b: { description: role, soul: 's', model: {} } } })
  again.sheet.type(again.soul(), 'new')
  await again.sheet.press()
  assert.deepEqual(again.h.sent('profiles.configure'), [{ name: 'b', soul: 'new' }])
})

test('a change made elsewhere in the meantime is not overwritten', async () => {
  const { h, sheet, soul } = await settingUp()
  sheet.type(soul(), 'mine')
  h.agents.b.soul = 'theirs'
  await sheet.press()
  assert.match(sheet.note(), /changed this agent in the meantime/)
  assert.equal(h.agents.b.soul, 'theirs')
  assert.equal(soul().value, 'mine')
})

test('a model that Hermes warns about needs a second yes', async () => {
  const { h, sheet, model } = await settingUp({ trip: { 'profiles.configure': (p) => (p.model === 'large' && !p.confirm_expensive_model ? { ok: true, applied: {}, confirm_required: true, confirm_message: 'This one is expensive.' } : null) } })
  sheet.type(model(), JSON.stringify(['acme', 'large']))
  await sheet.press()
  assert.match(sheet.note(), /This one is expensive\.\nPress Save again/)
  assert.equal(h.agents.b.model.default, 'small')
  await sheet.press()
  assert.deepEqual(h.sent('profiles.configure').at(-1), { name: 'b', provider: 'acme', model: 'large', confirm_expensive_model: true })
  assert.equal(h.agents.b.model.default, 'large')
})

test('a yes to one model is not a yes to another, and what was saved already is said', async () => {
  const ask = (p, me) => {
    if (!p.model || p.confirm_expensive_model) return null
    if ('soul' in p) me.agents.b.soul = p.soul // Hermes saves the text first, and only then asks about the model
    return { ok: true, applied: 'soul' in p ? { soul: true } : {}, confirm_required: true, confirm_message: `${p.model} is expensive.` }
  }
  const { h, sheet, soul, model } = await settingUp({ trip: { 'profiles.configure': ask } })
  sheet.type(soul(), 'new')
  sheet.type(model(), JSON.stringify(['acme', 'large']))
  await sheet.press()
  assert.match(sheet.note(), /^Saved: personality\. The model is not changed yet\.\nlarge is expensive\.\nPress Save again/)
  sheet.type(model(), JSON.stringify(['acme', 'small']))
  await sheet.press()
  assert.match(sheet.note(), /^The model is not changed yet\.\nsmall is expensive\./)
  assert.deepEqual(h.sent('profiles.configure').at(-1), { name: 'b', provider: 'acme', model: 'small' })
})

test('while the agent is loading nothing can be typed, and Cancel and Escape work', async () => {
  for (const leave of [(sheet) => sheet.node().all((n) => n.textContent === 'Cancel' && n.tag === 'button')[0].fire('click'), () => listeners.keydown({ key: 'Escape' })]) {
    let answer
    const { h, app, sheet, role, soul, model } = await settingUp({ trip: { 'model.options': () => new Promise((yes) => { answer = yes }) } })
    assert.deepEqual([role(), soul(), model()].map((n) => n.disabled), [true, true, true])
    assert.equal(sheet.node().all((n) => n.textContent === 'Cancel' && n.tag === 'button')[0].disabled, false)
    await sheet.press() // no second round while the first one is on its way
    assert.equal(h.sent('profiles.describe').length, 1)
    leave(sheet)
    assert.equal(sheet.node(), undefined)
    const late = answer
    app.root.cls('ohq-setup')[0].fire('click')
    await wait()
    assert.notEqual(answer, late)
    late({ providers: [] })
    await wait()
    assert.equal(role().disabled, true) // the late answer belongs to the form that was closed
    answer({ providers: [] })
    await wait()
    assert.deepEqual([role(), soul(), model()].map((n) => n.disabled), [false, false, false])
  }
})

test('the button to Hermes does not throw typed text away', async () => {
  const { sheet, soul } = await settingUp()
  const more = () => sheet.node().all((n) => n.tag === 'button').find((n) => /in Hermes/.test(n.textContent))
  sheet.type(soul(), 'typed')
  more().fire('click')
  assert.match(sheet.note(), /Save or Cancel first/)
  assert.equal(soul().value, 'typed')
  const other = await settingUp()
  other.sheet.node().all((n) => n.tag === 'button').find((n) => /in Hermes/.test(n.textContent)).fire('click')
  assert.equal(other.sheet.node(), undefined)
})

test('a part that Hermes could not save is named, and the form stays open', async () => {
  const { sheet, soul } = await settingUp({ trip: { 'profiles.configure': () => ({ ok: false, applied: { soul: false } }) } })
  sheet.type(soul(), 'new')
  await sheet.press()
  assert.match(sheet.note(), /could not save: personality/)
  assert.equal(soul().value, 'new')
})

test('if the agent cannot be read, saving only tries to read it again', async () => {
  let broken = true
  const { h, sheet, role } = await settingUp({ trip: { 'profiles.describe': () => { if (broken) throw new Error('no answer') } } })
  assert.match(sheet.note(), /no answer/)
  assert.equal(role().disabled, true)
  broken = false
  await sheet.press()
  assert.equal(role().value, 'Builds')
  assert.deepEqual(h.sent('profiles.configure'), [])
})

test('Escape closes the form before the computer, and never throws typed text away', async () => {
  const { app, sheet, role } = await settingUp()
  sheet.type(role(), 'typed')
  listeners.keydown({ key: 'Escape' })
  assert.match(sheet.note(), /Press Cancel/)
  assert.equal(role().value, 'typed')
  sheet.node().all((n) => n.tag === 'button').find((n) => n.textContent === 'Cancel').fire('click')
  assert.equal(sheet.node(), undefined)
  assert.ok(app.root.cls('ohq-pc')[0])
  listeners.keydown({ key: 'Escape' })
  assert.equal(app.root.cls('ohq-pc').length, 0)
})

test('when Hermes no longer accepts requests, an open form disappears too', async () => {
  const { app, sheet } = await settingUp()
  await app.tick()
  await app.pending('/state').no('401: Unauthorized')
  assert.equal(sheet.node(), undefined)
  assert.doesNotMatch(app.text(), /line one/)
  assert.equal(app.root.cls('ohq-add')[0].style.display, 'none')
})

// ---- a form sends exactly what was on the screen, and only while it may ----
test('when the model was saved and the text was not, a second Save sends only the text', async () => {
  const { h, sheet, soul, model } = await settingUp({ trip: { 'profiles.configure': (p, me) => { if (!p.model) return null; me.agents.b.model = { provider: p.provider, default: p.model }; return { ok: false, applied: { soul: false, model: true } } } } })
  sheet.type(soul(), 'new')
  sheet.type(model(), JSON.stringify(['acme', 'large']))
  await sheet.press()
  assert.match(sheet.note(), /^Saved: model\. Hermes could not save: personality/)
  assert.match(model().children[0].textContent, /Keep: acme · large/)
  await sheet.press()
  assert.deepEqual(h.sent('profiles.configure').at(-1), { name: 'b', soul: 'new' })
})

const hold = () => { const h = {}; h.done = new Promise((yes) => { h.go = yes }); return h }
const settings = (h) => h.sent('plugins.manage').filter((p) => p.action === 'settings')
// Anything that is not a known read counts as a write.
const writes = (h) => h.calls.filter((c) => !['profiles.list', 'profiles.create'].includes(c.method) && !(c.method === 'plugins.manage' && c.params.action === 'list'))

test('several agents are made exactly as they were when Add was pressed, whatever changes while Hermes works', async () => {
  const gate = hold()
  const { h, sheet } = await adding({ trip: { 'profiles.list': () => gate.done } })
  const rows = sheet.rows()
  for (const i of [1, 2]) sheet.tick(rows[i])
  await sheet.press()
  for (const r of rows) assert.deepEqual([r.pick, r.name, r.role, r.soul].map((n) => n.disabled), [true, true, true, true])
  assert.ok(sheet.ticks().every((n) => n.disabled))
  // Even if something changed the fields all the same:
  for (const i of [1, 2]) { rows[i].name.value = 'other'; rows[i].role.value = 'other role'; rows[i].soul.value = 'other soul' }
  rows[3].pick.checked = true
  for (const box of sheet.ticks()) box.checked = false
  h.trip = {}
  gate.go()
  await wait()
  const same = { no_alias: true, share_auth: true, mirror_credentials: true }
  assert.deepEqual(h.sent('profiles.create'), [1, 2].map((i) => ({ name: page.EXAMPLES[i - 1].name, description: page.EXAMPLES[i - 1].role, soul: page.EXAMPLES[i - 1].soul, ...same })))
  assert.equal(h.show, 'architect, researcher')
})

test('ticking the two choices after Add was pressed copies no keys and shows nobody', async () => {
  const gate = hold()
  const { h, sheet } = await adding({ trip: { 'profiles.list': () => gate.done } })
  sheet.tick(sheet.rows()[1])
  for (const box of sheet.ticks()) box.checked = false
  await sheet.press()
  for (const box of sheet.ticks()) box.checked = true
  h.trip = {}
  gate.go()
  await wait()
  const [made] = h.sent('profiles.create')
  assert.deepEqual([made.share_auth, made.mirror_credentials], [false, false])
  assert.equal(h.show, '')
})

test('after a mistake the fields open again, and the keyboard is where the mistake is', async () => {
  const { sheet } = await adding()
  const rows = sheet.rows()
  sheet.type(rows[0].name, 'a/b')
  await sheet.press()
  assert.equal(rows[0].name.disabled, false)
  assert.equal(document.activeElement, rows[0].name)
})

test('saving sends exactly what was on the screen when Save was pressed', async () => {
  const { h, sheet, role, soul, model } = await settingUp()
  const gate = hold()
  h.trip = { 'profiles.describe': () => gate.done }
  sheet.type(role(), 'mine')
  sheet.type(soul(), 'my text')
  sheet.type(model(), JSON.stringify(['acme', 'large']))
  await sheet.press()
  assert.deepEqual([role(), soul(), model()].map((n) => n.disabled), [true, true, true])
  role().value = 'later'
  soul().value = 'later'
  model().value = JSON.stringify(['acme', 'small'])
  h.trip = {}
  gate.go()
  await wait()
  assert.deepEqual(h.sent('profiles.configure'), [{ name: 'b', description: 'mine', soul: 'my text', provider: 'acme', model: 'large' }])
})

const costly = (p) => (p.model && !p.confirm_expensive_model ? { ok: true, applied: {}, confirm_required: true, confirm_message: `${p.model} is expensive.` } : null)
const pair = (m) => JSON.stringify(['acme', m])

test('a warning belongs to the model that was sent, not to the one that is chosen when the answer comes', async () => {
  const gate = hold()
  const { h, sheet, model } = await settingUp({ agents: { b: { description: '', soul: '', model: {} } }, trip: { 'profiles.configure': async (p) => { await gate.done; return costly(p) } } })
  sheet.type(model(), pair('large'))
  await sheet.press()
  model().value = pair('small')
  gate.go()
  await wait()
  assert.match(sheet.note(), /large is expensive\.\nPress Save again to use Acme · large for Agent b anyway/)
  await sheet.press() // small was never warned about, so this is no yes to it
  assert.deepEqual(h.sent('profiles.configure').at(-1), { name: 'b', provider: 'acme', model: 'small' })
})

test('choosing another model cancels the yes, also when the first one is chosen again', async () => {
  const { h, sheet, model } = await settingUp({ agents: { b: { description: '', soul: '', model: {} } }, trip: { 'profiles.configure': costly } })
  sheet.type(model(), pair('large'))
  await sheet.press()
  sheet.type(model(), pair('small'))
  assert.equal(sheet.note(), '')
  sheet.type(model(), pair('large'))
  await sheet.press()
  assert.deepEqual(h.sent('profiles.configure').at(-1), { name: 'b', provider: 'acme', model: 'large' })
  await sheet.press()
  assert.equal(h.sent('profiles.configure').at(-1).confirm_expensive_model, true)
})

test('a model or provider changed in another window is not overwritten, and the draft stays', async () => {
  for (const theirs of [{ provider: 'acme', default: 'medium' }, { provider: 'other', default: 'small' }]) {
    const { h, sheet, soul, model } = await settingUp()
    sheet.type(soul(), 'my text')
    sheet.type(model(), pair('large'))
    h.agents.b.model = theirs
    for (let i = 0; i < 2; i++) {
      await sheet.press()
      assert.match(sheet.note(), /changed this agent in the meantime: model\. Nothing was saved/)
    }
    assert.deepEqual(h.sent('profiles.configure'), [])
    assert.deepEqual([soul().value, model().value], ['my text', pair('large')])
    stop()
  }
})

test('a model changed elsewhere between the warning and the yes is not overwritten', async () => {
  const { h, sheet, model } = await settingUp({ trip: { 'profiles.configure': costly } })
  sheet.type(model(), pair('large'))
  await sheet.press()
  h.agents.b.model = { provider: 'acme', default: 'medium' }
  await sheet.press()
  assert.match(sheet.note(), /in the meantime: model/)
  assert.equal(h.sent('profiles.configure').length, 1)
})

test('when the window or the chat goes to another agent or computer, the form and its text go, and nothing more is sent', async () => {
  const moves = [(w) => w.gatewayProfile.set('b'), (w) => w.connectionId.set('elsewhere'), (w) => w.focusedSessionOwner.set({ connectionId: 'local', profile: 'b' })]
  for (const move of moves) {
    const { h, app, sheet, soul } = await settingUp()
    const gate = hold()
    h.trip = { 'profiles.describe': () => gate.done }
    sheet.type(soul(), 'my own words')
    await sheet.press()
    move(h.window)
    assert.equal(sheet.node(), undefined)
    assert.doesNotMatch(app.text(), /line one|my own words/)
    h.trip = {}
    gate.go()
    await wait()
    assert.deepEqual(h.sent('profiles.configure'), [])
    assert.match(h.notes.at(-1), /from your main agent/) // Save was pressed, so what became of it is said
    stop()
  }
})

test('a yes is used once: when saving fails after it, Hermes is asked for its warning again', async () => {
  let down = false
  const trip = { 'profiles.configure': (p) => { if (!p.confirm_expensive_model) return { ok: true, applied: {}, confirm_required: true, confirm_message: 'Expensive.' }; if (down) throw new Error('disk full') } }
  const { h, sheet, model } = await settingUp({ trip })
  sheet.type(model(), JSON.stringify(['acme', 'large']))
  await sheet.press()
  down = true
  await sheet.press()
  assert.match(sheet.note(), /disk full/)
  await sheet.press()
  assert.deepEqual(h.sent('profiles.configure').map((p) => !!p.confirm_expensive_model), [false, true, false])
})

test('an agent that is read after access was lost without a sign of it is not put on the screen either', async () => {
  const gate = hold()
  const { h, app, sheet, soul } = await settingUp({ trip: { 'profiles.describe': () => gate.done } })
  const field = soul()
  h.window.gatewayProfile.get = () => 'b' // changed, and nobody was told
  gate.go({ name: 'b', description: 'x', soul: 'their words', model: {} })
  await wait()
  assert.equal(field.value || '', '')
  assert.equal(sheet.node(), undefined)
  assert.doesNotMatch(app.text(), /their words/)
})

test('an agent that is read too late is not put on the screen', async () => {
  const gate = hold()
  const { h, app, sheet } = await settingUp({ trip: { 'profiles.describe': () => gate.done } })
  h.window.gatewayProfile.set('b')
  gate.go({ name: 'b', description: 'x', soul: 'their words', model: {} })
  await wait()
  assert.equal(sheet.node(), undefined)
  assert.doesNotMatch(app.text(), /their words/)
})

test('a form closes when its agent is gone from the office', async () => {
  const { h, app, sheet } = await settingUp()
  await app.tick()
  await app.pending('/state').yes(state([agent('default')]))
  assert.equal(sheet.node(), undefined)
  assert.doesNotMatch(app.text(), /line one/)
  assert.match(h.notes.join(), /The form was closed/)
})

test('whose office it is gets asked again before every request, not taken from the last picture', async () => {
  for (const answer of [{ version: VERSION, manage: [] }, { version: '0.0.1', manage: ['default', 'b'] }, { version: VERSION, manage: ['default'] }, {}]) {
    const { h, app, sheet, soul } = await settingUp()
    const before = h.calls.length
    app.manage = () => answer
    sheet.type(soul(), 'new')
    await sheet.press()
    assert.equal(h.calls.length, before, JSON.stringify(answer))
    assert.equal(sheet.node(), undefined) // the form goes, with what was typed
    assert.match(h.notes.join(), /from your main agent/)
    stop()
  }
})

test('leaving the page stops the agents that were not asked for yet, and says what was made', async () => {
  const gate = hold()
  const { h, sheet } = await adding({ trip: { 'profiles.create': (p) => gate.done.then(() => ({ ok: true, name: p.name })) } })
  for (const i of [1, 2]) sheet.tick(sheet.rows()[i])
  await sheet.press()
  stop()
  gate.go()
  await wait()
  assert.deepEqual(h.sent('profiles.create').map((p) => p.name), ['architect'])
  assert.equal(h.show, '')
  assert.match(h.notes.at(-1), /Added: architect\.\nresearcher: /)
  assert.ok(Object.values(h.window).every((a) => a.on.size === 0)) // nothing listens any more
})

test('a desk that is only called default manages nothing, and a hidden name cannot be set up', async () => {
  hermes()
  const alone = await start({ ...state([agent('default')]), manage: [] }) // a Hermes folder outside the usual place
  assert.equal(alone.root.cls('ohq-add')[0].style.display, 'none')
  await alone.open('default')
  assert.equal(alone.root.cls('ohq-setup').length, 0)
  stop()
  const masked = await start({ ...state([agent('default'), agent('agent-0a1b2c3d')]), manage: ['default'] })
  assert.equal(masked.root.cls('ohq-add')[0].style.display, '')
  await masked.open('agent-0a1b2c3d')
  assert.equal(masked.root.cls('ohq-setup').length, 0)
})

test('without word from Hermes about whose window it is, or with another backend version, there are no forms', async () => {
  const shown = (app) => app.root.cls('ohq-add')[0].style.display !== 'none'
  hermes()
  assert.equal(shown(await start({ ...state([agent('default')]), version: '0.0.1' })), false)
  stop()
  delete host.state
  assert.equal(shown(await twoAgents()), false)
})

test('an agent of the same name that someone else made is not put in the office', async () => {
  const { h, sheet } = await adding({ trip: { 'profiles.create': (p, me) => { me.agents[p.name] = { soul: 'someone else' }; if (p.name === 'architect') throw new Error('already exists'); return { ok: true, name: p.name } } } })
  for (const i of [1, 2]) sheet.tick(sheet.rows()[i])
  await sheet.press()
  assert.equal(h.show, 'researcher')
  assert.match(sheet.note(), /^Added: researcher\.\narchitect: already exists There is an agent with this name now/)
})

test('a list of shown agents that was changed meanwhile is left alone, and the note says how to finish', async () => {
  const { h, sheet } = await adding({ show: 'b, old', trip: { 'profiles.create': (p, me) => { me.show = 'b' } } }) // someone took "old" out
  sheet.tick(sheet.rows()[1])
  await sheet.press()
  assert.equal(h.show, 'b')
  assert.deepEqual(settings(h), [])
  assert.match(sheet.note(), /^Added: architect\.\nThey are not in the office yet: .*changed somewhere else.*Settings, Plugins, Agentic Workflow Headquarters: architect/)
})

test('an answer of Hermes that does not confirm the agent is not called added', async () => {
  for (const answer of [{}, { ok: false, name: 'architect' }, { ok: true, name: 'other' }]) {
    const { h, sheet } = await adding({ trip: { 'profiles.create': () => answer } })
    sheet.tick(sheet.rows()[1])
    await sheet.press()
    assert.match(sheet.note(), /architect: Hermes did not confirm this agent/)
    assert.doesNotMatch(sheet.note(), /^Added/)
    assert.equal(h.show, '')
    stop()
  }
})

test('a name that was in the list of shown agents already is not put there twice', async () => {
  const { h, sheet } = await adding({ show: 'architect, b' })
  for (const i of [1, 2]) sheet.tick(sheet.rows()[i])
  await sheet.press()
  assert.equal(h.show, 'architect, b, researcher')
})

test('a setting that Hermes did not confirm is not called done', async () => {
  const { sheet } = await adding({ trip: { 'plugins.manage': (p) => (p.action === 'settings' ? { ok: true, plugin: { settings_schema: [{ key: 'show_agents', value: '' }] } } : null) } })
  sheet.tick(sheet.rows()[1])
  await sheet.press()
  assert.match(sheet.note(), /not certain.*architect\. Hermes did not confirm the change\. The list may or may not have been saved/)
})

test('a question that got no answer in time is not asked twice at once', async () => {
  const app = await start()
  await app.tick()
  const slow = app.pending('/state')
  assert.equal(slow.options.timeoutMs, 20000) // Hermes itself stops at the same time
  const count = () => app.asked.filter((a) => a.path === '/state').length
  const before = count()
  for (const t of timers.filter((x) => x.ms === 20000)) t.f()
  await settle()
  await app.tick()
  assert.equal(count(), before)
  await slow.no('Timed out')
  await app.tick()
  assert.equal(count(), before + 1)
})

// ---- reserved words, permissions that outlive an agent, and access that changes ----
test('"all" is refused as a name before anything is made', async () => {
  const { h, sheet } = await adding()
  sheet.type(sheet.rows()[0].name, ' All ')
  await sheet.press()
  assert.match(sheet.note(), /reserved word/)
  assert.deepEqual(h.sent('profiles.create'), [])
  assert.deepEqual(settings(h), [])
})

test('one new agent that is shown writes only its own name', async () => {
  const { h, sheet } = await adding()
  sheet.tick(sheet.rows()[1])
  await sheet.press()
  assert.deepEqual(settings(h).map((p) => p.values), [{ show_agents: 'architect' }])
})

test('a name that still has permission for full text is not used again, shown or not', async () => {
  for (const ticked of [true, false]) {
    const { h, sheet } = await adding({ ticked, full: 'b, architect' }) // other capitals: see the case-only test
    for (const i of [1, 2]) sheet.tick(sheet.rows()[i])
    await sheet.press()
    assert.match(sheet.note(), /architect still has permission.*Agents whose full text can be read/)
    assert.deepEqual(h.sent('profiles.create'), [])
    stop()
  }
})

test('when the settings cannot be read, nothing is made', async () => {
  const { h, sheet } = await adding({ ticked: false, trip: { 'plugins.manage': () => ({ plugins: [] }) } })
  sheet.tick(sheet.rows()[1])
  await sheet.press()
  assert.match(sheet.note(), /could not be read, so nothing was added/)
  assert.deepEqual(h.sent('profiles.create'), [])
})

test('when Hermes cannot say whose chat is in front, the controls go and an open form is emptied', async () => {
  const { h, app, sheet, soul } = await settingUp()
  const field = soul()
  sheet.type(field, 'my own words')
  h.window.focusedSessionOwner.set(null)
  assert.equal(sheet.node(), undefined)
  assert.equal(field.value, '')
  assert.equal(app.root.cls('ohq-add')[0].style.display, 'none')
  await app.pending('/state').yes(state([agent('default'), agent('b')]))
  assert.equal(app.root.cls('ohq-add')[0].style.display, 'none')
})

const HIDDEN = /Hidden until Hermes confirms/
const full = () => desk('a', { note: 'private note', progress: { sections: [{ name: 'Done', items: ['private progress'] }] }, todos: [{ status: 'pending', text: 'private step' }] })
const SECRET = /command a|result a|Title a|private (note|progress|step)|Older chat/
async function reading() {
  const app = await start()
  await app.open('a')
  await app.pending('/desk/a').yes(full())
  assert.match(app.text(), SECRET)
  return app
}

test('a desk refresh that fails takes the full text away, keeps the computer open and asks again', async () => {
  const app = await reading()
  await app.tick()
  await app.pending('/desk/a').no('500: busy')
  assert.doesNotMatch(app.text(), SECRET)
  assert.match(app.glass() + app.text(), HIDDEN)
  assert.equal(app.root.cls('ohq-pc').length, 1)
  await app.tick()
  await app.pending('/desk/a').yes(full())
  assert.match(app.text(), /private note/)
})

test('a failed /state takes the full text away, and a full desk is not painted until /state confirms again', async () => {
  const app = await reading()
  await app.tick()
  await app.pending('/state').no('500: busy')
  assert.doesNotMatch(app.text(), SECRET)
  await app.pending('/desk/a').yes(full())
  assert.doesNotMatch(app.text(), SECRET)
})

test('permission taken back is seen through /state, and a delayed full reply does not repaint', async () => {
  for (const list of [['b'], undefined]) {
    const app = await reading()
    await app.tick()
    const late = app.pending('/desk/a')
    await app.pending('/state').yes({ ...state(), full: list })
    assert.doesNotMatch(app.text(), SECRET)
    await late.yes(full())
    assert.doesNotMatch(app.text(), SECRET)
    await app.pending('/desk/a').yes(full()) // asked afterwards, but /state still does not allow it
    assert.doesNotMatch(app.text(), SECRET)
    await app.tick()
    await app.pending('/desk/a').yes(desk('a', { full: false, feed: [] }))
    assert.match(app.text(), /Summary only/)
    stop()
  }
})

test('another agent losing permission clears a full desk that names its card, also after a failed /state', async () => {
  const linked = (title) => desk('a', { chain: { cards: [{ title, status: 'todo', assignee: 'b', current: false }], branches: false, more: false } })
  for (const failed of [false, true]) {
    const app = await start()
    await app.open('a')
    await app.pending('/desk/a').yes(linked('linked secret'))
    assert.match(app.text(), /linked secret/)
    await app.tick()
    if (failed) {
      await app.pending('/state').no('500: busy')
      await app.tick()
    }
    const late = app.pending('/desk/a') // asked before the page knew
    await app.pending('/state').yes({ ...state(), full: ['a'] })
    assert.doesNotMatch(app.text(), /linked secret/)
    if (!failed) assert.notEqual(app.pending('/desk/a'), late) // asked again at once
    await late.yes(linked('linked secret'))
    assert.doesNotMatch(app.text(), /linked secret/)
    await app.tick() // after a failure two questions were still out, so the new one waits for one to come back
    const fresh = app.pending('/desk/a')
    assert.notEqual(fresh, late)
    await fresh.yes(linked('Task'))
    assert.match(app.text(), /private|command a/)
    stop()
  }
})

test('a full desk names a linked card only for an agent the latest /state lets be read in full', async () => {
  const linked = desk('a', { chain: { cards: [
    { title: 'linked secret', status: 'todo', assignee: 'b', current: false },
    { title: 'own title', status: 'running', assignee: 'a', current: true },
  ], branches: false, more: false } })
  const app = await start({ ...state(), full: ['a'] }) // b was never in a list, so there is no shrink to notice
  await app.open('a')
  await app.pending('/desk/a').yes(linked) // built while b was briefly allowed
  assert.doesNotMatch(app.text(), /linked secret/)
  assert.match(app.text(), /own title/)
  assert.match(app.text(), /b · todo/)
  await app.tick()
  await app.pending('/state').yes(state()) // now both are allowed
  await app.pending('/desk/a').yes(linked)
  assert.match(app.text(), /linked secret/)
})

test('after the window was hidden, full text waits for fresh word', async () => {
  const app = await reading()
  await app.tick()
  const old = app.pending('/desk/a')
  document.hidden = true
  listeners.visibilitychange()
  document.hidden = false
  listeners.visibilitychange()
  assert.doesNotMatch(app.text(), SECRET)
  await old.yes(full())
  assert.doesNotMatch(app.text(), SECRET)
  await app.pending('/state').yes(state())
  await app.tick()
  await app.pending('/desk/a').yes(full())
  assert.match(app.text(), /private note/)
})

test('a saved setting takes the full text away at once, without waiting for the next poll', async () => {
  const saved = 'plugin.agentic-workflow-hq.settings.changed'
  const app = await reading()
  await app.tick()
  const [oldState, oldDesk] = [app.pending('/state'), app.pending('/desk/a')]
  app.hear(saved)
  assert.doesNotMatch(app.text(), SECRET)
  await oldState.yes(state())
  await oldDesk.yes(full())
  assert.doesNotMatch(app.text(), SECRET)
  await app.pending('/state').yes({ ...state(), full: [] })
  await app.pending('/desk/a').yes(desk('a', { full: false, feed: [] }))
  assert.match(app.text(), /Summary only/)
  stop()
  assert.deepEqual(Object.keys(app.heard), []) // it stops listening with the page
})

test('an older backend, without the privacy revision, gets no desks and none of its data painted', async () => {
  for (const privacy of [undefined, 0]) {
    const app = await start({ ...state(), privacy })
    assert.equal(app.root.cls('ohq-desk').length, 0)
    assert.doesNotMatch(app.text(), /Agent a|Busy/)
    assert.match(app.error().textContent, /Restart Hermes/)
    await app.tick()
    await app.pending('/state').yes(state())
    assert.match(app.root.cls('ohq-stage')[0].textContent, /Agent a/)
    await app.open('a')
    await app.pending('/desk/a').yes({ ...full(), privacy })
    assert.doesNotMatch(app.text(), SECRET)
    assert.match(app.error().textContent, /Restart Hermes/)
    await app.tick()
    await app.pending('/desk/a').yes(full())
    assert.match(app.text(), /private note/)
    assert.equal(app.error().style.display, 'none')
    await app.tick()
    await app.pending('/state').yes({ ...state(), privacy }) // the backend went back while the computer is open
    assert.equal(app.root.cls('ohq-pc').length + app.root.cls('ohq-desk').length, 0)
    assert.doesNotMatch(app.text(), SECRET)
    stop()
  }
})

test('a summary never shows a chat or card title that came with the answer', async () => {
  const app = await start()
  await app.open('a')
  const card = (title, assignee, current = false) => ({ title, status: 'todo', assignee, current })
  await app.pending('/desk/a').yes(desk('a', { full: false, feed: [],
    chain: { cards: [card('secret chain', 'a', true), card('secret other', '')], branches: false, more: false } }))
  assert.doesNotMatch(app.text(), /Title a|Older chat|secret/)
  assert.match(app.picker().textContent, /Chat 1 .*Chat 2 /)
  assert.match(app.text(), /Task.*Another agent's card/s)
})

test('switching sessions takes the old chat titles out of the picker before the next answer', async () => {
  const app = await reading()
  assert.match(app.picker().textContent, /Title a.*Older chat/)
  await app.pick('old')
  assert.doesNotMatch(app.picker().textContent, /Title a|Older chat/)
  await app.pending('/state').yes({ ...state(), full: [] }) // permission is gone and the new desk never answers
  assert.doesNotMatch(app.picker().textContent, /Title a|Older chat/)
})

test('when the chat moves to another agent, the desk and the floor from before are cleared', async () => {
  hermes()
  const app = await reading()
  await app.tick()
  const [oldState, oldDesk] = [app.pending('/state'), app.pending('/desk/a')]
  host.state.focusedSessionOwner.set({ connectionId: 'local', profile: 'b' })
  assert.doesNotMatch(app.text(), SECRET)
  assert.equal(app.root.cls('ohq-desk').length, 0)
  await oldState.yes(state())
  await oldDesk.yes(full())
  assert.doesNotMatch(app.text(), SECRET)
  assert.equal(app.root.cls('ohq-desk').length, 0)
})

test('a question that never answers is asked once more after a minute, never a third time', async () => {
  const app = await start()
  const count = () => app.asked.filter((a) => a.path === '/state').length
  const fire = async (ms) => { const due = timers.filter((t) => t.ms === ms); timers = timers.filter((t) => t.ms !== ms); for (const t of due) t.f(); await settle() }
  await app.tick()
  const first = app.pending('/state')
  const before = count()
  await fire(20000)
  await app.tick()
  assert.equal(count(), before)
  await fire(60000)
  await app.tick()
  assert.equal(count(), before + 1)
  await fire(20000)
  await fire(60000)
  for (let i = 0; i < 3; i++) await app.tick()
  assert.equal(count(), before + 1)
  await first.no('Timed out')
  await app.tick()
  assert.equal(count(), before + 2)
})

// ---- answers that come too late, a hidden window, unclear lists and permission given during an Add ----
const saved = 'plugin.agentic-workflow-hq.settings.changed'
const hideWindow = (on) => { document.hidden = on; listeners.visibilitychange() }
const floorOf = (app) => app.root.cls('ohq-stage')[0].textContent

test('a /state answered after a desk was refused does not bring the floor back, and the office recovers by itself', async () => {
  const app = await start()
  await app.open('a')
  await app.tick()
  const old = app.pending('/state')
  await app.pending('/desk/a').no('403: {"detail":"Forbidden"}')
  await old.yes(state([agent('a', { activity: 'private floor line' })]))
  assert.equal(app.root.cls('ohq-desk').length, 0)
  assert.doesNotMatch(app.text(), /private floor line|Agent a/)
  assert.match(app.error().textContent, /Sign in/)
  await app.tick()
  assert.notEqual(app.pending('/state'), old) // polling went on
  await app.pending('/state').yes(state())
  assert.match(floorOf(app), /Agent a/)
  assert.equal(app.error().style.display, 'none')
})

test('hiding the window wipes the monitor at once, and late answers do not paint while hidden', async () => {
  const app = await reading()
  await app.tick()
  const [oldState, oldDesk] = [app.pending('/state'), app.pending('/desk/a')]
  hideWindow(true)
  assert.doesNotMatch(app.text(), SECRET)
  await oldState.yes(state())
  await oldDesk.yes(full())
  assert.doesNotMatch(app.text(), SECRET)
  hideWindow(false)
  await app.pending('/state').yes(state())
  await app.pending('/desk/a').yes(full())
  assert.match(app.text(), /private note/)
})

test('a saved setting while the window is hidden paints nothing in full until it is shown and confirmed again', async () => {
  const app = await reading()
  await app.tick()
  const oldState = app.pending('/state')
  hideWindow(true)
  app.hear(saved)
  await oldState.yes(state())
  await app.pending('/desk/a').yes(full())
  assert.doesNotMatch(app.text(), SECRET)
  await app.tick()
  await app.pending('/desk/a').yes(full())
  assert.doesNotMatch(app.text(), SECRET)
  hideWindow(false)
  await app.pending('/desk/a').yes(full())
  assert.doesNotMatch(app.text(), SECRET) // still no word about what may be shown
  await app.pending('/state').yes(state())
  await app.pending('/desk/a').yes(full())
  assert.match(app.text(), /private note/)
})

test('a full desk that beats /state is asked again as soon as /state confirms, once', async () => {
  const app = await reading()
  await app.tick()
  app.hear(saved)
  const early = app.pending('/desk/a')
  await early.yes(full())
  assert.doesNotMatch(app.text(), SECRET)
  const asked = () => app.asked.filter((a) => a.path.startsWith('/desk')).length
  const before = asked()
  await app.pending('/state').yes(state())
  assert.equal(asked(), before + 1) // no three-second wait
  assert.doesNotMatch(app.text(), SECRET) // the earlier answer is not used
  await app.pending('/desk/a').yes(full())
  assert.match(app.text(), /private note/)
  await app.tick()
  await app.pending('/state').yes(state())
  assert.equal(asked(), before + 2) // only its own timer
})

test('a list with an entry that is not one plain name is left alone, and nothing is made', async () => {
  for (const [key, value] of [['show', ['all,architect']], ['show', ['b\nall']], ['show', ['b\rall']], ['show', [7]], ['full', ['b,architect']], ['full', ['b\narchitect']]]) {
    const { h, sheet } = await adding({ [key]: value })
    sheet.tick(sheet.rows()[2])
    await sheet.press()
    assert.match(sheet.note(), /not one plain name.*Settings, Plugins, Agentic Workflow Headquarters.*Nothing was added/, JSON.stringify(value))
    assert.deepEqual(h.sent('profiles.create'), [])
    assert.deepEqual(writes(h), [])
    stop()
  }
})

test('a clean list of names still works, and the word All in another spelling stays what it was', async () => {
  for (const [show, written] of [[[' b ', 'old'], 'b, old, architect'], [['All'], 'All, architect'], ['b;all', 'b;all, architect']]) {
    const { h, sheet } = await adding({ show, full: ['b'] })
    sheet.tick(sheet.rows()[1])
    await sheet.press()
    assert.equal(h.show, written)
    assert.equal(sheet.node(), undefined)
    stop()
  }
})

test('a saved list with more names than were sent is said', async () => {
  const { sheet } = await adding({ trip: { 'plugins.manage': (p) => (p.action === 'settings' ? { ok: true, plugin: { settings_schema: [{ key: 'show_agents', value: 'architect, all' }] } } : null) } })
  sheet.tick(sheet.rows()[1])
  await sheet.press()
  assert.match(sheet.note(), /Added: architect\.\nHermes saved another list of shown agents/)
})

for (const signal of [true, false])
  test(`full text permission given to a later name while the first is made stops the rest${signal ? ', told by Hermes' : ''}`, async () => {
    const gate = hold()
    const { h, app, sheet } = await adding({ trip: { 'profiles.create': (p) => (p.name === 'architect' ? gate.done : null) } })
    for (const i of [1, 2, 3]) sheet.tick(sheet.rows()[i])
    await sheet.press()
    h.full = 'Researcher'
    if (signal) app.hear(saved)
    gate.go({ ok: true, name: 'architect' })
    await wait()
    assert.deepEqual(h.sent('profiles.create').map((p) => p.name), ['architect'])
    assert.deepEqual(settings(h).map((p) => p.values), [{ show_agents: 'architect' }])
    assert.match(sheet.note(), /^Added: architect\.\nresearcher: .*permission for full text.*It was not added\. Not tried either: coder\./)
    assert.deepEqual([1, 2, 3].map((i) => sheet.rows()[i].pick.checked && !sheet.rows()[i].name.disabled), [false, true, true])
  })

test('permission for a made name that appears before the list of shown agents is written keeps it out of the office', async () => {
  const { h, sheet } = await adding({ trip: { 'profiles.create': (p, me) => { if (p.name === 'researcher') me.full = 'architect' } } })
  for (const i of [1, 2]) sheet.tick(sheet.rows()[i])
  await sheet.press()
  assert.deepEqual(settings(h).map((p) => p.values), [{ show_agents: 'researcher' }])
  assert.match(sheet.note(), /^Added: architect, researcher\.\nNot put in the office, .*: architect\./)
})

// ---- edge characters, a setting saved between the check and the action, and what is said after a failure ----
// Expected tokens come from the backend itself: `_names` was cut out of dashboard/plugin_api.py with Python's ast module and
// run on each value (python -I, Python 3.15). The page must write exactly those, or refuse the list.
const BACKEND = [
  [' b , old ', ['b', 'old']], ['b\r\nold\r\n', ['b', 'old']], ['\tb\t,\t old', ['b', 'old']], ['two words,b', ['b', 'two words']],
  [['\tb ', 'old\r'], ['b', 'old']], ['All', ['All']], ['b;all', ['b;all']], ['b,,\n,old', ['b', 'old']],
  ['\ufeffbob', ['\ufeffbob']], [['\ufeffbob'], ['\ufeffbob']], ['\x1carchitect', ['architect']], [['\x1carchitect'], ['architect']],
  ['\xa0b', ['b']], ['b\x0c', ['b']], ['a\u200bb', ['a\u200bb']], ['a\tb', ['a\tb']], [['b\x85'], ['b']],
]
test('a list is read like the backend reads it, or not used at all', async () => {
  for (const [value, names] of BACKEND) {
    const clear = names.every((n) => !/[^\S ]|\p{Cc}|\p{Cf}/u.test(n)) && ![value].flat().some((v) => /[\x0c\x1c\x85\xa0\ufeff]/.test(v))
    for (const key of ['show', 'full']) {
      const { h, sheet } = await adding({ [key]: value })
      sheet.tick(sheet.rows()[2])
      await sheet.press()
      const what = `${key} ${JSON.stringify(value)}`
      if (clear) {
        assert.deepEqual(h.sent('profiles.create').map((p) => p.name), ['researcher'], what)
        if (key === 'show') assert.deepEqual(h.show.split(', ').sort(), [...names, 'researcher'].sort(), what)
      } else {
        assert.match(sheet.note(), /not one plain name.*Nothing was added/, what)
        assert.deepEqual([h.sent('profiles.create'), writes(h)], [[], []], what)
      }
      stop()
    }
  }
})

// Holds back the backend's answer about whose office it is, at the chosen times it is asked.
// For one new agent: 1 names, 2 settings, 3 settings again, 4 create, 5 settings, 6 the list of shown agents.
function holdManage(app, at, then) {
  let asked = 0
  app.manage = () => {
    const answer = { version: VERSION, manage: ['default', 'b'] }
    if (!at(++asked)) return answer
    const gate = hold()
    queueMicrotask(async () => { await settle(); then(); gate.go(answer) })
    return gate.done
  }
}
for (const [what, nth, created] of [['the create', 4, []], ['the list of shown agents', 6, ['architect']]])
  test(`permission saved while Hermes is asked about ${what} stops it`, async () => {
    const { h, app, sheet } = await adding()
    sheet.tick(sheet.rows()[1])
    holdManage(app, (n) => n === nth, () => { h.full = 'architect'; app.hear(saved) })
    await sheet.press()
    await wait()
    assert.deepEqual(h.sent('profiles.create').map((p) => p.name), created)
    assert.deepEqual(settings(h), [])
    assert.match(sheet.note(), /permission.*architect|architect: .*permission/)
  })

test('settings that keep being saved stop the Add after two more tries', async () => {
  const { h, app, sheet } = await adding()
  sheet.tick(sheet.rows()[1])
  holdManage(app, (n) => n >= 4 && n % 2 === 0, () => app.hear(saved))
  await sheet.press()
  await wait()
  assert.deepEqual(h.sent('profiles.create'), [])
  assert.equal(h.sent('plugins.manage').length, 4) // the first look, then one per try
  assert.match(sheet.note(), /Nothing was added\.\narchitect: The settings kept changing.*It was not added/)
})

test('a setting saved once only means one more look, and the event of the own write repeats nothing', async () => {
  let app
  const { h, app: opened, sheet } = await adding({ trip: { 'plugins.manage': (p) => { if (p.action === 'settings') app.hear(saved) } } })
  app = opened
  for (const i of [1, 2]) sheet.tick(sheet.rows()[i])
  // 1 names, 2 settings, 3-4 architect, 5-6 researcher, 7 settings, 8 the write
  holdManage(app, (n) => n === 8, () => { h.full = 'researcher'; app.hear(saved) })
  await sheet.press()
  await wait()
  assert.deepEqual(settings(h).map((p) => p.values), [{ show_agents: 'architect' }])
  assert.match(sheet.note(), /^Added: architect, researcher\.\nNot put in the office, [^\n]*: researcher\.[^\n]*$/)
})

// architect gets permission while researcher is made: architect is held back, researcher is still to be shown.
const oneHeld = async (trip = {}, grant = 'architect', more = () => {}) => {
  const made = await adding({ trip: { 'profiles.create': (p, me) => { if (p.name === 'researcher') { me.full = grant; more(me) } }, ...trip } })
  for (const i of [1, 2]) made.sheet.tick(made.sheet.rows()[i])
  await made.sheet.press()
  return made
}
const failing = { 'plugins.manage': (p) => { if (p.action === 'settings') throw new Error('request timed out') } }

test('a failed write keeps the warning about the held name, and does not say what became of the other', async () => {
  const { sheet } = await oneHeld(failing)
  assert.match(sheet.note(), /Not put in the office, [^\n]*: architect\./)
  assert.match(sheet.note(), /not certain that these are in the office: researcher\. request timed out The list may or may not have been saved/)
  assert.doesNotMatch(sheet.note(), /add these names|not in the office yet/)
})

test('when the list was not written, the advice never names the held one', async () => {
  const { h, sheet } = await oneHeld({}, 'architect', (me) => { me.show = 'someone' })
  assert.deepEqual(settings(h), [])
  assert.match(sheet.note(), /changed somewhere else.*add these names under Settings, Plugins, Agentic Workflow Headquarters: researcher(\n|$)/)
  assert.match(sheet.note(), /Not put in the office, [^\n]*: architect\./)
})

test('a lost answer is not called proof that nothing was saved', async () => {
  const { sheet } = await adding({ trip: { 'plugins.manage': (p, me) => { if (p.action === 'settings') { me.show = p.values.show_agents; throw new Error('request timed out') } } } })
  sheet.tick(sheet.rows()[1])
  await sheet.press()
  assert.match(sheet.note(), /may or may not have been saved, so look at "Other agents to show"/)
  assert.doesNotMatch(sheet.note(), /not in the office/)
})

test('a name that differs only in capitals holds back, without claiming the permission is there', async () => {
  const CLAIM = /still has permission|was given permission|permission was given|in full/
  for (const full of ['Architect', 'Researcher']) { // before Add, and for a later name during it
    const { h, sheet } = await adding({ full: full === 'Architect' ? full : '', trip: { 'profiles.create': (p, me) => { me.full = full } } })
    for (const i of [1, 2]) sheet.tick(sheet.rows()[i])
    await sheet.press()
    assert.match(sheet.note(), /capital letters/)
    assert.doesNotMatch(sheet.note(), CLAIM)
    assert.ok(!h.sent('profiles.create').some((p) => p.name === full.toLowerCase()))
    stop()
  }
  const { sheet } = await adding({ show: 'all', trip: { 'profiles.create': (p, me) => { if (p.name === 'researcher') me.full = 'Architect' } } })
  for (const i of [1, 2]) sheet.tick(sheet.rows()[i])
  await sheet.press()
  assert.match(sheet.note(), /other capital letters: architect\..*already shows architect\./)
  assert.doesNotMatch(sheet.note(), CLAIM)
})

test('Kanban opens only the verified native route, and is explicit if native Kanban is unavailable', async () => {
  const app = await start()
  const navigate = host.navigate
  const paths = []
  try {
    host.navigate = (path) => paths.push(path)
    await app.open('a')
    await app.pending('/desk/a').yes(desk('a'))
    app.root.cls('ohq-kan')[0].fire('click')
    const action = app.root.cls('ohq-kan')[0]
    action.fire('click')
    assert.deepEqual(paths, [])
    assert.match(app.text(), /Enable the native Kanban plugin in Hermes/)
    host.pluginDecisions = atom({ kanban: true })
    action.fire('click')
    assert.deepEqual(paths, ['/kanban'])
  } finally {
    delete host.pluginDecisions
    host.navigate = navigate
  }
})

test('toolbar Kanban navigates only when local owner clicks the verified native route',async()=>{
  const h=hermes(),paths=[],nav=host.navigate
  try{host.navigate=path=>paths.push(path);const app=await twoAgents();const kan=app.root.cls('ohq-tool-kanban')[0];assert.equal(kan.style.display,'');assert.deepEqual(paths,[])
    kan.fire('click');assert.deepEqual(paths,[]);assert.match(h.notes.join(' '),/Enable the native Kanban/)
    host.pluginDecisions=atom({kanban:true});kan.fire('click');assert.deepEqual(paths,['/kanban'])
    app.root.all(n=>n.tag==='button'&&n.textContent==='Screen share privacy')[0].fire('click');kan.fire('click');assert.equal(kan.style.display,'none');assert.deepEqual(paths,['/kanban'])
  }finally{delete host.pluginDecisions;host.navigate=nav}
})

test('computer keyboard audio is opt-in, selected working desk only, and stops on mute or revoked full access',async()=>{
  hermes();let clicks=0,closed=0;const param={setValueAtTime(){},linearRampToValueAtTime(){},exponentialRampToValueAtTime(){}}
  class Audio{constructor(){this.state='running';this.destination={}}get currentTime(){return frameTime/1000}createOscillator(){clicks++;return{frequency:param,connect(){},disconnect(){},start(){},stop(){}}}createGain(){return{gain:param,connect(){},disconnect(){}}}close(){closed++}}
  window.AudioContext=Audio
  try{const app=await twoAgents();run(15);assert.equal(clicks,0);await app.open('default');await app.pending('/desk/default').yes(desk('default'));run(15);assert.equal(clicks,0)
    const control=app.root.all(n=>n.attrs['aria-label']==='Computer sound')[0];control.fire('click');run(15);assert.ok(clicks>0);const at=clicks;control.fire('click');run(15);assert.equal(clicks,at);assert.ok(closed>0)
    control.fire('click');run(7);assert.ok(clicks>at);await app.tick();await app.pending('/state').yes({...state([agent('default'),agent('b')]),full:[]});const revoked=clicks;run(20);assert.equal(clicks,revoked)
    listeners.keydown({key:'Escape',preventDefault(){}});run(20);assert.equal(clicks,revoked)
  }finally{delete window.AudioContext}
})

// ---- the light of the day ----
test('the room is lit by the hour: clear at noon, warm at dusk, dim at night, never too dim to read', () => {
  const at = (hour, minute = 0) => page.light(new Date(2030, 5, 15, hour, minute))
  const red = (c) => parseInt(c.slice(1, 3), 16), blue = (c) => parseInt(c.slice(5, 7), 16)
  assert.equal(at(12).shade, 0)
  assert.ok(at(0).shade > 0.25 && red(at(0).color) > blue(at(0).color)) // owner approved warm charcoal and amber at night
  for (const h of [6, 18]) assert.ok(red(at(h, 36).color) > blue(at(h, 36).color))
  assert.ok(at(0).lamp > at(12).lamp)
  for (let h = 0; h < 24; h++) for (const m of [0, 30]) {
    const { color, shade, lamp } = at(h, m)
    assert.match(color, /^#[0-9a-f]{6}$/)
    assert.ok(shade >= 0 && shade <= 0.3 + 1e-9, `shade ${shade}`)
    assert.ok(lamp > 0 && lamp <= 1)
  }
})

test('the light lies over the room and under the name plates, and does not animate', async () => {
  const app = await start()
  const night = app.root.cls('ohq-night')[0]
  const svg = night.parent
  const over = svg.childNodes.indexOf(night)
  assert.ok(svg.childNodes.findIndex((n) => n.cls('ohq-tag').length) > over)
  assert.ok(svg.childNodes.findIndex((n) => n.cls('ohq-desk').length) < over)
  assert.equal(night.attrs['pointer-events'], 'none')
  assert.equal(night.attrs.opacity, page.light(new Date()).shade.toFixed(2))
  assert.doesNotMatch(app.root.all((n) => n.tag === 'style')[0].textContent, /ohq-night/)
})


test("cabinet has a single keyboard target covering the complete projected silhouette", async()=>{ const item=page.lounge(20,2).items.find(x=>x.arcade);const hit=item.arcade;assert.equal(hit.attrs['aria-label'],'Play pinball');assert.equal(hit.attrs['pointer-events'],'all');assert.equal(hit.attrs.tabindex,'0');assert.ok(hit.attrs.points.split(' ').length>=8);assert.ok(item.node.cls('ohq-marquee').length===1) })


test("tennis footprint and approach points clear adjacent furniture at every desktop density", ()=>{for(const n of [1,3,8,12,16]){const {W,rows}=floor(n),{groups}=page.lounge(W,rows);for(const g of groups.filter(g=>g.kind==='pong')){const [x,y]=g.corner;assert.ok(x>=W-6.25 && x+2.6<W-1.6);assert.ok(y>4.65);for(const p of g.spots)for(const [a,b] of [...p.way,p.at])assert.ok(!(a>x&&a<x+2.6&&b>y&&b<y+1.3));for(const bin of groups.filter(z=>z.bin).map(z=>z.bin))assert.ok(bin[0]>x+2.6+.2||bin[1]<y-.2||bin[1]>y+1.5)}}})


test("full-power serve exits shooter lane and does not auto-consume the rack", ()=>{const m=page.newPinball();m.charge=1;page.pinLaunch(m);let field=false,lower=false;for(let i=0;i<2400;i++){page.stepPinball(m,1/240);if(!m.inLane)field=true;if(field&&!m.ready&&m.y<.65)lower=true;assert.ok(Number.isFinite(m.x+m.y))}assert.ok(field&&lower);assert.ok(m.balls>=2)})


test("a swinging pivot sends different shots at heel and tip", ()=>{function hit(x){const m=page.newPinball();Object.assign(m,{ready:false,inLane:false,left:true,x,y:.28+(x+.53)*Math.tan(-.33)+.08,vy:-.4});for(let i=0;i<4;i++)page.stepPinball(m,1/240);return m.vy}assert.ok(hit(-.16)>hit(-.43)+.4)})


test('ambient paper throw has a real lob, one visible flight per interval and no sound effects',()=>{
 const g=page.lounge(24.8,4).groups.find(g=>g.kind==='ball'),spot=g.spots[0],a={spot,path:[]};spot.who=a;g.at=0;
 const early=page.play(g,.69).ball,middle=page.play(g,1.2).ball,last=page.play(g,1.79).ball;
 assert.ok(middle[2]>early[2]&&middle[2]>last[2]);assert.ok(Math.hypot(last[0]-g.bin[0],last[1]-g.bin[1])<.1);
 assert.ok(Array.from({length:600},(_,i)=>page.play(g,i/100).ball).filter(Boolean).length<125);assert.equal(a.effects,undefined)
})

test("seven anonymous Codex accounts retain independent windows and missing reasons without secrets", ()=>{const w={scope:'account',label:'weekly',used_percent:33,resets_at:Date.now()+60000},accounts=['ready','ready','stale','limited','needs_auth','unknown','ready'].map((state,i)=>({state,stale:i===2,rate_limited:i===3,id:'secret-id',email:'private@example.test',windows:i===6?[]:[w]})),o={providers:[{slug:'openai-codex',authenticated:true,usage:{accounts}}]},rows=page.usageWindows(o),notes=page.usageNotes(o,rows);assert.deepEqual(rows.map(v=>v.name),['Codex login 1','Codex login 2']);assert.equal(notes.length,5);assert.match(notes.join(' '),/login 5: needs sign-in/);assert.doesNotMatch(JSON.stringify([rows,notes]),/secret-id|private@/)})


test("short recap draws three tiles without serializing false beside Mark seen", async()=>{const app=await start({...state(),recap:true});await app.pending('/recap').yes({available:true,cursor:'base',baseline:true});app.root.all(n=>n.tag==='button'&&n.textContent.startsWith('Recap'))[0].fire('click');await app.pending('/recap').yes({available:true,finished:1,waiting:2,stuck:0,partial:false});assert.equal(app.root.cls('ohq-rec-tiles')[0].children.length,3);assert.doesNotMatch(app.root.cls('ohq-drawer').at(-1).textContent,/false/)})


test("summary desk strips message content from the top result and timeline", async()=>{const app=await start();await app.open('b');await app.pending('/desk/b').yes(desk('b',{full:false,role:'private-role',feed:[{t:NOW,kind:'result',head:'Result',text:'private-secret'}]}));const s=app.root.cls('ohq-desk-summary')[0];assert.match(s.textContent,/Tool result recorded/);assert.doesNotMatch(s.textContent,/private-secret|private-role/)})


test("readability: office name plates and table cells stay legible", ()=>{const page=readFileSync(file,'utf8');assert.match(page, /font-size': 16, 'font-weight': 700/);assert.match(page,/white-space:nowrap;word-break:normal/);assert.ok(page.includes('What can I unblock?'))})


test("identical poses do not rewrite stable attributes", ()=>{const n=new Node('g');let writes=0;n.setAttribute=()=>writes++;const setAttr=new Function(readFileSync(file,'utf8').split('const poseAttrs=')[1].split('function pose(')[0].replace('new WeakMap()','const poseAttrs=new WeakMap()')+';return setPoseAttr')();setAttr(n,'x',1);setAttr(n,'x',1);setAttr(n,'x',2);assert.equal(writes,2)})

test('master mute refuses uncontrolled TV audio and stops the iframe when muted',async()=>{bridge();const app=await start();app.root.cls('ohq-tv-hit')[0].fire('click');tvButton(app,'Bloomberg').fire('click');await settle();assert.equal(tvFrames(app).length,0);assert.equal(hostCalls,0);tvButton(app,'Enable office sound and play').fire('click');await settle();assert.equal(tvFrames(app).length,1);app.root.all(n=>n.attrs['aria-label']==='Office sound: games, alerts and TV')[0].fire('click');assert.equal(tvFrames(app).length,0)})
test('tour skips and reopens without starting a network request',async()=>{const app=await start();const count=app.asked.length;assert.ok(tvButton(app,'Skip tour'));tvButton(app,'Skip tour').fire('click');assert.equal(tvButton(app,'Skip tour'),undefined);app.root.all(n=>n.attrs['aria-label']==='Reopen office tour')[0].fire('click');assert.ok(tvButton(app,'Next'));assert.equal(app.asked.length,count)})

test('help transitions notify once and desk hover disappears when privacy switches on',async()=>{const app=await start(state([agent('a')]));const changed=()=>state([{...agent('a'),status:'blocked',attention:{waiting:1}}]);await app.tick();await app.pending('/state').yes(changed());const notice=app.root.cls('ohq-alert')[0];assert.match(notice.textContent,/Needs help/);tvButton(app,'Dismiss').fire('click');await app.tick();await app.pending('/state').yes(changed());assert.equal(notice.textContent,'');app.root.cls('ohq-desk')[0].fire('focus');assert.ok(app.root.cls('ohq-hover')[0].textContent);tvButton(app,'Screen share privacy').fire('click');assert.equal(app.root.cls('ohq-hover')[0].textContent,'');assert.equal(notice.textContent,'')})

test('polish repair: on-demand quota rows are one current snapshot after reorder and removal',async()=>{
 const reset=Date.now()+600000,w=(used_percent,offset)=>({scope:'account',label:'session',used_percent,resets_at:reset+offset}),a=(id,state,windows)=>({id,state,windows}),p=(accounts,on_demand)=>({slug:'openai-codex',authenticated:true,usage:{accounts,on_demand}});
 const h=hermes({trip:{'model.options':params=>({providers:params.picker_usage?[p([a('B','ready',[w(82,900000)]),a('A','needs_sign_in',[])],false)]:[p([a('A','ready',[w(25,0)]),a('B','ready',[w(56,100000)]),a('C','ready',[w(99,0)])],true)]})}});
 const app=await twoAgents();app.root.all(n=>n.tag==='button'&&n.textContent==='Usage')[0].fire('click');
 assert.equal(h.sent('model.options').length,0);
 app.root.all(n=>n.tag==='button'&&n.textContent==='Refresh')[0].fire('click');await wait();
 const panel=app.root.cls('ohq-drawer').at(-1);const rows=panel.cls('ohq-note').map(n=>n.textContent);
 assert.deepEqual(rows,['Codex login 1 · session82.0% used · resets '+new Date(reset+900000).toLocaleString()]);
 assert.match(panel.textContent,/Codex login 2: needs sign-in/);
 assert.doesNotMatch(panel.textContent,/25\.0%|56\.0%|99\.0%|Codex login 3/);
 assert.equal(h.sent('model.options').length,2);
});
test('polish repair: sparse or stale quota entries cannot hide valid other logins',()=>{
 const now=1800000000000,w={scope:'account',label:'session',used_percent:25,resets_at:now+60000};
 const o={providers:[{slug:'openai-codex',authenticated:true,usage:{accounts:[{state:'ready',windows:[null,w]},{state:'stale',windows:[w]},{state:'ready',windows:[{...w,label:'weekly',used_percent:82,resets_at:now+120000}]}]}}]};
 const rows=page.usageWindows(o,now);
 assert.deepEqual(rows,[{name:'Codex login 1',label:'session',used:25,resets:now+60000},{name:'Codex login 3',label:'weekly',used:82,resets:now+120000}]);
 assert.match(page.usageNotes(o,rows).join(' '),/Codex login 2: stale/);
});
test('polish repair: changed host scope fences a pending on-demand quota result',async()=>{
 let finish;
 const w={scope:'account',label:'weekly',used_percent:91,resets_at:Date.now()+600000};
 const codex=usage=>({slug:'openai-codex',authenticated:true,usage});
 const h=hermes({trip:{'model.options':params=>params.picker_usage?new Promise(resolve=>{finish=resolve}):{providers:[codex({on_demand:true,accounts:[{state:'ready',windows:[w]}]})]}}});
 const app=await twoAgents();app.root.all(n=>n.tag==='button'&&n.textContent==='Usage')[0].fire('click');app.root.all(n=>n.tag==='button'&&n.textContent==='Refresh')[0].fire('click');await wait();
 assert.ok(finish);h.window.focusedSessionOwner.set({connectionId:'local',profile:'b'});await wait();
 finish({providers:[codex({accounts:[{state:'ready',windows:[w]}]})]});await wait();
 assert.doesNotMatch(app.text(),/91\.0% used/);assert.equal(h.sent('model.options').length,2);
});
test('polish pinball repair: passive launches at three powers eventually drain without looping',()=>{
 for(const charge of [0,.4,1]){
  const m=page.newPinball();m.charge=charge;page.pinLaunch(m);let field=false;
  for(let i=0;i<240*45&&m.balls===3;i++){page.stepPinball(m,1/240);field||=!m.inLane}
  assert.ok(field);assert.equal(m.balls,2,'launch power '+charge+' must not remain trapped');assert.ok(m.ready);
 }
});
test('polish pinball repair: held left cradle is stable but release clears it',()=>{
 const m=page.newPinball();Object.assign(m,{ready:false,inLane:false,left:true,angles:[.6,-.33],x:-.55,y:.37,vx:0,vy:0});
 for(let i=0;i<240*12;i++)page.stepPinball(m,1/240);assert.equal(m.balls,3);assert.ok(Math.abs(m.x+.543)<.03&&Math.abs(m.y-.373)<.03);
 m.left=false;for(let i=0;i<240*22&&m.balls===3;i++)page.stepPinball(m,1/240);assert.equal(m.balls,2);
});
test('polish pinball repair: top wall gaps are not drop targets; real hits score',()=>{
 const hit=x=>{const m=page.newPinball();Object.assign(m,{ready:false,inLane:false,x,y:2.331,vx:0,vy:5});page.stepPinball(m,1/240);return m};
 assert.equal(hit(.27).score,0);assert.equal(hit(-.29).score,0);
 const m=page.newPinball();Object.assign(m,{ready:false,inLane:false,x:0,y:2.23,vx:0,vy:5});for(let i=0;i<20;i++)page.stepPinball(m,1/240);
 assert.equal(m.score,200);assert.ok(m.targets[1]);assert.ok(m.vy<0);
});
test('polish pinball repair: final drain displays the last ball tally',async()=>{
 const app=await start(state([agent('a',{status:'idle'})]));app.root.cls('ohq-pinball')[0].fire('click');
 const launch=app.root.all(n=>n.tag==='button'&&n.textContent==='Hold / release plunger')[0];
 for(let b=0;b<3;b++){launch.fire('click');for(let i=0;i<6000;i++){frameTime+=20;onFrame?.(frameTime);if(/Hold Space to charge|Game over/.test(app.root.cls('ohq-hud')[0].textContent))break}}
 assert.match(app.root.cls('ohq-hud')[0].textContent,/Game over/);assert.match(app.root.cls('ohq-hud')[0].textContent,/Last ball: \d+ points/);
});

test('polish focus repair: insights disclosure participates in both direction wraps and office stays inert',async()=>{
 const app=await start({...state(),workflow:true});const button=app.root.all(n=>n.tag==='button'&&n.textContent==='Insights')[0];button.fire('click');
 await app.pending('/workflow').yes({available:true,decision:[],quiet:null,receipts:null,collisions:null,rehearsal:[{desk:'a',ready:2,running:1,review:0}]});
 const panel=app.root.cls('ohq-drawer').at(-1),close=panel.all(n=>n.tag==='button')[0],select=panel.all(n=>n.tag==='select')[0],summary=panel.all(n=>n.tag==='summary')[0];
 assert.ok(summary);for(const n of [close,select,summary]){n.getClientRects=()=>[{}];n.tabIndex=0}
 panel.querySelectorAll=sel=>sel.includes('summary')?[close,select,summary]:[close,select];
 assert.equal(app.root.cls('ohq-top')[0].inert,true);assert.equal(app.root.cls('ohq-stage')[0].inert,true);
 summary.focus();panel.fire('keydown',{target:summary,key:'Tab'});assert.equal(document.activeElement,close);
 close.focus();panel.fire('keydown',{target:close,key:'Tab',shiftKey:true});assert.equal(document.activeElement,summary);
 close.fire('click');assert.equal(document.activeElement,button);assert.equal(app.root.cls('ohq-top')[0].inert,false);
});
test('polish focus repair: desk disclosures and help button persist on ordinary polls, then clear on revoke',async()=>{
 const first=state([agent('a',{status:'blocked'}),agent('b')]);const app=await start(first);await app.open('a');
 const answer=()=>desk('a',{agent:agent('a',{status:'blocked'}),attention:{rows:[{kind:'waiting',question:'private question'}]}});await app.pending('/desk/a').yes(answer());
 const panel=app.root.cls('ohq-pc')[0],session=panel.all(n=>n.tag==='details')[0],rounds=panel.all(n=>n.tag==='details')[1],help=panel.cls('ohq-help-banner')[0].all(n=>n.tag==='button')[0];
 session.open=rounds.open=true;const s=rounds.children[0];s.focus();
 await app.tick();await app.pending('/state').yes(first);await app.pending('/desk/a').yes(answer());
 assert.equal(panel.all(n=>n.tag==='details')[0],session);assert.equal(panel.all(n=>n.tag==='details')[1],rounds);assert.equal(session.open,true);assert.equal(rounds.open,true);assert.equal(document.activeElement,s);
 help.focus();await app.tick();await app.pending('/state').yes(first);await app.pending('/desk/a').yes(answer());assert.equal(panel.cls('ohq-help-banner')[0].all(n=>n.tag==='button')[0],help);assert.equal(document.activeElement,help);
 await app.tick();await app.pending('/state').yes({...first,full:['b']});assert.doesNotMatch(panel.textContent,/private question|Title a/);assert.equal(panel.cls('ohq-help-banner').length,0);
});

function modalState(app) {
  return ['ohq-top','ohq-stage','ohq-veil','ohq-sheet'].map(c=>!!app.root.cls(c)[0].inert)
}
function openDialogs(app) {
  return app.root.all(n=>n.attrs.role==='dialog')
}
for (const touched of [false,true]) test('nested Setup: Unknown agent closes and scrubs both dialogs ('+(touched?'edited':'untouched')+')',async()=>{
  const {h,app,sheet,role,soul,model}=await settingUp()
  const fields=[role(),soul(),model()]
  assert.deepEqual(modalState(app),[true,true,true,false])
  assert.equal(openDialogs(app).length,2)
  if(touched) sheet.type(fields[1],'UNSAVED PRIVATE WORDS')
  await app.tick()
  await app.pending('/desk/b').no('404: Unknown agent')
  assert.equal(openDialogs(app).length,0)
  assert.deepEqual(modalState(app),[false,false,false,false])
  assert.deepEqual(fields.map(n=>n.value),['','',''])
  assert.equal(fields[2].children.length,0)
  assert.equal(document.activeElement,app.root.cls('ohq-share')[0])
  await app.pending('/state').yes(state([agent('default')]))
  await app.tick()
  await app.pending('/state').yes(state([agent('default'),agent('b')]))
  listeners.keydown({key:'Escape'})
  assert.equal(openDialogs(app).length,0)
  assert.deepEqual(modalState(app),[false,false,false,false])
  assert.equal(h.sent('profiles.configure').length,0)
})
test('nested Setup: late successful save after Unknown agent cannot reopen either layer',async()=>{
  let finish
  const {h,app,sheet,soul}=await settingUp({trip:{'profiles.configure':()=>new Promise(yes=>{finish=yes})}})
  const field=soul()
  sheet.type(field,'change in flight')
  await sheet.press()
  assert.equal(typeof finish,'function')
  await app.tick()
  await app.pending('/desk/b').no('404: Unknown agent')
  assert.equal(field.value,'')
  assert.equal(openDialogs(app).length,0)
  finish({ok:true,applied:{soul:true}})
  await wait()
  await app.pending('/state').yes(state([agent('default'),agent('b')]))
  assert.equal(openDialogs(app).length,0)
  assert.deepEqual(modalState(app),[false,false,false,false])
  assert.equal(document.activeElement,app.root.cls('ohq-share')[0])
  assert.equal(h.sent('profiles.configure').length,1)
})
test('nested Setup: roster, manage permission, and connection loss close both layers',async()=>{
  for (const lose of ['roster','manage','scope']) {
    const {h,app,sheet,soul}=await settingUp()
    const field=soul()
    sheet.type(field,'WAITING PRIVATE EDIT')
    await app.tick()
    const pendingDesk=app.pending('/desk/b')
    if(lose==='scope') h.window.connectionId.set('new')
    else await app.pending('/state').yes(lose==='roster'?state([agent('default')]):{...state([agent('default'),agent('b')]),manage:['default']})
    assert.equal(openDialogs(app).length,0,lose)
    assert.equal(field.value,'',lose)
    assert.deepEqual(modalState(app),[false,false,false,false],lose)
    assert.equal(document.activeElement,app.root.cls('ohq-share')[0],lose)
    await pendingDesk.yes(desk('b'))
    assert.equal(openDialogs(app).length,0,lose)
    assert.doesNotMatch(app.text(),/Title b|command b|WAITING PRIVATE EDIT/)
    assert.equal(h.sent('profiles.configure').length,0)
    stop()
  }
})
test('nested Setup: ordinary cancel, Escape and Save leave only desk modal until it closes',async()=>{
  for(const leave of ['cancel','escape','save']) {
    const {app,sheet,role}=await settingUp()
    const pc=app.root.cls('ohq-pc')[0], opener=app.root.cls('ohq-setup')[0]
    assert.deepEqual(modalState(app),[true,true,true,false])
    if(leave==='cancel') sheet.node().all(n=>n.tag==='button'&&n.textContent==='Cancel')[0].fire('click')
    else if(leave==='escape') listeners.keydown({key:'Escape'})
    else {sheet.type(role(),'new role');await sheet.press()}
    assert.deepEqual(openDialogs(app),[pc])
    assert.deepEqual(modalState(app),[true,true,false,false])
    listeners.keydown({key:'Escape'})
    assert.equal(openDialogs(app).length,0)
    assert.deepEqual(modalState(app),[false,false,false,false])
    assert.equal(document.activeElement,app.root.cls('ohq-desk').find(n=>n.attrs['data-profile']==='b'))
    stop()
  }
})

test('nested Setup: late profile read after desk disappearance is scrubbed and cannot issue a write',async()=>{
  const {h,app,sheet,soul}=await settingUp()
  const gate=hold()
  h.trip={'profiles.describe':()=>gate.done}
  const field=soul()
  sheet.type(field,'unsaved edit')
  await sheet.press()
  await app.tick()
  await app.pending('/desk/b').no('404: Unknown agent')
  assert.equal(field.value,'')
  gate.go({name:'b',description:'LATE DESCRIPTION',soul:'LATE PRIVATE SOUL',model:{}})
  await wait()
  assert.equal(h.sent('profiles.configure').length,0)
  assert.equal(field.value,'')
  assert.equal(openDialogs(app).length,0)
  assert.deepEqual(modalState(app),[false,false,false,false])
  assert.doesNotMatch(app.text(),/LATE PRIVATE SOUL|LATE DESCRIPTION|unsaved edit/)
})

test('warm room follows local day-to-night without rebuilding desks or asking for data', async(t)=>{
  t.mock.timers.enable({apis:['Date'],now:new Date(2030,5,15,12,0).getTime()})
  const app=await start(state([agent('a'),agent('b',{status:'idle'})]))
  run(2)
  const desks=app.root.cls('ohq-desk').slice(),night=app.root.cls('ohq-night')[0],scene=night.parent
  const requests=app.asked.length
  assert.equal(night.attrs.opacity,'0.00')
  const lamp=scene.all(n=>n.attrs.id==='ohq-lamp')[0].children[0]
  const daylight=Number(lamp.attrs['stop-opacity'])
  for(const h of [18,22,6,12]){
    t.mock.timers.setTime(new Date(2030,5,15,h,0).getTime())
    run(2)
    assert.equal(app.root.cls('ohq-night')[0],night)
    assert.deepEqual(app.root.cls('ohq-desk'),desks)
    assert.equal(night.attrs.opacity,page.light(new Date()).shade.toFixed(2))
    if(h===22) assert.ok(Number(lamp.attrs['stop-opacity'])>daylight)
  }
  assert.equal(app.asked.length,requests)
})
test('modular visual refresh preserves one live desk and figure per agent and real hit targets',async()=>{
  for(const n of [1,3,8,12,16]){
    const app=await start(state(Array.from({length:n},(_,i)=>agent('a'+i))))
    run(2)
    assert.equal(app.root.cls('ohq-desk').length,n)
    assert.equal(app.root.cls('ohq-tag').length,n)
    const figures=app.root.cls('ohq-person')
    assert.equal(figures.length,n)
    assert.ok(figures.every(f=>f.attrs['data-rig']==='anatomical'))
    const ids=figures.flatMap(f=>f.all(el=>el.attrs.id).map(el=>el.attrs.id))
    assert.equal(new Set(ids).size,ids.length)
    assert.ok(ids.every(id=>/^ohq-figure-\d+-(skin|top|legs)$/.test(id)))
    const svg=app.root.cls('ohq-stage')[0].children.find(n=>n.tag==='svg')
    for(const material of ['ohq-walnut','ohq-taupe','ohq-carpet','ohq-grain','ohq-lampshade','ohq-sage-top'])assert.equal(svg.all(n=>n.attrs.id===material).length,1)
    await app.open('a0')
    assert.equal(app.root.cls('ohq-pc').length,1)
    listeners.keydown({key:'Escape'})
    assert.equal(app.root.cls('ohq-pc').length,0)
    stop()
  }
})

test('visual quality is local, persistent, default balanced, and never rebuilds or polls',async()=>{
  assert.equal(page.visualQuality(null),'balanced')
  assert.equal(page.visualQuality('invalid'),'balanced')
  for(const k of ['low','balanced','high'])assert.equal(page.visualQuality(k),k)
  const stored=new Map()
  const app=await start(state(),{storage:{get:(k,f)=>stored.get(k)??f,set:(k,v)=>stored.set(k,v)}})
  const b=app.root.all(n=>n.attrs['aria-label']==='Office visual quality')[0],desks=app.root.cls('ohq-desk').slice(),requests=app.asked.length
  assert.equal(b.textContent,'Visuals: Balanced')
  for(const q of ['high','low','balanced','high']){
    b.fire('click')
    assert.equal(b.attrs['data-quality'],q)
    assert.equal(stored.get('office-visual-quality-v1'),q)
    assert.deepEqual(app.root.cls('ohq-desk'),desks)
    assert.equal(app.asked.length,requests)
  }
  stop()
  const again=await start(state(),{storage:{get:(k,f)=>stored.get(k)??f}})
  assert.equal(again.root.all(n=>n.attrs['aria-label']==='Office visual quality')[0].attrs['data-quality'],'high')
})
test('lower visual modes retain the same office and avoid full-city redraws between clock or camera changes',async(t)=>{
  let clears=0
  const pen=new Proxy({},{get:(_,k)=>()=>{if(k==='clearRect')clears++;return pen},set:()=>true})
  Node.prototype.getContext=()=>pen
  t.mock.timers.enable({apis:['Date'],now:new Date(2030,5,15,12,0).getTime()})
  const counts={}
  try{
    for(const q of ['low','balanced','high']){
      const app=await start(state(),{storage:{get:(k,f)=>k==='office-visual-quality-v1'?q:f}})
      const canvas=app.root.cls('ohq-stage')[0].children.find(n=>n.tag==='canvas')
      Object.assign(canvas,{clientWidth:800,clientHeight:600})
      const before=clears
      for(let i=0;i<90;i++)onFrame((frameTime+=100))
      counts[q]=clears-before
      assert.equal(app.root.cls('ohq-desk').length,2)
      const old=clears
      t.mock.timers.setTime(new Date(2030,5,15,22,0).getTime())
      for(let i=0;i<15;i++)onFrame((frameTime+=100))
      assert.ok(clears>old,'clock change '+q)
      assert.equal(app.root.cls('ohq-night')[0].attrs.opacity,'0.30')
      stop()
      t.mock.timers.setTime(new Date(2030,5,15,12,0).getTime())
    }
    assert.equal(counts.low,1)
    assert.ok(counts.balanced>counts.low&&counts.high>counts.balanced,JSON.stringify(counts))
  }finally{delete Node.prototype.getContext}
})

test('warm pinball renderer keeps live ball/flippers and a true score backbox',async()=>{
  const app=await start(state([agent('a',{status:'idle'})]))
  app.root.cls('ohq-pinball')[0].fire('click')
  run(2)
  const game=app.root.cls('ohq-game')[0],ball=game.cls('ohq-pin-ball')[0],flips=game.cls('ohq-pin-flipper')
  assert.ok(game.all(n=>n.attrs.id==='ohq-pin-walnut').length===1)
  assert.ok(game.all(n=>n.attrs.id==='ohq-pin-glass').length===1)
  assert.equal(flips.length,2)
  assert.match(game.textContent,/0000000/)
  const before=ball.attrs.cy,flip=flips[0].children[0].attrs.d
  listeners.keydown({key:'ArrowLeft',preventDefault(){}})
  run(3)
  assert.notEqual(flips[0].children[0].attrs.d,flip)
  listeners.keyup({key:'ArrowLeft'})
  game.all(n=>n.tag==='button'&&n.textContent==='Hold / release plunger')[0].fire('click')
  run(12)
  assert.notEqual(ball.attrs.cy,before)
  listeners.keydown({key:'Escape',preventDefault(){}})
  assert.equal(app.root.cls('ohq-game').length,0)
})
test('warm first-person ping pong retains playable table geometry and HUD',async()=>{
  const app=await start(state([agent('a',{status:'idle'})]))
  run(1) // the live aisle layer places its table before a visitor can click it
  app.root.cls('ohq-pong')[0].fire('click')
  run(5)
  const game=app.root.cls('ohq-game')[0]
  for(const material of ['ohq-pong-wall','ohq-pong-oak','ohq-pong-felt','ohq-top'])assert.equal(game.all(n=>n.attrs.id===material).length,1)
  assert.match(game.textContent,/TABLE TENNIS|You 0/)
  assert.ok(game.cls('ohq-pong-scoreboard').length===1)
  assert.ok(game.cls('ohq-play-bat').length===1)
  listeners.keydown({key:' ',preventDefault(){}})
  listeners.keyup({key:' '})
  run(200)
  assert.match(game.cls('ohq-hud')[0].textContent,/You \d+ : \d+ Computer|wins? \d+ : \d+/)
  listeners.keydown({key:'Escape',preventDefault(){}})
  assert.equal(app.root.cls('ohq-game').length,0)
})

test('people are drawn, unique per desk, and balanced, so they can move',async()=>{
  const app=await start(state(Array.from({length:8},(_,i)=>agent('office-'+i))))
  run(1)
  const desks=app.root.cls('ohq-desk')
  assert.equal(desks.length,8)
  assert.ok(desks.every(d=>d.attrs['data-orientation']==='forward'))
  const people=app.root.cls('ohq-person'),keys=people.map(f=>f.attrs['data-art-character'])
  assert.equal(new Set(keys).size,8)
  const female=new Set(['0','3','4','6','8','10','12','14'])
  assert.equal(keys.filter(k=>female.has(k)).length,4)
  // A picture cannot swing an arm, so no person carries one.
  assert.ok(people.every(f=>f.all(n=>n.tag==='image').length===0))
  await app.open('office-1')
  assert.equal(app.root.cls('ohq-pc').length,1)
})
test('sixteen roster positions keep the same balanced fictional identities across yaw',async()=>{
  const aa=Array.from({length:16},(_,i)=>agent('identity-'+i));const app=await start(state(aa));run(2)
  const identities=()=>app.root.cls('ohq-person').map(n=>Number(n.attrs['data-art-character'])).sort((a,b)=>a-b)
  const before=identities();assert.deepEqual(before,Array.from({length:16},(_,i)=>i))
  app.root.all(n=>n.attrs['aria-label']==='Rotate office right')[0].fire('click');run(1);assert.deepEqual(identities(),before)
})

test('the ping pong players swing fully as the ball reaches them',async()=>{
  const group={kind:'pong',at:0,spots:[0,1].map(i=>({at:[i*3,0],mode:undefined}))}
  group.spots.forEach(p=>{p.who={path:[],spot:p}})
  const [a,b]=group.spots.map(p=>p.who),near=page.play(group,0).fun,far=page.play(group,1.1).fun
  assert.equal(near.get(a).paddle,true)
  assert.equal(near.get(a).reach,1);assert.equal(near.get(b).reach,0)
  assert.equal(far.get(b).reach,1);assert.equal(far.get(a).reach,0)
})

test('office paper throw retains fictional identity and the bin never becomes an arcade entrance',async()=>{
 const app=await start(state([agent('default'),agent('two')]));run(2);
 assert.ok(app.root.cls('ohq-person').map(n=>n.attrs['data-art-character']).includes('0'));
 assert.ok(app.root.cls('ohq-office-bin').length);assert.ok(app.root.cls('ohq-office-paper').length);
 app.root.cls('ohq-office-bin')[0].fire('click');assert.equal(app.root.cls('ohq-game').length,0);
})

test('sofa cushion anchors are distinct and TV seating faces screen rather than floor',()=>{
  for(const rows of [1,2,3,4]){const {groups,items}=page.lounge(24.8,rows),tv=groups.find(g=>g.kind==='tv');const base=items.find(i=>i.node.attrs['data-sofa-layer']==='base'),front=items.find(i=>i.node.attrs['data-sofa-layer']==='foreground');assert.ok(base&&front);assert.ok(tv.spots.every(spot=>base.d<spot.d&&spot.d<front.d));assert.ok(base.node.all(n=>n.attrs['data-art-key']==='sofa-low-base').length===1);assert.ok(front.node.all(n=>n.attrs['data-art-key']==='sofa-low-front').length===1);assert.equal(tv.spots.length,3);assert.ok(tv.spots.every(s=>s.artRear&&s.face.back&&s.mode==='couch'&&s.artSeat.every(Number.isFinite)));assert.equal(new Set(tv.spots.map(s=>s.artSeat.join(','))).size,3)
    for(const sofa of groups.filter(g=>g.kind==='sofa')){assert.equal(sofa.spots.length,2);assert.ok(sofa.spots.every(s=>!s.artRear&&s.artSeat.every(Number.isFinite)));assert.notDeepEqual(sofa.spots[0].artSeat,sofa.spots[1].artSeat)}
  }
})
test('working figures move their typing hand',async()=>{
  const aa=Array.from({length:4},(_,i)=>agent('pose-'+i));const app=await start(state(aa));run(2)
  const hands=()=>app.root.cls('ohq-person').map(n=>n.all(x=>x.tag==='ellipse'&&Number(x.attrs.rx)===3.7).map(x=>x.attrs.cy).join('|'))
  const seen=Array.from({length:4},()=>new Set())
  for(let k=0;k<40;k++){run(1);hands().forEach((h,i)=>seen[i].add(h))}
  assert.ok(seen.every(x=>x.size>5))
})

test('typing hands stay on the keyboard at every office angle',async()=>{
  const app=await start(state(Array.from({length:4},(_,i)=>agent('keys-'+i))))
  const nums=v=>(v||'').match(/-?[\d.]+/g)?.map(Number)||[]
  const miss=()=>app.root.cls('ohq-person').map(p=>{
    const key=nums(p.attrs['data-keyboard'])
    const hands=p.all(n=>n.tag==='ellipse'&&n.attrs.rx==='3.7'||n.tag==='ellipse'&&n.attrs.rx===3.7)
    const flip=p.all(n=>/^matrix\(/.test(n.attrs.transform||''))[0]
    const body=p.all(n=>/^translate\([^)]*\)$/.test(n.attrs.transform||'')&&n.children.length>5)[0]
    const [a,b,c,d,e,f]=nums(flip.attrs.transform),[bx,by]=nums(body.attrs.transform)
    const mid=k=>hands.reduce((a,h)=>a+Number(h.attrs[k]),0)/hands.length
    const x=bx+mid('cx'),y=by+mid('cy')
    return Math.hypot(a*x+c*y+e-key[0],b*x+d*y+f-key[1])
  })
  const turn=label=>app.root.all(n=>n.attrs['aria-label']===label)[0].fire('click')
  for(const move of [null,'Rotate office right','Rotate office left','Rotate office left']){
    if(move)turn(move)
    run(30)
    const m=miss();assert.equal(m.length,4);assert.ok(m.every(d=>d<12),move+' '+m.map(Math.round))
  }
})

test('typing animation stops when status changes and returns only on working',async()=>{
  const aa=[agent('a'),agent('b')];const app=await start(state(aa));run(4)
  const poses=()=>app.root.cls('ohq-person').map(n=>n.attrs['data-pose'])
  assert.deepEqual(poses().sort(),['typing','typing'])
  await app.tick();await app.pending('/state').yes(state([agent('a',{status:'idle'}),aa[1]]));run(10)
  assert.equal(poses().filter(p=>p==='typing').length,1)
  await app.tick();await app.pending('/state').yes(state(aa));run(400)
  assert.deepEqual(poses().sort(),['typing','typing'])
})

test('vector caster center and typing contact both stay grounded at all office angles',async()=>{
  const app=await start(state([agent('a'),agent('b')]));run(10)
  const nums=v=>(v||'').match(/-?[\d.]+/g)?.map(Number)||[]
  const check=yaw=>{
    const {xx,xy,yx,yy}=page.officeProjection(yaw),a=46*xx,b=46*yx,c=-46*xy,d=46*yy,det=a*d-b*c
    for(const n of app.root.cls('ohq-person')){
      const [,,,scale,gx,gy]=nums(n.children[3].attrs.transform)
      const x=2.15+(gx*d-c*gy)/det,y=2.15+(a*gy-gx*b)/det
      assert.ok(x>=1.099&&x<=3.351&&y>=1.499&&y<=2.651,yaw+' chair '+[x,y])
      assert.ok(scale>.65&&scale<1.6);assert.equal(n.children[2].attrs.transform,n.children[3].attrs.transform)
    }
  }
  check(0);for(const [label,yaw] of [['Rotate office right',18],['Rotate office left',0],['Rotate office left',-18]]){
    app.root.all(n=>n.attrs['aria-label']===label)[0].fire('click');run(20);check(yaw)
  }
})
test('selected ping pong opponent retains the roster cast identity after picture cleanup',async()=>{
  const app=await start(crew(LATER+120));run(400)
  const players=app.root.cls('ohq-person').filter(n=>n.attrs['data-pose']==='pong').map(n=>n.attrs['data-art-character']);assert.equal(players.length,2)
  app.root.cls('ohq-pong')[0].fire('click');run(3)
  const foe=app.root.cls('ohq-game')[0].cls('ohq-person')[0]
  assert.ok(players.includes(foe.attrs['data-art-character']))
})
test('reduced-motion table players hold paddles without animating their pose',async()=>{
  window.matchMedia=()=>({matches:true})
  const app=await start(crew(LATER+120));run(3)
  const bats=()=>app.root.all(n=>n.attrs['data-prop']==='paddle'&&n.style.display!=='none')
  assert.equal(bats().length,2)
  const before=bats().map(n=>n.attrs.transform);run(30);assert.deepEqual(bats().map(n=>n.attrs.transform),before)
})
test('furniture art falls back to the drawn shape when a picture fails',async()=>{
  const app=await start(state([agent('a'),agent('b')]));run(1)
  const [frame,other]=app.root.cls('ohq-desk').map(d=>d.cls('ohq-art-frame')[0])
  const images=f=>f.all(n=>n.tag==='image')
  assert.equal(frame.attrs['data-art-ready'],'false')
  for(const image of images(frame))image.fire('load')
  assert.equal(frame.attrs['data-art-ready'],'true')
  for(const image of images(other))image.fire('error')
  assert.equal(other.attrs['data-art-ready'],'false')
})

test('bounded camera yaw is actual reprojection with three viewpoints and no new request',async()=>{
  const app=await start(state(Array.from({length:12},(_,i)=>agent('a'+i))))
  const b=label=>app.root.all(n=>n.attrs['aria-label']===label)[0]
  const stage=app.root.cls('ohq-stage')[0]
  const svg=()=>stage.children.find(n=>n.tag==='svg')
  const room=()=>svg().all(n=>n.tag==='polygon')[0].attrs.points
  const initial=room(),fit=svg().attrs.viewBox,count=app.asked.length
  run(1)
  b('Rotate office left').fire('click');run(1)
  assert.equal(app.root.children[0].dataset.yaw,'-18')
  assert.notEqual(room(),initial)
  assert.notEqual(svg().attrs.viewBox,fit)
  assert.equal(app.root.cls('ohq-desk').length,12)
  b('Rotate office right').fire('click');run(1)
  assert.equal(room(),initial)
  b('Rotate office right').fire('click');run(1)
  assert.equal(app.root.children[0].dataset.yaw,'18')
  assert.notEqual(room(),initial)
  assert.equal(app.root.cls('ohq-tag').length,12)
  assert.equal(app.asked.length,count)
  await app.open('a5')
  assert.equal(app.root.cls('ohq-pc').length,1)
  listeners.keydown({key:'Escape'})
})
test('turning during a walk retains world position and its assigned lounge path',async()=>{
  const o=await office(8,0)
  await o.becomes('idle');o.frames(10)
  const pos=()=>o.rig().attrs.transform.match(/-?[\d.]+/g).map(Number)
  const world=(yaw)=>{
    const [sx,sy]=pos(),a=(40+yaw)*Math.PI/180
    const xx=Math.cos(a)*1.25,xy=Math.sin(a)*1.25,yx=Math.sin(a)*.49,yy=Math.cos(a)*.49
    const den=xx*yy+xy*yx
    return [(sx/46*yy+sy/46*xy)/den,(sy/46*xx-sx/46*yx)/den]
  }
  const before=world(0)
  o.app.root.all(n=>n.attrs['aria-label']==='Rotate office right')[0].fire('click')
  run(1)
  assert.ok(near(world(18),before,.24),'rotation must not teleport the walker')
  run(400)
  assert.ok(o.spots.some(p=>near(p,world(18),.025)),'walker reaches the same physical lounge')
})
test('fit drag turns view while a small click and zoomed drag retain their intent',async()=>{
  const c=await camera()
  const wrap=c.app.root.children[0]
  c.drag(95,3)
  assert.equal(wrap.dataset.yaw,'-18')
  // New desk elements were rebuilt in world-space; the old drag must not count as a click.
  c.app.root.cls('ohq-desk')[0].fire('click',{detail:1})
  assert.equal(c.opened(),false)
  c.press('Rotate office right')
  assert.equal(wrap.dataset.yaw,'0')
  const currentBox=()=>c.stage.children.find(n=>n.tag==='svg').attrs.viewBox
  c.wheel(-600)
  const box=currentBox()
  c.drag(95,3)
  assert.equal(wrap.dataset.yaw,'0')
  assert.notEqual(currentBox(),box)
})

test('original rendered pinball assets are separate from exact live ball, flipper and bumper geometry',async()=>{
 const app=await start(state([agent('a',{status:'idle'})]));run(1);app.root.cls('ohq-pinball')[0].fire('click');run(2);
 const game=app.root.cls('ohq-game')[0],asset=k=>game.all(n=>n.attrs['data-art-key']===k);
 assert.equal(asset('pin-decal').length,1);assert.equal(asset('pin-bumper').length,page.PIN_BUMPERS.length);
 assert.equal(game.cls('ohq-pin-pop').length,page.PIN_BUMPERS.length);
 assert.equal(game.all(n=>n.attrs.id==='ohq-pin-field-clip').length,1);
 assert.ok(game.cls('ohq-pin-hud').length===1);
 const ball=game.cls('ohq-pin-ball')[0],cy=ball.attrs.cy;game.all(n=>n.tag==='button'&&n.textContent==='Hold / release plunger')[0].fire('click');run(12);assert.notEqual(ball.attrs.cy,cy);
 assert.equal(game.cls('ohq-pin-flipper').length,2);listeners.keydown({key:'Escape',preventDefault(){}});
})
test('retired paper game has no controls, assets, keyboard entry or exported simulation',async()=>{
 const app=await start(state([agent('default'),agent('two')]));run(2);const bin=app.root.cls('ohq-office-bin')[0];
 assert.equal(bin.attrs['aria-hidden'],'true');assert.equal(bin.attrs.tabindex,undefined);assert.equal(bin.attrs.role,undefined);
 bin.fire('click');bin.fire('keydown',{key:' '});assert.equal(app.root.cls('ohq-game').length,0);
 assert.equal(page.newToss,undefined);assert.equal(page.stepToss,undefined);
 assert.equal(app.root.all(n=>String(n.attrs['data-art-key']).startsWith('toss-')).length,0);
})

test('expanded ORBITAL passive launches across 101 powers clear shooter and drain without perpetual traps',()=>{
 let longest=0;
 for(let i=0;i<=100;i++){
   const m=page.newPinball();m.charge=i/100;page.pinLaunch(m);let field=false;
   for(let k=0;k<240*60&&m.balls===3;k++){page.stepPinball(m,1/240);field||=!m.inLane;assert.ok(Number.isFinite(m.x+m.y+m.vx+m.vy));assert.ok(m.extraBalls.length<=2)}
   assert.ok(field,'shooter '+i);assert.equal(m.balls,2,'passive rack '+i);longest=Math.max(longest,m.time)
 }
 assert.ok(longest<=60)
})
const pinSideHit=(m,k)=>{
 const [ax,ay,bx,by]=page.PIN_SIDE_TARGETS[k],dx=bx-ax,dy=by-ay,len=Math.hypot(dx,dy);
 const nx=dy/len,ny=-dx/len;
 Object.assign(m,{x:(ax+bx)/2+nx*.071,y:(ay+by)/2+ny*.071,vx:-nx*3,vy:-ny*3,inLane:false});
 page.stepPinball(m,1/240);
}
const pinEarnMulti=()=>{
 const m=page.newPinball();Object.assign(m,{ready:false,inLane:false,saveUntil:-1});
 for(const x of [-.54,0,.5]){Object.assign(m,{x,y:2.235,vx:0,vy:5});for(let k=0;k<12;k++)page.stepPinball(m,1/240);}
 assert.ok(m.lockTop);assert.equal(m.extraBalls.length,0);assert.equal(m.multiball,false);
 for(let k=0;k<3;k++)pinSideHit(m,k);
 assert.equal(m.lockSide,true);assert.equal(m.multiball,true);assert.equal(m.extraBalls.length,2);
 return m
}
test('ORBITAL true target contacts earn two distinct lock banks and release exactly two bonus balls',()=>{
 const m=pinEarnMulti(),get=()=>[m,...m.extraBalls].map(b=>[b.x,b.y,b.vx,b.vy]);
 assert.equal(m.balls,3);assert.equal(m.mission,2);assert.equal(new Set(get().map(b=>b.slice(0,2).join(','))).size,3)
 const before=get();for(let k=0;k<15;k++)page.stepPinball(m,1/240);
 assert.ok(get().every((b,i)=>b[0]!==before[i][0]||b[1]!==before[i][1]));
 assert.equal(m.extraBalls.length,2);assert.equal(m.balls,3);
 // A drained bonus rack remains active until its final body drains.
 const score=m.score;Object.assign(m,{y:-.1,vy:-1});page.stepPinball(m,1/240);assert.equal(m.balls,3);assert.equal(m.extraBalls.length,1);
 Object.assign(m.extraBalls[0],{y:-.1,vy:-1});page.stepPinball(m,1/240);assert.equal(m.balls,3);assert.equal(m.extraBalls.length,0);
 Object.assign(m,{y:-.1,vy:-1});page.stepPinball(m,1/240);assert.equal(m.balls,2);assert.ok(m.ready);assert.equal(m.tally,m.score);assert.ok(m.tally>=score);assert.equal(m.multiball,false);assert.equal(m.lockTop,false);assert.equal(m.lockSide,false)
})
test('ORBITAL multiball shares one rack save and never multiplies release repeatedly',()=>{
 const m=pinEarnMulti();m.saveUntil=m.time+1;Object.assign(m.extraBalls[0],{y:-.1,vy:-1});
 page.stepPinball(m,1/240);assert.equal(m.balls,3);assert.equal(m.extraBalls.length,2);assert.equal(m.saveUntil,-1);assert.ok(m.extraBalls.some(b=>b.inLane&&b.y<.2));
 m.pendingMulti=true;page.stepPinball(m,1/240);assert.equal(m.extraBalls.length,2);
 m.balls=1;for(const b of [m,...m.extraBalls]){b.y=-.1;b.vy=-1}page.stepPinball(m,1/240);assert.equal(m.balls,0);assert.ok(m.over);assert.equal(m.extraBalls.length,0);
})
test('ORBITAL spinner, rover, rollovers and skill shot use actual physical crossings',()=>{
 const make=()=>Object.assign(page.newPinball(),{ready:false,inLane:false,saveUntil:-1});
 const spin=make(),[a,y,b]=page.PIN_SPINNER;Object.assign(spin,{x:(a+b)/2,y:y-.008,vx:0,vy:4});page.stepPinball(spin,1/240);assert.equal(spin.spinCount,1);assert.ok(spin.score>=80);
 const rover=make(),r=page.pinRover(rover.time);Object.assign(rover,{x:r.x,y:r.y+page.PIN_ROVER.r+.048,vx:0,vy:-3});page.stepPinball(rover,1/240);assert.ok(rover.flash.rover>=0);assert.ok(rover.vy>0);
 const roll=make();for(const [x,y] of page.PIN_ROLLOVERS){Object.assign(roll,{x,y,vy:0,vx:0});page.stepPinball(roll,1/240)}assert.ok(roll.mission>=1);assert.ok(roll.score>=500);
 for(const [charge,expected] of [[.4,false],[.63,true]]){const m=page.newPinball();m.charge=charge;page.pinLaunch(m);for(let k=0;k<500&&m.skillPending;k++)page.stepPinball(m,1/240);assert.equal(m.flash.skill!==undefined,expected)}
})
test('ORBITAL projection has real separate mechanical side targets, inserts, spinner, rover and bonus ball nodes',async()=>{
 const app=await start(state([agent('a',{status:'idle'})]));run(1);app.root.cls('ohq-pinball')[0].fire('click');run(2);const game=app.root.cls('ohq-game')[0];
 assert.equal(game.cls('ohq-pin-top-target').length,3);assert.equal(game.cls('ohq-pin-side-target').length,page.PIN_SIDE_TARGETS.length);assert.equal(game.cls('ohq-pin-rollover').length,page.PIN_ROLLOVERS.length);
 assert.equal(game.cls('ohq-pin-lock').length,2);assert.equal(game.cls('ohq-pin-spinner').length,1);assert.equal(game.cls('ohq-pin-rover').length,1);
 assert.equal(game.cls('ohq-pin-ball').filter(n=>n.attrs.display==='inline').length,1);assert.equal(game.cls('ohq-pin-ball').length,3);assert.match(game.textContent,/Locks 0\/2/);
 const rover=game.cls('ohq-pin-rover')[0],before=rover.attrs.transform;run(15);assert.notEqual(rover.attrs.transform,before);listeners.keydown({key:'Escape',preventDefault(){}});
})

test('ORBITAL upper route requires both physical gates, and separate bonus balls can each score',()=>{
 const m=page.newPinball();Object.assign(m,{ready:false,inLane:false,x:-.80,y:1.49,vx:0,vy:3,saveUntil:-1});
 for(let k=0;k<120&&m.flash.orbit===undefined;k++)page.stepPinball(m,1/240);assert.ok(m.flash.orbit>=0);assert.ok(m.score>=300);
 const miss=page.newPinball();Object.assign(miss,{ready:false,inLane:false,x:-.80,y:2.075,vx:0,vy:3,saveUntil:-1});page.stepPinball(miss,1/240);assert.equal(miss.flash.orbit,undefined);
 const multi=pinEarnMulti(),before=multi.score;
 [multi,...multi.extraBalls].forEach((b,i)=>{const [x,y,r]=page.PIN_BUMPERS[i];Object.assign(b,{x,y:y+r+.049,vx:0,vy:-3,inLane:false})});
 page.stepPinball(multi,1/240);assert.ok([0,1,2].every(i=>multi.flash['pop'+i]>=0));assert.ok(multi.score>=before+300*multi.mult)
})

test('Agentic Brain graph models only supplied completion evidence and real links, with bounded deterministic force layout',()=>{
 const data={records:[{id:'note-101',task:'t_a',agent:'default',project:'Studio',status:'done',provenance:'completed run',workspace:{label:'C:/approved/work',provenance:'declared workspace'}},{id:'note-102',task:'t_b',agent:'builder',project:'Studio',status:'ready',provenance:'completed run',artifacts:[{label:'output.md',provenance:'reported artifact'}]}],links:[['t_a','t_b'],['t_a','hidden']]};
 const g=page.brainGraph(data);assert.ok(g.nodes.some(n=>n.kind==='project'&&n.label==='Studio'));assert.ok(g.nodes.some(n=>n.kind==='folder'&&n.provenance==='declared workspace'));assert.ok(g.nodes.some(n=>n.kind==='task'&&n.status==='ready'));
 assert.ok(g.edges.some(e=>e.kind==='native card link'));assert.ok(!JSON.stringify(g).includes('hidden'));
 const a=page.brainLayout(g),b=page.brainLayout(g);assert.deepEqual(a,b);assert.equal(a.length,g.nodes.length);assert.ok(a.every(n=>Number.isFinite(n.x+n.y)&&n.x>=20&&n.y>=20&&n.x<=980&&n.y<=620));
 const many=page.brainGraph({records:Array.from({length:500},(_,i)=>({id:'note-'+i,task:'task-'+i,agent:'a',project:'p'})),links:[]});assert.ok(many.nodes.length<=180);
})
test('Agentic Brain only loads when clicked by local main owner, default-off shows explicit enable and late replies disappear on Share',async()=>{
 hermes();const app=await start(state([agent('default')]));
 assert.equal(app.asked.filter(x=>x.path.includes('agentic-brain')).length,0);
 const btn=app.root.cls('ohq-tool-brain')[0];assert.notEqual(btn.style.display,'none');btn.fire('click');await settle();
 const get=app.pending('/agentic-brain');assert.ok(get);assert.equal(get.options.method,undefined);
 await get.yes({available:true,enabled:false,agents:['default'],settings:{enabled:false,agents:[],titles:false,summary:false,workspace:false},records:[],links:[]});
 assert.match(app.text(),/Agentic Brain/);assert.match(app.text(),/Enable recording/);
 assert.equal(app.asked.filter(x=>x.path.includes('/sync')).length,0);
 const enable=app.root.all(n=>n.tag==='button'&&n.textContent==='Enable recording')[0];enable.fire('click');await settle();
 const post=app.pending('/settings');assert.equal(post.options.method,'POST');assert.equal(post.options.body.enabled,true);assert.equal(post.options.body.summary,false);assert.equal(post.options.body.backfill,false);
 app.root.all(n=>n.tag==='button'&&n.textContent==='Screen share privacy')[0].fire('click');
 await post.yes({available:true,enabled:true,settings:{enabled:true,agents:['default']},agents:['default'],records:[{id:'note-1',task:'secret-task',agent:'default'}],links:[]});
 assert.equal(app.root.cls('ohq-brain-dialog').length,0);assert.doesNotMatch(app.text(),/secret-task/);
})
test('Agentic Brain export uses only safe generated names with actual graph backlinks',()=>{
 const data={records:[{id:'note-0123456789abcdef0123456789abcdef',task:'t_a',agent:'default',project:'Studio',event:4,run:3,time:1000,provenance:'completed run',status:'done'}],links:[]};
 const files=page.brainExportFiles(data);assert.ok(files.length>=4);assert.ok(files.every(f=>/^ahq-[a-z]+-[a-f0-9]+\.md$/.test(f.name)));
 assert.ok(files.some(f=>f.text.includes('[[ahq-task-')&&f.text.includes('task_events #4')));assert.ok(files.every(f=>!f.name.includes('..')));
})

// Each new native file operation needs a fresh backend snapshot. Resolve only
// the requests created by this explicit export (not unrelated earlier GETs).
async function answerBrainExport(app,start,data){
 const seen=new Set();for(let n=0;n<170;n++){
  await settle();const next=app.asked.slice(start).find(a=>a.path==='/agentic-brain'&&!seen.has(a));
  if(!next)return;seen.add(next);await next.yes(data)
 }
 assert.fail('unbounded Agentic Brain export authorization')
}

test('Agentic Brain connects only a granted dedicated Obsidian namespace, writes exclusive notes, handles duplicates and disconnects',async()=>{
 hermes();const saved=new Map(),fs=new Map(),calls=[],grant={id:'g1',name:'Vault',path:'C:/MadeUpVault'};let granted=false
 const files={requestFolder:async()=>{granted=true;calls.push('picker');return{ok:true,folder:grant}},folders:async()=>granted?[grant]:[],stat:async(id,p)=>{calls.push(['stat',id,p]);return{ok:true,exists:true,isDirectory:true}},writeText:async(id,p,t,o)=>{calls.push(['write',id,p,o]);if(fs.has(p))return{ok:false,error:'exists'};fs.set(p,t);return{ok:true}},readText:async(id,p)=>({ok:true,text:fs.get(p)}),release:async()=>{granted=false;calls.push('released');return true}}
 const data={available:true,enabled:true,agents:['default'],settings:{enabled:true,agents:['default'],readers:[],titles:false,summary:false,workspace:false},records:[{id:'note-0123456789abcdef0123456789abcdef',task:'t_a',agent:'default',project:'Studio',event:4,run:3,time:1000,provenance:'completed run',status:'done'}],links:[],imports:[]}
 const app=await start(state([agent('default')]),{files,storage:{get:(k,d)=>saved.has(k)?saved.get(k):d,set:(k,v)=>saved.set(k,v)}});
 app.root.cls('ohq-tool-brain')[0].fire('click');await app.pending('/agentic-brain').yes(data);await app.pending('/sync').yes(data);
 const button=txt=>app.root.all(n=>n.tag==='button'&&n.textContent===txt)[0]
 button('Connect Obsidian').fire('click');await settle();assert.equal(fs.size,0);assert.ok(calls.some(v=>Array.isArray(v)&&v[0]==='stat'&&v[2]==='Agentic Brain'));assert.match(app.text(),/Connected/);
 let exportStart=app.asked.length;button('Export new notes').fire('click');await answerBrainExport(app,exportStart,data);assert.ok(fs.size>=4);assert.ok(calls.filter(v=>Array.isArray(v)&&v[0]==='write').every(v=>v[2].startsWith('Agentic Brain/ahq-')&&v[3].exclusive===true));
 const n=fs.size;exportStart=app.asked.length;button('Export new notes').fire('click');await answerBrainExport(app,exportStart,data);assert.equal(fs.size,n);button('Disconnect').fire('click');await settle();assert.ok(calls.includes('released'));assert.equal(fs.size,n);assert.match(app.text(),/Not connected/)
})
test('Agentic Brain imports only explicitly named Markdown copy and shares to selected reader, never scans or writes original',async()=>{
 hermes();let granted=false,reads=[],released=0;const grant={id:'note-folder',name:'Notes'},files={requestFolder:async()=>{granted=true;return{ok:true,folder:grant}},folders:async()=>granted?[grant]:[],stat:async()=>({ok:false,error:'not-found'}),readText:async(id,p)=>{reads.push([id,p]);return{ok:true,text:'A specific selected note'}},writeText:async()=>{throw Error('must not write original')},release:async()=>{granted=false;released++;return true}}
 const data={available:true,enabled:true,agents:['default'],settings:{enabled:true,agents:['default'],readers:['default'],titles:false,summary:false,workspace:false},records:[{id:'note-0123456789abcdef0123456789abcdef',task:'t_a',agent:'default',project:'Studio'}],links:[],imports:[]}
 const app=await start(state([agent('default')]),{files});app.root.cls('ohq-tool-brain')[0].fire('click');await app.pending('/agentic-brain').yes(data);await app.pending('/sync').yes(data);
 const button=txt=>app.root.all(n=>n.tag==='button'&&n.textContent===txt)[0]
 button('Choose note folder').fire('click');await settle();
 let path=app.root.all(n=>n.attrs['aria-label']==='Exact relative Markdown filename')[0];path.value='../secret.md';button('Read selected note').fire('click');await settle();assert.equal(reads.length,0)
 path.value='project/reference.md';button('Read selected note').fire('click');await settle();assert.deepEqual(reads,[['note-folder','project/reference.md']]);
 assert.ok(app.root.all(n=>n.attrs['aria-label']==='Selected note preview').length);app.root.all(n=>n.attrs['aria-label']==='Share this copy with default')[0].checked=true
 button('Import selected copy').fire('click');await settle();const post=app.pending('/import');assert.deepEqual(post.options.body.readers,['default']);assert.equal(post.options.body.confirmed,true);assert.equal(post.options.body.text,'A specific selected note')
 await post.yes({...data,imports:[{id:'import-abc',title:'reference',text:'A specific selected note'}]});assert.equal(released,1);assert.ok(app.root.cls('ohq-brain-node').some(n=>n.attrs['data-kind']==='reference'))
})

test('Agentic Brain filters by truthful project, agent, type, completion age and query; sorting does not relabel or move nodes',()=>{
 const day=86400000,now=Date.now();
 const a={id:'note-a',task:'task-a',title:'Alpha',agent:'writer',project:'Studio',time:(now-2*day)/1000,status:'done'};
 const b={id:'note-b',task:'task-b',title:'Zulu',agent:'builder',project:'Other',time:(now-40*day)/1000,status:'done'};
 const c={id:'note-c',task:'task-c',title:'Beta',agent:'writer',project:'Studio',time:(now-day)/1000,status:'done'};
 const g=page.brainGraph({records:[a,b,c],links:[['task-a','task-b']]});
 const original=page.brainLayout(g),find=f=>page.brainFilter(g,f,now);
 assert.ok(find({project:'Studio',type:'task'}).hits.has('task:task-a'));
 assert.ok(!find({project:'Studio',type:'task'}).hits.has('task:task-b'));
 assert.ok(find({project:'Studio',type:'task'}).nearby.has('task:task-b'));
 assert.deepEqual([...find({agent:'writer',type:'task'}).hits].sort(),['task:task-a','task:task-c']);
 assert.deepEqual([...find({date:'7',type:'task'}).hits].sort(),['task:task-a','task:task-c']);
 assert.deepEqual([...find({query:'zulu',type:'task'}).hits],['task:task-b']);
 const tasks=g.nodes.filter(n=>n.kind==='task');
 assert.deepEqual(page.brainSort(tasks,'recent',g).map(n=>n.title),['Beta','Alpha','Zulu']);
 assert.deepEqual(page.brainSort(tasks,'name',g).map(n=>n.title),['Alpha','Beta','Zulu']);
 assert.deepEqual(page.brainLayout(g),original);
})

test('Agentic Brain project focus unfolds only real related evidence and resets without changing the original layout',()=>{
 const r=(id,project,agent)=>({id:'note-'+id,task:'task-'+id,title:id,project,agent,workspace:{label:'C:/'+project},artifacts:[{label:'artifact-'+id}]})
 const graph=page.brainGraph({records:[r('a','P','one'),r('b','P','two'),r('c','Q','one')],links:[['task-a','task-c']]});
 const p=page.brainLayout(graph),focused=page.brainFocusLayout(graph,p,'project:P');
 assert.ok(focused.ids.has('task:task-a'));assert.ok(focused.ids.has('agent:one'));assert.ok(focused.ids.has('note:note-a'));assert.ok(focused.ids.has('artifact:artifact-a'));
 assert.ok(!focused.ids.has('task:task-c'));assert.ok(!focused.ids.has('project:Q'));
 assert.deepEqual(focused.positions.find(n=>n.id==='project:Q'),p.find(n=>n.id==='project:Q'));
 assert.deepEqual(focused.positions.find(n=>n.id==='project:P').x,500);assert.deepEqual(focused.positions.find(n=>n.id==='project:P').y,320);
 assert.ok(focused.positions.every(n=>Number.isFinite(n.x+n.y)&&n.x>=20&&n.y>=20&&n.x<=980&&n.y<=620));
 assert.deepEqual(page.brainFocusLayout(graph,p,null).positions,p);
 assert.deepEqual(page.brainFocusLayout(graph,p,'project:P'),focused);
 const many=page.brainGraph({records:Array.from({length:100},(_,i)=>r('n'+i,'P','one')),links:[]});
 const large=page.brainFocusLayout(many,page.brainLayout(many),'project:P');
 assert.ok(large.positions.length<=180&&large.positions.every(n=>Number.isFinite(n.x+n.y)))
})

test('SOL vault export ceases immediately when recording stops during a delayed write',async()=>{
 hermes();let granted=false,releaseWrite;const writes=[],grant={id:'fixture',name:'Agentic Brain'};
 const files={requestFolder:async()=>{granted=true;return{ok:true,folder:grant}},folders:async()=>granted?[grant]:[],writeText:async(id,p,t)=>{writes.push(p);if(writes.length===1)await new Promise(r=>releaseWrite=r);return{ok:true}},release:async()=>true};
 const data={available:true,enabled:true,agents:['default'],settings:{enabled:true,agents:['default'],readers:[],titles:true,summary:true,workspace:false},records:[{id:'note-0123456789abcdef0123456789abcdef',task:'t_a',title:'private sample',summary:'synthetic detail',agent:'default',project:'Studio',event:4,run:3,time:1000,provenance:'completed run',status:'done'}],links:[],imports:[]}
 const app=await start(state([agent('default')]),{files});app.root.cls('ohq-tool-brain')[0].fire('click');await app.pending('/agentic-brain').yes(data);await app.pending('/sync').yes(data);
 const button=txt=>app.root.all(n=>n.tag==='button'&&n.textContent===txt)[0];
 button('Connect Obsidian').fire('click');await settle();const exportStart=app.asked.length;button('Export new notes').fire('click');await answerBrainExport(app,exportStart,data);
 assert.equal(writes.length,1);button('Stop recording').fire('click');await settle();
 await app.pending('/settings').yes({...data,enabled:false,settings:{...data.settings,enabled:false},records:[]});
 releaseWrite();await settle();assert.equal(writes.length,1,'no new writes after consent stops');
})

test('SOL vault export does not keep stale private graph after a fresh disabled snapshot',async()=>{
 hermes();let granted=false;const writes=[],grant={id:'fixture',name:'Agentic Brain'}
 const files={requestFolder:async()=>{granted=true;return{ok:true,folder:grant}},folders:async()=>granted?[grant]:[],writeText:async(...args)=>{writes.push(args);return{ok:true}},release:async()=>true}
 const data={available:true,enabled:true,agents:['default'],settings:{enabled:true,agents:['default'],readers:[],titles:true},records:[{id:'note-0123456789abcdef0123456789abcdef',task:'synthetic-private-task',title:'synthetic private title',agent:'default',project:'Studio'}],links:[],imports:[]}
 const app=await start(state([agent('default')]),{files});app.root.cls('ohq-tool-brain')[0].fire('click');await app.pending('/agentic-brain').yes(data);await app.pending('/sync').yes(data)
 const button=txt=>app.root.all(n=>n.tag==='button'&&n.textContent===txt)[0]
 button('Connect Obsidian').fire('click');await settle();assert.match(app.text(),/synthetic private title/);button('Export new notes').fire('click');await settle()
 await app.asked.filter(x=>x.path==='/agentic-brain').at(-1).yes({...data,enabled:false,settings:{...data.settings,enabled:false},records:[]})
 assert.equal(writes.length,0);assert.doesNotMatch(app.text(),/synthetic private title/);assert.match(app.text(),/Enable recording/)
})


test('SOL disconnect does not claim a folder grant was released when native release returns false',async()=>{
 hermes();let granted=false,releaseAck=false;const grant={id:'fixture',name:'Agentic Brain'}
 const files={requestFolder:async()=>{granted=true;return{ok:true,folder:grant}},folders:async()=>granted?[grant]:[],writeText:async()=>({ok:true}),release:async()=>releaseAck}
 const data={available:true,enabled:true,agents:['default'],settings:{enabled:true,agents:['default'],readers:[]},records:[],links:[],imports:[]}
 const app=await start(state([agent('default')]),{files});app.root.cls('ohq-tool-brain')[0].fire('click');await app.pending('/agentic-brain').yes(data);await app.pending('/sync').yes(data)
 const button=txt=>app.root.all(n=>n.tag==='button'&&n.textContent===txt)[0]
 button('Connect Obsidian').fire('click');await settle();button('Disconnect').fire('click');await settle()
 assert.match(app.text(),/Folder release not confirmed/);assert.ok(button('Disconnect'));assert.doesNotMatch(app.text(),/Disconnected\./)
 granted=false;button('Disconnect').fire('click');await settle();assert.match(app.text(),/Folder release not confirmed/);assert.ok(button('Disconnect'));assert.doesNotMatch(app.text(),/Disconnected\./)
 releaseAck=true;button('Disconnect').fire('click');await settle();assert.match(app.text(),/Disconnected\./)
})


test('ASTRA cross-instance consent stops every undispatched native write after another local owner revokes recording',async()=>{
 hermes();let granted=false,releaseWrite;const writes=[],grant={id:'fixture',name:'Agentic Brain'};
 const files={requestFolder:async()=>{granted=true;return{ok:true,folder:grant}},folders:async()=>granted?[grant]:[],writeText:async(id,p,t)=>{writes.push(p);if(writes.length===1)await new Promise(r=>releaseWrite=r);return{ok:true}},release:async()=>true};
 let backend={available:true,enabled:true,agents:['default'],settings:{enabled:true,agents:['default'],readers:[],titles:true,summary:true,workspace:false},records:[{id:'note-0123456789abcdef0123456789abcdef',task:'t_a',title:'private fixture title',summary:'private fixture content',agent:'default',project:'Studio',event:4,run:3,time:1000,provenance:'completed run',status:'done'}],links:[],imports:[]};
 const a=await start(state([agent('default')]),{files}),endA=stop;
 const button=(app,txt)=>app.root.all(n=>n.tag==='button'&&n.textContent===txt)[0];
 a.root.cls('ohq-tool-brain')[0].fire('click');await a.pending('/agentic-brain').yes(backend);await a.pending('/sync').yes(backend);
 button(a,'Connect Obsidian').fire('click');await settle();const first=a.asked.length;button(a,'Export new notes').fire('click');await answerBrainExport(a,first,backend);assert.equal(writes.length,1);
 const b=await start(state([agent('default')]),{files});
 b.root.cls('ohq-tool-brain')[0].fire('click');await b.pending('/agentic-brain').yes(backend);await b.pending('/sync').yes(backend);
 button(b,'Stop recording').fire('click');await settle();backend={...backend,enabled:false,settings:{...backend.settings,enabled:false},records:[]};
 await b.pending('/settings').yes(backend);assert.match(b.text(),/Enable recording/);
 const prior=a.asked.length;releaseWrite();await answerBrainExport(a,prior,backend);
 assert.equal(writes.length,1,'no undispatched writes after second owner confirmed consent off');
 assert.match(a.text(),/Enable recording/);assert.doesNotMatch(a.text(),/private fixture title/);endA()
})

test('ASTRA export aborts when fresh authorization narrows optional fields or removes exact current evidence',async()=>{
 hermes();
 for(const changed of ['policy','evidence']){
  let granted=false,releaseWrite;const writes=[],grant={id:'fixture',name:'Agentic Brain'};
  const files={requestFolder:async()=>{granted=true;return{ok:true,folder:grant}},folders:async()=>granted?[grant]:[],writeText:async(id,p,t)=>{writes.push({p,t});if(writes.length===1)await new Promise(r=>releaseWrite=r);return{ok:true}},release:async()=>true};
  const data={available:true,enabled:true,agents:['default'],settings:{enabled:true,agents:['default'],readers:[],titles:true,summary:true,workspace:false},records:[{id:'note-0123456789abcdef0123456789abcdef',task:'t_a',title:'private fixture title',summary:'private fixture content',agent:'default',project:'Studio',event:4,run:3,time:1000,provenance:'completed run',status:'done'}],links:[],imports:[]};
  const app=await start(state([agent('default')]),{files});app.root.cls('ohq-tool-brain')[0].fire('click');await app.pending('/agentic-brain').yes(data);await app.pending('/sync').yes(data)
  const button=txt=>app.root.all(n=>n.tag==='button'&&n.textContent===txt)[0];button('Connect Obsidian').fire('click');await settle();const first=app.asked.length;button('Export new notes').fire('click');await answerBrainExport(app,first,data);assert.equal(writes.length,1)
  const next=changed==='policy'?{...data,settings:{...data.settings,summary:false},records:data.records.map(({summary,...r})=>r)}:{...data,records:[]};
  const prior=app.asked.length;releaseWrite();await answerBrainExport(app,prior,next);assert.equal(writes.length,1,changed);assert.match(app.text(),/consent or note evidence changed/);stop?.();stop=null
 }
})


test('ASTRA auto-export also revalidates each file and fails closed if backend evidence is unavailable',async()=>{
 hermes();let releaseWrite;const writes=[],grant={id:'fixture',name:'Agentic Brain'};
 const files={requestFolder:async()=>({ok:true,folder:grant}),folders:async()=>[grant],writeText:async(id,p,t)=>{writes.push(p);if(writes.length===1)await new Promise(r=>releaseWrite=r);return{ok:true}},release:async()=>true};
 const values=new Map([['agentic-brain-obsidian-v1',{id:grant.id,prefix:'',auto:true,done:[]}]]);
 const storage={get:(k,d)=>values.has(k)?values.get(k):d,set:(k,v)=>values.set(k,v)};
 const data={available:true,enabled:true,agents:['default'],settings:{enabled:true,agents:['default'],readers:[],titles:true,summary:false,workspace:false},records:[{id:'note-0123456789abcdef0123456789abcdef',task:'t_a',title:'synthetic private title',agent:'default',project:'Studio',event:4,run:3,time:1000,provenance:'completed run',status:'done'}],links:[],imports:[]};
 const app=await start(state([agent('default')]),{files,storage});app.root.cls('ohq-tool-brain')[0].fire('click');await app.pending('/agentic-brain').yes(data);
 const first=app.asked.length;await app.pending('/sync').yes(data);await answerBrainExport(app,first,data);assert.equal(writes.length,1);
 const prior=app.asked.length;releaseWrite();await settle();const next=app.asked.slice(prior).find(a=>a.path==='/agentic-brain');assert.ok(next,'a fresh check precedes the next auto-export write');
 await next.no('synthetic backend unavailable');await settle();assert.equal(writes.length,1);assert.doesNotMatch(app.text(),/synthetic private title/);assert.match(app.text(),/unavailable/);
})

test('ambient ping pong reverses at the rendered paddle center in every yaw',async()=>{
  const RealDate=Date,day=Math.floor(NOW/86400)*86400;let clock=0
  globalThis.Date=class extends RealDate{constructor(...args){super(...(args.length?args:[(day+clock)*1000]))}}
  try{
    const app=await start(crew(LATER+120));run(400)
    const nums=v=>(v||'').match(/-?[\d.]+/g)?.map(Number)||[]
    const rotate=(x,y,deg)=>{const a=deg*Math.PI/180;return [x*Math.cos(a)-y*Math.sin(a),x*Math.sin(a)+y*Math.cos(a)]}
    const check=()=>{
      const players=app.root.cls('ohq-person').filter(n=>n.attrs['data-pose']==='pong')
      assert.equal(players.length,2)
      const ball=app.root.all(n=>n.attrs['data-office-pong-ball']==='true'&&n.style.display!=='none')[0]
      assert.ok(ball)
      const centers=players.map(n=>{
        const [sx,sy]=nums(n.attrs.transform),flip=n.children[2],body=flip.children.at(-1),p=body.all(x=>x.attrs['data-prop']==='paddle')[0]
        const [px,py,pa]=nums(p.attrs.transform),[bx,by,ba=0]=nums(body.attrs.transform),[f]=nums(flip.attrs.transform)
        const [x,y]=rotate(7,-11,pa),[xx,yy]=rotate(px+x,py+y+45,ba)
        return [sx+f*(bx+xx),sy+by+yy-45]
      })
      assert.ok(Math.min(...centers.map(([x,y])=>Math.hypot(x-Number(ball.attrs.cx),y-Number(ball.attrs.cy))))<.25)
    }
    for(const turn of [null,'Rotate office right','Rotate office left','Rotate office left']){
      if(turn){app.root.all(n=>n.attrs['aria-label']===turn)[0].fire('click');run(400)}
      for(const end of [0,1.1]){clock=end;run(4);check()}
    }
  }finally{globalThis.Date=RealDate}
})

test('seated vector pelvis uses the actually displayed cushion in Low, fallback and loaded raster',async()=>{
  window.matchMedia=()=>({matches:true})
  const app=await start(crew(LATER+120),{storage:{get:(k,d)=>k==='office-visual-quality-v1'?'low':d}});run(3)
  const {W,rows}=floor(9),groups=page.lounge(W,rows).groups
  const {xx,xy,yx,yy}=page.officeProjection(0),iso=([x,y],z=0)=>[46*(xx*x-xy*y),46*(yx*x+yy*y-z)]
  const nums=v=>(v||'').match(/-?[\d.]+/g)?.map(Number)||[]
  // Independently verify every vector seat is the physical cushion center.
  for(const group of groups.filter(g=>g.kind==='tv'||g.kind==='sofa'))for(const spot of group.spots){
    assert.deepEqual(spot.vectorSeat,iso(spot.at,group.kind==='tv'?.55:.56))
  }
  const check=raster=>{
    const seated=app.root.cls('ohq-person').filter(n=>['couch','watching-tv'].includes(n.attrs['data-pose']))
    assert.ok(seated.length>0)
    for(const n of seated){
      const [sx,sy]=nums(n.attrs.transform),group=groups.find(g=>g.spots.some(s=>{const [x,y]=iso(s.at);return Math.hypot(x-sx,y-sy)<.2&&s.artSeat}))
      assert.ok(group);const spot=group.spots.find(s=>{const [x,y]=iso(s.at);return Math.hypot(x-sx,y-sy)<.2})
      const [dx,dy]=nums(n.children[2].attrs.transform),target=raster?spot.artSeat:iso(spot.at,group.kind==='tv'?.55:.56)
      assert.ok(Math.hypot(sx+dx-target[0],sy+dy-26-target[1])<.2)
    }
  }
  check(false)
  const quality=app.root.all(n=>n.attrs['aria-label']==='Office visual quality')[0]
  quality.fire('click');run(3);check(false) // Balanced before the images load
  const frames=app.root.cls('ohq-art-frame').filter(f=>f.all(n=>n.tag==='image'&&['sofa','sofa-low-base'].includes(n.attrs['data-art-key'])).length)
  assert.ok(frames.length>=2)
  for(const frame of frames){for(const img of frame.all(n=>n.tag==='image'))img.fire('load');frame.fire('ohq-art-ready')}
  run(3);check(true)
  quality.fire('click');run(3);check(true) // High remains raster
  quality.fire('click');run(3);check(false) // Low must use the visible drawn cushion even after decode
})

test('ASTRA typing hands track actual vector and raster keyboards across quality, image load/failure and all yaw',async()=>{
  const app=await start(state([agent('a'),agent('b')]),{storage:{get:(k,d)=>k==='office-visual-quality-v1'?'low':d}})
  const nums=v=>(v||'').match(/-?[\d.]+/g)?.map(Number)||[]
  const vector=yaw=>{const {xx,xy,yx,yy}=page.officeProjection(yaw),dx=1.67+.89/2-2.15,dy=.88+.30/2-2.15,z=.88+.025;return [46*(dx*xx-dy*xy),46*(dx*yx+dy*yy-z)]}
  const raster=yaw=>[[-31.70184,-75.96995],[29.73753,-76.09191],[88.26598,-68.76546]][[-18,0,18].indexOf(yaw)]
  const check=(yaw,loaded)=>{
    const people=app.root.cls('ohq-person')
    assert.equal(people.length,2)
    for(const p of people){
      const hands=p.all(n=>n.tag==='ellipse'&&Number(n.attrs.rx)===3.7),flip=p.all(n=>/^matrix\(/.test(n.attrs.transform||''))[0],body=p.all(n=>/^translate\([^)]*\)$/.test(n.attrs.transform||'')&&n.children.length>5)[0]
      const [a,b,c,d,e,f]=nums(flip.attrs.transform),[bx,by]=nums(body.attrs.transform),mid=k=>hands.reduce((a,h)=>a+Number(h.attrs[k]),0)/hands.length
      const x=bx+mid('cx'),y=by+mid('cy'),target=loaded&&loaded.has(p.attrs['data-art-character'])?raster(yaw):vector(yaw)
      assert.ok(Math.hypot(a*x+c*y+e-target[0],b*x+d*y+f-target[1])<5,'visible keyboard yaw '+yaw)
    }
  }
  const quality=app.root.all(n=>n.attrs['aria-label']==='Office visual quality')[0]
  run(30);check(0,null)
  quality.fire('click');run(30);check(0,null) // Balanced before local art decode is still drawn
  for(const [label,yaw] of [[null,0],['Rotate office right',18],['Rotate office left',0],['Rotate office left',-18]]){
    if(label){app.root.all(n=>n.attrs['aria-label']===label)[0].fire('click');run(30)}
    check(yaw,null)
    const frames=app.root.cls('ohq-desk').map(d=>d.cls('ohq-art-frame')[0])
    for(const img of frames[0].all(n=>n.tag==='image'))img.fire('load')
    for(const img of frames[1].all(n=>n.tag==='image'))img.fire('error')
    run(30);check(yaw,new Set(['0'])) // one local raster loaded; other desk stays vector
  }
  quality.fire('click');run(30);check(-18,new Set(['0'])) // High
  quality.fire('click');run(30);check(-18,null) // Low after image load still draws vector
})

test('SOL reference vault export preserves line breaks as inert literal text',()=>{
 const source='# Head\r\n\r\n- line\n![[private-note]]\n![remote](https://example.invalid/image.png)\n<img src="https://example.invalid/pixel">\n\`\`\`\nend'
 const data={records:[],links:[],imports:[{id:'import-0123456789abcdef0123456789abcdef',title:'Fixture',text:source}]}
 const f=page.brainExportFiles(data).find(f=>f.name.startsWith('ahq-reference-'));assert.ok(f)
 for(const line of source.split(/\r\n|\n/))assert.ok(f.text.includes('\n    '+line+'\n'),JSON.stringify(line))
 assert.ok(f.text.includes('\n    # Head\n    \n    - line\n'));assert.doesNotMatch(f.text,/^\s{0,3}!\[\[/m);assert.doesNotMatch(f.text,/^\s{0,3}<img/m)
})

test('SOL enabling auto-export immediately exports pre-existing pending notes with fresh consent',async()=>{
 hermes();let granted=false;const writes=[],grant={id:'g',name:'Agentic Brain'}
 const files={requestFolder:async()=>{granted=true;return{ok:true,folder:grant}},folders:async()=>granted?[grant]:[],writeText:async(id,p,t,o)=>{writes.push({id,p,t,o});return{ok:true}},release:async()=>true}
 const data={available:true,enabled:true,agents:['default'],settings:{enabled:true,agents:['default'],readers:[],titles:true},records:[{id:'note-0123456789abcdef0123456789abcdef',task:'t_a',title:'Fixture',agent:'default',project:'Studio'}],links:[],imports:[]}
 const app=await start(state([agent('default')]),{files});app.root.cls('ohq-tool-brain')[0].fire('click');await app.pending('/agentic-brain').yes(data);await app.pending('/sync').yes(data)
 const button=txt=>app.root.all(n=>n.tag==='button'&&n.textContent===txt)[0]
 button('Connect Obsidian').fire('click');await settle();assert.equal(writes.length,0)
 const at=app.asked.length;button('Auto-export off').fire('click');await answerBrainExport(app,at,data)
 assert.equal(writes.length,page.brainExportFiles(data).length);assert.ok(writes.every(w=>w.o.exclusive===true))
})
test('SOL confirmed selected import exports immediately when opted in and manual export works otherwise',async()=>{
 hermes()
 for(const auto of [true,false]){
  let released=0;const writes=[],vault={id:'vault',name:'Agentic Brain'},src={id:'source',name:'Notes'},saved=new Map([['agentic-brain-obsidian-v1',{id:vault.id,prefix:'',auto,done:[]}]])
  const files={requestFolder:async()=>({ok:true,folder:src}),folders:async()=>[vault,src],readText:async(id,p)=>{assert.equal(id,src.id);assert.equal(p,'fixture.md');return{ok:true,text:'# One\n\n- Two'}},writeText:async(id,p,t,o)=>{assert.equal(id,vault.id);assert.ok(o.exclusive);writes.push({p,t});return{ok:true}},release:async(id)=>{assert.equal(id,src.id);released++;return true}}
  const storage={get:(k,d)=>saved.has(k)?saved.get(k):d,set:(k,v)=>saved.set(k,v)}
  const data={available:true,enabled:true,agents:['default'],settings:{enabled:true,agents:['default'],readers:[]},records:[],links:[],imports:[]}
  const app=await start(state([agent('default')]),{files,storage});app.root.cls('ohq-tool-brain')[0].fire('click');await app.pending('/agentic-brain').yes(data);await app.pending('/sync').yes(data)
  const button=txt=>app.root.all(n=>n.tag==='button'&&n.textContent===txt)[0]
  button('Choose note folder').fire('click');await settle()
  app.root.all(n=>n.attrs['aria-label']==='Exact relative Markdown filename')[0].value='fixture.md';button('Read selected note').fire('click');await settle()
  button('Import selected copy').fire('click');await settle();const post=app.pending('/import'),at=app.asked.length
  const next={...data,imports:[{id:'import-0123456789abcdef0123456789abcdef',title:'fixture',text:'# One\n\n- Two'}]}
  await post.yes(next);await answerBrainExport(app,at,next);assert.equal(released,1)
  if(!auto){assert.equal(writes.length,0);const before=app.asked.length;button('Export new notes').fire('click');await answerBrainExport(app,before,next)}
  assert.equal(writes.length,1);assert.ok(writes[0].p.startsWith('ahq-reference-'));stop?.();stop=null
 }
})

test('SOL confirmed import coalesces one auto-export behind an in-flight batch',async()=>{
 hermes();let picks=0,releaseWrite;const writes=[],vault={id:'vault',name:'Agentic Brain'},source={id:'source',name:'Notes'}
 const files={requestFolder:async()=>({ok:true,folder:++picks===1?vault:source}),folders:async()=>[vault,source],
  readText:async(id,p)=>{assert.equal(id,source.id);return{ok:true,text:'second note'}},
  writeText:async(id,p,t,o)=>{assert.equal(id,vault.id);assert.equal(o.exclusive,true);writes.push({p,t});if(writes.length===1)await new Promise(r=>releaseWrite=r);return{ok:true}},release:async()=>true}
 const a={id:'import-0123456789abcdef0123456789abcdef',title:'First',text:'first note'},b={id:'import-abcdef0123456789abcdef0123456789',title:'Second',text:'second note'}
 const data={available:true,enabled:true,agents:['default'],settings:{enabled:true,agents:['default'],readers:[]},records:[],links:[],imports:[a]},next={...data,imports:[a,b]}
 const app=await start(state([agent('default')]),{files});app.root.cls('ohq-tool-brain')[0].fire('click');await app.pending('/agentic-brain').yes(data);await app.pending('/sync').yes(data)
 const button=txt=>app.root.all(n=>n.tag==='button'&&n.textContent===txt)[0]
 button('Connect Obsidian').fire('click');await settle();const at=app.asked.length;button('Auto-export off').fire('click');await answerBrainExport(app,at,data);assert.equal(writes.length,1)
 button('Choose note folder').fire('click');await settle();app.root.all(n=>n.attrs['aria-label']==='Exact relative Markdown filename')[0].value='second.md';button('Read selected note').fire('click');await settle()
 button('Import selected copy').fire('click');await app.pending('/import').yes(next);assert.equal(writes.length,1)
 const prior=app.asked.length;releaseWrite();await answerBrainExport(app,prior,next);assert.equal(writes.length,2)
 assert.equal(new Set(writes.map(w=>w.p)).size,2);assert.ok(writes.some(w=>w.t.includes('second note')))
 const count=app.asked.length;await settle();assert.equal(app.asked.length,count)
})

test('ASTRA newly enabled auto-export can be turned off during an in-flight write',async()=>{
 hermes();let releaseWrite;const writes=[],grant={id:'vault',name:'Agentic Brain'}
 const files={requestFolder:async()=>({ok:true,folder:grant}),folders:async()=>[grant],
  writeText:async(id,p,t,o)=>{writes.push(p);if(writes.length===1)await new Promise(r=>releaseWrite=r);return{ok:true}},release:async()=>true}
 const data={available:true,enabled:true,agents:['default'],settings:{enabled:true,agents:['default'],readers:[]},records:[{id:'note-0123456789abcdef0123456789abcdef',task:'t_a',title:'Fixture',agent:'default',project:'Studio'}],links:[],imports:[]}
 const app=await start(state([agent('default')]),{files});app.root.cls('ohq-tool-brain')[0].fire('click');await app.pending('/agentic-brain').yes(data);await app.pending('/sync').yes(data)
 const button=txt=>app.root.all(n=>n.tag==='button'&&n.textContent===txt)[0]
 button('Connect Obsidian').fire('click');await settle();const at=app.asked.length;button('Auto-export off').fire('click');await answerBrainExport(app,at,data);assert.equal(writes.length,1)
 button('Auto-export on').fire('click');await settle()
 const prior=app.asked.length;releaseWrite();await answerBrainExport(app,prior,data)
 assert.equal(writes.length,1,'disabling automatic export must stop undispatched writes')
 assert.ok(button('Auto-export off'))
})
test('ASTRA queued automatic export cannot retry a stopped authorization batch',async()=>{
 hermes();let picks=0,releaseWrite;const writes=[],vault={id:'vault',name:'Agentic Brain'},source={id:'source',name:'Notes'}
 const files={requestFolder:async()=>({ok:true,folder:++picks===1?vault:source}),folders:async()=>[vault,source],readText:async()=>({ok:true,text:'new note'}),
 writeText:async(id,p,t,o)=>{writes.push(p);if(writes.length===1)await new Promise(r=>releaseWrite=r);return{ok:true}},release:async()=>true}
 const data={available:true,enabled:true,agents:['default'],settings:{enabled:true,agents:['default'],readers:[],titles:true},records:[{id:'note-0123456789abcdef0123456789abcdef',task:'t_a',title:'private title',agent:'default',project:'Studio'}],links:[],imports:[]}
 const next={...data,imports:[{id:'import-abcdef0123456789abcdef0123456789',title:'Second',text:'new note'}]}
 const narrowed={...next,settings:{...next.settings,titles:false},records:next.records.map(({title,...r})=>r)}
 const app=await start(state([agent('default')]),{files});app.root.cls('ohq-tool-brain')[0].fire('click');await app.pending('/agentic-brain').yes(data);await app.pending('/sync').yes(data)
 const button=txt=>app.root.all(n=>n.tag==='button'&&n.textContent===txt)[0]
 button('Connect Obsidian').fire('click');await settle();const at=app.asked.length;button('Auto-export off').fire('click');await answerBrainExport(app,at,data);assert.equal(writes.length,1)
 button('Choose note folder').fire('click');await settle();app.root.all(n=>n.attrs['aria-label']==='Exact relative Markdown filename')[0].value='second.md';button('Read selected note').fire('click');await settle()
 button('Import selected copy').fire('click');await app.pending('/import').yes(next);assert.equal(writes.length,1)
 const prior=app.asked.length;releaseWrite();await answerBrainExport(app,prior,narrowed)
 assert.equal(writes.length,1,'changed policy stops queued export as well as current batch')
 assert.match(app.text(),/consent or note evidence changed/)
})

test('ASTRA shared storage auto-off in a peer owner window stops current auto batch',async()=>{
 hermes();let releaseWrite;const writes=[],vault={id:'vault',name:'Agentic Brain'},key='agentic-brain-obsidian-v1'
 const values=new Map(),storage={get:(k,d)=>values.has(k)?JSON.parse(JSON.stringify(values.get(k))):d,set:(k,v)=>values.set(k,JSON.parse(JSON.stringify(v)))}
 const files={requestFolder:async()=>({ok:true,folder:vault}),folders:async()=>[vault],writeText:async(id,p,t,o)=>{writes.push(p);if(writes.length===1)await new Promise(r=>releaseWrite=r);return{ok:true}},release:async()=>true}
 const data={available:true,enabled:true,agents:['default'],settings:{enabled:true,agents:['default'],readers:[]},records:[{id:'note-0123456789abcdef0123456789abcdef',task:'t_a',title:'Fixture',agent:'default',project:'Studio'}],links:[],imports:[]}
 const a=await start(state([agent('default')]),{files,storage}),endA=stop
 const button=(app,txt)=>app.root.all(n=>n.tag==='button'&&n.textContent===txt)[0]
 a.root.cls('ohq-tool-brain')[0].fire('click');await a.pending('/agentic-brain').yes(data);await a.pending('/sync').yes(data)
 button(a,'Connect Obsidian').fire('click');await settle();const at=a.asked.length;button(a,'Auto-export off').fire('click');await answerBrainExport(a,at,data);assert.equal(writes.length,1)
 const b=await start(state([agent('default')]),{files,storage});b.root.cls('ohq-tool-brain')[0].fire('click');await b.pending('/agentic-brain').yes(data)
 // Peer sees the persisted on-state, turns off before its own pending sync responds.
 assert.ok(button(b,'Auto-export on'));button(b,'Auto-export on').fire('click');await settle();assert.equal(storage.get(key,null).auto,false)
 await b.pending('/sync').yes(data);await settle();assert.equal(writes.length,1)
 const prior=a.asked.length;releaseWrite();await answerBrainExport(a,prior,data)
 assert.equal(writes.length,1,'same-origin peer auto-off must prevent further undispatched automatic writes')
 assert.equal(storage.get(key,null).auto,false,'older writer must not overwrite peer off preference')
 endA()
})

test('SOL peer auto-off does not stop an explicit manual export or revive automatic permission',async()=>{
 hermes();let releaseWrite;const writes=[],vault={id:'v',name:'Agentic Brain'},key='agentic-brain-obsidian-v1'
 const values=new Map([[key,{id:vault.id,prefix:'',auto:true,done:[]}]]),storage={get:(k,d)=>values.has(k)?JSON.parse(JSON.stringify(values.get(k))):d,set:(k,v)=>values.set(k,JSON.parse(JSON.stringify(v)))}
 const files={requestFolder:async()=>({ok:true,folder:vault}),folders:async()=>[vault],writeText:async(id,p,t,o)=>{assert.ok(o.exclusive);writes.push(p);if(writes.length===1)await new Promise(r=>releaseWrite=r);return{ok:true}},release:async()=>true}
 const data={available:true,enabled:true,agents:['default'],settings:{enabled:true,agents:['default'],readers:[]},records:[{id:'note-0123456789abcdef0123456789abcdef',task:'t_a',title:'Fixture',agent:'default',project:'Studio'}],links:[],imports:[]}
 const a=await start(state([agent('default')]),{files,storage}),endA=stop
 const button=(app,txt)=>app.root.all(n=>n.tag==='button'&&n.textContent===txt)[0]
 a.root.cls('ohq-tool-brain')[0].fire('click');const empty={...data,records:[]};await a.pending('/agentic-brain').yes(empty)
 // Open with no pending notes; then explicitly export the now-available records.
 await a.pending('/sync').yes(empty);assert.equal(writes.length,0)
 const at=a.asked.length;button(a,'Export new notes').fire('click');await answerBrainExport(a,at,data);assert.equal(writes.length,1)
 // Another window's current preference is OFF; pending manual writes remain authorized.
 storage.set(key,{...storage.get(key,null),auto:false})
 const prior=a.asked.length;releaseWrite();await answerBrainExport(a,prior,data)
 assert.equal(writes.length,page.brainExportFiles(data).length);assert.equal(storage.get(key,null).auto,false)
 const n=writes.length;const next=a.asked.length;button(a,'Export new notes').fire('click');await answerBrainExport(a,next,data);assert.equal(writes.length,n)
 endA()
})
test('SOL a peer-disconnected or replaced local connection cannot be revived by an old batch',async()=>{
 hermes();
 for(const replacement of [null,{id:'new-folder',prefix:'',auto:false,done:[]}]){
  let releaseWrite;const writes=[],vault={id:'old-folder',name:'Agentic Brain'},key='agentic-brain-obsidian-v1'
  const values=new Map(),storage={get:(k,d)=>values.has(k)?JSON.parse(JSON.stringify(values.get(k))):d,set:(k,v)=>values.set(k,JSON.parse(JSON.stringify(v)))}
  const files={requestFolder:async()=>({ok:true,folder:vault}),folders:async()=>[vault],writeText:async(id,p,t,o)=>{assert.ok(o.exclusive);writes.push(p);if(writes.length===1)await new Promise(r=>releaseWrite=r);return{ok:true}},release:async()=>true}
  const data={available:true,enabled:true,agents:['default'],settings:{enabled:true,agents:['default'],readers:[]},records:[{id:'note-0123456789abcdef0123456789abcdef',task:'t_a',title:'Fixture',agent:'default',project:'Studio'}],links:[],imports:[]}
  const a=await start(state([agent('default')]),{files,storage}),endA=stop
  const button=txt=>a.root.all(n=>n.tag==='button'&&n.textContent===txt)[0]
  a.root.cls('ohq-tool-brain')[0].fire('click');await a.pending('/agentic-brain').yes(data);await a.pending('/sync').yes(data)
  button('Connect Obsidian').fire('click');await settle();const at=a.asked.length;button('Auto-export off').fire('click');await answerBrainExport(a,at,data);assert.equal(writes.length,1)
  storage.set(key,replacement);const prior=a.asked.length;releaseWrite();await answerBrainExport(a,prior,data)
  assert.equal(writes.length,1);assert.deepEqual(storage.get(key,null),replacement)
  assert.match(a.text(),/connection changed|not confirmed/i)
  const next=a.asked.length;button('Export new notes')?.fire('click');await answerBrainExport(a,next,data);assert.equal(writes.length,1)
  endA();stop=null
 }
})

test('SOL persisted receipts preserve legacy names and skip completed files after reopening',async()=>{
 hermes();const writes=[],vault={id:'vault',name:'Agentic Brain'},key='agentic-brain-obsidian-v1'
 const data={available:true,enabled:true,agents:['default'],settings:{enabled:true,agents:['default'],readers:[]},records:[{id:'note-0123456789abcdef0123456789abcdef',task:'t_a',title:'Fixture',agent:'default',project:'Studio'}],links:[],imports:[]}
 const expected=page.brainExportFiles(data).map(f=>f.name),values=new Map([[key,{id:vault.id,prefix:'',auto:false,done:[expected[0]]}]])
 const storage={get:(k,d)=>values.has(k)?JSON.parse(JSON.stringify(values.get(k))):d,set:(k,v)=>values.set(k,JSON.parse(JSON.stringify(v)))}
 const files={requestFolder:async()=>({ok:true,folder:vault}),folders:async()=>[vault],writeText:async(id,p,t,o)=>{assert.ok(o.exclusive);writes.push(p);return{ok:true}},release:async()=>true}
 for(const reopened of [false,true]){
  const a=await start(state([agent('default')]),{files,storage})
  a.root.cls('ohq-tool-brain')[0].fire('click');await a.pending('/agentic-brain').yes(data);await a.pending('/sync').yes(data)
  const at=a.asked.length;a.root.all(n=>n.tag==='button'&&n.textContent==='Export new notes')[0].fire('click');await answerBrainExport(a,at,data)
  assert.deepEqual(writes,expected.slice(1));assert.equal(storage.get(key,null).auto,false)
  stop?.();stop=null
 }
})
