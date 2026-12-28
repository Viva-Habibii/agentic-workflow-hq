// Runs the website copy of the product office with made-up agents.
import { mountOffice } from './plugin.js'

// The office reads prefers-reduced-motion through matchMedia. Hand it one we can also switch,
// so "Pause motion" uses the product's own still mode.
const real = window.matchMedia.bind(window), QUERY = '(prefers-reduced-motion: reduce)'
const os = real(QUERY), calm = new EventTarget()
let held = false
Object.defineProperty(calm, 'matches', { get: () => held || os.matches })
const tell = () => calm.dispatchEvent(Object.assign(new Event('change'), { matches: calm.matches }))
os.addEventListener('change', tell)
window.matchMedia = q => q === QUERY ? calm : real(q)

const T = (input, output, calls) => ({ input, output, calls })
const agent = (profile, name, status, activity = '', tokens = T(0, 0, 0), more = {}) => ({ profile, name, status, activity, tokens, steps: null, attention: {}, ...more })
export const CAST = {
  full: () => [
    agent("orchestrator", "Orchestrator", "working", "Planning HQ-104", T(18400, 2100, 6), {steps:{done:2,total:5}}),
    agent("architect", "Architect", "working", "Mapping view boundaries", T(9800, 700, 3)),
    agent("designer", "Designer", "idle", "", T(0, 0, 0)),
    agent("builder", "Builder", "working", "Running tests", T(41200, 3900, 11), {steps:{done:2,total:5}}),
    agent("verifier", "Verifier", "blocked", "", T(22600, 1400, 7), {attention:{waiting:1}}),
    agent("researcher", "Researcher", "away", "", T(0, 0, 0)),
  ],
}

const STEPS = {
 orchestrator: [['Define the task','completed'],['Assign roles','completed'],['Review progress','in_progress'],['Resolve questions','pending'],['Report outcome','pending']],
 builder: [['Read the plan','completed'],['Implement the change','completed'],['Run tests','in_progress'],['Check the result','pending'],['Send evidence','pending']],
}
for(const key in STEPS)STEPS[key]=STEPS[key].map(([text,status])=>({text,status}))
// All records below are authored fictional demo data. Nothing reads the host filesystem or account.
const sample=(kind,head,text)=>({kind,head,text})
const tool=(head,text)=>sample('tool',head,text)
const result=text=>sample('result','',text)
const ask=text=>sample('ask','',text)
const LOG = {
 orchestrator: [
   ask('Coordinate HQ-104: make the release site easier to navigate.'),
   tool('Running a command','node scripts/check-workflow.mjs --demo'),
   result('Example task HQ-104\n6 roles assigned\n2 handoffs received\nVerification pending'),
   tool('Editing a file','examples/release-plan.md\n# Release-site update\n- Define the scope\n- Review the layout\n- Verify keyboard navigation\n- Summarize the evidence'),
   result('Example plan ready for handoff.'),
   sample('say','Coordination notes','HQ-104 — example status\nResearch and design reviewed.\nBuilder is running tests.\nVerifier needs an owner decision.\nNext: collect the result, then report.'),
 ],
 architect: [ask('Plan the approach for HQ-104.'),tool('Running a command','node scripts/check-layout.mjs'),result('Navigation structure: 3 regions\nReview keyboard order next.'),tool('Writing a file','examples/layout-plan.md\n# Layout proposal\nHeader, team overview, workflow.\nUse responsive content widths.'),sample('say','Design notes','Review the handoff with Designer.')],
 builder: [ask('Implement and test HQ-104.'),tool('Editing a file','examples/site-nav.js\nconst sections = ["team", "workflow"];\nexport function links() { return sections; }'),result('Example file prepared.'),tool('Running a command','node --test examples/navigation.test.js'),result('Demo output: 4 tests passed\nChecking compact layout next.')],
 verifier: [ask('Verify the example HQ-104 handoff.'),tool('Running a command','node --test examples/handoff.test.js'),result('Example checks: 3 passed\nOwner input pending.'),tool('Reading a file','examples/verification.md\n# Handoff evidence\n- Desk navigation checked\n- Keyboard path checked\n- Decision needed: final copy'),sample('say','Verification notes','Await owner decision on the example heading.')],
 designer: [ask('Shape the HQ-104 interface.'),tool('Writing a file','examples/design-notes.md\n# Visual direction\nWarm neutral tones.\nClear status labels.'),result('Example direction ready.')],
 researcher: [ask('Collect references for HQ-104.'),tool('Reading a file','examples/reference-notes.md\n# Example reference notes\nCompare status visibility and keyboard navigation.'),result('Example references gathered.')],
}
const LABELS={orchestrator:'Workflow coordinator',architect:'Architecture and planning',designer:'Interface design',builder:'Implementation and testing',verifier:'Independent verification',researcher:'Reference research'}
const JOB=[
 ['orchestrator','Define release-site task','running'],
 ['architect','Plan UI boundaries','done'],
 ['researcher','Gather reference notes','done'],
 ['designer','Prepare visual direction','done'],
 ['builder','Implement and test','running'],
 ['verifier','Verify the build','blocked']
]

export function office(root, agents, round = 10) {
  let repaint = null
  const kept = new Map([['office-tour-v1', true], ['ping-pong-tips', true], ['office-visual-quality-v1', 'balanced']])
  const sum = k => agents.reduce((n, a) => n + a.tokens[k], 0)
  // `now` only picks who rests where: round = floor(now / 120). Held constant so the choreography repeats.
  const state = () => ({ version: '1.0.0', privacy: 1, now: round * 120, manage: [], full: agents.map(a => a.profile), recap: false, workflow: false,
    today: { input: sum('input'), output: sum('output'), cached: 0, calls: sum('calls') }, agents: structuredClone(agents) })
  const desk = who => {
    const a = agents.find(x => x.profile === who), now = Date.now() / 1000, log = LOG[who] || []
    const linked=JOB.map(([assignee,title,status],i)=>({id:'demo-HQ-104-'+(i+1),assignee,title,status,current:assignee===who}))
    const waiting=a.attention.waiting?[{kind:'waiting',question:'Approve the example release-site heading before final review.'}]:[]
    return { privacy: 1, full: true, now, note: '', problems: [], branches: false, role: LABELS[who]+' (fictional demo)', taskStarted:now-380,
      agent: { profile: a.profile, name: a.name, status: a.status }, attention: { rows: waiting },
      session: { key: who, title: 'HQ-104 · Example session', model: 'Demo model', tokens: { ...a.tokens, cached: 0, reasoning: 0, cost: 0 }, rounds: [] },
      sessions: [], todos: a.steps ? (STEPS[who]||[]) : [], chain: { cards: linked, branches: false, more: false }, progress: null, rounds: { items: [], total: 0 },
      feed: log.map((e, i) => ({ ...e, t: now - (log.length - i) * 20 })) }
  }
  const answer = path => path === '/state' ? Promise.resolve(state())
    : path.startsWith('/desk/') ? Promise.resolve(desk(decodeURIComponent(path.slice(6).split('?')[0])))
    : Promise.reject(new Error('not on the website'))
  const ctx = {
    storage: { get: (k, d) => kept.has(k) ? kept.get(k) : d, set: (k, v) => kept.set(k, v) },
    rest: answer,
    onEvent: (name, fn) => { repaint = fn; return () => { repaint = null } },
  }
  const playing = () => !!root.querySelector('.ohq-game')
  const dialog = e => e.target.closest?.('.ohq-veil')
  // Page scroll wins over the product's wheel zoom and drag-to-turn, except in a game or an open computer.
  root.addEventListener('wheel', e => { if (!dialog(e)) e.stopPropagation() }, { capture: true })
  root.addEventListener('pointerdown', e => { if (!playing() && !dialog(e)) e.stopPropagation() }, { capture: true })
  // The TV would open third-party players: it stays a picture here.
  const quiet = () => { for (const n of root.querySelectorAll('[aria-label="Office TV"]')) { n.setAttribute('tabindex', '-1'); n.setAttribute('aria-hidden', 'true'); n.style.pointerEvents = 'none' } }
  const explain=()=>{
    quiet()
    const bar=root.querySelector('.ohq-pc .ohq-bar')
    if(!bar)return
    const kan=bar.querySelector('.ohq-kan')
    if(kan&&!kan.dataset.demo){kan.dataset.demo='true';kan.title='Native Kanban is only available in Hermes; this local website has a fictional board scenario.'}
    const picker=bar.querySelector('select')
    if(picker&&!picker.dataset.demo){picker.dataset.demo='true';picker.title='Fictional demo session; no account is connected.'}
  }
  new MutationObserver(explain).observe(root, { childList: true, subtree: true })
  const unmount = mountOffice(root, ctx)
  return {
    busy: () => playing() || !!root.querySelector('.ohq-pc'),
    set(changes) { for (const [who, change] of Object.entries(changes)) Object.assign(agents.find(a => a.profile === who), structuredClone(change)); repaint?.() },
    hold(on) { held = on; root.classList.toggle('held', on); tell() },
    get still() { return calm.matches }, unmount, agents,
  }
}
