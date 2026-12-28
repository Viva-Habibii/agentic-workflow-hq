# Set up a team

One main agent that you talk to, and a few specialists it hands work to. That is the setup Agentic Workflow Headquarters was made for, and this page builds it from nothing. You need Hermes with a working main agent, and Agentic Workflow Headquarters installed ([README](README.md#install)).

You do not need all six examples. An architect, a coder and a reviewer are a good start, and more agents also use more tokens.

## 1. Add the specialists

1. Open Agentic Workflow Headquarters from a chat with your main agent, and press **+ Add agents**.
2. Read the two choices at the top. Both are off at first. The first gives the new agents your main agent's model, logins and a copy of its API keys. Leave it off and you set up a model for each agent in Hermes. (Sign-ins such as a Claude or ChatGPT login work for every agent in Hermes, whatever you choose here.) The second shows them in the office, which lets everyone who can use your main agent see a summary of their work there. A summary has no messages, commands or file names, but it does have session and card titles, which can say something about the content. If you leave it off, the form shows nobody. An agent can still get a desk if a setting you made earlier includes it (step 4). To read an agent's full text, add its name under Settings, Plugins, Agentic Workflow Headquarters, **Agents whose full text can be read**. Remove the name to switch it off again, and also when you delete that agent.
3. Tick the two choices if you want them. Then tick the examples you want, or type a name for your own. Change the name, role and personality as you like.
4. Press the button. An agent gets a desk within a few seconds **if it is shown**: because you ticked **Show them in the office**, or because the setting **Other agents to show** already names it or says `all`. Otherwise it exists in Hermes, but has no desk here.

You can work without desks. The agents do the same work, and you set them up in Hermes itself. To show an agent later, add its name under Settings, Plugins, Agentic Workflow Headquarters, **Other agents to show**.

| Example | Good for |
|---|---|
| `architect` | Turning a goal into small steps |
| `researcher` | Finding answers, with links |
| `coder` | Writing and fixing code |
| `designer` | Screens and layout |
| `writer` | Clear text |
| `reviewer` | Checking work before it goes out |

These are ordinary Hermes agents (Hermes calls them profiles). They keep working if you ever remove Agentic Workflow Headquarters.

## 2. Set each one up

For an agent with a desk, click its computer, then **Set up**. For an agent that is not shown, open it on the agents page of Hermes and change the same things there:

- **Role:** one sentence about what this agent is good at. Hermes uses it to decide who gets a task, so make it specific.
- **Model:** a strong model for planning and reviewing, a cheaper one for simple work. A reviewer that uses a different model than the coder tends to notice different mistakes.
- **Personality and instructions:** how it should work, and what a finished job looks like.

**Keys, tools and more in Hermes** opens Hermes's own page for everything else. **Set up** does not read where Hermes keeps its keys, and has no field for one. It does show the text of the role and the personality without hiding anything (only line breaks can look different), so a key that someone pasted into them is visible. Keep keys out of both. Changes apply from the agent's next chat.

## 3. Let the main agent hand out work

The agents pass tasks to each other over Hermes's Kanban board. Your main agent needs permission to use it, and the Hermes gateway has to run, because the gateway starts the agent a task is for:

```sh
hermes -p default tools enable kanban
hermes gateway start
```

Start a new chat with your main agent afterwards. A chat that was already open does not get the new tools.

## 4. Tell the main agent how to lead

Click your main agent's computer, then **Set up**, and add something like this to what is already there. Use the names you chose:

```text
You lead a team. I only talk to you.

- Answer questions and do one-step jobs yourself.
- For bigger work, make one Kanban task per piece and assign it to the agent whose role fits:
  architect for plans, researcher for finding things out, coder for code, designer for screens,
  writer for text, reviewer for checking.
- Write in every task: the goal, what is already known, what must not change, and how to tell that it is done.
- Have the reviewer check important work before you call it finished.
- Read the result yourself before you report it. Tell me what is done, what is not, and what you need from me.
- Ask me before anything that costs money, is public, or cannot be undone.
```

## 5. Try it with a small job

Ask your main agent for something harmless that needs two specialists, for example:

> Have the researcher find three good ways to name files in a photo archive, and the writer turn them into a half-page guide.

If you show them in the office, you should see the researcher sit down and start typing, then the writer. Click a desk to follow along. Without desks, follow the cards on the Kanban board in Hermes. If nobody moves:

- **The cards stay in To do:** the gateway is not running. `hermes gateway start`
- **There are no cards:** the main agent cannot use the board yet. Repeat step 3, and start a new chat.
- **An agent sits down and stops at once:** it has no working model or key. Click its desk, then **Set up**, or give it a model in Hermes.

## Use the attention and workflow views

Click a desk with an explicit input-needed cue, then use native Kanban to locate and answer its blocked card. The board can expose more titles than HQ. Use While you were away and Workflow insights for evidence-backed summaries; some readings depend on host capabilities. Switch on Screen share privacy before showing HQ to others, and remember it does not cover other Hermes windows. Direct durable Stop is not yet verified or enabled. The office TV goes online only after you pick a channel; see **The office TV** in the README.

## Good to know

- **A personality is not a lock.** It guides the model and does not stop it. What an agent can reach is decided by its tools and permissions in Hermes.
- **Copied keys are copies.** If you replace an API key later, replace it for the agents that got a copy too.
- **Removing an agent** happens in Hermes, on its agents page or with `hermes profile delete <name>`. That also deletes the agent's chats and memory.
- **More about the board:** [Kanban in the Hermes documentation](https://github.com/NousResearch/hermes-agent/blob/v1.0.8/apps/docs/content/en/user-guide/features/kanban.md).
