# Agentic Workflow HQ for OpenCode

> **Status: untested.**

An independent, local OpenCode package: the animated Hermes-derived office and arcade, a real persistent Kanban board, and Agentic Brain with owner-confirmed linked Markdown. It needs neither a Hermes install nor another port. The portable launcher is dependency-free beyond current Node. The official OpenCode integrations use the host's plugin SDK.

## Run the local office

From this package on your own machine with Node 22+, run:

~~~powershell
node src/cli.mjs --workspace 'C:\Path\To\Your\OpenCode\Workspace'
~~~

Open the private loopback owner link it prints. Keep it private; the random link is valid for the current process only. Nothing opens automatically. Stop the process with Ctrl+C. Data lives under your user directory in .agentic-hq/opencode/<workspace key>, not in your model history or working tree. Set --data to an explicitly selected directory when isolating a test; the native integration uses the workspace-keyed default.

## Offline write-lock recovery (owner only)

The lock is never broken automatically. A busy error normally means another writer is still active. Retry after it finishes.

If a writer crashed and the busy error persists, close every OpenCode instance, HQ companion and other process that can write to **that exact state directory**. Disable any restart watcher. Confirm all of those processes have exited and none can restart during recovery. If you cannot verify this, leave the lock in place. A timestamp alone does not establish that a lock is stale.

Use the exact `--data` path used to launch HQ, or derive the default state directory without starting HQ:

~~~powershell
node --input-type=module -e "import {dataFor} from './src/store.mjs'; console.log(dataFor(process.argv[1]))" -- 'C:\Path\To\Your\OpenCode\Workspace'
~~~

Only after the owner verifies the above conditions, remove **only the empty, ordinary directory** named `.write-lock` inside that state directory (e.g., `rmdir "<state-directory>\.write-lock"` in Windows Command Prompt, without `/s`). Do not follow symlinks, remove a nonempty directory, or delete `board.json`, notes or other files. Restart only one HQ instance and review the board and Brain before retrying the original operation. If the lock reappears before you restart it, stop; another writer may still be running.

## OpenCode integration (local candidate; native trial not yet run)

The documented target is OpenCode 2.6's current experimental [Desktop GUI contract 1.22](https://opencode.ai/docs/build/plugins/gui), [server part](https://opencode.ai/docs/build/plugins/server), [TUI](https://opencode.ai/docs/build/plugins/cli/), and [RPC](https://opencode.ai/docs/build/plugins/rpc). The package has each documented export. After you independently approve enabling the package in OpenCode, use the **Agentic HQ** titlebar action or desktop /hq command and paste the printed owner link into the masked field. The panel uses a native isolated web embed. If the embed runtime reports unavailable, the explicit Open local HQ action uses the system browser. No embedded user cookies, secrets, process execution or outbound network permissions are requested by the GUI plugin.

For future setup, the example below describes a host configuration shape. No native configuration was changed here.

~~~json
{
  "plugins": [{
    "package": "/absolute/path/to/this/package",
    "options": { "localOwner": true, "shareCounts": true, "enableBrainTool": true }
  }]
}
~~~

All three options default off. Do not enable the owner integration on a shared/public OpenCode server. The TUI /hq command shows local board counts only when shareCounts is enabled. The native Brain search tool is read-only and requires recording on plus an explicitly approved session ID, verified as belonging to that exact workspace at the time of each call. It sees only eligible note text for that session; private imports remain private. A trusted interactive local server can additionally opt into startLocalCompanion, which prints its private link only on a TTY, and observeSessionIDs (up to 12 exact IDs). The observed metadata gets an anonymous display label and no transcript, title, tool output or live status. The portable launcher never queries OpenCode.

## Actual board and Brain behavior

- Backlog, Ready, Running, Blocked, Review, Done, and Archived. Create, edit, assign, link prerequisites, drag allowed moves, or use keyboard-accessible move controls. Prevent cycles, stale revision writes, unassigned starts, and premature starts or closes behind a blocked prerequisite. Stable IDs and durable audit history.
- Close explicitly from Review with outcome, evidence and confirmation. Reopen or archive explicitly; history is preserved. A completed OpenCode turn, idle session or native todo never closes a card. No background worker dispatch is claimed.
- Settings lets you opt into future completion recording; no automatic backfill. Every recorded closure becomes an independent, durable Markdown file and links to its stable card. The graph and search use real records. Reopening clears the active closure fields but retains historical evidence. Move active dependent cards to Blocked/Backlog first; reopen any completed dependent first. Reopening never erases evidence; a later confirmed closure can create a new note.
- Optional Obsidian workflow: select exactly one Markdown file for a masked, inert local copy and optionally link a card. The original is never changed. Source limit: 16,000 UTF-16 units; masked copy limit: 8,000. Oversized copies are rejected, not shortened. Masking covers complete and cut-off PEM private keys, Bearer tokens, recognized credential identifiers and quoted JSON credential values in new entries. A cut-off key is redacted to the end of that field. Existing records are not retroactively changed. Consent changes invalidate old confirmations, even if recording is then enabled again. Refresh the view and confirm again. With an explicitly authorized local launcher argument --vault pointing directly to an existing Agentic Brain directory, you can individually export a generated note and its linked task. No overwrite or whole-vault scanning. Saving a file from the dedicated Obsidian folder does not imply a model read grant. Already written copies cannot be recalled.
- The office uses actual local board assignments, labeled as owner-marked board state (not live workers). If enabled through the native server, explicitly named same-workspace sessions can appear as verified metadata with status unknown. Provider quotas, terminal replay, native dispatch, remote workspace sync, real TV streaming and whole-vault automation are not available. Screen-share privacy removes the office and local board/Brain content from this window, not from other apps.

The exact pinned renderer and bundled art are listed in HANDBACK.md. Board and native adapter tests use disposable synthetic data. No installation into a user's real OpenCode configuration, real account, or live Obsidian vault was attempted.
