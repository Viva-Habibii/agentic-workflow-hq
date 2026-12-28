# Agentic Workflow Headquarters — OpenClaw

> **Status: untested.**

A standalone native OpenClaw Control UI plugin, adapted from Agentic HQ's cleared 1.0 visual runtime. This is its own package, backend, board and storage; it does not run or depend on Hermes or any other port.

## What works

- Native page and navigation registration using the OpenClaw Control UI v1 host contract. The office uses only the host's currently authorized agent roster and session observer. Active runs animate as working; incomplete or unavailable activity is unknown. Idle figures are a visual metaphor for explicitly reported absence of active runs, not proof of breaks. Scope changes dispose the view. Screen-share privacy hides identities and closes sensitive surfaces.
- Original isometric office, characters, chair/typing animation, first-person ORBITAL pinball and first-person ping pong from Agentic HQ. Built-in non-musical sound effects remain opt-in; visual quality, camera and reduced-motion behavior retained. No playable paper toss (same as approved base).
- Native Workboard when installed/enabled: bounded paginated default Cards board snapshots, revision consistency check and change notifications, native Workboard navigation. Review is not Done. There is no private database or transcript scan.
- **Durable local Kanban fallback** if the native Workboard RPC is explicitly absent/disabled. The plugin owns its cards and history: create, edit, assign a configured allowed agent, select up to 32 prerequisite cards (cycles refused; unfinished prerequisites prevent advancement to Ready, In progress, Review or Done), move To do/Ready/In progress/Review/Blocked/Done, explicitly accept completion with evidence, reopen, view history. Stale writes are rejected by revision. In-progress is a manual board status, never evidence of a running model. No task starts, stop, dispatch or hidden run controls. A denied or transiently failed native RPC is not silently replaced with a different data source.
- Local board tasks are stored in the Gateway state directory under the plugin-specific folder. Access requires a private Gateway administrator, current authenticated session-action authority and allowed agent. There is no implicit multi-user sharing. Local board Brain records accepted closure events only after opt-in (or separately selected historical backfill); reopening retains evidence and a later accepted closure yields a separate event. Brain settings, selected notes, cards and audit history are durable on that Gateway.
- Agentic Brain with interactive graph, provenance, filtered search, opt-in recording, one explicitly selected Markdown file at a time, literal masked preview and confirmation (up to 16,000 source characters and 8,000 masked characters; an over-limit copy is rejected in full, never truncated), and manual generated Markdown download. Optional local-board agent tool requires host allowlisting, explicit reader permission, owner-private memory audience and current invocation/audience; completed records are restricted to the still assigned agent and selected reference copies to explicitly listed readers. No automatic retrieval, model calls or original-file modifications.
- Native Workboard Brain observes Done cards through the authenticated browser RPC, but a native Done status is not an owner acceptance. Open Agentic Brain and use Sync updates, then Confirm and record on each desired card. Agents with enabled Workboard tools can move or complete cards, so HQ rejects stale confirmations and requires a separate current owner action. Review never records completion. Existing Done cards are baseline-only unless explicitly offered for confirmation as backfill. Each observed re-close is separate; repeated Sync and edits while Done do not duplicate it. Workboard event IDs distinguish a new closure where available; otherwise HQ must observe the intervening open state. This is bounded account-bound tab recovery, not a server archive or proof of a native run. Lost cards, a changed assignee or lost agent permission hide the corresponding records. Old inferred records are retained but not displayed or exported as accepted.
- Workflow assignment preview and recap from bounded visible board facts, no speculative eligible-worker, release receipt, provider capacity or collision claims. Session input/output counts are shown only when supplied, not guessed. Open the authorized native session for richer details; HQ does not reconstruct chat tools or expose raw logs.
- Official TV channels and custom validated YouTube link, only connected after an explicit choice; Office sound and normal host CSP/embed behavior still apply. External navigation is explicit; no external media requested by test harness.

## Package and later native validation

This source ships a dependency-free compiled JS browser bundle plus a JavaScript Gateway entry. Node 22+ supports the local build and tests.

```sh
npm run build
npm run build:check
npm test
```

The native SDK is experimental; validate against a pinned compatible OpenClaw build before use. The local package includes `openclaw.plugin.json`, the compiled entry in `dist/control-ui`, and the standalone `index.js` backend. In an **owner-authorized disposable OpenClaw** environment, later run the host validation and local install workflow described by OpenClaw. The following are documentation only, not performed here:

```sh
openclaw plugins validate --root .
openclaw plugins install .
openclaw plugins inspect agentic-workflow-hq-openclaw --runtime
```

Enable native Workboard separately only if desired. Do not enable it automatically: switching source does not merge/import/overwrite either board. On a trusted loopback or HTTPS Control UI, open Agentic Workflow HQ in its plugin page navigation. If native plugin UI is disabled or operator scope is unavailable, the view cannot mount. Older host SDKs without explicit current authority are intentionally gated.

## Privacy and constraints

No embedded OpenClaw credentials, private files, raw transcripts or vault access. The backend accepts bounded JSON via registered native session actions, never an unsecured custom listener. It stores only plugin-owned records, masks recognizable credential/email/path patterns including full or cut-off private-key blocks and quoted JSON passwords (not a guarantee to catch arbitrary secrets), caps the file at 8 MiB, refuses >1,000 cards/records, 200 events per card and >100 selected local notes. Existing records are not silently dropped to make space. This update masks older Brain text again when served; it does not rewrite old data files or previously downloaded copies. File writes use a new exclusive temporary file + flush + rename, process-local synchronous revisions. Concurrent separate Gateway processes targeting the same state directory are unsupported. Local note clear requires explicit repeat confirmation and never deletes board history or already-downloaded copies.

Native Workboard read pages and occupied observation IDs are limited to 500 cards; native browser Brain limits 100 records/40 imports plus 400,000 JSON characters. Use Clear local records and stop recording only if you intend to erase the browser copy; downloads and the native board are unaffected. The native provider denies in-process cross-plugin Gateway RPC for untrusted external plugins; no server-to-server Workboard reads, browser credential capture, loopback bypass or hidden DB. Native recovery can be lost when closing/switching accounts/tabs; download records explicitly for retention. Local board is durable. Native Obsidian folder selection/exclusive writing and automatic export are unavailable on this host API, and whole-vault scanning is deliberately not implemented. Individual generated Markdown downloads are explicit and preserve multiline reference bodies as inert indented blocks; the user manages where to place them. Downloaded copies remain outside HQ's scope.

Agent creation/model setup, provider quota identity, real Stop/steer, raw transcript views, release proof and eligible-driver dispatch mutation are not implemented by HQ; use native OpenClaw controls. The UI never fabricates them. Native Workboard settings, real host package validation, actual authenticated gateway, native audio/TV embedding and platform-specific deployment were not tested.

## Verification and provenance

Migrate from source commit `dffacc52ad63c8ddf6c2a31952c5d909ebe8cf56` (Agentic HQ canonical 1.0). The visual and game code is local; no other port or app runtime shared. MIT license retained.

`tests/port.test.mjs` tests durable board operations, closure evidence and reopen, stale revision/privacy gates, Board Brain consent and scoped search, native paginated Workboard and fallback, real session status, games, literal Markdown and compiled page activation. `tests/browser-smoke.mjs` uses a temporary loopback synthetic host and the real packaged entry/backend, never an actual Gateway. Browser smoke needs an already-installed Chrome executable. It writes synthetic evidence to the ignored evidence directory.

Official contracts consulted December 28, 2026: [Feature plugins](https://docs.openclaw.ai/plugins/feature-plugins), [Workboard](https://docs.openclaw.ai/plugins/workboard), [Native UI and manifest surfaces](https://docs.openclaw.ai/plugins/manifest/surfaces), [Runtime state](https://docs.openclaw.ai/plugins/sdk-runtime/state-and-system), [Gateway and nodes](https://docs.openclaw.ai/plugins/sdk-runtime/gateway-and-nodes), [Optional tools and private audience](https://docs.openclaw.ai/plugins/tool-plugins). Native UI type/activation reference: https://raw.githubusercontent.com/openclaw/openclaw/main/src/plugin-sdk/control-ui.ts and session-action registration: https://raw.githubusercontent.com/openclaw/openclaw/main/src/plugins/host-hooks.ts .
