# DSH client API map

What this plugin's client half touches, and how to look up the rest.
Checked against `@deepseek-ai/dsh` 0.2.2-rc.5 and 0.3.0-rc.1.

## How to look things up

Installed packages ship type declarations for everything, sources for some, and
minified bundles for all. Read in this order:

1. `lib/types/**/*.d.ts` — the contract. Small, greppable, and where the
   authoritative doc comments live.
2. `src/` — present in several packages. Real implementation, readable.
3. `lib/*.js` — minified. Grep with `-o` and a narrow pattern; never dump one.

Install root: `$(npm root -g)/@deepseek-ai/dsh/node_modules/@deepseek-ai/`.

## Services read

| Service | Read as | Used for |
| --- | --- | --- |
| session status table | `ctx.get('uiSession.sessionStatus')` (0.3) or `ctx.get('uiSession').sessionStatus` (0.2) | `Map<SessionId, SessionStatus>`: pending + finished counts |
| workspace | `ctx.get('uiWorkspace')` | `openSession(target)` to jump |
| session catalog | `ctx.get('sessions')` | list rows, `updatedAt` (per-completion key for dismissals), `subagentAddress(id)` |
| shortcuts | `ctx.inject(['shortcuts'], …)` | the ⌘⇧J command |

## Version drift

| What | 0.2.x | 0.3.x |
| --- | --- | --- |
| status table | plain field on the `uiSession` service | sub-service `uiSession.sessionStatus`, owned by `dsh-client-ui-session-status` |
| `useSessionStatus` root hook | published by `dsh-client-ui-session` | published by `dsh-client-ui-session-status` |
| `SessionStatus.completionFailed` | absent | new field |

The list row's `SessionSummary.updatedAt` is read (it keys dismissal per completion) and never written.

Both versions expose the table as `{ getSnapshot, subscribe }`, which is why
`client.js` reads the service instead of the root hook: the hook's owner is
version-dependent and `dsh.client.inject` can only name one of them.

## Gotchas

- **`parentId` does not mean subagent.** `dsh-session/types` warns that ordinary
  forks may retain their source id there. Classify with `origin === 'subagent'`.
- A delegated child's `approvalPolicy` is pinned to `'never'`, so a child never
  waits on an approval (`dsh-subagent/lib/types/child-agent.d.ts`).
- `shell.overlay` is click-through; each entry opts back into pointer events.
- Shortcut `defaults` must omit `web:linux`: `isWebBindingAllowed` admits three
  hard-coded combinations there and `register` throws on anything else, which
  would kill the registration on every platform.
- `engines.dsh` is evaluated with `includePrerelease`, so an upper bound needs
  the `-0` suffix (`< 0.4.0-0`). `test/engines.mjs` enforces the shape.
- Approval card hooks: container `[data-approval-key]`, focusable body
  `[data-approval-scroll]`.

## Primary sources

- `dsh-session/lib/types/types.d.ts` — `origin` / `parentSession` semantics.
- `dsh-subagent/lib/types/child-agent.d.ts` — delegation policy overrides.
- `dsh-app-boot` `unmetRequirements` — how `engines.dsh` is checked.
- `dsh-client-ui-session-status/lib/types/client/status.d.ts` — the 0.3 table.
