# Agentic Workflow Headquarters for VS Code

> **Status: untested.**

Independent desktop VS Code extension. The Hermes build is not loaded, modified, or contacted. This port has its own extension ID, process-local bridge, workspace storage, Kanban, and VSIX. It is not the Cursor package.

**Requirements:** desktop VS Code 1.100 or later, one **trusted local folder**. Multi-root, Remote SSH/WSL/containers, and web/virtual workspaces are not supported. No package dependencies, servers, accounts, or credentials are required. The local unsigned VSIX is not a verified installation or a Marketplace release.

## Use

- **Agentic HQ: Open Office** from the Command Palette, or **Agentic HQ** in the status bar. This is the reviewed office art and animation, screen-share privacy, visual quality/camera choices, Pinball, and Ping Pong. Sound is opt-in. The office TV is decorative; no remote iframe or streaming connection.
- **Agentic HQ: Open Kanban** or the office **Kanban** button. Create, edit, assign, link and move cards between Todo, Ready, Running, Blocked, Review, Done, and Archived. Stable IDs and audit histories persist. Mark Done requires explicit confirmation; Done or Archived cards can be reopened. An assignee is a board label, not an authenticated worker. Moving a card never runs, stops or dispatches an agent.
- **Run VS Code Task** opens the supported native task picker; only the user can choose a task. Actual Tasks lifecycle signals are displayed separately from manually maintained board status. The office does not infer agent status or completed work from task/process termination, chat turn completion, or Copilot presence. Recent task signals are volatile and can be incomplete before the extension activates.
- **Agentic Brain** is off until Recording settings are saved. New user-confirmed Done events create local Markdown provenance records, with titles and descriptions separately optional, tied to board card IDs and declared links. Records already made remain local after disabling; no retroactive scan. The graph, search, filters and note inspector are inherited from HQ. Historical records stay historical after reopening.
- **Obsidian** is optional. Choose an existing vault with a dedicated `Agentic Brain` child, or choose that child directly. **Export new notes** requires a VS Code confirmation and writes only freshly recomputed, exclusive new files in that folder. Automatic export is unavailable. Exports serialize their final consent check and file operation with local recording changes across windows. An operation already dispatched cannot be recalled. No overwrite, no vault-wide scan, no embedded links/HTML in copied raw note text. To add an existing note, choose one folder, enter one exact relative Markdown path, review it, and explicitly import a masked local copy (up to 16,000 characters). A change to recording settings invalidates the preview; review it again. Folder grants are ephemeral; hiding/closing the office revokes them. External note copies already written stay under your control. Folder grants check the selected directory's identity and reject an already-replaced folder. Choose a private local folder: path checks are not an operating-system sandbox against another process concurrently changing the filesystem.
- **Optional VS Code language-model tools** `#hqBrainSearch` and `#hqBrainRead`. Enable their setting in Agentic Brain, explicitly share eligible notes (card opt-in at completion or selected import), and approve each request in the native modal. Turning off recording/tool access or unsharing a card blocks subsequent access. Text returned with permission may go to your chosen model. There is no unattended lookup or model call by the extension itself.

The office uses only two kinds of real inputs: status declared on this local Kanban and events the VS Code public Tasks API actually supplies. This build does not read Copilot chats, provider tokens, cost/quota, arbitrary workspace files, vault directory listings, cloud sessions or other editors. Canvases and Copilot preview hooks are not assumed interoperable; they are not installed or represented as supported. The Hermes-only Recap, Insights, agent Setup, and live TV controls are not presented as functional. Browser frames and network access are denied by the production webview CSP.

## Privacy and storage

The board and Brain live in the extension's per-workspace-hashed **local** global storage, not inside the workspace repo. Masking covers several common token/credential patterns, not all secrets; do not paste secrets. The extension uses same-directory atomic board commits and a cross-window lock, plus card revisions to reject stale changes. A crash may leave a lock. HQ never breaks a lock automatically; see Offline lock recovery below. Limit: 300 cards, 5,000 audit events, 400 completion notes, 40 selected imports and 16 MiB board JSON. New writes fail visibly at a limit instead of silently dropping history. The graph shows a bounded view of local records; export revalidates a bounded batch of up to 80 generated files. Native tasks do not persist. The board's share button hides this view only, not other windows or editors.

## Offline lock recovery

Only the workspace owner should perform this after a crash. **Never move a lock while an editor or extension host could still be writing.** A lock's age is not evidence that it is stale.

1. Save your work and fully exit every VS Code instance and extension-host process using this user-data folder, including other windows and profiles. On Windows, verify the processes have stopped in Task Manager. Keep them closed for all recovery steps. If you cannot confirm that no writer is running, stop.
2. Locate the affected workspace's HQ storage under the extension's local VS Code user-data folder, typically `%APPDATA%\Code\User\globalStorage\agentic-hq-local.agentic-workflow-hq-vscode\vscode-workspaces\<workspace hash>` on Windows. Profiles or custom user-data directories may differ. Confirm the affected workspace and back up its entire HQ storage folder, including `board.json` and `brain` if present. Do not guess if several folders could match.
3. Once the owner confirms the writer is stopped and the backup exists, move only that workspace's remaining `board.lock` out of the live folder into the backup. Do not change `board.json`, Markdown, or other lock files. Reopen the workspace and retry. If the problem recurs, stop and preserve the backup.

Exports stage a temporary file and publish only a complete Markdown note without overwriting an existing path. The selected local filesystem must support hard links; otherwise export fails without writing the final file. An earlier version's incomplete export is an existing file and is never replaced automatically.

## Build and verification

On this checkout, using already-present Node and Python:

    node scripts/port-renderer.cjs
    node --test tests/*.test.cjs
    python scripts/package-vsix.py

The first command verifies and adapts the reviewed renderer without altering the vendored artifact. Unit, persistence, permissions and standard extension API contract tests run using synthetic fixtures. See `HANDBACK.md` for the exact results and native validation boundary.

Official APIs: [WebviewPanel](https://code.visualstudio.com/api/extension-guides/webview), [Tasks API](https://code.visualstudio.com/api/references/vscode-api#tasks), [Language Model Tools](https://code.visualstudio.com/api/extension-guides/ai/tools), [Canvases](https://code.visualstudio.com/docs/agents/run/canvases), [VSIX packaging](https://code.visualstudio.com/api/working-with-extensions/publishing-extension#packaging-extensions).
