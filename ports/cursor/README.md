# Agentic Workflow HQ for Cursor

> **Status: untested.**

A separate, local desktop editor extension and Cursor-specific observation bridge. **This is a standalone port**, not the Hermes plugin, VS Code edition, or a shared runtime. It runs its own board and notes for one trusted local workspace. This build is not installed, published, signed or tested against a live Cursor account.

## What works

| Surface | Behavior |
| --- | --- |
| Office | The pinned Hermes visual renderer, original high/low artwork, day/night lighting, rotation, animated characters, screen-share masking, optional locally synthesized game effects, Ping Pong and ORBITAL pinball. No fictional live population. Office is useful even with observation off. |
| Cursor session observation | Off until explicit owner approval. Uses the desktop `vscode.cursor.plugins.registerPath` bridge when available. The local plugin observes `beforeSubmitPrompt` and `stop` only, with a bounded pseudonymous receipt inbox. Turn state is not a confirmed job status; stale observations become unknown and never close a card. No prompts, attachments, transcripts, email, model invocation, credentials, token usage, or editor database is retained/read. |
| Real local Kanban | Six columns: Backlog, Ready, In progress, Blocked, Review and Done. Stable IDs, create/edit/project/assignee, drag or status dropdown, native confirmation to close, reopen, and a durable change/evidence trail. It is this edition's board, not the host's issue tracker or Hermes board. |
| Agentic Brain | Off by default. Explicit owner closures can generate immutable linked Markdown and visible task/project/assigned-label/receipt graph nodes. Graph search/sort/zoom, project focus, details. Reopened cards retain prior receipts and subsequent closures earn a new receipt. No inferred completion and no implicit import of prior closes. |
| Obsidian | Explicitly choose one bounded local Markdown file; confirmed import retains inert multiline text, with basic secret-like masking (not a DLP guarantee). Opt-in owner export targets only an existing real folder named Agentic Brain, rechecks current recording consent and folder identity before each write, and uses exclusive create. Exact known files count as present; different files, aliases or invalid grants are not overwritten. Select a task node before importing to link the reference to that task. |
| Privacy | Folder data lives under the extension's local storage scoped to the canonical workspace, not in source-control files. Untrusted, remote and multi-root workspaces fail closed. Turn off observation to remove its receipts; stop Brain recording to hide retained local notes and stop further recording/export. Exported copies under the owner's control are not recalled. No model or agent reads are enabled. |

Reopened or edited cards cannot be changed by an earlier pending confirmation from a second window; refresh a stale board before retrying. The Board retains its own audit history, not copies of Brain receipt snapshots. Choosing a note or export folder authorizes that selection, not a different entry subsequently placed at the same path. A recording-consent change expires pending note actions. Other visible HQ windows refresh their Brain when the owner's consent changes; no filesystem content is scanned to detect this.

## Owner workflow after a separately approved local install

Open a single trusted local folder in a compatible Cursor/Grok Build desktop editor. From the Command Palette run **Agentic HQ Cursor: Open Office**, **Open Kanban**, or **Open Agentic Brain**. Launching HQ never starts a model, posts an issue, or enables hook observation. The observation command uses the Cursor bridge only when its documented API exists, and needs Node on PATH for the opt-in plugin process. Check Customize → Hooks to verify native registration on that specific host version. The independent board and Brain remain usable if the bridge is missing. Do not install on a live account until the owner approves a native test.

## Deliberate gates and limits

No hosted/cloud agents, provider credentials/tokens, direct control of a running model, Hermes profile setup, linked Hermes Kanban, live TV playback, or native provider-network features. No recursive or whole-vault read, auto-export, task inference, agent/MCP access to Brain, or model calls. A supported caller-identity/reader-consent interface would be needed before enabling non-owner note exposure. Pseudonymous status receipts are not proof of an agent running a verified task. The board is intentionally local and not a full replication of Hermes scheduling, worker dispatch, or multi-machine collaboration. Scope: 180 cards, up to 80 audit entries (creation if still present, plus recent changes; older omissions are visibly marked) and 80 Brain captures per card, latest 180 captured completions in the owner graph feed, up to 80 selected references, at most 80 new export attempts per action, 16,000 input characters per reference (8,000 retained after masking), 360 recent observations. Working display expires after five minutes without a signal. Folder paths and user-selected note contents are never sent to a service by this extension. The renderer's original local lounge animation is available; external television channels are not supported.

The owner decides whether to submit or release; there is no install/publish script. This project depends only on built-in Node modules and the editor API. No dependency download is required.

## Reproduce

- `node scripts/derive.cjs` deterministically generates `media/office.mjs` from the pinned, byte-exact Git blob; no access to a Hermes checkout is needed.
- `npm test` runs synthetic tests (Node 20+).
- `node test/browser-smoke.cjs` uses an already installed Windows Chrome and a disposable synthetic workspace/profile; set `HQ_TEST_CHROME` to an existing binary as needed. This shim is test-only and is not packaged.
- `node scripts/package.cjs` creates a local unsigned VSIX under `package-output`, without using a package registry or installing anything.

Pinned Hermes reference `dffacc52ad63c8ddf6c2a31952c5d909ebe8cf56`; upstream renderer Git blob `017920637402d2ea69e01f217abbb77849b0fe27`. The exact upstream renderer and its license are tracked; native Hermes registration is excluded from the generated browser module. Shipped and unverified details are recorded in this port README.

Cursor host references: [Extensions](https://cursor.com/docs/configuration/extensions), [desktop host extension API](https://docs.grok.com/build/agents-window/extension-api), [agent hooks](https://cursor.com/docs/hooks), [plugin manifest](https://cursor.com/docs/plugins), [editor Webview API](https://code.visualstudio.com/api/extension-guides/webview). Current Cursor docs may redirect to Grok Build; test the exact target desktop version before release.

### Local receipt recovery
A successful card close or selected-reference copy first commits the authoritative record atomically. Linked Markdown files are then created exclusively from that same immutable receipt, including local task and project anchors. If a file write fails, the board remains truthful and the next recording-enabled Brain view retries only already accepted records within the current consent generation. Collisions are reported and never overwritten. A failed receipt commit creates no provisional note. The selected reference's actual open descriptor and read contents must retain the owner-approved identity, size and timestamps. No external automatic export is enabled.

### Recovering from an interrupted writer (owner, offline only)

1. If an owner write says another operation may be in progress, first let it finish and retry. A lock’s age is not proof it is unused. Do not remove or rename a lock while any Cursor/Grok extension host or HQ writer could still be running.
2. If the message persists, use **Agentic HQ Cursor: Copy Owner Lock Path** for the affected trusted local workspace. This read-only command copies the exact lock folder path only after you confirm; it never removes a lock. Save the path privately. If the lock goes away, no recovery is needed.
3. Fully restart the computer. Before opening or restoring any Cursor/Grok windows, extension hosts or HQ writers, use the saved path to inspect the exact empty, non-alias `owner-write.lock` folder under this workspace’s extension-private storage. If any writer may still be running, or the folder is absent, nonempty, an alias, or not the exact path, stop. Do not rename a workspace folder, card, note or consent file.
4. If you can confirm this exact empty lock was left by an interrupted writer and all writers are stopped, rename just that folder to a unique `owner-write.lock.stale` backup name in the same directory. Keep the backup, reopen Cursor/Grok, and retry your owner action once. The plugin never reclaims locks on its own or bypasses a live lock.
