# Agentic Workflow Headquarters for Claude Code

> **Status: started on Windows (activity display unconfirmed).**

An independent, local Claude Code plugin. The native compact panel handles orientation and turn status; the bundled browser companion runs the animated office, local Kanban board, Agentic Brain and arcade. It does not require Hermes, another port, an MCP server, an account, or an npm dependency. Desktop and hosted product compatibility have not been verified in a live host.

## What works in this port

- **Office:** the upstream isometric office, day/night visuals, animated actors, desk previews of opt-in lifecycle metadata, privacy mode, camera/quality/audio controls, ping-pong and ORBITAL pinball. Desktop-style graphics are rendered in the browser, not embedded in a Claude pane.
- **Real local Kanban:** durable numbered cards, edit title/description, assign an observed Claude actor, Ready → Running → Review → Blocked → Done transitions, explicit close and reopen, declared prerequisites and cycle validation, optimistic revision checks, and history on every action. Close requires written evidence. This board is independent of Claude's native task list; changing a card does not start, stop or dispatch a worker.
- **Agentic Brain:** optional durable Markdown after an actual local board close, or after the owner explicitly checks and confirms a native Claude task notice. Source and actor provenance, graph, search and filters. Closing, re-opening and closing a card again are distinct audited actions. An idle agent or a vetoable hook notice is never treated as proof.
- **Optional Obsidian workflow:** select and explicitly confirm one Markdown file, optionally link it to a recorded task, and download a newly generated Markdown copy. There is no vault scan, background folder grant, auto-writer or model tool with note access. Imported notes render as text; exports use indented literal Markdown for owner-provided content.
- **Native Claude integration:** official plugin manifest/skill, Node command hooks for project-opt-in lifecycle metadata, plus an optional compact Mod pane and prompt text on supported Claude Code surfaces. The pane never launches processes. Native task tool contracts vary and no live version was tested.

## Run isolated preview now

Requires Node.js 20+ and a modern local browser. No installation, account, network access or third-party npm packages are needed.

    node companion/cli.mjs serve --fixture

Open the printed loopback URL including its fragment. The fixture uses a separate temporary store with fictional actors and cards, never the owner's Claude configuration, project, tasks or vault. Stop with Ctrl+C. Do not share the printed URL: the fragment is a local access key, kept only in browser memory after opening, so refresh via the printed link. The companion binds only to 127.0.0.1, checks the exact Host and Origin, requires the per-run key for every data request, and serves no cross-origin frames or external media.

## Future owner-approved native trial

This delivery did **not** install, publish, activate or test against a live Claude CLI. If separately approved, use an isolated project/configuration first. Review the hook configuration before loading a plugin. Claude Code supports a local development load with its plugin-dir switch; the plugin directory is this checkout root. In a supported local client, run the namespaced office skill and use its explicit terminal command in the project root. The optional compact pane command is /hq-panel. The passthrough hook obtains its project and plugin data roots from Claude's documented environment and does nothing until the same canonical project has been opted in via the companion.

For an explicit non-fixture launch, provide the same approved persistent data directory as Claude's plugin data folder:

    node companion/cli.mjs serve --data "<absolute dedicated plugin data path>" --project "<absolute Claude project root>"

The process will not pick a global/real data path for you. In Capture settings, choose whether to record sanitized lifecycle metadata, whether to allow Brain recording, and separately whether to retain masked task subjects for pending notice review. All three default off. Nothing reads transcript files, full prompts/responses, usage/cost, tool argument content beyond narrow TaskUpdate id/status, native boards from disk, or remote providers. Provider/session dashboards and generic Hermes setup are not silently simulated. Session metadata is project-scoped, bounded and pseudonymous; unknown/stale activity is shown as such.

The latest 16 recently observed actors are shown; working is a recent SubagentStart without an observed finish, not a real-time assertion indefinitely. Session-end and stale events cannot turn into success, and delayed/unavailable events can make the roster incomplete. Native TaskCompleted can fire before a vetoable close; the adapter emits only a pending candidate. A structured same-task TaskUpdate result may add corroboration if the client provides it, but owner confirmation is still required. There is one native archival note per session/task identity; the native hook does not expose a revision that proves a second closure. Local board closure events have their own audit revisions. There is no second native scheduler.

## Data and failure behavior

- Dedicated store: configured plugin data folder, claude-hq subfolder, then a hash of the canonical project root. No fallback to a production directory. File data never leaves the loopback companion.
- Board operations use a single revisioned disk snapshot and a temporary process lock. Project-local records use atomic exclusive publication on a filesystem supporting hard links. A writer lock left after forced termination is fail-closed. Use the explicit owner recovery procedure below, never automatic deletion.
- Board cap 160 cards and 64 audit events per card, 1,500 records per observation/candidate store and 300 durable notes; refusal is explicit for owner write actions. Hook overflow or loss is not surfaced as proven inactivity. Compaction/retention tooling is not shipped.
- Disabling capture increments the consent fence on next opt-in; stale lifecycle/candidate data does not replay. Brain off hides notes and prevents new recording, not deletion. Existing notes reappear on re-enable; old pending candidates do not. Exported files remain under the owner's control. Board cards are separate owner-authored durable records and still available when capture/Brain are off.
- Selected Markdown files are limited to 8,000 characters. Longer files are refused, never silently shortened. Existing copies truncated by an older build cannot recover the missing text; the original is unchanged. The view shows the latest 40 completions and 40 references separately and discloses larger totals. Previously downloaded files do not update themselves; download again for corrected source wording.
- Capture settings reject stale saves from another window. Both consent and board locks use the same owner-only recovery procedure.
- A closure note carries local audit provenance; it does not prove external deployment or agent execution. If the card reopens, prior evidence remains historical and the inspector reflects current board status. Sync retries an interrupted publication of an accepted close even after reopen or a title-preference change. Turning Brain recording off cancels unmaterialized local notes and reports the cancellation in Capture settings; card state and audit history are retained. Re-enabling recording does not replay cancelled receipts.
- Scope bars and Screen share privacy apply to this web companion only, not Claude or other apps. Do not treat this tool as an account-level security boundary against another process of the same OS user.

## Test

    node --test tests/*.test.mjs

Headless smoke requires Node.js 22+ and an already-installed Chromium executable approved for use:

    node tests/browser-smoke.mjs

Source visual baseline: exact Hermes clean-1.0 commit dffacc52ad63c8ddf6c2a31952c5d909ebe8cf56. This package's host adapter and board are independent. Original office source hash and adaptation anchors are pinned in companion/adapt-office.mjs. Existing license retained.

Official host interfaces: [Claude Code manifest](https://code.claude.com/docs/en/plugins/manifest-reference), [hooks](https://code.claude.com/docs/en/hooks), [Mods UI](https://code.claude.com/docs/en/plugins/mods/interface).

## Permission and evidence integrity

Capture settings are revisioned. A stale window cannot restore recording after another window revoked it. Consent transitions and private capture/note publication use one short cross-process lock; an in-progress action produces an explicit retry instead of falsely confirming revocation. Successful revocation fences subsequent writes. A local card cannot reopen while its close-to-note publication is being reconciled; retry the reopen after the current board action finishes. No live lock is forcibly removed.

Selected Markdown and owner-confirmed native evidence are rejected if the raw or masked content exceeds 8,000 characters; no prefix-only note is accepted. An authorized manual download requires its currently rendered Brain grant and rechecks the current grant before creating the browser download. Turning recording off and on expires old views; reopen the Brain to confirm new imports, confirmations and downloads. A downloaded copy already created under owner authorization cannot be recalled. Snapshot assembly checks the current permission again before returning private data.

### Owner-confirmed lock recovery

After a forced shutdown, first wait for any current operation to finish. If writes remain blocked, stop this project's companions and close any isolated host that can still emit its hooks. Back up the local project data. From the package root, target this exact project on the **same computer with dedicated local storage**:

    node companion/cli.mjs recover-lock --data "<absolute dedicated data folder>" --project "<absolute project root>" --lock consent --confirm
    node companion/cli.mjs recover-lock --data "<absolute dedicated data folder>" --project "<absolute project root>" --lock board --confirm

Use only the command for the affected lock. It verifies the on-disk writer identity and checks whether that PID still exists, without signaling or terminating a process. A live PID (including reuse), inaccessible process information, a changed lock or malformed/foreign lock fails closed. It removes only the verified abandoned lock and does not write board or consent data. A crashed write can also leave an ignored draft; nothing here deletes drafts or user notes.

Older versions could leave a blank lock, or a crash during lock bookkeeping could leave a lock without verifiable metadata. The CLI refuses ambiguous locks. For an old/unknown lock or an interrupted recovery guard, do not guess or automate removal. If no writer can be independently accounted for, use a clean shutdown/restart and keep all companions and hooks stopped; only then can the owner inspect and move aside the named lock from the exact project data directory. Never do this on a running/shared project or when another host can use the same folder. If unsure, leave it untouched.

### Masking

The local text filters cover complete and truncated PEM private keys and common token formats, including quoted JSON password values. If a PEM block lacks its matching END line, the remaining text is conservatively masked. This is a safety net, not a credentials scanner. Previously saved notes and already-downloaded copies are not automatically rewritten. If a real credential was previously pasted, treat it as potentially exposed and revoke or rotate it independently.
