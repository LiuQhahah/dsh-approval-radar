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

const dictionary = {
  pillOne: '1 session needs you',
  pillMany: '{n} sessions need you',
  pillDoneOne: '1 session finished',
  pillDoneMany: '{n} sessions finished',
  pillBoth: '⚠{pending} · ✓{done}',
  pillTitle: 'Sessions waiting for you',
  pillTitleDone: 'Sessions that finished while you were away',
  panelTitle: 'Waiting for you',
  panelFinished: 'Finished',
  kindApproval: 'approval',
  kindPlanReview: 'plan review',
  kindQuestion: 'question',
  kindDone: 'finished',
  noCwd: 'no workspace',
}

const documentStub = {
  head: { querySelector: () => null, appendChild: () => {}, children: [] },
  title: 'DeepSeek Harness',
  createElement: tag => ({ tag, id: '', textContent: '', isConnected: true, remove() {} }),
  getElementById: () => null,
  querySelector: () => null,
  activeElement: null,
}

const sandbox = {
  window: { __ModuleLoader__: { load({ factory }) { sandbox.__exports = factory(name => {
    if (name !== 'react') throw new Error(`unexpected require: ${name}`)
    return ReactStub
  }) } } },
  document: documentStub,
  MutationObserver: class { observe() {} disconnect() {} },
  requestAnimationFrame: () => 0,
  setTimeout,
  Date,
  console,
}

const ReactStub = {
  createElement: (type, props, ...children) => ({ type, props: props ?? {}, children: children.flat() }),
  useRef: initial => ({ current: initial }),
  useState: initial => [typeof initial === 'boolean' ? (globalThis.__expanded ?? initial) : initial, () => {}],
  useMemo: fn => fn(),
  useEffect: () => {},
  useCallback: fn => fn,
  // The component only reads the table, so a single snapshot call is enough.
  useSyncExternalStore: (subscribe, getSnapshot) => getSnapshot(),
}

vm.createContext(sandbox)
vm.runInContext(source, sandbox, { filename: 'client.js' })

const registered = []
const ctx = {
  effect: fn => fn(),
  locale: { register: () => () => {}, bind: () => key => key },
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
    s1: { id: 's1', title: 'Fix login bug', displayTitle: 'Fix login bug', cwd: '/Users/me/proj/a', retainedBy: { mainView: 1 } },
    s2: { id: 's2', title: 'Add docs', displayTitle: 'Add docs', cwd: '/Users/me/proj/b', retainedBy: {} },
    s3: { id: 's3', title: 'Idle', displayTitle: 'Idle', cwd: '/Users/me/proj/c', retainedBy: {} },
  },
  phase: 'ready',
  projectionsBySession: {},
}

/** The `{ getSnapshot, subscribe }` shape both DSH versions expose. */
const storeOf = snapshot => ({ getSnapshot: () => snapshot, subscribe: () => () => {} })

function render(statuses, sessions = list) {
  return Component({
    statusStore: storeOf(statuses),
    useSessions: selector => selector(sessions),
    jumpTo,
    t: (key, params) => {
      const text = dictionary[key] ?? key
      return params === undefined ? text : text.replace(/\{(\w+)\}/g, (m, name) => String(params[name] ?? m))
    },
  })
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
const heads = findByClass(tree7, 'approval-radar-head').map(textOf)
check('case7 group headings', heads, ['Waiting for you', 'Finished'])
const rows7 = findByClass(tree7, 'approval-radar-item').map(r => textOf(r))
check('case7 rows are grouped and ordered', rows7, [
  'Fix login bugapproval…/proj/a',
  'Add docsquestion…/proj/b',
  'Idlefinished…/proj/c',
])
check('case7 finished row is marked', findByClass(tree7, 'approval-radar-item-done').length, 1)
check('case7 finished kind is marked', findByClass(tree7, 'approval-radar-item-kind-done').length, 1)

// Case 10: a composition without the status table degrades to "nothing to show"
// instead of throwing out of the slot entry.
check('case10 missing status table renders nothing', Component({
  statusStore: undefined,
  useSessions: selector => selector(list),
  jumpTo,
  t: key => key,
}), null)

if (failures.length > 0) {
  console.error(`\n${failures.length} failure(s):\n${failures.join('\n')}`)
  process.exit(1)
}
console.log('\nrender: all checks passed')
