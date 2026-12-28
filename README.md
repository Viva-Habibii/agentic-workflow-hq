# Agentic Workflow Headquarters

![Shadowflow 3D logo](docs/logo.png)

![tests](https://github.com/Viva-Habibii/agentic-workflow-hq/actions/workflows/tests.yml/badge.svg)

**[The ten local ports](ports/README.md)** · **[Buy Me a Coffee](https://buymeacoffee.com/viva_habibii)**

**Version 1.0**

**See your whole Hermes agent team in one office.** Who is working, who is stuck, what each one is doing and how many tokens it used, on one screen.

![An isometric office with a desk for each agent, a lounge, a table tennis table and a pinball machine](docs/office.png)

*Made-up agents. Nothing shown is real activity.*

## Contents

- [Why you might want it](#why-you-might-want-it)
- [What you get](#what-you-get)
- [Buttons and controls](#buttons-and-controls)
- [Agentic Brain and the Kanban board](#agentic-brain-and-the-kanban-board)
- [What it shows](#what-it-shows)
- [Requirements](#requirements)
- [Install](#install)
- [Add agents](#add-agents)
- [Show more agents](#show-more-agents)
- [Recommended setup](#recommended-setup)
- [Recommended folder layout](#recommended-folder-layout)
- [Plugins and skills the author uses](#plugins-and-skills-the-author-uses)
- [Update](#update)
- [Uninstall](#uninstall)
- [Privacy and safety](#privacy-and-safety)
- [If something is off](#if-something-is-off)
- [Known limits](#known-limits)
- [Try it without Hermes, and tests](#try-it-without-hermes-and-tests)
- [File structure](#file-structure)
- [What has been tried](#what-has-been-tried)
- [Support](#support)
- [License](#license)

## Why you might want it

- You run several agents and lose track of which one is waiting on you.
- You want to check one agent's current job without opening its chat.
- You want to see which agents are using your tokens.
- You share your screen and need the names hidden with one click.
- You like watching your team work.

## What you get

| In the office | What it tells you |
|---|---|
| A desk for each agent | Working, needs help, on break or away, plus today's tokens |
| Click a desk | That agent's screen, job steps and token counts |
| Kanban button | Your Hermes task board |
| Recap and Insights | What happened while you were away |
| Break area | Table tennis, pinball and a TV while agents are idle |

![Office cutaway showing two agents watching TV on the lounge sofa, with a table tennis table and a pinball machine nearby](docs/lounge.png)

## Buttons and controls

- **Usage:** shows your Claude and Codex subscription limits, as the providers report them. It checks only when you ask, and only from your main agent.
- **Tour:** a three-step walk through the office.
- **Rotate and zoom:** turn the office left or right, zoom, or press **Fit** to see all of it.
- **Visuals:** Balanced, High or Low. Pick Low on a slower computer.

This version works in **Hermes Desktop only**. Versions for Claude Code, Codex and other tools are not part of this install.

## Agentic Brain and the Kanban board

**The Kanban board is where work happens. Agentic Brain is what your team remembers from it.** It is optional, stays on your computer and is off until you turn it on.

1. The orchestrator puts work on the Kanban board as cards.
2. An agent finishes a card.
3. Agentic Brain writes a note about that finished card and links it to the project, the task and the agent.
4. Later, an agent you have allowed can search those notes instead of starting from nothing.

How it helps:

- You can see what was done, by which agent, and how the tasks connect, on a clickable map.
- Agents can look up earlier work. An agent sees only its own records and notes you shared with it; your main agent sees what it is currently allowed to.
- You can also export the notes to an Obsidian vault.

Good to know:

- You choose which agents are recorded, and they need full text switched on.
- It records finished cards from the default board only, starting from when you turn it on. Older cards are added only if you ask.
- What an agent reads from it may be sent to that agent's model.

## What it shows

- **The office floor:** a cubicle per agent, with a status (Working, Needs help, On break, Away, or No data when its files cannot be read) and today's tokens, counted from the logs since midnight. A working or blocked agent's name plate shows "1 of 3 steps" when the current request has a checklist: the steps done out of those pending, in progress or completed. Without one, it shows no number. It also shows no number when the records Hermes still has do not show that the checklist is current. A chat that Hermes marked as started outside a kanban card counts its current request's checklist. A chat that a card ran in counts only a checklist written since that agent's latest card run, and only while the board still has the record of that chat and a start time for every run of that agent. History that Hermes has deleted cannot be checked.
- **Their screen:** the latest command, file edit, web search or message on an emulated monitor. For other agents this is a summary without the text, until you switch [full text](#summary-or-full-text) on. The screen follows the newest steps; it is not a scrollable log, so you cannot browse back through earlier ones.
- **Where it is in the job:** the current request's checklist (only pending, in progress and completed steps), the linked kanban cards (up to 12), the latest progress note, and the sections of its `PROGRESS.md`, rebuilt from the edits recorded in the session. A summary has no progress note and no `PROGRESS.md`, and numbers the checklist steps instead of showing their words.
- **Tokens:** totals for the session, plus a chart and table of the latest 48 rounds in the logs.
- **Kanban:** opens Hermes's native `/kanban` board. Native automation settings still apply; HQ does not create, decompose, or dispatch tasks.
- **Adding and setting up agents:** a button adds new agents to Hermes, your own or one of six examples, and every computer has a **Set up** button for the agent's role, model and personality. See [Add agents](#add-agents).

- **Attention:** supported board schemas report explicit input-needed blocks and verified repeated failures; click the desk for safe details or native Kanban. HQ never writes a reply. Direct durable Stop is unavailable; native Terminate is not a guaranteed stop.
- **Return board:** While you were away uses an in-memory scoped event boundary and counts only proven visible events; Mark seen moves the boundary. Missing evidence is flagged.
- **Check limits:** a deliberate local-owner-only request asks Hermes for current provider-reported subscription windows. It may contact providers. Unsupported, ambiguous, expired or unavailable values are not estimated.
- **Workflow insights:** visible dependency leverage, host-supplied worker eligibility, explicit build/review/release receipts, declared scope collision counts, and a read-only assignment-impact preview. Some host versions do not supply the needed evidence; an unavailable indicator is not a negative result.
- **Agentic Brain (optional, local-first):** open Agentic Brain from the main local office. Recording is off until you explicitly select currently full-authorized agents and enable it. Future proven default-board Kanban completions produce immutable Markdown notes; earlier completions are imported only if you explicitly choose history. The network connects native project IDs, task IDs, recorded completed-run profiles with same-run native launch/admission receipts, notes, actual task links and optional declared workspace/reported artifacts. Click a glowing node for provenance, search, pan or zoom. Project display names and verified touched-file paths are not inferred. Named/relocated boards, manual synthetic terminal runs without worker receipts, and unverifiable legacy completion ownership are not captured in this version. A receipt proves launch/admission—not each action or that a worker rather than an operator closed the card.
- **Agentic Brain knowledge:** separately grant selected agents read/search access. A named agent can retrieve only its own still-authorized completed records and selected note copies explicitly shared with it; the main agent can retrieve its current authorized scope. Use registered agentic_brain_search / agentic_brain_read or the bundled namespaced skill agentic-workflow-hq:agentic-brain. Retrieved text may be sent to that agent's chosen model; no automatic retrieval or independent model calls. Pick a folder and enter one exact Markdown filename to review and import a masked copy. Original notes are never edited or scanned; re-import a revision deliberately.
- **Connect Obsidian (optional):** choose your vault containing an existing Agentic Brain subfolder, or select that subfolder itself, using Hermes's native folder grant. The plugin only creates exclusive new generated Markdown files in that namespace with Obsidian-compatible properties and real wikilinks; conflicts, unavailable or revoked grants stop writes. Export manually, or explicitly opt into auto-export while Agentic Brain is open. Turning auto-export on exports pending notes immediately, as does confirming a selected note copy while auto-export is on. Imported reference text is exported as a multiline literal code block, not as active Markdown. Existing generated filenames and previously exported copies are retained; older files are never automatically overwritten. Every new file write obtains fresh current recording consent and matching note evidence (including changes in another owner window); Turning auto-export off in another owner window stops subsequent automatic writes; it does not cancel an explicitly requested manual export. Export receipts never re-enable a stopped preference. An already-dispatched native write cannot be recalled. Core local records do not require Obsidian. The official [Obsidian Skills](https://github.com/obsidianmd/obsidian-skills) can enhance an agent if separately installed and authorized by you; HQ never installs or invokes them, Obsidian, MCP or a local REST service.
- **Screen share privacy:** anonymizes HQ's desks and closes its detailed controls immediately. It covers HQ only, not other windows, screenshots, or external players.

The office around them is drawn too:

- **The windows** show a city. The sky follows this computer's clock through dawn, day, dusk and night, with lit windows after dark, planes, birds, traffic, clouds, and some rain or snow. The weather is made up, not your real weather, and nothing is fetched from the internet.
- **The wall** has a clock with the computer's time, second hand included, and a TV that plays five drawn loops (football, news, cooking, a retro game and weather). There are no video files for these drawn loops. Click the TV to pick a live channel; that goes online, see **Network**. Bloomberg, Yahoo Finance, Al Jazeera English, DW News or a YouTube link you paste play in a panel in the corner of the office, and you press YouTube's own play button. NBC News, ABC News, Sky News and Markets open in your browser, which HQ does not control. While a channel is picked, agents on a break take the couch first. The player uses a function of Hermes Desktop that is internal, not part of the plugin SDK (`window.hermesDesktop.getEmbedHostOrigin`), so a Hermes update can break it; the TV then says so and still offers **Open on YouTube**. Playback was not tested on Mac or Linux.
- **Breaks:** agents meet in groups to watch TV on the couch, chat, throw paper balls or play table tennis. Football viewers cheer at a goal. Speech bubbles only ever show dots, so they cannot be mistaken for something an agent said. All of this is decoration and says nothing about an agent beyond "on a break".
- **Table tennis:** click the table, or anyone at it, to play the computer in first person. The bat follows the mouse. Just touching the ball returns it softly, a click swings, and swiping as you click hits harder and steers the ball. Hold the button to wind up and let go to swing. With the keyboard: left and right move, Space hits, holding up adds power, 1 to 4 set the level and Esc stops. A game goes to 11, two points ahead. The tips show the first time only (that is remembered in Hermes's own plugin storage); the **?** button brings them back.
- **Paper bin:** a decorative bin remains in the office, and fictional characters on breaks occasionally toss crumpled paper into it. There is no user-playable paper-toss game, sound or model request.
- **Pinball:** click the original ORBITAL cabinet near table tennis. Hold/release Space or the plunger control (58–68% is the skill-shot window); left/right flippers, three racks, five bumpers, two target banks, spinner, rollover inserts, moving rover and the upper orbit lane all use local physics. Complete both target banks to release two multiball bonus balls; only the last ball draining costs a rack. Pause or start a new game any time. Both playable games are local, with no provider calls.
- **Arcade sound:** the two playable games use brief original locally synthesized sound effects for real impacts, shots and scoring. They start muted until you explicitly enable Sound; the preference is shared across games, audio stops on exit or hiding HQ, and no media is downloaded. Ping pong also shows ball spin tied to actual shot physics, depth, and score feedback.
- **Moving around:** the mouse wheel zooms, dragging moves the view, and the buttons at the bottom right zoom and "Fit". The office grows with the team.
- **Light:** The room is lit by your computer's clock: clear by day, warm at dawn and dusk, dim with brighter lamps at night. The name plates stay at full brightness.
- **Motion:** drawing is limited to about 30 frames a second (more during a table tennis game) and pauses while a monitor is open. If "reduce motion" is set in your system, people do not walk around and the scene stands still, apart from the clock and the light following the time of day. A table tennis game you start still moves its ball and bats, without the leaning view, the ball's trail or the flash.

## Requirements

- Hermes Desktop **1.0.8**. It is the only version meant to be supported, and support is **not fully confirmed**: the office view has been seen running in Hermes Desktop 1.0.8 on Windows, but the agent window and the **+ Add agents** button have not been checked there yet. The public source of 1.0.8 has everything this plugin uses, and the requests that add and change agents are tested against a stand-in. 1.0.6 is not promised (its public source has the same requests, but it was not tried). Hermes is told not to load the plugin on a version older than 1.0.8.
- Windows, macOS or Linux, with the Hermes home on a local drive.
- Nothing else. The plugin installs no packages; it uses the Python, FastAPI and PyYAML that come with Hermes.

What has been tried where:

| | Tests and scripts | Inside a running Hermes Desktop |
|---|---|---|
| Windows 11 | automatic tests (see the badge above) | office view only |
| Linux (Ubuntu) | not by hand; see the badge above | not yet |
| macOS | not by hand; see the badge above | not yet |

## Install

Download or clone this repository, open a terminal in its folder, and look the scripts over. They are short.

**Windows**, in PowerShell:

```powershell
powershell -NoProfile -ExecutionPolicy RemoteSigned -File .\install.ps1
```

If Windows says the script is not digitally signed, it was marked as downloaded. After you have read the scripts, clear that mark with `Unblock-File .\*.ps1, .\installer\*.ps1` and run the line again.

**macOS and Linux:**

```sh
bash install.sh
```

Then **restart Hermes**. Agentic Workflow Headquarters appears in the sidebar, in the status bar and in the command palette ("Open Agentic Workflow Headquarters"). The status-bar button shows a green dot and the number of agents marked **Working** in the HQ you can see, even while HQ is closed. A plain `0` means no agents are working; `?` means the count isn't available.

What the installer does:

1. Finds your Hermes home: `HERMES_HOME` if set, otherwise `%LOCALAPPDATA%\hermes` or `~/.hermes`. It stops if that is not a local, set-up Hermes folder, or if folders in it are links to somewhere else.
2. Stops if there is already something at `plugins/agentic-workflow-hq` or `desktop-plugins/agentic-workflow-hq`.
3. Saves your `config.yaml` in a new folder in `agentic-workflow-hq-backups`, readable only by you (and administrators), and stops if it cannot make it so.
4. Copies five files into `plugins/agentic-workflow-hq` and the page into `desktop-plugins/agentic-workflow-hq`, and compares them with the originals.
5. Runs `hermes -p default plugins enable agentic-workflow-hq` and checks that it worked. If the plugin was marked as disabled, it stays disabled.

If a step fails, the script removes the files it placed and ends with an error. In `config.yaml` it takes back only the one line that switched this plugin on, and keeps everything else that changed in the meantime. If it cannot be sure which line that is, it leaves `config.yaml` as it is, keeps the backup, and says how to take only its name out by hand. If writing the file did not finish, it says so and names the backup and the prepared file. Do not copy the whole backup back in that case: you would lose the newer changes. `INSTALL-DONE` at the end means it worked.

These are several steps, not one: a computer that stops halfway can leave a part behind. So close Hermes first, for installing, updating and uninstalling.

If the `hermes` command cannot be found, set `HERMES_BIN` to its full path. Or add `-FilesOnly` (Windows) or `--files-only` (macOS, Linux) to only copy the files, and run the command from step 5 yourself.

**Check it:** `hermes plugins list` should show `agentic-workflow-hq` as enabled, and the page should open without an error bar.

### Or paste one link

In Hermes Desktop, open **Capabilities**, choose **Install from Git**, and paste:

```
https://github.com/Viva-Habibii/agentic-workflow-hq/tree/main/agentic-workflow-hq
```

Paste all of it. With the shorter address of the repository, Hermes says "Installed" but what it installs does not work.

In a terminal the same is `hermes plugins install` followed by that address. If Hermes did not ask to turn the plugin on, run `hermes plugins enable agentic-workflow-hq`. Then restart Hermes.

Unlike the scripts, this way does not save a copy of `config.yaml`. It has been tried in a terminal with Hermes 1.0.8 on Windows, downloading from GitHub into an empty Hermes folder: installing and enabling worked, and the plugin answered on a test server. The **Install from Git** button has not been tried, and neither has opening the office after installing this way.

## Add agents

Press **+ Add agents**, tick an example or type a name of your own, change what you like, and press the button. Nothing is ticked at first, and installing Agentic Workflow Headquarters creates no agents. The new agents are ordinary Hermes agents that you can also open, change and delete in Hermes itself.

Two choices are off at first. Tick them in the form if you want them:

- **Use your main agent's model, logins and API keys.** Hermes gives each new agent a copy of the keys, but not your chat bots. Without this they get no copy, and you set up a model for each of them in Hermes before it can work. Hermes still lets every agent use your main agent's sign-ins (such as a Claude or ChatGPT login), so this does not lock an agent out of them.
- **Show them in the office.** This adds their names to the setting in the next section, so the office shows a [summary](#summary-or-full-text) of their work. It never switches on full text. Without this they still show if that setting already names them or says `all`.

The form adds only the names you ticked, never `all`. An agent cannot be called `all` here, because that word means every agent in the setting. It also refuses a name that is still on the full text list from an earlier agent: remove the name there first, and decide again for the new one. It looks again before each agent it makes. If a name got that permission in the meantime, it stops there and tells you what was added and what was not. It also stops when a list is written in a way it cannot read safely, when a name is there with other capital letters, or when the settings keep changing. If Hermes does not confirm that the list was saved, the form says so: look in the settings before you add names by hand.

The form sends exactly what is on the screen when you press the button. It closes, and what you typed is gone, when you switch to another agent or computer. Before Agentic Workflow Headquarters saves something, it looks whether someone else changed it in the meantime, and then leaves it alone. Hermes has no way to do that looking and saving in one step, so two people who save in the same instant can still overwrite each other.

To change an agent later, click its computer and press **Set up**. API keys, tools and skills stay in Hermes, and a button there takes you to them.

**[Set up a team](SETUP-GUIDE.md)** walks through a whole setup: one main agent that you talk to, and a few specialists it hands work to.

## Show more agents

At first the office shows only your main agent. To show others that you already have, open Settings, Plugins, Agentic Workflow Headquarters in Hermes Desktop, or run `hermes plugins config agentic-workflow-hq`, and fill in **Other agents to show**: profile names with commas between them, or `all`. `all` shows every agent, also those you add later. By itself it gives a summary only: full text is just for the names you also put in **Agents whose full text can be read**.

This is a choice you make on purpose: everyone who can use your main agent in Hermes can then see a summary of those agents' work here. A profile where Agentic Workflow Headquarters is disabled (`hermes -p <name> plugins disable agentic-workflow-hq`), or that was deleted in Hermes, is never shown. Other profiles that open Agentic Workflow Headquarters see only themselves.

### Summary or full text

The agent you have open is always shown in full. Every other agent is a summary at first.

- **A summary shows:** that the agent is working, blocked or on a break; what kind of step it takes (for example "Running a command" or "Reading a file") and when; the names of the tools it uses; token counts, rounds and the model; the status of each checklist step; how many chats and kanban cards it has, and the status of each card. Board descriptions, priorities, comment counts, and same-agent link counts are shown only with full-text permission, when those fields are available. Comment text, linked-card titles, and paths are not added to the board.
- **A summary leaves out:** the titles of chats and cards (they are numbered instead), messages, commands, file names and file contents, tool results, the words of the checklist, the progress note and `PROGRESS.md`.

A summary limits only what this page shows. It does not change what your agents can read with their own tools.

**To switch on full text** for an agent, open the same settings page and put its profile name in **Agents whose full text can be read**. Put commas between names. `all` does not work here, on purpose. The agent also has to be shown (the setting above).

**To switch it off again,** remove the name. When you save this in Hermes Desktop, Hermes normally tells open pages, and they clear the text and ask again. A change made another way, such as by editing `config.yaml`, is noticed when the page next asks, about every 3 seconds. So a page can show the old text for a moment. If the page cannot check whether full text is still allowed, for example because Hermes does not answer, it clears it as well. It also clears it while the Hermes window is hidden. The office floor never shows full text, only monitors do. Copies and screenshots that someone already made cannot be taken back.

**If you delete an agent, remove its name here too.** Hermes 1.0.8 gives agents no lasting identity besides their name. The **+ Add agents** form refuses a name that is still on this list, but if you make the new agent in Hermes itself, nobody notices, and it gets the full text permission of the old one.

## Recommended setup

This is how the author runs it: **you talk to one agent, and it hands work to specialists.**

| Role | Job | Tip |
|---|---|---|
| Orchestrator | Takes your request, plans, hands out cards, reports back | The only one you talk to, and the only one with browser control |
| Architect | Designs hard jobs before anyone builds | Use your strongest model |
| Coders (two) | Write the code | One Claude, one Codex, so one can cover the other |
| Reviewers (two) | Check finished work | A reviewer from a different model family than the coder |
| Designer | Screens and visuals | Only for work people will look at |
| Collector | Reads the web and gathers data | A small, cheap model |
| Free helper | Small chores | Free models only |

Start smaller if you like: an orchestrator, one coder and one reviewer.

Three habits that help:

1. Hand work over as cards on the Kanban board, so the office can show progress.
2. Keep a "done" card honest: it needs proof, such as a test result.
3. Give heavy tools to as few agents as possible. Each agent that loads browser control starts its own copy and uses memory.

The [setup guide](SETUP-GUIDE.md) walks through building the team.

## Recommended folder layout

Not required. This is how the author keeps things tidy: skills and plugins each have one home, and your own work stays outside Hermes.

Inside the Hermes folder (`%LOCALAPPDATA%\hermes` on Windows, `~/.hermes` on macOS and Linux):

```text
hermes/
  skills/              skills, grouped by topic
  plugins/             one folder per plugin
  desktop-plugins/     the on-screen part of desktop plugins
  profiles/
    <agent-name>/      one folder per agent: SOUL.md, config.yaml
```

For your own work:

```text
Project Directory/
  HOW-TO-WORK.md       rules every agent follows
  rules/               more detailed rules
  shared-skills/       skills used by more than one tool
  projects/
    <project-name>/    one folder per project, with its own task board and notes
  drafts/              work not finished yet
  archive/             old things are moved here, not deleted
```

## Plugins and skills the author uses

The office does not need any of these. Some may be private or come from other people, so check each one before you install it.

| Plugin | What it is for |
|---|---|
| `agentic-workflow-hq` | This office |
| `advanced-delegation` | Extra ways to hand work to other agents |
| `ai-subscriptions`, `hermes-resetwatch`, `claude-pacer` | Watching subscription limits and pacing work |
| `codex-review-check` | A reminder to get an independent review |
| `memory-review`, `memory-wiki` | Approving and browsing what agents remember |
| `hermes-security`, `security-guidance` | Security checks and warnings |
| `hermes-browser-extension`, `tinyfish` | Browser and web access |
| `hermes-mobile-app-connector` | Phone notifications |
| `obsidian` | Obsidian notes |

### Main skills

A skill is a set of written instructions an agent loads when a job calls for it.

**`verification-before-completion`** (part of the Superpowers collection)
Stops an agent from saying work is done without proof.
- Before claiming anything, it names the command that would prove it, runs it in full and reads the result.
- "Tests pass" needs test output with no failures. "Bug fixed" needs the original problem tried again.
- Another agent reporting success does not count; the change itself has to be checked.

**`sdlc-review`** (comes with Hermes)
The review step for cards on the Kanban board. Hermes loads it for a reviewing agent.
- The reviewer reads the task, looks at the real work and runs the checks. It does not redo the work itself.
- It ends with one of three verdicts: approve, request changes (back to the same builder), or escalate to you.
- It records the evidence behind the verdict on the card.

**`vault-keeper`** (the author's own, not included)
Keeps a written record of long projects, in an Obsidian vault.
- One task board per project, updated in the same turn a task changes.
- Six statuses: planned, in-progress, blocked, done, superseded, cancelled. "Done" needs evidence.
- Small one-off requests are not logged.

**`impeccable`** (by Paul Bakaus, Apache-2.0, [pbakaus/impeccable](https://github.com/pbakaus/impeccable))
Design guidance for anything with a screen.
- 23 commands, such as `critique`, `audit`, `polish` and `animate`.
- Warns against common generic looks, such as purple gradients and cards inside cards.
- Includes a checker that needs no AI model or API key: `npx impeccable detect`.
- Install with `hermes skills install impeccable`, then run `/impeccable init`.

## Update

**Installed by pasting the link?** Run `hermes plugins update agentic-workflow-hq`, then restart Hermes. So far this has been tried only with nothing newer to download: Hermes said it was already up to date. The rest of this section is about the scripts.

```powershell
powershell -NoProfile -ExecutionPolicy RemoteSigned -File .\update.ps1   # Windows
```

```sh
bash update.sh   # macOS and Linux
```

Then restart Hermes; until then the old version keeps running. The update keeps files you added yourself, hidden ones too, and checks that they are there before it reports success. It does not touch `config.yaml`, and does not change whether the plugin is enabled. If a step fails, the version you had comes back. If the computer stopped halfway, run the update again: it says where the old version is.

**Going back:** every run makes its own folder in `agentic-workflow-hq-backups` in your Hermes home.

- A folder made by an **update** holds the old code: `old-plugin` and `old-page`. Close Hermes, move the two folders that are installed now somewhere else, and put these back as `plugins/agentic-workflow-hq` and `desktop-plugins/agentic-workflow-hq`.
- A folder made by the **installer** holds `config.yaml` as it was before, and no code. You rarely need it: putting it back also undoes everything else that changed in it since. To only switch Agentic Workflow Headquarters off, use `hermes -p default plugins disable agentic-workflow-hq`.

`config.yaml` can hold keys, so delete these folders when you no longer need them.

## Uninstall

**Installed by pasting the link?** Run `hermes plugins remove agentic-workflow-hq`, then restart Hermes. This was tried in a terminal on Windows, and the plugin was removed. The rest of this section is about the scripts.

```powershell
powershell -NoProfile -ExecutionPolicy RemoteSigned -File .\uninstall.ps1   # Windows
```

```sh
bash uninstall.sh   # macOS and Linux
```

It disables the plugin, then removes its own files. If it stops halfway, run it again. Files it does not know, and your backups, stay, and it tells you where they are. Agents that you added stay too; delete them in Hermes if you no longer want them. Restart Hermes to finish.

## Privacy and safety

**Who can see it.** Hermes serves the page's data through its own server, which checks your sign-in on every request and serves a plugin only to agents that have it enabled. Agentic Workflow Headquarters adds no server, port or sign-in of its own. If you open Hermes to other devices, whoever signs in there can also see Agentic Workflow Headquarters.

**What it reads.** The plugin's own backend only reads, all in your Hermes home, and changes none of it. (SQLite itself can put its usual `-wal` and `-shm` helper files next to a database that is opened, also for reading.)

- `state.db` and `profile.yaml` of the agents shown: sessions, messages, tool calls, names. For an agent shown as a summary, the message text is read there but not sent to the page.
- `kanban.db`: cards, links between cards, and who ran them.
- `logs/agent.log` and its older copies: tokens per round.
- `config.yaml`: only which plugins are disabled, and the two settings above.
- Whether an agent's `SOUL.md` exists, for an agent without a session database. Such an agent is shown as on a break instead of away. It most likely has not worked yet, but that is a guess: its database can also have been removed. The backend does not open `SOUL.md`.

It never opens a file because a session mentions it, and it does not follow links or network paths.

**What it can change.** Only what you fill in on the two forms, and only when you press their button. The page then asks Hermes, with Hermes's own requests, to:

- create the agents you ticked, with or without a copy of your main agent's keys, as you chose;
- add their names to the **Other agents to show** setting, if you ticked that;
- save a role, model or personality that you changed under **Set up**.

The office keeps the table tennis tips preference, arcade sound preference and Screen share privacy preference in Hermes's plugin storage. The return-board cursor lives only in memory; no recap event text or usage readings are stored. Agentic Brain is a distinct opt-in recorder, off by default. It stores its own fixed local index and immutable Markdown under the active main profile's documented plugin-data directory, not in the install tree or board DB. Scope is bound to the selected live profiles; revocation closes the private view and disables retrieval, but previously exported copies are under your control and cannot be recalled. Task titles, masked run summaries and declared paths are separately opt-in; no chat transcript or arbitrary file contents are read. Imported notes require a native picker, a single explicitly named Markdown file, review and confirmation; redaction is best effort. The recorder uses documented best-effort Kanban completion/dispatcher observers and bounded on-open reconciliation; native hook delivery in every host process still requires a real authorized trial.

It has no way to delete an agent, does not read where Hermes keeps its keys, and has no field for a key. But the **Set up** form shows an agent's role and personality exactly as they are saved, without the hiding described below. If someone once pasted a key or password into them, it is visible there. Both buttons appear only in the office of your main agent, and only when Hermes says for certain whose chat is in front.

**What it hides.** Before text leaves the backend, these are replaced with `[hidden]`: common API keys and tokens, passwords, sign-in headers, private keys, payment card numbers, and logins inside addresses and connection strings. This works by pattern and **cannot catch everything**: a password in an ordinary sentence, or an unusual format, can get through. Names, email addresses and phone numbers are not hidden. Treat the page as your agents' real conversations, also when you share a screenshot. A summary holds much less: no chat or card titles.

**Network.** Until you pick something on the office TV, Agentic Workflow Headquarters itself contacts nothing outside Hermes. It has no telemetry, downloads, or outside fonts or scripts in its own page. Check limits is a separate explicit Hermes request which may refresh several providers; no subscription readings are saved. But what you ask Hermes to do from the forms is Hermes's own work, and Hermes may go online for it, for example to get the list of models or to prepare a new agent. The agents you add go online when they work, as always. The install scripts contact nothing either; they run only `hermes`, and on Windows `icacls` to protect the backup folder.

**The office TV.** Clicking the TV only opens a menu. Picking a news channel that plays in the office, or your own link, loads it from YouTube (Google) in a sandboxed frame; the frame runs YouTube's own scripts. YouTube then sees your IP address and normal browser details, may store data on your computer, and may load content from its partners. NBC News, ABC News, Sky News and Markets (TradingView) go online only when you press their button, in your browser. The plugin sends none of them anything about your agents, sessions or files. The TV never starts by itself, and the player is removed when you press Off or Escape, open a monitor, a form, a report or a game, switch on screen share privacy, hide the window, switch to another tab, minimize the pane or leave the page. A pane too short or narrow to show the whole player gets the **Open on YouTube** button instead. If you paste your own YouTube link, its video id is kept in Hermes's plugin storage. Videos fall under [YouTube's Terms](https://www.youtube.com/t/terms) and [Google's Privacy Policy](https://policies.google.com/privacy), the markets page under [TradingView's policies](https://www.tradingview.com/policies/). The channels belong to their owners, who can change or stop them. Prices may be delayed and are not financial advice. This plugin is not connected with any of these companies.

## If something is off

- **"Agentic Workflow Headquarters is not switched on for the agent you have open":** open a chat with your main agent and come back, or enable it for that profile with `hermes -p <profile> plugins enable agentic-workflow-hq`.
- **"Summary only" under the screen:** that is how other agents are shown. To read the full text, see [Summary or full text](#summary-or-full-text).
- **A new agent does not work:** if you did not copy your keys, set up a model for it in Hermes.
- **"Restart Hermes to finish":** the files were updated, but Hermes still runs the old backend.
- **The text on a monitor disappears:** the page could not confirm that it may still show it. If you still have permission, it comes back once Hermes answers again. That usually takes a few seconds, longer when Hermes is slow. If Hermes refused the request, the monitor closes: open it again once the office is back.
- **No "+ Add agents" or "Set up" button:** open Agentic Workflow Headquarters from a chat with your main agent, in a window of your main agent. An agent whose name had to be hidden, or is not a name Hermes accepts, can only be set up in Hermes.
- **"No data" on a desk:** that agent's database is busy, damaged, or not an ordinary local file.
- **"Today, at least":** part of today is not in the logs any more (Hermes keeps only the latest few log files), or big logs are still being read. That takes a few refreshes at most.

## Known limits

- One answer reads a limited amount of the logs, about 24 MB or 2 seconds for all agents together, and goes on from there the next time. The limit is checked between small pieces, so a slow disk can take somewhat longer.
- The page does not ask the same question again while Hermes still works on it. If there is still no answer after about 80 seconds, or when something changes that it must check at once, it asks a second time. One open page never waits for more than two of the same question. Hermes may still be working on one that the page has given up on.
- Kanban cards are read from `kanban.db` in the Hermes home. Boards moved elsewhere with `HERMES_KANBAN_HOME` or `HERMES_KANBAN_DB`, and extra named boards, are not shown. A card must be assigned to the desk's agent to appear in the linked job steps.
- Tokens per round and for today come from the logs, in this computer's time zone. Sessions older than the logs have totals only.
- The session menu lists the 10 latest sessions, without the ones hidden in Hermes.
- The screen is a recreation from the log, not a picture of a real screen.

## Try it without Hermes, and tests

You need Python 3.10 or newer, and Node.js 22 or newer for the page test. Everything runs on made-up data in temporary folders, and refuses to open a real Hermes home.

```sh
python -m venv .venv
.venv/bin/python -m pip install --require-hashes --only-binary :all: -r agentic-workflow-hq/tests/requirements.txt
```

On Windows the Python is `.venv\Scripts\python.exe`. That one step downloads the test packages from PyPI. Then, with that Python:

```sh
python agentic-workflow-hq/tests/serve.py            # an office with five made-up agents; open the address it prints
python agentic-workflow-hq/tests/test_fixtures.py    # the made-up Hermes home itself
python agentic-workflow-hq/tests/test_masking.py
python agentic-workflow-hq/tests/test_api.py         # access, files, bad data, logs, job chains
python agentic-workflow-hq/tests/test_brain.py       # local Agentic Brain capture, grants, records and tool contracts
python agentic-workflow-hq/tests/test_preview.py
python agentic-workflow-hq/tests/test_installers.py  # runs the real scripts with a fake hermes command
node --test agentic-workflow-hq/tests/test_page.mjs agentic-workflow-hq/tests/test_statusbar.mjs
```

The preview listens on 127.0.0.1 only, and its address holds a key that works until you stop the preview, so do not share it. `serve.py --real <folder>` shows your own Hermes home instead, read-only. With the made-up agents you can also open the two forms (and opt in to synthetic Agentic Brain records when the fixture has native event/run and launch/admission evidence); the forms create and save nothing, and opted-in Brain writes only inside the disposable made-up fixture.

GitHub Actions runs all of these on Ubuntu, macOS and Windows, with every dependency pinned.

## File structure

```text
agentic-workflow-hq/        the plugin itself
  plugin.yaml               its name, version and settings
  __init__.py               plugin entry point
  dashboard/
    manifest.json           tells Hermes where the data side is
    plugin_api.py           reads your agents' data; keeps the optional Agentic Brain notes
  desktop/plugin.js         the office page you see
  skills/agentic-brain/     lets agents search the optional Agentic Brain
  tests/                    checks and the made-up preview; not installed
docs/                       website, pictures and video
installer/                  code shared by the scripts
install, update, uninstall  .ps1 for Windows, .sh for macOS and Linux
SETUP-GUIDE.md              building a team of agents, step by step
LICENSE                     terms of use
```

## What has been tried

- **Windows 11:** the office view has run in Hermes Desktop. The agent window and Add agents have not been checked there.
- **macOS and Linux:** not yet tried inside Hermes Desktop.
- **Install from Git button:** not yet tried; the same install works from a terminal.
- **Agentic Brain:** importing one test note has been tried. A note written from a finished Kanban card has not yet been seen.

## Support

If Agentic Workflow Headquarters helps you, you can [Buy Me a Coffee](https://buymeacoffee.com/viva_habibii) to support the project.

## License

MIT. See [LICENSE](LICENSE).
