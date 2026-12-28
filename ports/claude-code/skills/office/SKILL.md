---
name: office
description: Explain how to open the local Agentic Workflow HQ companion.
disable-model-invocation: true
---

Tell the owner to run this command from the Claude Code project root in a separate terminal, or offer to run it only if they explicitly request that action:

```sh
node "${CLAUDE_PLUGIN_ROOT}/companion/cli.mjs" serve --data "${CLAUDE_PLUGIN_DATA}"
```

Open the printed loopback URL in the owner’s browser. Keep the URL private: its fragment is the session key. Capture and Agentic Brain recording start disabled. Use the buttons in the companion to opt in. For desktop/terminal quick context, `/hq-panel` opens the compact native pane on supported Claude Code versions. The full office is in the companion, not the pane.
