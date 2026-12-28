# Agentic Workflow HQ for DeepSeek Harness

> **Status: untested.**

An independent package for the official **DeepSeek Harness**, not a DeepSeek API client and not a Hermes plugin. No other HQ port or local server is required when the native plugin is loaded. Local native activation requires separate authorization and was not performed for this handoff.

## What it includes

- HQ’s reviewed animated office, lighting/artwork and playable Pinball and Ping Pong, derived deterministically from the exact approved renderer. Start sound explicitly. The local Desks view creates visual desk labels and manually marked status, not an agent or a transcript.
- An eight-lane local Kanban: Triage, Backlog, Ready, Running, Blocked, Review, Done and Archived. Stable card IDs; descriptions, priority, assignment labels, explicit dependencies, stale-revision protection, movement, audit history, close, reopen and archive. Review → Done requires evidence and a deliberate operator confirmation. Neither an agent’s turn ending nor manually marking a desk status closes or dispatches a card.
- Agentic Brain: recording is **off by default**. When explicitly enabled, only a future confirmed closure creates an immutable linked Markdown record. Reopening preserves prior evidence without fabricating another closure. Search the local collection, select graph nodes for linked evidence, and download one generated Markdown copy. Recording off hides records and stops recording and export, without deleting past records.
- Optional Obsidian interoperability is intentionally explicit and local. Select one small Markdown file, review its bounded best-effort-masked literal text and confirm the copy. Link selected copies to cards and export individual generated Markdown downloads for moving to an Obsidian vault. Nothing automatically scans or writes to the vault; there is no background or whole-vault sync. The browser controls the save dialog and existing-file behavior, not HQ. Never use this as a secret store.
- Screen-share privacy hides local desk labels, card titles and notes in the current HQ panel only. It is not a system-wide broadcast privacy setting. The native panel never grants records to an agent, provider or model.

## Data and host boundaries

The active UI uses an IndexedDB database for its own local origin, not a DeepSeek Session log, Hermes database, other HQ port or shared service. Native and preview storage namespaces are separate. One local board carries up to 300 cards, 16 manual desks, and 600 notes. Title/evidence and audit history are bounded; imported note copies are limited to 8,000 characters. IndexedDB transactions commit card changes and completion evidence together. Browser/profile data clearing removes the ledger; download important records first. The plugin does not add a gateway route, background native actor registration, provider model call, credential access, analytics, vault traversal, or live network video. Scope is the native local desktop application origin `dsh-app://app` or a loopback Web owner view, not remote/sharing origins. Other apps and existing notes are not modified.

DeepSeek’s experimental Agent Teams board is not bridged: it is scoped to a living Session/Team and exposes a different state machine and authority model. HQ’s standalone owner-operated board intentionally implements acceptance, close/reopen and audit; it does not present local labels as real agent execution or overwrite Teams tasks. Live agents, session/worker action, actual quota/timing, direct vault writes and TV streams are unavailable in this port. No automatic task dispatch.

## Host contract and local verification

Targeted contract: DeepSeek Harness `dsh-v0.4.0-rc.1` release commit `a27af8b2726eccfcbdbffc1c79b5100248bb81bc`. The package declares an exact `engines.dsh` pin; revalidate before widening. The official bundle declares `dsh.bundle.patch` and a package-name Cordis row. Its Web client uses the official lazy-CJS loader and a real root `main` panel plus paired `sidebar.panellist` registration. Host `ui-sidebar` performs active panel selection via `ctx.layout.selectPanel(id)`; the heavy office chunk loads only when opened. The shipped host face does not require any service or perform work at load time.

With existing Node 24+, from source:

```sh
node src/build.mjs
node --test test/*.test.mjs
node src/preview.mjs
```

Open the printed loopback URL. This is a real browser preview of the same packaged client chunk, not a real Harness activation. A separate, protected `HQ_ISOLATED_BROWSER=1` test can drive the preview using already-installed Chromium, a disposable profile and a synthetic board. Do not run it alongside other heavy browser jobs. See HANDBACK.md for actual verification.

The supplied archive is a local dependency-free package candidate. Do not install without separate confirmation. At a later authorized compatibility trial, use a disposable Harness Web/desktop profile at the pinned version and a local package path according to the [official bundling guide](https://github.com/deepseek-ai/deepseek-harness/blob/dsh-v0.4.0-rc.1/docs/user/develop/basic/publish.md); inspect the bundle layer before boot and verify panel discovery, privacy, persistence and cleanup. No publication, installation, or profile modifications took place.

Official contracts: [layout and main panel](https://github.com/deepseek-ai/deepseek-harness/blob/dsh-v0.4.0-rc.1/packages/client/ui-layout/README.md), [client modules](https://github.com/deepseek-ai/deepseek-harness/blob/dsh-v0.4.0-rc.1/packages/client/modules/README.md), [sidebar registration](https://github.com/deepseek-ai/deepseek-harness/blob/dsh-v0.4.0-rc.1/packages/client/ui-sidebar/src/client/index.ts), [Agent Teams](https://github.com/deepseek-ai/deepseek-harness/blob/dsh-v0.4.0-rc.1/docs/subsystems/agent-team.md).
