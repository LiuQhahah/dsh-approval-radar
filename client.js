/**
 * Client half of `dsh-approval-radar`.
 *
 * The problem it solves: with several Sessions open in several browser tabs, a
 * Session blocked on an approval is invisible unless you happen to be looking
 * at that tab. The Harness already projects the fact into the browser as
 * `sessionStatus: Map<SessionId, { running, pendingInteraction, completionUnread }>`
 * — `@deepseek-ai/dsh-client-ui-approval` fills `pendingInteraction` with
 * `kind: 'approval'` for every pending `approval/request` waterfall, and
 * `completionUnread` is raised when a Session stops running — but nothing
 * outside the sidebar row consumes either one, so you still have to hunt.
 * Which package publishes that table moved in 0.3 (see `resolveStatusStore`),
 * so this module reads the service rather than the slot's `useSessionStatus`
 * prop.
 *
 * This module consumes that projection in three places:
 *
 * 1. A floating pill in the frame's `shell.overlay` seat lists every Session
 *    waiting for you, plus every Session that finished while you were
 *    elsewhere. The two counts are kept apart on purpose: a pending approval
 *    blocks the agent until you answer, while a finished turn blocks nothing.
 *    One click calls `uiWorkspace.openSession(sessionId)`, then focuses the
 *    approval card that lands in the composer, so Enter and Escape act on it
 *    immediately.
 * 2. A `⚠N` (or, with nothing pending, `✓N`) prefix on `document.title`, so the
 *    browser's own tab strip tells you that something needs you before you even
 *    look at the page.
 * 3. A keyboard shortcut that jumps straight to the first waiting Session from
 *    anywhere in the app.
 *
 * No Host route and no extra IPC: every bit of state is already in the browser.
 */
window.__ModuleLoader__.load({
  id: 'dsh-approval-radar',
  factory(require) {
    const React = require('react')
    const h = React.createElement

    /** Locale namespace owned by this plugin. */
    const NS = 'approvalRadar'
    /** Stylesheet element id, so a hot reload replaces instead of stacking. */
    const STYLE_ID = 'dsh-approval-radar-style'
    /** Shortcut command id claimed by this plugin. */
    const SHORTCUT_ID = 'approvalRadar.next'
    /** Where dismissed finished-Session ids live. */
    const DISMISS_KEY = 'dsh-approval-radar:dismissed'
    /** Upper bound on remembered dismissals, oldest dropped first. */
    const DISMISS_LIMIT = 500

    /**
     * Row kinds this plugin surfaces, in the order the panel lists them. A
     * `Map` rather than an object literal so a hostile or unexpected `kind`
     * string can never resolve through `Object.prototype` (`'toString' in {}`
     * is `true`), and so the list order and the copy key live in one place
     * instead of three parallel switches.
     *
     * `done` is not a `pendingInteraction` kind — it is synthesised from
     * `completionUnread` — but it renders as a row, so it lives here to keep
     * the ordering and the copy lookup uniform.
     */
    const KINDS = new Map([
      ['approval', { order: 0, labelKey: 'kindApproval' }],
      ['plan-review', { order: 1, labelKey: 'kindPlanReview' }],
      ['question', { order: 2, labelKey: 'kindQuestion' }],
      ['done', { order: 3, labelKey: 'kindDone' }],
    ])

    const en = {
      pillOne: '1 session needs you',
      pillMany: '{n} sessions need you',
      pillDoneOne: '1 session finished',
      pillDoneMany: '{n} sessions finished',
      pillBoth: '⚠{pending} · ✓{done}',
      pillTitle: 'Sessions waiting for you — click to list them',
      pillTitleDone: 'Sessions that finished while you were away — click to list them',
      panelTitle: 'Waiting for you',
      panelFinished: 'Finished',
      dismissAll: 'Dismiss all',
      dismissHint: 'Hide these from the radar. The sidebar keeps its finished dot.',
      dismissLabel: 'Dismiss all finished — hides them from this radar; the sidebar keeps its finished dots',
      kindApproval: 'approval',
      kindPlanReview: 'plan review',
      kindQuestion: 'question',
      kindDone: 'finished',
      shortcutNext: 'Jump to the next session waiting for you',
      noCwd: 'no workspace',
    }

    const zh = {
      pillOne: '1 个会话在等你',
      pillMany: '{n} 个会话在等你',
      pillDoneOne: '1 个会话已完成',
      pillDoneMany: '{n} 个会话已完成',
      pillBoth: '⚠{pending} · ✓{done}',
      pillTitle: '有会话在等你 —— 点击列出',
      pillTitleDone: '你不在时完成的会话 —— 点击列出',
      panelTitle: '等待你处理',
      panelFinished: '已完成',
      dismissAll: '全部忽略',
      dismissHint: '从雷达里隐藏；侧栏的完成标记不受影响',
      dismissLabel: '全部忽略已完成会话 —— 仅从本雷达隐藏；侧栏的完成标记不受影响',
      kindApproval: '待审批',
      kindPlanReview: '待确认计划',
      kindQuestion: '待回答',
      kindDone: '已完成',
      shortcutNext: '跳到下一个等待你处理的会话',
      noCwd: '无工作区',
    }

    /**
     * Placement note: the bottom-right corner is already taken by the pet and
     * whale widgets, the top edge by the conversation header, and the bottom
     * edge by the composer. The right edge at mid-height is the one band that
     * is normally empty (the conversation keeps a centred text column), so the
     * pill is centred there and the panel unfolds upward from it.
     *
     * The panel is `position: absolute` rather than a flex sibling on purpose:
     * in normal flow, opening it made the container taller, which moved the
     * pill out from under the pointer that had just clicked it. Out of flow,
     * the container stays one pill tall and the anchor never shifts. Change
     * `top`/`right` here to move the whole radar.
     */
    const CSS = `
.approval-radar {
  position: fixed;
  top: 50%;
  right: 14px;
  transform: translateY(-50%);
  z-index: 50;
  display: flex;
  flex-direction: column;
  align-items: flex-end;
  max-width: min(380px, calc(100vw - 28px));
  font-family: inherit;
  font-size: 13px;
  line-height: 18px;
  /* The overlay layer is click-through; only the pill and the panel opt back
     in, so the radar never blocks the app between them. */
  pointer-events: none;
}
.approval-radar-pill {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  padding: 6px 13px;
  border-radius: 999px;
  border: 1px solid var(--dsw-alias-state-warn-primary, #c08a00);
  background: var(--dsw-alias-bg-layer-2, var(--dsw-alias-bg-l2, #fffbe8));
  color: var(--dsw-alias-label-primary, #1f1f1f);
  box-shadow: 0 4px 18px rgba(0, 0, 0, 0.18);
  cursor: pointer;
  font: inherit;
  white-space: nowrap;
  pointer-events: auto;
}
.approval-radar-pill:hover {
  background: var(--dsw-alias-state-warn-tertiary, #fff2c2);
}
.approval-radar-pill:focus-visible {
  outline: 2px solid var(--dsw-alias-state-warn-primary, #c08a00);
  outline-offset: 2px;
}
.approval-radar-dot {
  flex: none;
  width: 8px;
  height: 8px;
  border-radius: 50%;
  background: var(--dsw-alias-state-warn-primary, #c08a00);
  box-shadow: 0 0 0 3px var(--dsw-alias-state-warn-secondary, rgba(192, 138, 0, 0.28));
  animation: approval-radar-pulse 1.6s ease-in-out infinite;
}
@keyframes approval-radar-pulse {
  0%, 100% { opacity: 1; }
  50% { opacity: 0.45; }
}
@media (prefers-reduced-motion: reduce) {
  .approval-radar-dot { animation: none; }
}
/* A finished turn is news, not a summons: same shape, calmer colour, and no
   pulse — the pulse is reserved for "something is blocked on you". */
.approval-radar-pill-done {
  border-color: var(--dsw-alias-state-success-primary, #1f9d55);
}
.approval-radar-pill-done:hover {
  background: var(--dsw-alias-state-success-tertiary, #eaf7ef);
}
.approval-radar-pill-done:focus-visible {
  outline-color: var(--dsw-alias-state-success-primary, #1f9d55);
}
.approval-radar-dot-done {
  background: var(--dsw-alias-state-success-primary, #1f9d55);
  box-shadow: 0 0 0 3px var(--dsw-alias-state-success-secondary, rgba(31, 157, 85, 0.28));
  animation: none;
}
.approval-radar-chev {
  flex: none;
  color: var(--dsw-alias-label-tertiary, #8a8a8a);
  font-size: 10px;
}
.approval-radar-panel {
  /* Out of flow, so opening it never moves the pill that was just clicked. */
  position: absolute;
  right: 0;
  bottom: calc(100% + 8px);
  width: min(380px, calc(100vw - 28px));
  max-height: min(60vh, 460px);
  overflow: auto;
  padding: 6px;
  border-radius: 12px;
  border: 1px solid var(--dsw-alias-border-l2, rgba(0, 0, 0, 0.12));
  background: var(--dsw-alias-bg-layer-1, var(--dsw-alias-bg-l1, #ffffff));
  box-shadow: 0 12px 40px rgba(0, 0, 0, 0.24);
  pointer-events: auto;
}
.approval-radar-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 4px 8px 8px;
  color: var(--dsw-alias-label-tertiary, #8a8a8a);
  font-size: 11px;
  text-transform: uppercase;
  letter-spacing: 0.04em;
}
.approval-radar-dismiss {
  flex: none;
  padding: 2px 6px;
  border: 0;
  border-radius: 6px;
  background: transparent;
  color: var(--dsw-alias-label-tertiary, #8a8a8a);
  cursor: pointer;
  font: inherit;
  letter-spacing: 0;
  text-transform: none;
}
.approval-radar-dismiss:hover {
  background: var(--dsw-alias-interactive-bg-hover, rgba(0, 0, 0, 0.06));
  color: var(--dsw-alias-label-primary, #1f1f1f);
}
.approval-radar-dismiss:focus-visible {
  outline: 2px solid var(--dsw-alias-state-warn-primary, #c08a00);
  outline-offset: 1px;
}
.approval-radar-list {
  display: flex;
  flex-direction: column;
  gap: 2px;
  margin: 0;
  padding: 0;
  list-style: none;
}
.approval-radar-item {
  display: flex;
  width: 100%;
  flex-direction: column;
  gap: 2px;
  padding: 7px 8px;
  border: 0;
  border-radius: 8px;
  background: transparent;
  color: var(--dsw-alias-label-primary, #1f1f1f);
  cursor: pointer;
  font: inherit;
  text-align: left;
}
.approval-radar-item:hover {
  background: var(--dsw-alias-interactive-bg-hover, rgba(0, 0, 0, 0.06));
}
.approval-radar-item:focus-visible {
  outline: 2px solid var(--dsw-alias-state-warn-primary, #c08a00);
  outline-offset: -2px;
}
.approval-radar-item-title {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-weight: 500;
}
.approval-radar-item-meta {
  display: flex;
  gap: 6px;
  overflow: hidden;
  color: var(--dsw-alias-label-tertiary, #8a8a8a);
  font-size: 11px;
  line-height: 15px;
}
.approval-radar-item-kind {
  flex: none;
  color: var(--dsw-alias-state-warn-label, var(--dsw-alias-state-warn-primary, #a06f00));
  font-weight: 500;
}
/* Finished rows carry no call to action, so they sit a step back from the
   actionable ones without being hidden. */
.approval-radar-item-done .approval-radar-item-title {
  font-weight: 400;
}
.approval-radar-item-kind-done {
  color: var(--dsw-alias-state-success-primary, #1f9d55);
}
.approval-radar-item-cwd {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
`

    /**
     * Active locale binding, replaced whenever the plugin is (re)installed.
     * The bound translate function already interpolates `{name}` placeholders
     * (see `dsh-client-locale`'s `translate`), so this module does not
     * reimplement that.
     */
    let translate = null

    /**
     * Read one copy key from the plugin's own dictionary, for the places that
     * run outside a slot render (the shortcut label and resolver).
     * @param key - dictionary key.
     * @param params - `{name}` placeholders to interpolate.
     * @returns the translated string, falling back to English then the key.
     */
    function tr(key, params) {
      const text = translate === null ? undefined : translate(key, params)
      if (text === undefined || text === key) return en[key] ?? key
      return text
    }

    /** Replace (never stack) this plugin's stylesheet. */
    function installStyles() {
      const stale = document.getElementById(STYLE_ID)
      if (stale !== null) stale.remove()
      const style = document.createElement('style')
      style.id = STYLE_ID
      style.textContent = CSS
      document.head.appendChild(style)
      return () => {
        if (style.isConnected) style.remove()
      }
    }

    /**
     * Keep a `⚠N` / `✓N` prefix on `document.title` without fighting
     * `dsh-client-ui-layout`'s `DocumentTitle`, which rewrites the whole title
     * whenever the focused Session's name changes.
     *
     * Whatever writes the title next, the prefix is re-derived from the
     * stripped base and written back once. Our own write is recognised by value
     * and ignored, so the loop settles immediately.
     *
     * Observation is scoped to the `<title>` element itself rather than all of
     * `<head>`, so unrelated sibling churn (style, meta, preload) cannot wake
     * this up; a second observer on `<head>`'s child list only re-attaches when
     * the title element is replaced outright.
     *
     * Pending outranks finished in the tab strip: a blocked agent needs an
     * answer, a finished turn does not. Both are still shown when both exist,
     * because hiding the finished count would make the number disagree with
     * the pill.
     * @param pending - number of Sessions with a pending interaction.
     * @param done - number of Sessions that finished while you were elsewhere.
     */
    function useTitleBadge(pending, done) {
      const countRef = React.useRef({ pending, done })
      countRef.current = { pending, done }
      const applyRef = React.useRef(null)
      React.useEffect(() => {
        const strip = /^(?:⚠\d+|✓\d+)(?:\s+(?:⚠\d+|✓\d+))?\s+/
        let lastWritten = null
        let titleEl = null
        let titleObserver = null

        /** `⚠2 ✓1 `, `⚠2 `, `✓1 `, or `''` when there is nothing to say. */
        const prefix = () => {
          const { pending: p, done: d } = countRef.current
          const parts = []
          if (p > 0) parts.push(`⚠${p}`)
          if (d > 0) parts.push(`✓${d}`)
          return parts.length === 0 ? '' : `${parts.join(' ')} `
        }

        const apply = () => {
          if (titleEl === null) return
          const current = titleEl.textContent ?? ''
          const base = current.replace(strip, '')
          const next = `${prefix()}${base}`
          if (next === current) return
          lastWritten = next
          titleEl.textContent = next
        }

        const onTitleMutation = () => {
          if (titleEl !== null && lastWritten !== null && titleEl.textContent === lastWritten) return
          apply()
        }

        const attach = () => {
          const el = document.head.querySelector('title')
          if (el === titleEl) return
          if (titleObserver !== null) titleObserver.disconnect()
          titleEl = el
          titleObserver = null
          if (el === null) return
          titleObserver = new MutationObserver(onTitleMutation)
          titleObserver.observe(el, { childList: true, subtree: true, characterData: true })
          apply()
        }

        applyRef.current = apply
        attach()
        const headObserver = new MutationObserver(attach)
        headObserver.observe(document.head, { childList: true })

        return () => {
          headObserver.disconnect()
          if (titleObserver !== null) titleObserver.disconnect()
          applyRef.current = null
          if (titleEl === null) return
          const current = titleEl.textContent ?? ''
          const base = current.replace(strip, '')
          if (base !== current) titleEl.textContent = base
        }
      }, [])
      React.useEffect(() => {
        applyRef.current?.()
      }, [pending, done])
    }

    /** Shorten a workspace path to its last two segments. */
    function shortCwd(cwd) {
      if (typeof cwd !== 'string' || cwd === '') return ''
      const parts = cwd.split(/[\\/]+/).filter(part => part !== '')
      return parts.length <= 2 ? parts.join('/') : `…/${parts.slice(-2).join('/')}`
    }

    /**
     * The Session this tab currently shows in its main view, if any.
     *
     * Mirrors `UiSession.publishMain`'s own fallback: prefer whichever row
     * holds a `mainView` retention. Navigation releases the previous
     * retention when it switches (`navigation.ts` `replaceMain`), so at most
     * one row normally qualifies.
     */
    function mainViewId(list) {
      if (list === undefined) return undefined
      const current = Object.values(list.byId).find(row => (row.retainedBy.mainView ?? 0) > 0)
      return current === undefined ? undefined : current.id
    }

    /**
     * Whether a list row is a Session delegated to a subagent.
     *
     * `origin` is the only field that classifies: `dsh-session/types` says a
     * `parentSession` is "the direct creator of a subagent Session", but warns
     * that "ordinary forks omit this field; historical ordinary forks may
     * retain their source id here. Presence alone does not classify a Session
     * as a subagent; use `origin` for that distinction". Keying on `parentId`
     * would therefore hide the completion of a forked Session.
     * @param summary - list row, or undefined for a status with no row.
     * @returns true when the row belongs to a delegated child.
     */
    function isDelegatedChild(summary) {
      return summary !== undefined && summary.origin === 'subagent'
    }

    /**
     * Every Session worth surfacing, sorted by kind then title.
     *
     * Two sources, deliberately kept distinguishable by `kind`:
     *
     * - `pendingInteraction` is this page's own projection of the forwarded
     *   `approval/request` / `user-questions/request` waterfalls, so it names
     *   Sessions the user can act on from here.
     * - `completionUnread` is raised by `UiSession.observeRunning` when a
     *   Session stops running while this tab is watching and is not the main
     *   view. It is cleared when the Session runs again, or when it becomes the
     *   main view. Synthesised here as `kind: 'done'`.
     *
     * The two are mutually exclusive by construction: a Session blocked on an
     * approval is still inside its turn, so `running` stays true and
     * `completionUnread` is never set.
     *
     * Delegated child Sessions are filtered out of the finished group only. A
     * child is work this Session handed off: its completion needs nothing from
     * the user, and the Host pins a delegated child's `approvalPolicy` to
     * `'never'` (`dsh-subagent/child-agent.d.ts`), so a child never waits on an
     * approval. Another kind of pending interaction is still surfaced if one
     * appears on a child, because `openSession` accepts a subagent target and
     * it would be actionable.
     * @param statuses - `sessionStatus` snapshot.
     * @param list - `sessions.list` snapshot.
     * @returns one row per waiting or finished Session.
     */
    function collectWaiting(statuses, list) {
      if (statuses === undefined) return []
      const rows = []
      for (const [sessionId, status] of statuses) {
        if (status === undefined) continue
        const pending = status.pendingInteraction?.kind
        // A pending interaction always wins: it is the actionable state, and
        // the two cannot both be set, so this is belt-and-braces only.
        const kind = pending !== undefined && KINDS.has(pending)
          ? pending
          : status.completionUnread === true ? 'done' : undefined
        const meta = kind === undefined ? undefined : KINDS.get(kind)
        if (meta === undefined) continue
        const summary = list === undefined ? undefined : list.byId[sessionId]
        if (kind === 'done' && isDelegatedChild(summary)) continue
        const title = summary === undefined
          ? sessionId
          : (summary.title?.trim() || summary.displayTitle || sessionId)
        rows.push({
          sessionId,
          kind,
          title,
          cwd: summary === undefined ? undefined : summary.cwd,
          updatedAt: summary === undefined || summary.updatedAt === undefined ? 0 : summary.updatedAt,
          order: meta.order,
        })
      }
      rows.sort((left, right) => left.order - right.order
        || String(left.title).localeCompare(String(right.title)))
      return rows
    }

    /**
     * The `uiWorkspace` service, or undefined in a composition without it.
     * @param ctx - Client root context.
     */
    function resolveWorkspace(ctx) {
      const workspace = ctx.get?.('uiWorkspace')
      return workspace !== undefined && typeof workspace.openSession === 'function'
        ? workspace
        : undefined
    }

    /**
     * The Session status table this Client publishes, whichever package owns it.
     *
     * 0.2.x keeps it as a plain field on the `uiSession` service. 0.3.0 moved the
     * table into `@deepseek-ai/dsh-client-ui-session-status`, which registers it
     * as the `uiSession.sessionStatus` sub-service — so the package publishing
     * the `useSessionStatus` root hook now depends on the DSH version, and
     * `dsh.client.inject` can only name one of them. Both expose the same
     * `{ getSnapshot, subscribe }` shape, so reading it off the service keeps
     * this plugin working across the move without a version switch.
     * @param ctx - Client root context.
     * @returns the status table, or undefined in a composition without one.
     */
    function resolveStatusStore(ctx) {
      return ctx.get?.('uiSession.sessionStatus') ?? ctx.get?.('uiSession')?.sessionStatus
    }

    /**
     * Finished Sessions the user has dismissed from the radar, keyed by the
     * list row's `updatedAt` at the moment of dismissal.
     *
     * Dismissal is a notification concern, not host read state: the Host keeps
     * `completionUnread` — and the sidebar's finished dot — until the Session
     * runs again or becomes the main view, neither of which this plugin can
     * trigger. What it can do is stop announcing what the user already saw.
     *
     * The stamp is what makes dismissal per-completion rather than permanent:
     * a Session that runs again gets a newer `updatedAt`
     * (`dsh-api-session-controller/lib/types/client/sessions/service.d.ts`),
     * so the stored entry stops matching and the next completion is announced
     * afresh — even when the new turn happened while this tab was closed.
     * @returns remembered `sessionId -> updatedAt` pairs; empty when storage is
     * missing or broken.
     */
    function loadDismissed() {
      try {
        const raw = localStorage.getItem(DISMISS_KEY)
        const parsed = raw === null ? undefined : JSON.parse(raw)
        if (!Array.isArray(parsed)) return new Map()
        const entries = []
        for (const entry of parsed) {
          if (Array.isArray(entry) && typeof entry[0] === 'string' && typeof entry[1] === 'number') {
            entries.push([entry[0], entry[1]])
          }
        }
        return new Map(entries)
      } catch (_error) {
        // Private mode, disabled storage, or a corrupt value: dismissing simply
        // does not survive the reload.
        return new Map()
      }
    }

    /** @param dismissed - `sessionId -> updatedAt` pairs to persist. */
    function saveDismissed(dismissed) {
      try {
        localStorage.setItem(DISMISS_KEY, JSON.stringify([...dismissed]))
      } catch (_error) {
        // Nothing to do: the radar keeps working, only persistence is lost.
      }
    }

    /**
     * Whether a finished row was dismissed at its current completion.
     *
     * A newer `updatedAt` means the Session has been active since, so the old
     * dismissal no longer applies.
     * @param dismissed - remembered pairs.
     * @param row - finished row, carrying its row's `updatedAt`.
     * @returns true when this exact completion was already dismissed.
     */
    function isDismissed(dismissed, row) {
      return dismissed.get(row.sessionId) === row.updatedAt
    }

    /**
     * Subscribe to the status table through React's own external-store hook.
     *
     * A missing table yields `undefined` instead of throwing: `collectWaiting`
     * already treats that as "nothing to show", so a composition without the
     * status plugin loses the radar rather than blanking the slot entry with a
     * `useSessionStatus is not a function` crash.
     * @param store - status table, or undefined before the service is provided.
     * @returns the current `Map<SessionId, SessionStatus>`, or undefined.
     */
    function useStatusSnapshot(store) {
      const subscribe = React.useCallback(
        listener => (store === undefined ? () => {} : store.subscribe(listener)),
        [store],
      )
      const getSnapshot = React.useCallback(
        () => (store === undefined ? undefined : store.getSnapshot()),
        [store],
      )
      return React.useSyncExternalStore(subscribe, getSnapshot)
    }

    /**
     * Focus the approval card that `openSession` just put in the composer.
     *
     * `ApprovalCard` only honours Enter / Escape while the event target is
     * inside the card (`ApprovalCard.tsx` `keydown` checks
     * `event.currentTarget.contains(document.activeElement)`), and landing in a
     * Session does not move focus there. The card's focusable region is the
     * `data-approval-scroll` body (`tabIndex={0}`); without this the user still
     * has to click the card before the keyboard does anything.
     *
     * Best effort by design: the card mounts a frame or two after the jump, and
     * a composition without the approval plugin simply never matches.
     */
    function focusApprovalCard() {
      const deadline = Date.now() + 1500
      const attempt = () => {
        const card = document.querySelector('[data-approval-key]')
        if (card !== null) {
          const active = document.activeElement
          // Never steal focus from a field the user is already typing in.
          if (active instanceof HTMLElement
            && (active.isContentEditable || active.matches('input, textarea, select'))) return
          const target = card.querySelector('[data-approval-scroll]') ?? card
          if (target instanceof HTMLElement) target.focus({ preventScroll: true })
          return
        }
        if (Date.now() < deadline) requestAnimationFrame(attempt)
      }
      requestAnimationFrame(attempt)
    }

    /**
     * Latest waiting rows, published by the mounted radar.
     *
     * The shortcut resolver needs the same answer the pill renders, but it runs
     * outside any slot render and therefore has no standard hooks. Reading the
     * services through `ctx.get` from the shortcut scope came back empty in
     * practice, so the component — which is handed `useSessions` as a standard
     * prop, plus this plugin's own `statusStore` and `jumpTo` — publishes what
     * it already computed. Before the first render this stays `null` and the
     * shortcut passes.
     */
    let waitingSnapshot = null

    /**
     * Floating radar: a pill counting the Sessions waiting for the user, and a
     * list that jumps to any of them.
     *
     * Root-scope slots receive `useSessions` as a standard prop; `jumpTo` and the
     * status table come from this plugin's own `inject` seat.
     */
    function ApprovalRadar(props) {
      const { useSessions, statusStore, jumpTo, t } = props
      const statuses = useStatusSnapshot(statusStore)
      const list = useSessions(snapshot => snapshot)
      const [expanded, setExpanded] = React.useState(false)
      const [dismissed, setDismissed] = React.useState(loadDismissed)
      const text = typeof t === 'function' ? t : tr

      const waiting = React.useMemo(() => collectWaiting(statuses, list), [statuses, list])
      const currentId = React.useMemo(() => mainViewId(list), [list])

      /**
       * A Session whose card is already in front of you does not need a pill —
       * but it must not need a title badge either, or the tab strip would
       * advertise a Session this tab cannot usefully jump to. Both surfaces
       * therefore count the same reachable set.
       */
      const reachable = currentId === undefined
        ? waiting
        : waiting.filter(row => row.sessionId !== currentId)

      // Pending and finished are counted apart: the pill says how many
      // decisions are blocking the agent, not how many turns happened.
      // Dismissal only ever hides the finished group; a pending row is a
      // decision that still blocks the agent, so it is never hidden.
      const pendingRows = reachable.filter(row => row.kind !== 'done')
      const doneRows = reachable.filter(row => row.kind === 'done' && !isDismissed(dismissed, row))

      React.useEffect(() => { saveDismissed(dismissed) }, [dismissed])

      /** Hide every finished Session currently listed, and remember it. */
      const dismissAll = () => {
        if (doneRows.length === 0) return
        const next = new Map(dismissed)
        for (const row of doneRows) next.set(row.sessionId, row.updatedAt)
        for (const sessionId of next.keys()) {
          if (next.size <= DISMISS_LIMIT) break
          next.delete(sessionId)
        }
        setDismissed(next)
      }

      // Hand the shortcut resolver the actionable rows this render computed.
      // Finished Sessions are deliberately excluded: the shortcut promises the
      // *next Session waiting for you*, and jumping to one that already
      // answered itself would not keep that promise.
      waitingSnapshot = { rows: pendingRows, currentId }

      useTitleBadge(pendingRows.length, doneRows.length)

      // `reachable` still holds dismissed rows, so the empty state has to be
      // judged on what is actually visible.
      const visibleCount = pendingRows.length + doneRows.length
      React.useEffect(() => {
        if (visibleCount === 0 && expanded) setExpanded(false)
      }, [expanded, visibleCount])

      const rootRef = React.useRef(null)
      React.useEffect(() => {
        if (!expanded) return undefined
        const onKeyDown = event => {
          if (event.key === 'Escape') setExpanded(false)
        }
        // Close on a click outside the pill/panel without stealing that click
        // from the app: the listener only observes.
        const onPointerDown = event => {
          const root = rootRef.current
          if (root !== null && event.target instanceof Node && root.contains(event.target)) return
          setExpanded(false)
        }
        window.addEventListener('keydown', onKeyDown)
        window.addEventListener('pointerdown', onPointerDown, true)
        return () => {
          window.removeEventListener('keydown', onKeyDown)
          window.removeEventListener('pointerdown', onPointerDown, true)
        }
      }, [expanded])

      if (visibleCount === 0) return null

      /**
       * `⚠2 · ✓1` when both exist, and the plain sentence when only one does.
       * The dot follows the more urgent of the two so the pill's colour keeps
       * meaning "there is a decision to make".
       */
      const label = pendingRows.length > 0 && doneRows.length > 0
        ? text('pillBoth', { pending: pendingRows.length, done: doneRows.length })
        : pendingRows.length > 0
          ? (pendingRows.length === 1 ? text('pillOne') : text('pillMany', { n: pendingRows.length }))
          : (doneRows.length === 1 ? text('pillDoneOne') : text('pillDoneMany', { n: doneRows.length }))

      const pillTitle = pendingRows.length > 0 ? text('pillTitle') : text('pillTitleDone')

      /** One list row. Finished rows are visually quieter than actionable ones. */
      const renderRow = row => h('li', { key: row.sessionId },
        h('button', {
          type: 'button',
          className: row.kind === 'done' ? 'approval-radar-item approval-radar-item-done' : 'approval-radar-item',
          title: row.cwd === undefined ? row.title : `${row.title} — ${row.cwd}`,
          onClick: () => {
            setExpanded(false)
            jumpTo(row.sessionId)
          },
        },
          h('span', { className: 'approval-radar-item-title' }, row.title),
          h('span', { className: 'approval-radar-item-meta' },
            h('span', {
              className: row.kind === 'done'
                ? 'approval-radar-item-kind approval-radar-item-kind-done'
                : 'approval-radar-item-kind',
            }, text(KINDS.get(row.kind)?.labelKey ?? row.kind)),
            h('span', { className: 'approval-radar-item-cwd' },
              row.cwd === undefined || row.cwd === '' ? text('noCwd') : shortCwd(row.cwd)),
          ),
        ),
      )

      return h('div', { className: 'approval-radar', ref: rootRef },
        h('button', {
          type: 'button',
          key: 'pill',
          className: pendingRows.length > 0
            ? 'approval-radar-pill'
            : 'approval-radar-pill approval-radar-pill-done',
          title: pillTitle,
          'aria-expanded': expanded,
          onClick: () => { setExpanded(value => !value) },
        },
          h('span', {
            className: pendingRows.length > 0
              ? 'approval-radar-dot'
              : 'approval-radar-dot approval-radar-dot-done',
            'aria-hidden': 'true',
          }),
          h('span', null, label),
          h('span', { className: 'approval-radar-chev', 'aria-hidden': 'true' }, expanded ? '▲' : '▼'),
        ),
        expanded
          ? h('div', {
            key: 'panel',
            className: 'approval-radar-panel',
            role: 'dialog',
            'aria-label': pendingRows.length > 0 ? text('panelTitle') : text('panelFinished'),
          },
            pendingRows.length === 0
              ? null
              : h('div', null,
                h('div', { className: 'approval-radar-head' }, text('panelTitle')),
                h('ul', { className: 'approval-radar-list' }, pendingRows.map(renderRow)),
              ),
            doneRows.length === 0
              ? null
              : h('div', null,
                h('div', { className: 'approval-radar-head' },
                  h('span', null, text('panelFinished')),
                  h('button', {
                    type: 'button',
                    className: 'approval-radar-dismiss',
                    title: text('dismissHint'),
                    'aria-label': text('dismissLabel'),
                    onClick: dismissAll,
                  }, text('dismissAll')),
                ),
                h('ul', { className: 'approval-radar-list' }, doneRows.map(renderRow)),
              ),
          )
          : null,
      )
    }

    const inject = ['slots', 'locale']

    /**
     * Install copy, styles, the overlay seat, and the jump shortcut.
     * @param ctx - Client root context.
     */
    function apply(ctx) {
      ctx.effect(() => {
        const disposeZh = ctx.locale.register(NS, 'zh', zh)
        const disposeEn = ctx.locale.register(NS, 'en', en)
        translate = ctx.locale.bind(NS)
        return () => {
          translate = null
          disposeZh()
          disposeEn()
        }
      }, 'approval-radar: dictionaries')
      ctx.effect(() => installStyles(), 'approval-radar: styles')

      /** Open a Session and put the keyboard on whatever card it reveals. */
      const jumpTo = sessionId => {
        const workspace = resolveWorkspace(ctx)
        if (workspace === undefined) return
        workspace.openSession(sessionId)
        focusApprovalCard()
      }

      ctx.slots.inject('shell.overlay', function* () {
        yield ctx.slots.register({
          name: 'shell.overlay',
          id: 'approval-radar',
          order: 900,
          locale: NS,
          // Resolved per render rather than once at apply time: on 0.3.x the
          // table belongs to a package this plugin cannot name in
          // `dsh.client.inject`, so it may be provided after this plugin is
          // applied but before the shell first renders the seat.
          inject: () => ({ jumpTo, statusStore: resolveStatusStore(ctx) }),
        }, ApprovalRadar)
      })
      // Optional: the seat is absent in compositions without the shortcut
      // service, and the pill still works there.
      ctx.inject(['shortcuts'], scope => {
        scope.effect(() => scope.shortcuts.register({
          id: SHORTCUT_ID,
          label: () => tr('shortcutNext'),
          aliases: ['approval radar', 'next approval', 'waiting approval'],
          // No `web:linux` entry, deliberately. `isWebBindingAllowed` admits
          // only three hard-coded combinations on Linux Web (`Slash+primary`,
          // `Comma+primary+shift`, `Period+primary+shift`), and `register`
          // *throws* on a profile it rejects — so declaring one here would
          // abort this whole registration on every platform, not just Linux.
          // The shipped `settings.open` omits it for the same reason. The pill
          // is the primary surface; the shortcut is the convenience.
          defaults: {
            'desktop:macos': { code: 'KeyJ', modifiers: ['primary', 'shift'] },
            'desktop:windows': { code: 'KeyJ', modifiers: ['primary', 'shift'] },
            'desktop:linux': { code: 'KeyJ', modifiers: ['primary', 'shift'] },
            'web:macos': { code: 'KeyJ', modifiers: ['primary', 'shift'] },
            'web:windows': { code: 'KeyJ', modifiers: ['primary', 'shift'] },
          },
          regions: ['page', 'editable'],
          modals: [],
          resolve: () => {
            if (resolveWorkspace(ctx) === undefined) return { status: 'pass' }
            // The mounted radar already filtered out the Session on screen.
            const snapshot = waitingSnapshot
            const next = snapshot === null ? undefined : snapshot.rows[0]
            if (next === undefined) return { status: 'pass' }
            return { status: 'handled', run: () => { jumpTo(next.sessionId) } }
          },
        }), 'approval-radar: jump shortcut')
      })
    }

    return { inject, apply }
  },
})
