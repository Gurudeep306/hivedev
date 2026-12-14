# Hive redesign: research and plan (draft 1, for discussion)

> **Superseded as the plan by [MASTER-PLAN.md](MASTER-PLAN.md) (14 Dec 2026).** This file is kept as the research record; where they disagree, MASTER-PLAN wins.

Status: **plan only.** Nothing is being built. We improve this together, then build in phases.

> **Corrections:** `PLAN-REVIEW.md` lists errors found in this draft and their fixes (hosting region, security model, colour roles, shortcuts, voice key, accessibility). Where they differ, the review wins.

---

## 0. What I researched

- **Your own code.**
  - The old Hive: its guide, history, the premium-UI notes, the "desk" notes, and its client.
  - The new Hive in `app/`.
  - Nexora's rules.
  - The old Hive had about 40 features; section 11 says which to keep.
- **The web**, December 2026:
  - multi-agent coding tools (Conductor, Agent Orchestrator, Orca, Claude Squad, Cursor cloud agents, Codex cloud, Devin, Jules, GitHub Agent HQ);
  - agent protocols (MCP, A2A, ACP);
  - Claude Agent SDK subagents and Claude Code agent teams;
  - free and paid model providers and their limits;
  - LLM gateways (multi-key failover);
  - code sandboxes;
  - GitHub automation (Apps, rulesets, auto-merge, merge queue);
  - voice (speech-to-speech APIs, Sarvam for Indian languages, voice modes in coding agents);
  - 2026 UI trends: tactile surfaces, grain, dithering and halftone textures, design-engineering craft.
- **Not yet read in full.** I worked from search results plus one official page (Anthropic's legal page). Next round, I'd like to read these product pages in full (see §14, question 9):
  - Conductor, Linear, Raycast, Rauno Freiberg's and Emil Kowalski's craft writing
  - the ACP agent registry
  - GitHub Agent HQ docs
  - E2B and Daytona pricing
  - Sarvam pricing

---

## 1. Facts that change the plan

These need to be settled before any design:

1. **Claude subscriptions can't power Hive's agents.**
   - Anthropic's legal page: "Developers building products or services … including those using the Agent SDK, should use API key authentication."
   - Third parties may not "route requests through Free, Pro, Max, or Ultra plan credentials".
   - What *is* allowed: you signing in to the **unmodified Claude Code program** with your own plan, on your own machine.
   - So, in the new Hive:
     - Claude as **master or worker** uses an **API key**.
     - Claude Code on your plan can only be a "machine agent" that you sign in to yourself on your own machine, and that you run as yourself.
   - The old Hive drove your plan from the server. That is the risky part, and I won't rebuild it that way.
2. **Gemini CLI's free personal tier ended on 18 June 2026.**
   - Gemini now goes through an API key (AI Studio has a free tier with limits) or a paid plan.
3. **Several free accounts for one person at one provider breaks providers' terms.**
   - The old Hive's advice stays.
   - "Multiple accounts" in Hive means:
     - several **legitimate** accounts: personal, work, a team member's own key, different paid plans;
     - Hive balances and fails over between them;
     - it does not mean farming free tiers.
4. **Your server is small.** It's a t3.micro: 1 GB of memory, 2 vCPUs, about $88 of credits that end 14 May 2027.
   - It can host Hive itself and coordinate agents.
   - It **cannot** run many coding agents, builds and test suites at once.
   - Where the heavy work runs is decision D3 in §14.
5. **The standards have settled.** This is good news. In 2026 there are three, and Hive can speak all three instead of writing one integration per agent:
   - **MCP**: tools and extensions. Anthropic donated it to the Linux Foundation.
   - **A2A**: agent ↔ agent across services. v1.0, Linux Foundation, 150+ organisations.
   - **ACP** (Agent Client Protocol, from Zed): drives coding agents.
     - It has a public registry of about 50 agents, including Gemini CLI, Codex, GitHub Copilot CLI, OpenHands, Mistral Vibe, OpenCode and Augment.
     - **This is how Hive can "connect every AI agent on the internet."**

---

## 2. What Hive becomes

> **Hive is your private mission room.** You pick a **Master** (any capable model). You give it a goal on a project. It writes a plan you sign, then gets work from a **swarm** of agents. Each agent works in isolation on its own branch, using whichever accounts you've connected. The Master merges and reviews their work, CI tests it, and Hive takes it all the way to a pull request, a merge and a deploy. You watch it live, steer by text or voice, and approve the moments that matter.

It covers all four purposes you chose: coding workspace, all-in-one chat, dev dashboard, and idea → product.

---

## 3. Architecture: Master and swarm

```
            You (keyboard · voice · phone)
                         │
                ┌────────▼────────┐
                │     MASTER      │  any tool-capable model you pick
                │  plan · assign  │  (Claude, GPT, Gemini, open models via API)
                │  review · merge │
                └──┬─────┬─────┬──┘
     spawn/steer   │     │     │   (Hive's own orchestration tools)
   ┌───────────────┘     │     └────────────────┐
┌──▼───────────┐  ┌──────▼───────┐  ┌───────────▼──────────┐
│ API workers  │  │ Machine      │  │ Cloud workers        │
│ Hive's own   │  │ workers      │  │ Codex cloud, Jules,  │
│ agent loop,  │  │ ACP agents:  │  │ Copilot coding agent │
│ any provider │  │ Codex, Gemini│  │ via GitHub issues/   │
│ with tools   │  │ CLI, OpenCode│  │ their APIs (A2A when │
│ (no machine) │  │ Copilot CLI… │  │ offered)             │
└──────┬───────┘  └──────┬───────┘  └───────────┬──────────┘
       └──── each on its own branch (hive/run-N/agent-X) ───┘
                         │
          integration branch → CI (GitHub Actions) → review → PR → merge → deploy watch
```

- **Master tools:**
  - `plan`, `spawn_worker(agent, account, task, files it owns)`, `message_worker`, `stop_worker`
  - `read_diff`, `run_checks`, `judge(a, b)`
  - `integrate` (merge worker branches, resolve conflicts), `open_pr`
  - `remember` (project memory), `ask_you` (pauses for your answer)
- **Isolation:**
  - Every worker gets its own branch, and its own git worktree on a machine.
  - The Master assigns **file ownership** so workers don't collide.
  - Overlaps are flagged live; the old Hive's Work map comes back for this.
- **Depth:** the Master orchestrates and workers do the work. Workers don't spawn more workers, the same rule the Claude Agent SDK uses. That keeps cost and chaos bounded.
- **Two ways to plan:**
  - **Plan → sign → run** is the default: you approve a "Work Order" first.
  - **Autopilot**: within budget and the rules you set.
- **Cross-model review:** a reviewer from a *different* model family checks the integrated change. This is kept from the old Hive.
- **Live transport:** Server-Sent Events, so every page is live without polling.

---

## 4. Agents and accounts

- **Keyring** holds every connection:
  - API providers: Anthropic, OpenAI, Google, Mistral, xAI, DeepSeek, Groq, Cerebras, OpenRouter, NVIDIA, Together, Sarvam and any OpenAI-compatible endpoint;
  - machine agents (ACP);
  - cloud agents;
  - GitHub accounts;
  - MCP servers.
- **Multiple accounts per provider.** Each account has:
  - a label, a budget, and requests per minute and per day;
  - a live health light (working / cooling down / failing / out of credit);
  - real usage.
- **Routing:**
  - "Quality first, then speed, then cost."
  - When an account hits a limit, the work moves to the next account, then to the next provider, carrying its context. This is the old Hive's best feature.
- **Measured quality:** a small built-in coding test scores each model on your own keys. This is the old Hive's "golden tasks."
- **Free sources** get a one-screen setup, inside providers' terms:
  - OpenRouter `:free` models: about 20 a minute and 50 a day, or 1,000 a day after $10 of credit;
  - Groq, Cerebras (about 1M tokens a day), Google AI Studio, NVIDIA, Cloudflare.

---

## 5. The pipeline, end to end

A live "rail" you can watch, pause and approve at each step:

**Idea → Spec → Work Order (you sign) → Build (parallel workers) → Integrate → Test (CI) → Review (cross-model) → Pull request → Checks green → Merge (hold to confirm, or auto by your rules) → Deploy watch → Done (summary + cost)**

- **Tests run in GitHub Actions** by default. Hive pushes the integration branch and reads the checks. That works today, needs no big server, and is free within GitHub's minutes.
- **Fix loops:** a failing check goes back to a worker with the log. You set the number of retries.
- **Checkpoints and restore** at every step. Any run can be **replayed** later.
- **GitHub access:** I recommend moving from a personal token to a **Hive GitHub App** you own.
  - Webhooks give instant CI and pull-request events.
  - It has its own identity.
  - It makes auto-merge and rulesets work properly; fine-grained tokens have known gaps with merge queue and auto-merge.

---

## 6. Extensions

- **MCP client:** connect remote MCP servers (Streamable HTTP). Their tools are available to the Master, workers and chat, with read-only modes.
- **Skills:** import SKILL.md packs from a GitHub link; they become instructions workers follow.
- **ACP registry:** browse and add machine agents in one click.
- **A2A:** call remote agents that publish an A2A card.
- **Web search and reading:** Tavily, Exa, Brave or Jina, with your keys.

---

## 7. Voice

- **Push-to-talk anywhere:** hold **Space** (or a mic key) to talk to the Master; release to send. Text appears as you speak, so you can correct it.
- **Hinglish and Indian languages:**
  - **Sarvam** speech-to-text (Saaras v3: 22 Indian languages + English, code-mixing, streaming; Dictate at about ₹0.50 a minute);
  - Sarvam text-to-speech (Bulbul v3).
- **Conversation mode** (optional, later), for talking with the Master while it works:
  - **Gemini Live**: cheapest, about $0.005–0.02 a minute;
  - **OpenAI Realtime**;
  - **ElevenLabs** Realtime.
- **Spoken briefings:** "What happened overnight?" The Master answers aloud with the runs, failures and cost.
- **Voice approvals:** "Approve the merge." It asks you to confirm on screen; voice never approves alone.

---

## 8. Design language: solid, textured, only in Hive

Rules from your brief: **no glassmorphism, no blur, no gradient blobs.** Solid surfaces, felt texture, premium. Only two themes, **Light and Dark**, each with its own character, not a plain colour flip.

I propose **three directions**. I'd make one still image of each for you to pick from; no code.

### Direction A: "Engraved"

Inspired by banknote and certificate engraving.
- **Dark ("Graphite Engraving"):** warm near-black graphite.
  - Surfaces carry a very faint **engraved line texture**: fine guilloché waves at 2–3% contrast.
  - The Hive accent is **honey amber**, used only for the main action, "live", and the selected item.
- **Light ("Bone Paper"):** warm bone-white with a real **paper fibre grain**. Ink-black type, amber kept for the same few signals.
- Headings in a sharp display serif, the interface in a precise grotesk, data in a mono face.
- Borders are thin engraved rules. Raised elements use a **letterpress** effect: a 1 px inner highlight and shadow, not a drop shadow.

### Direction B: "Instrument"

Inspired by precision hardware: audio gear, lab instruments.
- **Dark ("Anodised"):** solid anodised-graphite panels with a micro brushed texture.
- **Light ("Powder Coat"):** solid powder-coated cream with a fine stipple.
- Buttons are physical keys with real press depth (they move 1 px and the shadow changes).
- Status uses LCD and dot-matrix readouts.

### Direction C: "Cartographer"

- Each project is a **territory** with faint **topographic contour** texture.
- Agents move along routes; runs are expeditions.
- **Dark:** survey-blue night map. **Light:** survey paper.

**My recommendation: A (Engraved), with one idea from B (physical key presses).** It is the most premium, hardest to copy, works in both modes, and suits a tool you sit in all day.

**What makes every direction Hive's own:**
- a **hex micro-lattice** woven into the texture at near-invisible strength;
- a Hive mark that **draws itself**;
- honey amber as the only bright colour.

**Craft standards for every direction:**
- variable fonts and tabular numbers;
- fixed 4 px spacing and type scales;
- motion that shows something real, never decoration;
- reduced-motion and contrast (WCAG AA) respected in both modes.

---

## 9. Signature interface features (made for Hive)

These are original to Hive, not copied from any product. Ranked by value.

1. **The Comb (live swarm view).**
   - The Master sits in the centre cell; workers are cells around it.
   - A cell fills like honey as its task progresses.
   - Its rim shows the state: thinking, editing, waiting for you, failed.
   - Click a cell to open that agent's stream.
2. **The Score (plan timeline).** The Master's plan drawn like a musical score:
   - one stave per agent and tasks as notes;
   - ties show dependencies;
   - a live playhead moves across;
   - you can drag a note to another agent to reassign it.
3. **Waggle handoff.** When the Master delegates, a short path animates from the Master to the worker, carrying the task's name. It's named after the honeybee's waggle dance. It is the only "decorative" motion, and it means something.
4. **Work Order, signed.**
   - Before a run, the Master hands you a one-page order: goal, agents and accounts, files each owns, estimated cost and time, risks.
   - You **press and hold to sign**; an engraved seal fills in.
5. **Hold-to-ship.** Every outward action (merge, deploy, delete) is a press-and-hold with a filling rim. No accidental clicks, no "Are you sure?" pop-ups.
6. **Review Deck.**
   - Changes as a deck of file cards; **J/K** to move, and approve or reject per change.
   - The reviewer model's notes sit **in the margin** like an editor's pencil marks.
   - A risk dial per file.
7. **The Rail (pipeline).** The pipeline as a train line, with stations lighting up live. Click a station to see its logs, retry or skip (where your rules allow).
8. **Fuel gauge.** A live ₹ / $ and token gauge per run against its budget. The needle slows near the limit; it never surprises you.
9. **Replay scrubber.** Scrub any finished run: every agent's steps, and the repository as it was at that moment.
10. **Ask bar (⌘K).** One bar for navigation, commands and plain-language requests to the Master ("put two agents on the login bug").
11. **Voice dock.** Hold Space: a quiet waveform appears with live text; the Master answers in text and, optionally, aloud.
12. **Keyring.** Accounts as physical key tags on a ring, each with a health light and a limit bar. Drag to reorder the failover order.
13. **Morning Brief.** The home page opens with what happened since you left: merged, failed, spent, waiting for you.
14. **Project Dossier.** A living project brief, written from the code and kept current. It holds the memory every agent reads, which you can edit.
15. **Overlap radar.** It warns live when two agents touch the same file.
16. **Focus mode.** Hides everything but the current run and the composer.
17. **Sound design:** soft mechanical clicks for press-and-hold, done and failed. Off by default.
18. **Passkey sign-in.** You sign in with your fingerprint or face (WebAuthn); the password is the fallback. More secure and more premium.

---

## 10. Every page, redesigned

| Page | What's on it |
|---|---|
| **Sign in** | Full-bleed textured surface; the Hive mark draws itself; passkey first; owner-only. Setup is a 3-step ceremony: create owner → passkey → first key. |
| **Home: Morning Brief** | Brief, live Comb thumbnails of running work, things waiting for you, the Fuel gauge for today, projects' CI and pull requests, ideas in progress. |
| **Mission (a run)** | The Comb or Score toggle; the agent stream; the Rail; the Review Deck; the composer and voice; the Fuel gauge. |
| **Projects** | Each project card shows CI, open pull requests, running agents, last deploy. Add from your GitHub in one click. |
| **Project** | Dossier and memory, runs, files, pull requests and CI, settings (rules, budgets, which agents may work here). |
| **Chat** | Any model or **Auto**; compare up to 4 side by side; attachments; pins and search; export. |
| **Ideas → Product** | An idea board (Spark → Shaped → Building → Shipped). "Shape" writes a spec; "Launch" creates the repo, the Dossier and the first Work Order. |
| **Keyring** | Accounts, health, limits, budgets, failover order, the free-sources setup. |
| **Agents** | Registry of available agents (API, ACP machine agents, cloud agents), measured quality scores, machines. |
| **Extensions** | MCP servers, skills, search providers, the GitHub App. |
| **Control Room (admin)** | Server health (memory and CPU on your EC2), active runs, audit log, signed-in devices, backups and restore, spend by day, error log, update Hive. |
| **Settings** | Theme (Light/Dark), sounds, voice language, shortcuts, passkeys, password. |

Laptop first (1280–1680 px). Phone views come later, for approvals and briefings.

---

## 11. Old Hive features: keep, rethink, drop

- **Keep:** model routing and failover across accounts; budgets; the cross-model Judge; checkpoints and restore; Work map (now the Overlap radar); command approvals; project memory; Launchpad (now Ideas); live terminal on a machine; ⌘K; agent health; the coding test.
- **Rethink:**
  - Copilot becomes the **Master**.
  - Dispatcher, pipelines and automations merge into **the Rail plus schedules**.
  - Toolbox becomes **Extensions**.
  - Drive becomes project files and attachments.
- **Drop:**
  - team chat (it's just you);
  - driving your Claude plan from the server (§1.1);
  - 300-tool catalogue pages (replaced by the live ACP and MCP registries).

---

## 12. Infrastructure and cost

- **Hive server:** your current EC2 t3.micro is fine for the app.
- **Heavy work:**
  - **Tests:** GitHub Actions. Free minutes; no machine needed.
  - **Machine agents:** pick one in D3 (§14):
    - **(a)** a bigger EC2 only while runs happen (t3.medium ≈ $0.04 an hour, started and stopped by Hive);
    - **(b)** a sandbox service: E2B or Daytona, about $0.05 per vCPU-hour, with reported starter credits;
    - **(c)** your Mac as a machine when it's on.
- **AI cost:** your keys; budgets and the Fuel gauge keep it visible.

---

## 13. Phases (after we agree the plan)

1. **Design:** 3 still images (A/B/C) → you pick → a full design for Sign in, Home and Mission → you approve.
2. **Foundation:**
   - the new design system (textures, type, motion, sounds);
   - the shell and ⌘K; Sign in with passkeys; Settings; Control Room.
3. **Master and swarm v1:**
   - Master tools, API workers, branches per worker, integration, Review Deck, the Rail through to the pull request;
   - Work Order signing; the Fuel gauge.
4. **Accounts:** Keyring, multiple accounts, failover, budgets, free sources, health, the coding test.
5. **GitHub App and CI:** webhooks, CI fix loops, hold-to-merge, deploy watch, replay.
6. **Machine agents** (ACP) and the chosen machine option; Overlap radar; terminal.
7. **Voice:** push-to-talk, Sarvam, briefings; conversation mode later.
8. **Chat v2, Ideas → Product, Extensions** (MCP, skills, A2A).
9. Polish, accessibility, performance, phone views.

Each phase ends with tests, screenshots in both themes, and your review before the next one starts.

---

## 14. Decisions I need from you

1. **Design direction:** A Engraved / B Instrument / C Cartographer, or a mix? (I recommend A plus B's key presses.)
2. **Master default:** Claude (API key) as the Master, or "you choose per run"?
3. **Where heavy work runs:** on-demand bigger EC2 / a sandbox service / your Mac / a mix?
4. **Autonomy:** may the Master ever merge on its own when CI is green (off by default), or always hold-to-merge by you?
5. **Voice:** Sarvam (Indian languages, Hinglish) first, or a global provider first? Is conversation mode needed in v1?
6. **Accounts:** which providers and agents do you actually have today (keys or plans)?
7. **GitHub App:** OK to switch from the personal token to your own Hive GitHub App?
8. **Old Hive data** in Nexora's database: migrate anything, or start fresh?
9. **Deeper research:** this session's network may block some product sites. If you want me to read them fully next round, the list is in §0.

---

## Sources

- Anthropic, Claude Code legal and compliance: https://code.claude.com/docs/en/legal-and-compliance
- Claude Agent SDK subagents: https://code.claude.com/docs/en/agent-sdk/subagents
- Claude Code agent teams: https://code.claude.com/docs/en/agent-teams
- Agent Client Protocol and registry: https://zed.dev/acp, https://zed.dev/blog/acp-registry
- A2A and MCP layers: https://dev.to/chunxiaoxx/a2a-and-mcp-in-2026-different-layers-one-agent-stack-169j
- Agent orchestrators: https://www.augmentcode.com/tools/open-source-agent-orchestrators, https://addyosmani.com/blog/code-agent-orchestra/, https://vibeide.dev/blog/run-multiple-ai-coding-agents-in-parallel/
- GitHub Agent HQ: https://github.blog/news-insights/product-news/welcome-home-agents/
- Background agents compared: https://alexcloudstar.com/blog/best-background-coding-agents-2026/
- Free LLM APIs: https://openrouter.ai/blog/tutorials/free-llm-apis-compared/, https://www.requesty.ai/blog/free-llm-apis
- Gemini CLI quotas: https://geminicli.com/docs/resources/quota-and-pricing, https://developers.google.com/gemini-code-assist/resources/quotas
- LLM gateways: https://geekflare.com/open-source/llm-gateway/
- Sandboxes: https://upstash.com/blog/ai-agent-sandbox-providers-compared-2026, https://blog.logrocket.com/comparing-ai-agent-sandbox-platforms-e2b-modal-daytona-and-more/
- GitHub tokens, rulesets, auto-merge: https://docs.github.com/en/apps/creating-github-apps/about-creating-github-apps/deciding-when-to-build-a-github-app, https://docs.github.com/en/rest/repos/rules, https://github.com/cli/cli/issues/8651
- Voice APIs: https://getstream.io/blog/speech-apis/, https://www.developersdigest.tech/models/speech/realtime, https://www.sarvam.ai/speech-to-text, https://yourstory.com/ai-story/sarvam-launches-ai-dictation-tool-claims-it-beats-googles-gemini
- Voice in coding agents: https://techcrunch.com/2026/03/03/claude-code-rolls-out-a-voice-mode-capability/, https://thenewstack.io/cursor-antigravity-voice-agents/
- OpenCode server mode: https://opencode.ai/docs/server/
- Texture and tactile UI: https://fireart.studio/blog/the-best-web-design-trends/, https://tympanus.net/codrops/2026/01/04/efecto-building-real-time-ascii-and-dithering-effects-with-webgl-shaders, https://www.sitepoint.com/ui-design-inspiration-do-you-think-about-your-textures
- Agent trace UIs: https://www.elastic.co/search-labs/blog/opentelemetry-tracing-agent-builder
