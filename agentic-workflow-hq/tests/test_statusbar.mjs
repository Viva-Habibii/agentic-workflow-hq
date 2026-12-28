// Drive the actual plugin registration and its native data item's detail component.
// The host, JSX and React subscription are small stand-ins; no Hermes account or UI changes.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { afterEach, test } from 'node:test'

function atom(initial) {
  let value = initial
  const listeners = new Set()
  return {
    get: () => value, set(v) { value = v; for (const f of listeners) f(v) },
    listen(f) { listeners.add(f); return () => listeners.delete(f) }, listeners,
  }
}

const owner = (profile = 'default', connectionId = 'local') => ({ connectionId, profile })
let mounted, subscribe
const host = globalThis.testStatusHost = { navigate(path) { mounted.push(path) } }
globalThis.testStatusReact = (sub, get) => { subscribe = sub; return get() }
const source = readFileSync(new URL('../desktop/plugin.js', import.meta.url), 'utf8')
  .replace("from '@hermes/plugin-sdk'", `from 'data:text/javascript,export const ROUTES_AREA="routes",SIDEBAR_NAV_AREA="nav",PALETTE_AREA="palette",host=globalThis.testStatusHost'`)
  .replace("from 'react/jsx-runtime'", `from 'data:text/javascript,export const jsx=(type,props)=>({type,props})'`)
  .replace("from 'react'", `from 'data:text/javascript,export const useRef=()=>{},useEffect=()=>{},useSyncExternalStore=globalThis.testStatusReact'`)
const { default: plugin } = await import('data:text/javascript;base64,' + Buffer.from(source).toString('base64'))
const version = source.match(/VERSION = '([^']+)'/)[1]
const settle = async () => { for (let n = 0; n < 10; n++) await null }

const real = Object.fromEntries(['setTimeout', 'clearTimeout', 'performance', 'document', 'window'].map((key) => [key, globalThis[key]]))
afterEach(() => { for (const [key, val] of Object.entries(real)) {
  if (val === undefined) delete globalThis[key]
  else globalThis[key] = val
} })

function open() {
  let now = 0
  const timers = new Set()
  globalThis.performance = { now: () => now }
  globalThis.setTimeout = (fn, ms) => { const timer = { fn, when: now + ms }; timers.add(timer); return timer }
  globalThis.clearTimeout = (timer) => timers.delete(timer)
  globalThis.document = Object.assign(new EventTarget(), { hidden: false })
  globalThis.window = new EventTarget()
  mounted = []
  host.state = {
    gateway: atom('open'), connectionId: atom('local'), gatewayProfile: atom('default'), focusedSessionOwner: atom(owner()),
  }
  const regs = [], calls = [], dispose = [], events = new Map()
  plugin.register({
    register: (r) => regs.push(r), onDispose: (f) => dispose.push(f),
    onEvent: (name, fn) => events.set(name, fn),
    rest(path, opts) {
      return new Promise((resolve, reject) => calls.push({
        path, opts, answer: (working) => resolve({ version, working }), raw: resolve, reject,
      }))
    },
  })
  const reg = regs.find((r) => r.area === 'statusBar.right')
  const detail = () => reg.data.detail.type(reg.data.detail.props)
  const read = () => {
    const [visible, sr] = detail().props.children
    return { value: visible.props.children[1], green: !!visible.props.children[0], words: sr.props.children }
  }
  const mount = (fn = () => {}) => { detail(); return subscribe(fn) }
  return {
    regs, reg, read, mount, calls, timers, dispose: () => dispose.forEach(f => f()),
    clicks: mounted, state: host.state, settings: () => events.get('plugin.agentic-workflow-hq.settings.changed')(),
    hide(value) { document.hidden = value; document.dispatchEvent(new Event('visibilitychange')) },
    async tick(ms) {
      await settle()
      const end = now + ms
      for (;;) {
        const first = [...timers].sort((a, b) => a.when - b.when)[0]
        if (!first || first.when > end) break
        now = first.when
        timers.delete(first)
        first.fn()
        await settle()
      }
      now = end
    },
  }
}

const unavailable = { value: '?', green: false, words: ', Working-agent count unavailable' }
const known = (n) => ({ value: n, green: n > 0, words: `, ${n === 1 ? '1 agent' : `${n} agents`} working` })

test('existing native button: identity, toggle, open-HQ action, text and green on a positive count', async () => {
  const app = open()
  assert.equal(app.reg.id, 'status')
  assert.equal(app.reg.data.id, 'agentic-workflow-hq')
  assert.equal(app.reg.data.toggleLabel, 'Agentic Workflow Headquarters')
  assert.equal(app.reg.data.label, 'Agentic Workflow HQ')
  assert.equal(app.reg.data.variant, 'action')
  assert.equal(app.reg.render, undefined)
  assert.equal(app.calls.length, 0)
  assert.equal(app.regs.filter(r => r.area.startsWith('statusBar')).length, 1)
  app.mount()
  assert.equal(app.calls[0].path, '/working-count')
  assert.equal(app.calls[0].opts.timeoutMs, 4000)
  assert.deepEqual(app.read(), unavailable)
  app.calls[0].answer(2)
  await settle()
  assert.deepEqual(app.read(), known(2))
  assert.deepEqual(app.clicks, [])  // requests and paints before opening HQ
  app.reg.data.onSelect()
  assert.deepEqual(app.clicks, ['/agentic-workflow-hq'])
  await app.tick(5000)
  app.calls[1].answer(0)
  await settle()
  assert.deepEqual(app.read(), known(0))
  app.dispose()
})

test('scope is fenced by owner, connection, online state and settings; stale in-flight replies do not paint', async () => {
  const app = open()
  app.mount()
  app.state.focusedSessionOwner.set(owner('reviewer', 'another-machine'))
  app.calls[0].answer(12)
  await app.tick(0)
  assert.deepEqual(app.read(), unavailable)
  assert.equal(app.calls.length, 2)
  app.calls[1].answer(1)
  await settle()
  assert.deepEqual(app.read(), known(1))
  app.settings()
  assert.deepEqual(app.read(), unavailable)
  app.state.gateway.set('idle')
  app.calls[2].answer(1)
  await app.tick(60000)
  assert.deepEqual(app.read(), unavailable)
  assert.equal(app.calls.length, 3)
  // An unresolved/ambiguous focus must not make a REST request to the ambient route.
  app.state.focusedSessionOwner.set(null)
  app.state.gateway.set('open')
  assert.equal(app.calls.length, 3)
  app.state.focusedSessionOwner.set(owner())
  assert.equal(app.calls.length, 4)
  app.calls[3].answer(0)
  await settle()
  assert.deepEqual(app.read(), known(0))
  app.dispose()
})

test('transient failures back off; hidden windows and unmounted chips stop polling', async () => {
  const app = open()
  const detachA = app.mount()
  const detachB = app.mount()
  assert.equal(app.calls.length, 1)
  detachA()
  app.calls[0].answer(1)
  await settle()
  app.hide(true)
  assert.deepEqual(app.read(), unavailable)
  await app.tick(60000)
  assert.equal(app.calls.length, 1)
  app.hide(false)
  app.calls[1].reject(new Error('test offline'))
  await settle()
  await app.tick(9999)
  assert.equal(app.calls.length, 2)
  await app.tick(1)
  app.calls[2].raw({ version: 'old', working: 9 })
  await settle()
  await app.tick(19999)
  assert.equal(app.calls.length, 3)
  await app.tick(1)
  assert.equal(app.calls.length, 4)
  detachB()
  assert.equal(app.timers.size, 0)
  app.calls[3].answer(7)
  await app.tick(60000)
  assert.equal(app.calls.length, 4)
  assert.deepEqual(app.read(), unavailable)
  assert.ok(Object.values(app.state).every((a) => !a.listeners.size))
  app.dispose()
})

test('a slow request drops the last count, does not pile up, and cannot paint after the deadline or disposal', async () => {
  const app = open()
  app.mount()
  app.calls[0].answer(2)
  await settle()
  await app.tick(5000)
  assert.deepEqual(app.read(), known(2))
  await app.tick(4000)
  assert.deepEqual(app.read(), unavailable)
  await app.tick(65000)
  assert.equal(app.calls.length, 2)
  app.calls[1].answer(2)
  await settle()
  assert.deepEqual(app.read(), unavailable)
  await app.tick(10000)
  app.calls[2].answer(null)
  await settle()
  assert.deepEqual(app.read(), unavailable)
  await app.tick(20000)
  app.dispose()
  app.calls[3].answer(20)
  app.state.gateway.set('open')
  await app.tick(60000)
  assert.deepEqual(app.read(), unavailable)
  assert.equal(app.calls.length, 4)
  assert.equal(app.timers.size, 0)
})
