// Renders ApprovalRadar through a hook-ordered React stub and asserts the tree:
// pill copy, the "nothing to show" cases, row order, and the row contents.
//
// Run: node test/render.mjs
import { readFileSync } from 'node:fs'
import vm from 'node:vm'

const source = readFileSync(new URL('../client.js', import.meta.url), 'utf8')

const failures = []
function check(label, actual, expected) {
  const ok = JSON.stringify(actual) === JSON.stringify(expected)
  if (!ok) failures.push(`${label}\n  expected: ${JSON.stringify(expected)}\n  actual:   ${JSON.stringify(actual)}`)
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${label}`)
}

const documentStub = {
  head: { querySelector: () => null, appendChild: () => {}, children: [] },
  title: 'DeepSeek Harness',
  createElement: tag => ({ tag, id: '', textContent: '', isConnected: true, remove() {} }),
  getElementById: () => null,
  querySelector: () => null,
  activeElement: null,
}

const storage = makeStorage()

const sandbox = {
  window: {
    __ModuleLoader__: { load({ factory }) { sandbox.__exports = factory(name => {
      if (name !== 'react') throw new Error(`unexpected require: ${name}`)
      return ReactStub
    }) } },
    addEventListener: () => {},
    removeEventListener: () => {},
  },
  document: documentStub,
  MutationObserver: class { observe() {} disconnect() {} },
  localStorage: storage,
  requestAnimationFrame: () => 0,
  setTimeout,
  Date,
  console,
}

/** Minimal `localStorage`. */
function makeStorage() {
  const map = new Map()
  return {
    getItem: key => (map.has(key) ? map.get(key) : null),
    setItem: (key, value) => { map.set(key, String(value)) },
    removeItem: key => { map.delete(key) },
  }
}

// Minimal stateful hook runtime: the component is driven through real hook
// semantics so a click can be performed and its effect asserted, which the
// previous linear stub (no-op setters and effects) could never do.
let runtime = null

const depsChanged = (previous, next) => previous === undefined || next === undefined
  || previous.length !== next.length
  || next.some((value, index) => !Object.is(value, previous[index]))

const ReactStub = {
  createElement: (type, props, ...children) => ({ type, props: props ?? {}, children: children.flat() }),
  useRef: initial => {
    const index = runtime.cursor++
    if (!(index in runtime.hooks)) runtime.hooks[index] = { current: initial }
    return runtime.hooks[index]
  },
  useState: initial => {
    const index = runtime.cursor++
    if (!(index in runtime.hooks)) {
      runtime.hooks[index] = typeof initial === 'function'
        ? initial()
        : (typeof initial === 'boolean' ? (globalThis.__expanded ?? initial) : initial)
    }
    const set = value => {
      const next = typeof value === 'function' ? value(runtime.hooks[index]) : value
      if (Object.is(next, runtime.hooks[index])) return
      runtime.hooks[index] = next
      runtime.dirty = true
    }
    return [runtime.hooks[index], set]
  },
  useMemo: (fn, deps) => {
    const index = runtime.cursor++
    const previous = runtime.hooks[index]
    if (previous === undefined || depsChanged(previous.deps, deps)) runtime.hooks[index] = { value: fn(), deps }
    return runtime.hooks[index].value
  },
  useCallback: (fn, deps) => {
    const index = runtime.cursor++
    const previous = runtime.hooks[index]
    if (previous === undefined || depsChanged(previous.deps, deps)) runtime.hooks[index] = { fn, deps }
    return runtime.hooks[index].fn
  },
  useEffect: (fn, deps) => {
    const index = runtime.cursor++
    const previous = runtime.hooks[index]
    if (previous === undefined || depsChanged(previous.deps, deps)) runtime.effects.push({ index, fn, deps })
  },
  // The component only reads the table, so a single snapshot call is enough.
  useSyncExternalStore: (subscribe, getSnapshot) => getSnapshot(),
}

function renderOnce() {
  runtime.cursor = 0
  runtime.effects = []
  runtime.tree = Component(runtime.props)
  const queued = runtime.effects
  runtime.effects = []
  for (const effect of queued) {
    const slot = runtime.hooks[effect.index]
    if (slot !== undefined && typeof slot.cleanup === 'function') slot.cleanup()
    const cleanup = effect.fn()
    runtime.hooks[effect.index] = { deps: effect.deps, cleanup: typeof cleanup === 'function' ? cleanup : undefined }
  }
}

function flush() {
  let guard = 0
  while (runtime.dirty) {
    runtime.dirty = false
    if (++guard > 50) throw new Error('render loop: component never settled')
    renderOnce()
  }
}

function mount(statuses, sessions = list) {
  runtime = {
    hooks: [],
    effects: [],
    cursor: 0,
    dirty: false,
    tree: null,
    props: {
      statusStore: storeOf(statuses),
      useSessions: selector => selector(sessions),
      jumpTo,
      t: translate,
    },
  }
  renderOnce()
  flush()
  return runtime
}

vm.createContext(sandbox)
vm.runInContext(source, sandbox, { filename: 'client.js' })

let dictionary = {}
const translate = (key, params) => {
  const text = dictionary[key] ?? key
  return params === undefined ? text : text.replace(/\{(\w+)\}/g, (m, name) => String(params[name] ?? m))
}

const registered = []
const ctx = {
  effect: fn => fn(),
  locale: {
    register: (ns, locale, dict) => {
      if (locale === 'en') dictionary = dict
      return () => {}
    },
    bind: () => key => key,
  },
  slots: {
    inject: (key, cb) => {
      const it = cb()
      while (!it.next().done) { /* drain */ }
    },
    register: (options, component) => { registered.push({ options, component }); return () => {} },
  },
  inject: () => {},
  get: () => undefined,
}
sandbox.__exports.apply(ctx)

const Component = registered[0].component
const jumpTo = registered[0].options.inject().jumpTo

const list = {
  ids: ['s1', 's2', 's3'],
  byId: {
    s1: { id: 's1', title: 'Fix login bug', displayTitle: 'Fix login bug', cwd: '/Users/me/proj/a', retainedBy: { mainView: 1 }, updatedAt: 1 },
    s2: { id: 's2', title: 'Add docs', displayTitle: 'Add docs', cwd: '/Users/me/proj/b', retainedBy: {}, updatedAt: 1 },
    s3: { id: 's3', title: 'Idle', displayTitle: 'Idle', cwd: '/Users/me/proj/c', retainedBy: {}, updatedAt: 1 },
  },
  phase: 'ready',
  projectionsBySession: {},
}

/** The `{ getSnapshot, subscribe }` shape both DSH versions expose. */
const storeOf = snapshot => ({ getSnapshot: () => snapshot, subscribe: () => () => {} })

function render(statuses, sessions = list) {
  return mount(statuses, sessions).tree
}

/** Invoke a rendered node's click handler and let the component settle. */
function click(node) {
  node.props.onClick()
  flush()
}

const textOf = node => {
  if (node === null || node === undefined) return ''
  if (typeof node === 'string') return node
  if (Array.isArray(node)) return node.map(textOf).join('')
  return textOf(node.children)
}

// The pill carries a chevron span; strip it so copy assertions read cleanly.
const pillText = tree => textOf(findByClass(tree, 'approval-radar-pill')[0]).replace(/[▲▼]$/, '')

const findByClass = (node, cls, out = []) => {
  if (node === null || node === undefined || typeof node === 'string') return out
  if (Array.isArray(node)) { node.forEach(n => findByClass(n, cls, out)); return out }
  const className = node.props?.className
  if (typeof className === 'string' && className.split(/\s+/).includes(cls)) out.push(node)
  node.children.forEach(n => findByClass(n, cls, out))
  return out
}

const status = (id, kind) => [id, {
  running: kind !== undefined,
  pendingInteraction: kind === undefined ? undefined : { kind, key: `k-${id}`, sessionId: id },
  completionUnread: false,
}]

// A Session that finished while this tab was watching: not running, unread.
const finished = id => [id, {
  running: false,
  pendingInteraction: undefined,
  completionUnread: true,
}]

// Case 1: the session on screen waits too; only the other one is advertised.
const case1 = new Map([status('s1', 'approval'), status('s2', 'question'), status('s3', undefined)])
const tree1 = render(case1)
check('case1 pill copy', pillText(tree1), '1 session needs you')
check('case1 panel is collapsed', findByClass(tree1, 'approval-radar-panel').length, 0)

// Case 2: only the session on screen waits — nothing to advertise.
const case2 = new Map([status('s1', 'approval'), status('s3', undefined)])
check('case2 renders nothing', render(case2), null)

// Case 3: three waiting, and no session holds the main view — so all three count.
const listNoMain = {
  ...list,
  byId: {
    ...list.byId,
    s1: { ...list.byId.s1, retainedBy: {} },
  },
}
const case3 = new Map([status('s2', 'question'), status('s3', 'plan-review'), status('s1', 'approval')])
const tree3 = render(case3, listNoMain)
check('case3 pill copy', pillText(tree3), '3 sessions need you')

// Case 4: open the panel and inspect the rows.
globalThis.__expanded = true
const tree4 = render(case3, listNoMain)
const rows = findByClass(tree4, 'approval-radar-item')
check('case4 row count', rows.length, 3)
check('case4 header', textOf(findByClass(tree4, 'approval-radar-head')[0]), 'Waiting for you')
check('case4 rows ordered approval, plan review, question', rows.map(r => textOf(r)), [
  'Fix login bugapproval…/proj/a',
  'Idleplan review…/proj/c',
  'Add docsquestion…/proj/b',
])

// Case 5: only finished Sessions — the pill says so without a ⚠.
const case5 = new Map([finished('s2'), finished('s3')])
const tree5 = render(case5, listNoMain)
check('case5 pill copy', pillText(tree5), '2 sessions finished')
check('case5 pill carries the finished modifier',
  findByClass(tree5, 'approval-radar-pill')[0].props.className, 'approval-radar-pill approval-radar-pill-done')
check('case5 dot carries the finished modifier',
  findByClass(tree5, 'approval-radar-dot')[0].props.className, 'approval-radar-dot approval-radar-dot-done')

// Case 6: one of each — both counts, pending first. `listNoMain` keeps s1 out
// of the main view, so both are reachable and the mixed copy is exercised.
const case6 = new Map([status('s1', 'approval'), finished('s2')])
const tree6 = render(case6, listNoMain)
check('case6 pill copy', pillText(tree6), '⚠1 · ✓1')
check('case6 keeps the pending pill style',
  findByClass(tree6, 'approval-radar-pill')[0].props.className, 'approval-radar-pill')

// Case 7: the panel groups them, pending above finished.
const tree7 = render(new Map([status('s1', 'approval'), status('s2', 'question'), finished('s3')]), listNoMain)
const heads = findByClass(tree7, 'approval-radar-head').map(node => textOf(node.children[0]))
check('case7 group headings', heads, ['Waiting for you', 'Finished'])
const rows7 = findByClass(tree7, 'approval-radar-item').map(r => textOf(r))
check('case7 rows are grouped and ordered', rows7, [
  'Fix login bugapproval…/proj/a',
  'Add docsquestion…/proj/b',
  'Idlefinished…/proj/c',
])
check('case7 finished row is marked', findByClass(tree7, 'approval-radar-item-done').length, 1)
check('case7 finished kind is marked', findByClass(tree7, 'approval-radar-item-kind-done').length, 1)

// Case 8: a delegated child finishing is not news for the user. The Host pins a
// child's approval policy to `never`, so a child's turn ending never needs a
// human; only the child is dropped, a top-level Session still counts.
const listWithChild = {
  ...listNoMain,
  byId: {
    ...listNoMain.byId,
    sub1: {
      id: 'sub1', title: 'Child task', displayTitle: 'Child task',
      cwd: '/Users/me/proj/a', parentId: 's1', origin: 'subagent', retainedBy: {},
    },
  },
}
check('case8 child completion alone renders nothing',
  render(new Map([finished('sub1')]), listWithChild), null)
const tree8 = render(new Map([finished('s2'), finished('sub1')]), listWithChild)
check('case8 child completion is not counted', pillText(tree8), '1 session finished')

// Case 8b/8c: the predicate has two arms. Cover each alone, so deleting either
// one fails a test instead of hiding behind the other.
const listWithArms = {
  ...listNoMain,
  byId: {
    ...listNoMain.byId,
    originOnly: {
      id: 'originOnly', title: 'Origin only', displayTitle: 'Origin only',
      origin: 'subagent', retainedBy: {},
    },
    parentOnly: {
      id: 'parentOnly', title: 'Parent only', displayTitle: 'Parent only',
      parentId: 's1', retainedBy: {},
    },
  },
}
check('case8b origin-only child completion is filtered',
  render(new Map([finished('originOnly')]), listWithArms), null)
// A historical ordinary fork may keep `parentId` without `origin`; the Host's
// own type docs say presence alone does not classify a Session as a subagent,
// so its completion must still be advertised.
check('case8c parentId-only row is a fork, not a child',
  pillText(render(new Map([finished('parentOnly')]), listWithArms)), '1 session finished')

// Case 9: a pending interaction on a child would still be actionable —
// `openSession` accepts a subagent target — so it stays in the waiting group.
const tree9 = render(new Map([status('sub1', 'question')]), listWithChild)
check('case9 child pending still counts', pillText(tree9), '1 session needs you')

// Case 10: a composition without the status table degrades to "nothing to show"
// instead of throwing out of the slot entry.
check('case10 missing status table renders nothing', Component({
  statusStore: undefined,
  useSessions: selector => selector(list),
  jumpTo,
  t: key => key,
}), null)

// Case 11: a dismissed finished Session is hidden, and stops counting.
storage.setItem('dsh-approval-radar:dismissed', JSON.stringify([['s2', 1]]))
check('case11 dismissed finished Session renders nothing',
  render(new Map([finished('s2')]), listNoMain), null)
check('case11 the other finished Session still counts',
  pillText(render(new Map([finished('s2'), finished('s3')]), listNoMain)), '1 session finished')
storage.removeItem('dsh-approval-radar:dismissed')

// Case 12: dismissal is for notifications, never for decisions. A pending row
// with a dismissed id still shows, because it still blocks the agent.
storage.setItem('dsh-approval-radar:dismissed', JSON.stringify([['s2', 1]]))
check('case12 dismissal does not hide a pending row',
  pillText(render(new Map([status('s2', 'approval')]), listNoMain)), '1 session needs you')
storage.removeItem('dsh-approval-radar:dismissed')

// Case 13: the finished group offers the action, and its copy says the sidebar
// is untouched.
globalThis.__expanded = true
const tree13 = render(new Map([finished('s2')]), listNoMain)
const dismiss = findByClass(tree13, 'approval-radar-dismiss')
check('case13 dismiss button exists', dismiss.length, 1)
check('case13 dismiss button copy', textOf(dismiss[0]), 'Dismiss all')
check('case13 dismiss button explains the scope', dismiss[0].props.title, 'Hide these from the radar. The sidebar keeps its finished dot.')
check('case13 dismiss button is wired', typeof dismiss[0].props.onClick, 'function')

// Case 14: clicking Dismiss all hides the finished rows, leaves pending ones,
// and persists the stamp so the dismissal survives a reload.
storage.removeItem('dsh-approval-radar:dismissed')
const rt14 = mount(new Map([status('s1', 'approval'), finished('s2')]), listNoMain)
click(findByClass(rt14.tree, 'approval-radar-dismiss')[0])
check('case14 dismiss leaves the pending row', pillText(rt14.tree), '1 session needs you')
check('case14 dismissal is persisted',
  JSON.parse(storage.getItem('dsh-approval-radar:dismissed')), [['s2', 1]])

// Case 15: a newer completion re-notifies, even though the Session id was
// dismissed before — dismissal is per-completion, not permanent.
const listNewer = {
  ...listNoMain,
  byId: { ...listNoMain.byId, s2: { ...listNoMain.byId.s2, updatedAt: 2 } },
}
check('case15 a newer completion is announced again',
  pillText(render(new Map([finished('s2')]), listNewer)), '1 session finished')

// Case 16: the remembered list is bounded; the oldest dismissals fall off.
storage.removeItem('dsh-approval-radar:dismissed')
const many = new Map()
const manyRows = { ids: [], byId: {}, phase: 'ready', projectionsBySession: {} }
for (let i = 0; i < 501; i += 1) {
  const id = `m${i}`
  many.set(id, { running: false, pendingInteraction: undefined, completionUnread: true })
  manyRows.byId[id] = { id, title: id, displayTitle: id, cwd: '/x', retainedBy: {}, updatedAt: i + 1 }
}
const rt16 = mount(many, manyRows)
click(findByClass(rt16.tree, 'approval-radar-dismiss')[0])
const stored16 = JSON.parse(storage.getItem('dsh-approval-radar:dismissed'))
check('case16 remembered dismissals are capped', stored16.length, 500)
check('case16 oldest dismissal is dropped', stored16[0][0], 'm1')
storage.removeItem('dsh-approval-radar:dismissed')

// Case 17: the scope is in the accessible name, not only the hover tooltip.
const tree17 = render(new Map([finished('s2')]), listNoMain)
const button17 = findByClass(tree17, 'approval-radar-dismiss')[0]
check('case17 accessible name states the scope',
  button17.props['aria-label'].includes('the sidebar keeps its finished dots'), true)

if (failures.length > 0) {
  console.error(`\n${failures.length} failure(s):\n${failures.join('\n')}`)
  process.exit(1)
}
console.log('\nrender: all checks passed')
