# Agentic Workflow Headquarters for Orca

> **Status: untested.**

An independent Orca Desktop Alpha v2 plugin: the animated office and arcade from the reviewed Hermes release, a real local Kanban, and workspace-scoped Agentic Brain. It does not need Hermes, any other HQ port, a localhost service, package manager or network connection.

## Build or run a synthetic check

```powershell
node scripts/build.mjs
node --test tests/*.test.mjs
```

`dist/plugin` is a self-contained Orca plugin directory. Its manifest is at the root. A native trial is **not** authorized or performed by this build: only after owner approval, use that directory in an appropriate disposable Orca Desktop workspace/profile, review capabilities before enabling, and use the HQ sidebar or **New Agentic HQ Office** (a .hq-office tab) for more room. Minimum version follows the isolated editor and manifest capabilities: Orca Desktop 1.4.248 or newer. Browser-client fallback and older Orca hosts are not claimed.

## What it does

- **Office:** the original approved vector/raster isometric renderer, animated figures, real clock/day-night art, visual quality, rotation/zoom, share-privacy mode, optional sound, Ping Pong and ORBITAL Pinball. Status comes from Orca's permissioned `agents.list` in the focused workspace, refreshed on workspace/agent events. It reads no transcript, terminal output, provider usage or task payload. An Orca `done` status says only the agent's current work ended; it does not close an HQ card. The TV only offers a separate, user-clicked external link on Orca (no embed/network requests within HQ).
- **Kanban:** independent workspace board with Backlog, Ready, Running, Blocked, Review, Done and Archive. Stable IDs, create/edit/assign/drag or move, prerequisite validation and cycle detection, explicit evidence-backed Done and reopen, persistent audit, stale revision protection, archived history. A manually assigned label is not a native dispatch or claim of an observed run. The separate Orca workspace-board command opens Orca's own surface; it isn't used as a fake HQ board source.
- **Agentic Brain:** opt in for future owner-confirmed completions; no historical backfill. Completion captures immutable plain-text evidence, card ID, assignment label and prerequisite links in one persisted operation with the board. A workspace graph, text search and evidence inspector are available while recording is enabled. Stop hides retained records and prevents new capture; **Remove saved Brain copies** clears copies without deleting board cards or external files.
- **Optional Obsidian workflow:** manually select a single Markdown file in Orca's documented file picker, then explicitly confirm a local inert copy. User may save individual records into an Obsidian folder through the native Save As dialog; no folder grants, path discovery, implicit or programmatic overwrite, batch auto-export, vault scan, MCP agent access or change to originals. Orca's Save As dialog controls the final destination and any explicit replacement you request. Provider/tool launches, background automation and agent memory sharing are not exposed.

## Permission and safety

The Orca manifest requests workspace metadata, agent read and private key/value storage. Its trusted worker is needed to serialize durable mutations across windows and uses only those host APIs, no filesystem, child process or network. Orca independently treats workers as full-access programs; inspect before authorizing. Workspace identity is checked before and after reads and before each write; each workspace gets its own private snapshot key. An already-dispatched native write can finish in the previously confirmed workspace; no cross-workspace content is returned. The exact local board grants no access to other Orca workspaces or agents. Synthetic fixtures do not contact providers, launch the native app or touch real files.

Limits: up to 180 cards, 120 retained Brain records, 16 prerequisites per card, 300 history entries per card, 180 KiB total encoded workspace snapshot (effective cap may be lower if an Orca host is stricter). An over-limit change is refused without replacing prior data. The graph visualizes the latest 40 records; search covers all retained visible records. A Save As click rechecks the current workspace, record revision and recording preference before invoking the native chooser; a dialog already opened cannot be recalled. A local board action supersedes an in-flight export verification before the chooser is dispatched. A changed recording preference invalidates pending note selection; same-origin screen-share changes hide private panels, including a reply that arrives before the storage notification. No editor document contents are read on startup.

Selected-note import accepts at most 16,000 input characters and 8,000 retained characters, rejects duplicates and generated exports, and masks common known patterns on a best-effort basis. Brain completion evidence and selected copies redact complete private-key blocks, or the rest of the input when a private-key block has no matching end marker. New card text, edits and completion history also mask known patterns before storage, including quoted JSON passwords with spaces or escaped characters. Existing saved data is not rewritten. Do not supply credentials or secrets; arbitrary sensitive text cannot be detected reliably.

## Source and contracts

Original audited renderer is the exact tracked file from private Hermes `clean-1.0` commit `dffacc52ad63c8ddf6c2a31952c5d909ebe8cf56`, SHA-256 `2805124edc24032f6b01310f403ab262e65c07d576cea869160c0f3535208fab`. The reproducible build strips Hermes registration and adds the Orca metadata/TV adaptation; no Hermes service is included.

- [Orca manifest v2](https://github.com/stablyai/orca/blob/main/docs/reference/plugin-manifest.md)
- [Orca host API](https://github.com/stablyai/orca/blob/main/docs/reference/plugin-host-api.md)
- [Orca plugin authoring](https://github.com/stablyai/orca/blob/main/docs/reference/plugin-authoring.md)
- [Orca isolated frames](https://github.com/stablyai/orca/blob/main/docs/reference/plugin-isolated-frames.md)
