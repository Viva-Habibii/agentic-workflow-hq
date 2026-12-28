# Agentic Workflow Headquarters for OpenHands

> **Status: untested.**

An independent **App for Agent Canvas**, using manifest schema 1 and Canvas host API 1. It is a local candidate for a supported local/self-host Agent Server with Apps enabled; it is not an agent-runtime plugin or compatible with OpenHands Cloud. It does not need Hermes, any of the other ports, a companion server, or npm dependencies.

## What it actually does

- **Office:** the reviewed isometric Office artwork and animation, real playable Orbital pinball and ping-pong, yaw/quality controls, and local sound preferences. You can open a desk for the status of a conversation you explicitly observed. The browser does not read transcripts or invent progress, cost, model, token totals, task attribution or worker status. An observed status is a snapshot, not monitoring. No external TV player is loaded.
- **Kanban:** persistent seven-lane HQ board, immutable card IDs, editable titles/descriptions/projects/assignees/priorities, dependencies, revision-checked changes, drag or button move, audit notes/history, explicit completion evidence, reopening and archive. Running requires dependencies to be satisfied. Assigning or moving a card does not dispatch a conversation. This is a real, separately owned board, not Canvas's automation system or a proxy into a native board.
- **Agentic Brain:** opt-in only; an explicit closure with evidence creates a note linked to the card and project. Review history remains distinct from a later reopened card. Search notes and inspect evidence and sources in the graph. Capture never backfills on enable. Private copies stay in the current browser's backend-scoped IndexedDB and are not available to agents through this app.
- **Optional Obsidian:** select exactly one Markdown file in the browser; inspect a masked copy and confirm. The whole masked selection must fit 8,000 characters (16,000 input characters and 64,000 file bytes maximum). An oversized copy is rejected rather than silently truncated. There is no folder scan or filename guessing. Download individual generated Markdown notes and their linked cards and place both in an Obsidian vault yourself. Imported bodies export as inert literal blocks. There is no direct or automatic write to a vault. Do not include confidential content you don't want stored in this browser; masking is best effort. Turning recording off hides records and blocks new capture/import; a prior consent dialog or download cannot resume after turning recording back on. Opening Agentic Brain or selecting/searching its notes reads current recording authorization before displaying its records or new detail; peer notifications and focus changes conceal its old view while rechecking. It does not delete past records or remove already downloaded files.
- **OpenHands links:** explicit single-conversation lookup by UUID through the authenticated Canvas adapter. Only a human-supplied local label and the returned status are shown in the desk. Optionally read one exact ticket revision by workspace ID plus ticket ID from the published Kanban Manager beta format. It does not list boards, read attachments, start a manager, dispatch agents, or write to the native board. The single ticket is read again before an observation can be accepted. First observation is a baseline. A later explicit observation of a genuine transition to **Verified** can create a Brain record when opt-in is on. **Finished** is not Verified and a finished agent run never closes a card. Native ticket layout may change, in which case this optional action stops safely. The package-owned board stands on its own.

## Scope and privacy

HQ's data is browser-local, namespaced by the backend ID, backend kind and organization ID supplied by Canvas. Data persists through navigation and reload; it is not synchronized between browser profiles or devices, and clearing site storage removes it. Canvas Apps run as trusted same-realm code, not an isolation boundary. Do not share a browser profile with people who must not see the board. Use the app's Hide HQ data toggle before presenting; it doesn't hide the rest of Canvas. No copy can be recalled after downloading. No unsupported app backend, external service, model, API key, shell action, native writes or auto-dispatch.

The app stores no telemetry or conversations by default. It requests only the exact explicitly entered conversation or the exact selected recognized native ticket (home metadata + one ticket JSON). It does not probe credentials or use direct WebSockets. Verified native completion does not prove who performed the work. The board snapshots and evidence data are transactional and revisions reject stale edits across views.

## Build and verification

Requires an existing Node.js 22+ runtime for development. No dependencies to install:

    node scripts/build.mjs
    node --check extension.js
    npm test
    node test/repro-claude-openhands.mjs
    node test/repro2-claude-openhands.mjs

The renderer is a verbatim Git blob in vendor/ and verified before rebuilding. Build adapts its local renderer boundary; generated extension.js is the deployable self-contained ESM. For a disposable smoke check only, use the already-installed Chromium:

    node test/browser.mjs

The smoke harness starts an ephemeral loopback fixture and fresh browser profile only. The host contract double returns fictional records. This is not evidence of live native mounting, actual Beta storage migration, embedded viewer compatibility, or behavior across Agent Server versions. Live trial requires separate approval.

## Package coordinate (documentation only; not executed)

The local archive unpacks to an app root containing canvas-extension.json, extension.js, icon.svg and supporting docs/license. In a separately approved trial, choose Customize > Apps > Add app > Backend-local path on a supported local Agent Server and point it to the extracted app root **as seen by the backend**. Review revision and trusted-code notice before enabling. Open **Workflow HQ** in the Canvas sidebar. Installing, enabling or testing in a live host was not performed.

Primary specifications:
- [OpenHands Apps for Agent Canvas](https://docs.openhands.dev/openhands/usage/agent-canvas/canvas-extensions)
- [Canvas host API 1 guidance](https://github.com/OpenHands/extensions/tree/main/skills/canvas-extension-api)
- [Kanban Manager optional ticket format](https://github.com/OpenHands/extensions/tree/main/apps/kanban-manager)
- [Agent Server conversation API](https://github.com/OpenHands/software-agent-sdk/blob/main/openhands-agent-server/openhands/agent_server/conversation_router.py)

Renderer lineage: Hermes clean-1.0 main commit dffacc52ad63c8ddf6c2a31952c5d909ebe8cf56; renderer Git blob 017920637402d2ea69e01f217abbb77849b0fe27. License retained. The canonical checkout was read only.

0.1.4: Mask Bearer credentials even immediately after a token, secret or API-key assignment. Existing stored records are not retroactively rewritten.
