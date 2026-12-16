# Plan: Hive for everyone (connections, cloud agents, living catalogs, admin, extensions)

Decided with the owner on 15 Dec 2026, through questions in chat. This file is the source of truth for this round; build it end to end, test every part, and push with screenshots after each part.

## What the owner wants

- **Public sign-up.** Anyone can make an account and bring their own AIs: memberships (Claude, ChatGPT/Codex, Google AI/Antigravity, Copilot), API keys and free open-source options. They use them all in one place.
- **Nothing heavy on the owner's server.** The Azure server hosts only the website, accounts and chat history. Agents run on the user's side.
- **Very easy setup.** Few steps, each shown as an animated walkthrough. Hive ticks each step off itself when it can see it's done.
- **Several accounts per company** (e.g. two Claude accounts), and teams.
- **Everything updates itself:** providers, models, ways to connect, agents, extensions and skills. Nothing is a fixed list.
- **A full admin panel,** seen only by admins. The owner or an admin makes someone an admin.
- **Answers chosen:**

  | Question | Answer |
  |---|---|
  | Order | all of it, systematically, tested end to end |
  | First run | chat works at once |
  | Admins see | usage, not content |
  | Main menu | short, 5–6 items |
  | Updates | safe ones install themselves |
  | Who installs extensions | everyone, for themselves |
  | Study mode | finish now |
  | Screenshots | after each part |

## Terms (agreed)

Each company's personal plan is for one person.
- Hive **never** shares one person's plan login with others.
- Hive **never** switches between someone's personal accounts to get around limits.

Allowed instead, and built:
- **Team pool:** shared API keys and free sources, with automatic fallback between them.
- **Team plans:** Claude Team and ChatGPT Business seats, each member on their own seat.
- **Your own several accounts:** each one labelled and picked by hand.

## Part 0: study mode (finish first; small)

- The Study switch in chat.
- The progress strip and quick replies (hint, explain another way, next step).
- Link chips on answers.
- A `/study` page.
- PDF upload through pdf.js, which loads only when you attach a PDF.
- Demo data, audit, screenshots.

## Part A: connecting is easy

Done already:
- the provider's own error messages;
- paste any key (whose it is, worked out from its shape);
- search names (grok → xAI);
- Add source search and filters, with key steps.

Next:
- **Free first.** A "Start free" card offers Groq, Gemini, OpenRouter (sign in, no key) and Cerebras, each a 3-step animated walkthrough.
- **More providers.** Every OpenAI-compatible provider from models.dev can be added. They are listed when you search, or under "More providers".
- **Several accounts per source,** each with a label. You pick which one a chat or job uses.
- **Team pool.**
  - A key can be shared with a team.
  - Members see "Shared by …" sources.
  - Auto falls back across the pool.
  - The ₹0 guard and caps apply to the person who shared the key.
- **Reminders** when a key, sign-in or free allowance is about to run out (Inbox).
- **Short menu:** Chat, Library, Build, AIs (keys, plans, agents, usage, extensions), Settings, and Admin for admins.

## Part B: living catalogs

Server done: a daily sync of models.dev, OpenRouter free models, the ACP registry, the MCP Registry and Hive's feed (`hive/catalog/hive.json`). See `apps/server/src/catalog/sync.ts`.

Next:
- **Skills catalog:** agent skills (`SKILL.md` packs) from open GitHub sources.
- **Show what's new:** "New" badges and a weekly "new free models" note.
- **Admin → Catalogs:** freshness, "Check now" and what's new.

## Part C: laptop-off agents (no load on the owner's server)

Three ways, easiest first. Each has an animated walkthrough.

1. **Companies' own clouds.** No machine needed. Connect GitHub once, then:

   | Agent | How Hive starts it |
   |---|---|
   | GitHub Copilot coding agent | assign a task on GitHub |
   | OpenAI Codex cloud | `@codex` on an issue or PR |
   | Claude Code | GitHub Actions, using the user's own Claude sign-in token stored as a repository secret |
   | Google Jules | its API key |

   Hive shows the progress as a chat thread and brings the pull request back into Hive's review.

2. **GitHub Codespaces box.** One click makes a box from a Hive template with the Bridge installed. It pairs itself through a short code.
   - ~60 h a month free on a 2-core box. It sleeps when idle.
   - Hive wakes it through the GitHub API when a job or a plan chat comes in.
   - It runs any agent, including open-source ones (OpenCode, Goose, Qwen Code, Aider …) and small Ollama models.
   - Sign-ins happen in the browser through Hive, using device codes or Claude's setup-token. Several accounts per agent are kept in separate config folders.

   **How it is built (Dec 2026):**
   - **Done:** plan accounts on the Bridge. Each account has its own folder (`CLAUDE_CONFIG_DIR`, `CODEX_HOME`, own home for Antigravity). Sign-in runs from the web page. Chat goes through the official programs. Tests use a stand-in program.
   - **Done (cloud box):** Hive turns on cloud boxes once the owner registers a GitHub OAuth app in Settings → GitHub (the secret is sealed). Each person then uses "Connect GitHub" (`codespace` scope; the token is sealed per person) and "Make my cloud box". The box config is `.devcontainer/hive-box/devcontainer.json`, because GitHub only reads dev container files under `.devcontainer/`. Its scripts are `hive/box/create.sh` and `hive/box/start.sh`. The `HIVE_PAIR` secret is sealed with libsodium, and Hive deletes it once the box pairs. A sleeping box's accounts still show in the chat picker: picking one wakes the box. The AIs page has Wake, Sleep, Pair again and Delete. Tests use FakeGitHub's Codespaces endpoints (`apps/server/test/box.test.ts`).
   - **Sign-in to GitHub:** "Connect GitHub" uses the instance's GitHub OAuth app (the owner registers it once, free) with the `codespace` scope. The token is sealed in the user's vault and is used only for their own box.
   - **Create:** `POST /repos/{this repo}/codespaces` with `devcontainer_path: hive/box/devcontainer.json`, 2-core, idle timeout 30 min. The repo is public, so the box sits in the user's own account and uses their free quota.
   - **Pair:** before creating, Hive sets a Codespaces user secret `HIVE_PAIR` (origin + a 10-minute pair code) for this repo. The box's `postCreateCommand` installs the Bridge and the official Claude Code and Codex programs, then pairs. Its `postStartCommand` runs `hive-bridge start` in the background. The Bridge folder lives under `/workspaces`, so sign-ins survive sleep.
   - **Wake:** when a chat picks a plan account whose box is asleep, Hive calls `POST /user/codespaces/{name}/start`, says "Waking your cloud box…", and waits up to ~2 min for the Bridge. Then it answers.
   - **Stop and delete:** both are on the AIs page. Deleting the box deletes every sign-in on it.

   **Limits on each account:** the Bridge reads limit information from the programs' own output (Codex rate-limit events; Claude Code limit messages and reset times). Each account card shows "used / resets at". When an account hits its limit, the chat says so and offers the user's other accounts with one click. Hive never switches accounts on its own: the terms forbid using several accounts to get around limits.

3. **Own computer or any server.** A one-line install (exists; to be simplified).

**Plan chat:**
- With the user's agent online, "Claude (your plan)" in the chat picker streams answers through their own official agent.
- With it offline, Hive wakes the Codespace or answers with a free AI and says so.

## Part D: admin panel (`/admin`, its own area)

- Tabs: Overview, People, AI & spending, Extensions, Catalogs, Sign-ups & safety, GitHub, Backups, Audit log, Server, Terms.
- Visible only to admins; the server checks this too.
- **People:**
  - search, roles (owner/admin/member/viewer), invite links, approve or ban;
  - last seen, connected AIs, requests and spend, errors;
  - never chats, files or keys.
- **Charts:** requests per day, per AI and per person, over 30 days.
- **Overview:** health, things needing attention, spending, catalog freshness, quick actions.

## Part E: extensions (dynamic)

- **Kinds:**
  - AI tools (MCP servers, from the official registry);
  - agent skills;
  - Hive add-ons;
  - a Chrome / VS Code extension for Hive (later).
- **Ordering:** open source first, with a filter. Tools that save AI limits (code graphs such as Graphify, search, file tools) are highlighted.
- **Installing:** everyone installs for themselves. Admins can block extensions or install for everyone.
- **Keys** an extension needs are sealed in the vault.
- **Updates:** safe ones install themselves. Updates asking for new permissions or keys wait for a click, with a "What changed" note.
- **Where they run:** installed extensions go to the user's agents (ACP `session/new` `mcpServers`). Chat use comes later (tool calling).

## Part F: public sign-up, safety, polish

- Sign-in with GitHub and Google, alongside password and passkey.
- A free bot check on sign-up (Cloudflare Turnstile).
- Small daily limits on the free no-key AI for new accounts.
- Admin approve and ban.
- Then a full UI sweep in dark, light and phone, the UI audit at 0 blocking, and the final check.
