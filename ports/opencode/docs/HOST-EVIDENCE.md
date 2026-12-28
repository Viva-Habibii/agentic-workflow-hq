# Native contract evidence

- [OpenCode 2.6 desktop change](https://opencode.ai/changelog/v2.6.0): Rune/Psychoscript, not legacy Electron.
- [OpenCode packaging](https://opencode.ai/docs/build/plugins): server, TUI, RPC and GUI are separate parts of one plugin package.
- [GUI 1.22](https://opencode.ai/docs/build/plugins/gui): the GUI export points at plugin.toml. The official [API reference](https://github.com/anomalyco/opencode/blob/dev/packages/desktop/crates/opencode-plugin-spec/docs/api.md) documents the private loopback Embeds.CreateAsync service, UI embed, masked editor field, and external browser fallback.
- [Server](https://opencode.ai/docs/build/plugins/server) and [server API](https://opencode.ai/docs/build/api): scoped session metadata reads and plugin tool definitions. Session and session todo activity is not a canonical shared task board. Use explicit package-owned completion.
- [TUI](https://opencode.ai/docs/build/plugins/cli/) and [RPC](https://opencode.ai/docs/build/plugins/rpc): command palette/slash command and opt-in typed board counts. Owner bearer and note contents never travel over plugin RPC.

These are vendor contracts and mocked adapter checks, not evidence that the user's real installation loaded the application.
