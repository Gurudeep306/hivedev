# Plan: easy AI connections, cloud agents, living catalogs, admin area, extensions

Asked for (15 Dec 2026):
1. Connecting any AI must be much easier. Grok (xAI) failed to connect.
2. Memberships (Claude, ChatGPT/Codex, Copilot, Google) must work when the laptop is off.
   Sign in from any device, in the browser, with no laptop and no AWS-style setup.
3. Everything should update by itself: models, ways to connect, agents and extensions.
   Nothing should be a fixed list.
4. The admin panel should be its own area, not two panes inside Settings.
5. Extensions: all open-source ones (MCP servers, like Graphify), kept up to date.
6. Fix the UI issues across the app.

Rules still apply:
- ₹0 beyond existing subscriptions; the ₹0 guard stays on.
- No personal details in the repo.
- Tests never call real AIs or real sites.
- Each person's membership login is used only by that person.

## Why Grok failed (found)

- **Bad keys were saved.** xAI answers a wrong key with HTTP 400, not 401. Hive read 400 as "site down", saved the broken key and showed "answered 400, try again later".
- **The real reason was hidden.** Hive never showed the provider's own message, such as "no credits" or "incorrect API key".
- **Grok was hard to find.** It was listed only as "xAI", inside the paid group.
- **xAI needs credits.** A key works only once the xAI team has credits, so it is a paid source and starts behind the ₹0 guard.

Fix: show the provider's own message, with any echo of the key removed. Treat 400 errors about keys and 402 or "credits" errors as key problems. Name the source "xAI · Grok", add search names ("grok", "gpt", "qwen" …) and a "Get a key" link.

## Part A: connecting AIs is easy

**Paste any key.** One box. Hive works out whose key it is from its shape:

| Key starts with | Provider |
|---|---|
| `gsk_` | Groq |
| `xai-` | xAI |
| `sk-or-` | OpenRouter |
| `AIza` | Gemini |
| `sk-ant-` | Anthropic |
| `csk-` | Cerebras |
| `nvapi-` | NVIDIA |
| `tvly-` | Tavily |
| `sk-proj-` / `sk-` | OpenAI |

If the shape doesn't settle it, Hive tries the likely providers' free check endpoints. It shows who the key belongs to, whether it works, and the free models it unlocks.

**Add source window:**
- search ("grok" finds xAI);
- filters: Free, Memberships, Pay as you go, Search;
- a card per source with its cost, a "Get a key" button and 2–3 short steps;
- paid sources are shown, not hidden, with the exact steps to use them.

**Fixing a key:** the error states what to do next, for example "Add credits at console.x.ai, then press Check again".

## Part B: living catalogs (nothing fixed)

A daily sync job in the server, which an admin can also start with "Check now". Each source is cached in the database with its "last checked" time and "new" badges. If a source is unreachable, Hive keeps the last copy, or the built-in list on first run.

| What | Where it comes from (free, public, no key) |
|---|---|
| AI providers: base URLs, docs, key pages, models, prices, context | models.dev (open source community catalog, `https://models.dev/api.json`) |
| Free models that appear or disappear | OpenRouter's public model list |
| Your own models per key | each provider's `/models`, re-read daily |
| Agents you can run with a membership | the ACP agent registry |
| Extensions (MCP servers) | the official MCP Registry (`registry.modelcontextprotocol.io`) |
| Hive's own notes: login guides, key shapes, terms | `hive/catalog/*.json` in this repo, fetched from GitHub daily |

- Any OpenAI-compatible provider found in models.dev can be added. Providers with no built-in entry use their catalog data and show "From the community catalog".
- Hive stays honest: catalog prices and free flags are shown as "~" and dated.

## Part C: cloud agents (memberships without the laptop)

**Cloud Bridge.** The Bridge runs on Hive's own server, beside Hive. There's no extra machine and no AWS, so it costs ₹0.
- The server installer adds the Cloud Bridge as its own system user, `hive-agents`.
- That user cannot read Hive's data and has its own workspace folder.
- The installer adds swap, because the server is small.

**Sign in from the browser.** Each person's sign-in is stored sealed in Hive's vault and used only in their own sessions.

| Membership | How you sign in |
|---|---|
| ChatGPT · Codex | Codex's device code. Hive shows a link and a code; you open the link on any phone or computer and approve. You may first need to turn on "device code login" in ChatGPT's security settings. |
| Claude | Claude Code's `setup-token` sign-in. Hive shows the link; you approve and paste back the code it gives. Some versions have had token bugs: Hive tests the token right away and says so plainly if it fails. |
| GitHub Copilot | Copilot CLI's device flow. Link and code, as for Codex. |
| Google (Gemini / Antigravity) | Google's sign-in for subscriptions has changed in 2026 (to be verified at build time). Hive offers what works then; otherwise a free Gemini API key. |

**What it can and can't do:**
- The server is small (~1 GB memory), so one agent works at a time and big jobs queue.
- The laptop Bridge still works and is used first when it's on.
- For a bigger free machine later, the same one-line Bridge install works on any server, such as Oracle Cloud's Always Free tier. That needs the user's own sign-up.

## Part D: admin area

- `/admin` is its own area: a header and one row of tabs (Overview, People, AI & spending, Extensions, Catalogs, GitHub, Backups, Audit log, Server, Terms).
- Settings keeps only your own things.
- Old addresses redirect.
- The Overview shows:
  - health;
  - "needs your attention" items (failing keys, disk, backups, updates);
  - catalog freshness;
  - quick actions.
- Only owners and admins can open it; the server already checks this.

## Part E: extensions

- An Extensions tab lists MCP Registry servers, with:
  - search and categories;
  - installed and update badges;
  - an open-source repository link;
  - what each needs (keys are stored sealed).
- Installed extensions are given to the Bridge agents (local and cloud) through ACP `session/new` `mcpServers`.
- Remote servers use their URL; package servers run on the Bridge machine.
- An update is offered when the registry has a newer version.
- Extensions only reach chat (Scout) later, because that needs tool calling. Build runs get them first.

## Part F: UI sweep and study mode

- Screenshot every page in dark, light and phone, and fix what's off.
- Run the UI audit until it shows 0 blocking.
- Then finish study mode in the chat: the Study switch, the progress strip, the `/study` page and PDF upload.

## Order (push after each)

A → B → C → D (with the Extensions tab) → E → F
