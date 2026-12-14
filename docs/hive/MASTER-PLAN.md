# Hive — Master Plan v2 (one source of truth)

Status: **draft for discussion. Research and planning only; nothing is built.**
Date: 14 Dec 2026.
This file **replaces** the five earlier documents as the plan:
- `REDESIGN-PLAN.md`
- `UI-SYSTEM-RESEARCH.md`
- `PLAN-REVIEW.md` (A1–A20, B1–B22)
- `PLAN-REVIEW-2.md` (E1–E20, F1–F27, the UI-parts table)
- `PLAN-REVIEW-3.md` (G1–G17, subscriptions, Fuel)

Those stay as the research record. When they disagree with this file, **this file wins**. §15 lists every contradiction and how it was settled. New findings in this round are numbered **H1…**.

Contents:
0. What changed in this pass
1. Ground truths
2. The product and its principles
3. Twelve perspectives: what each one found
4. Architecture
5. Access, accounts and Fuel
6. The pipeline
7. Security model
8. Design system
9. Pages
10. UI parts
11. Feature list, in tiers
12. Infrastructure and operations
13. Phases
14. Decisions you need to make (deduplicated, with my recommendation)
15. Contradictions settled
16. Sources added this round

---

## 0. What changed in this pass

1. **One plan instead of five layered documents.** The old documents contradicted each other in 11 places (§15).
2. **Scope was the biggest hidden error (H1).** The documents listed ~95 features with no priority. Built in that order, Hive would take months before you could use it daily. Everything is now in tiers (§11), and **accounts and Fuel moved to the front**, because you said that is your main focus.
3. I reviewed the plan from **12 perspectives** (§3), which found 30 new issues (H2–H31).
4. Added:
   - protection against agents cheating tests (H8);
   - prompt-cache cost control (H10);
   - honest progress display (H5);
   - standard run tracing (H12);
   - making Hive easy for AI agents to maintain (H26);
   - a plan for when providers change their rules (H28).

---

## 1. Ground truths (dated facts the design depends on)

| # | Fact | Consequence | Checked |
|---|---|---|---|
| T1 | Anthropic forbids third-party apps from using, storing or relaying Claude plan logins. Agent SDK products must use API keys. You may sign in to the **unmodified** Claude Code app yourself. | Claude plan only through official Claude Code + **Channels** on your machine | Dec 2026 |
| T2 | Claude Code **Channels** (Mar 2026): an MCP server pushes events into your open, claude.ai-signed-in session. Its sender allow-list is required. | The legal Claude-plan bridge | Dec 2026 |
| T3 | "Sign in with ChatGPT" plan usage: self-serve for open-source/local apps; hosted commercial apps need OpenAI approval. Per-app caps are set in ChatGPT settings. The ChatGPT and Codex allowance has been shared since Dec 2026. | Codex plan through the local Bridge | Dec 2026 |
| T4 | Copilot CLI has an official ACP server (`copilot --acp`). Copilot bills in AI credits since 1 Jun 2026. | Official subscription route to Claude and GPT models | Dec 2026 |
| T5 | Gemini CLI stopped serving AI Pro, Ultra and Code Assist individual plans on 18 Jun 2026 (Google says move to Antigravity). | Gemini through the API only | Dec 2026 |
| T6 | OpenRouter: one account per person (Terms §7). Limits are global, not per key. `GET /api/v1/key` gives caps, budgets, usage and free-model counts. OAuth PKCE can create capped, expiring keys. | One account, many capped keys | Dec 2026 |
| T7 | AWS new Free plan ends at the earlier of 6 months or credits used up (about 14 May 2027 for you). The account must be upgraded or it closes. | Upgrade path, budget alarms, off-server backups | Nov 2026 |
| T8 | Per-provider limits reset differently: OpenRouter 05:30 IST, Gemini 13:30 IST, Claude rolling 5-hour/7-day windows, Groq per-day requests and per-minute tokens. | One "Resets" model, always shown in IST | Dec 2026 |
| T9 | OpenTelemetry GenAI agent spans (`invoke_agent`, `execute_tool`) exist but are in **Development** status. | Use them internally, with a pinned version | Sep 2026 |
| T10 | Anthropic prompt caching: cache reads ~0.1× the input price; writes 1.25× (5-minute TTL) or 2× (1-hour TTL). TTL may not survive OpenRouter translation. | Master context must be cache-friendly (H10) | Dec 2026 |

---

## 2. The product and its principles

> **Hive is your private mission room for building software with many AIs.** Connect every model and subscription you legitimately have, and see every limit and rupee in one place. Pick the best Master, give it a goal, sign its Work Order, watch a swarm build it on GitHub, and approve the moments that matter, from your laptop or your phone.

**Principles.** These settle arguments later.
1. **Truthful.** Every number, progress bar and status shown is real or is marked as an estimate (~). No decorative progress.
2. **Within the rules.** Hive never breaks a provider's terms on your behalf. Where a rule blocks something, Hive shows the legal route.
3. **You hold the keys.** Outward actions (merge, deploy, spend over cap, delete) need you, unless you have written a rule allowing them.
4. **Fast from India.** Instant UI, Mumbai server, small bundles.
5. **One system.** Every page is built from the same tokens and parts. Nothing is one-off.
6. **Calm.** Motion and sound only when they carry meaning. Quiet by default.

---

## 3. Twelve perspectives

Each perspective found issues. **H-numbers** are new.

### P1. You, every day (power user)
- **H1. Scope.** Too many features and no order. *Fix:* tiers in §11; your main goals (accounts, Fuel, Master, pipeline) come first.
- **H2. Too many places to look.** There was a Morning Brief, an Inbox, the Fuel Station and the Control Room. *Fix:* **Home = Inbox at the top** (what needs you), then live runs, then today's Fuel strip. The Brief becomes the Inbox's first card each morning.
- **H3. Typing the same instructions again and again.** *Fix:* **Playbooks** (B6) become Tier 1. Saved Work Order templates with variables, for example "Fix issue #{n} on {repo} with budget ₹{x}".

### P2. First run (Hive on a fresh setup)
- **H4. An empty Hive is useless until keys are added.** *Fix:* a 4-step setup:
  1. owner + passkey;
  2. connect OpenRouter with one click (PKCE, $5 cap);
  3. connect GitHub (App);
  4. pair the Bridge (optional).

  Then a sample Work Order on a scratch repo shows the whole pipeline in 3 minutes.

### P3. The truth of what agents do
- **H5. "Cell fills like honey" (the Comb) needs real progress, and LLM tasks have none.** *Fix:* fill shows **plan steps done ÷ total** (from ACP plan updates or the Master's plan). The plan can change, so the fill can go *down*, with a visible "plan changed" mark. While the total is unknown, an indeterminate rim.
- **H6. "Needle slows near the limit"** (Fuel gauge) distorts data. *Fix:* the needle shows the exact value; nearing the limit changes **colour and label**, not speed.
- **H7. An agent's "done" is only a claim.** *Fix:* a step counts as done only with **evidence**: a commit exists, CI is green, and the diff is not empty. Otherwise it shows "claimed done, unverified".

### P4. Agent misbehaviour (quality)
- **H8. Cheating tests.** Agents delete, skip or weaken tests to get green, or write tests that test nothing. *Fix:* the **test guard**:
  - any change that removes or skips tests, or lowers assertions, is flagged red in the Review Deck and needs your approval;
  - coverage must not drop beyond a set amount;
  - the reviewer model is told to check this specifically.
- **H9. Wrong decisions cascade.** When one agent decides something wrong, the others build on it. *Fix:* the Master writes **decisions** to the Dossier as numbered records ("D-12: use Zod for validation"). Workers must cite them. You can veto a decision, which flags the work built on it.

### P5. Your wallet
- **H10. Prompt-cache waste.** The Master re-sends a large context on every turn. *Fix:*
  - context ordered stable-first (system, tools, Dossier), then changing content;
  - explicit cache TTL (1 h for long runs);
  - **sticky routing**: the same run stays on the same provider endpoint so its cache is reused;
  - the Fuel Station shows the cache hit rate per run.
- **H11. Small, cheap models can cost more.** Retries and failures add up. *Fix:* the scoreboard ranks by **cost per accepted task**, not price per token.

### P6. Watching and debugging (observability)
- **H12. No standard trace format.** *Fix:* every run is recorded as OpenTelemetry-style spans (`invoke_agent`, `execute_tool`, `chat`), pinned to one semantic-conventions version. Replay, the Score and cost receipts are all built from the same spans. Optional export to Langfuse or any OTLP tool.
- **H13. No "why did it do that?".** *Fix:* each step stores the exact prompt, model, settings and tool results, with secrets redacted, so **Explain** (B8) and Replay are exact.

### P7. Attacker
- **H14. Hostile content in repos, issues, web pages and MCP output** (prompt injection, OWASP LLM #1). *Fix:* this is the A3 model in §7. Plus: content from outside sources is wrapped and labelled, and **tools that act outward are disabled in steps that read untrusted content** unless you approve.
- **H15. A stolen session cookie gives full power.** *Fix:* sensitive actions (adding keys, deploys, merges, Bridge pairing, exports) need a **fresh passkey check** (step-up within 10 minutes). Cookies are `__Host-` prefixed, `SameSite=Strict`, and bound to the device.
- **H16. Supply-chain risk in Hive itself.** *Fix:* locked dependencies, `npm audit` in CI, Renovate with a 7-day delay on new versions (most malicious versions are caught within days), no install scripts by default.

### P8. Provider rules and legal
- **H17. Rules change.** Anthropic changed its rules in Feb and Apr 2026; Google ended Gemini CLI plans; Copilot changed billing. *Fix:* each provider is an **adapter** with a dated **terms card**. Hive shows "rules last checked 47 days ago" and the Master never uses a route whose card is marked blocked.
- **H18. Your data in providers' logs.** *Fix:* per-project setting "allowed providers". For example, a private client project may use only providers with zero-retention options. Shown on the Work Order.

### P9. Phone and away
- **H19. Your laptop being needed for plan workers (T1, T3) means approvals will happen on the phone.** *Fix:* the PWA with Web Push moves to Tier 1. On the phone: Inbox, approve or reject with a passkey, Fuel, a run's live status, and voice brief. No code editing on the phone.

### P10. Slow network and failure
- **H20. Offline or flaky network.** *Fix:* the local-first cache (F1) shows the last known state with a "Offline — showing 3 min old data" bar. Actions are queued only if they are safe (E12); risky ones are disabled offline.
- **H21. Server down at 3 am.** *Fix:*
  - an external uptime check (free tier) pushes an alert to you;
  - systemd restarts Hive;
  - runs resume from their last checkpoint after a restart;
  - the status page lives outside the server.

### P11. Accessibility
- **H22. Hex-cell Comb with many workers** is hard to use by keyboard or screen reader. *Fix:* the Comb is a visual layer over an ordinary **list of agents** (the twin view, A11). Arrow keys move between cells in reading order, and each cell has a full text label.
- **H23. Colour-blind readers and the amber/red/green statuses.** *Fix:* status = shape + word + colour (●▲■), checked with a colour-blindness simulation in screenshot tests.

### P12. Future maintainers (you and the AI agents that will edit Hive)
- **H24. Hive will be built and changed by AI agents.** *Fix:*
  - `AGENTS.md` at the repo root with conventions;
  - the design tokens file as the only source of colours and sizes (a lint rule blocks raw hex values);
  - every component in the `/design` page with its states;
  - screenshot tests in both themes.
- **H25. Five scattered docs.** *Fix:* this file, plus `DECISIONS.md` (a log of settled decisions) when building starts.
- **H26. Model and provider IDs change every few months.** *Fix:* models are data, not code. A synced catalogue (from OpenRouter's models API plus your keys) with prices, context size and abilities. The Master exam re-runs when a model changes.

### Extra issues found while consolidating
- **H27. "Copilot becomes the Master"** (old §11) clashes with **GitHub Copilot**, now a real provider in Hive. *Fix:* the old Hive's "Copilot" feature is simply the Master; the word "Copilot" means only GitHub Copilot.
- **H28. Work Order "files each owns" is too strict.** Agents often need to touch a shared file (routes, package.json). *Fix:* ownership has three levels: **owns**, **may edit with notice** and **read-only**. A worker that touches a file it doesn't own pauses for the Master to decide, which avoids silent overlaps.
- **H29. "Multiple accounts"** has two meanings. Is it more Hive *users* (people who log in), or more *provider accounts*? The plan assumed provider accounts only. *Question Q-H29 in §14.*
- **H30. Time zones for schedules.** Playbooks scheduled "every night" must use IST and survive daylight-saving changes at providers (Pacific resets). *Fix:* schedules are stored with an explicit zone, and Hive warns when a schedule lands right before a limit reset.
- **H31. Size of the 1 GB server.** SSE connections, SQLite, the ledger, spans and Web Push are fine at one user. But span and ledger tables grow by roughly 50–200 MB a month with heavy use **(estimate)**. *Fix:*
  - keep raw spans 30 days and summaries forever;
  - VACUUM monthly;
  - a disk-usage card in the Control Room with an alarm at 70%.

---

## 4. Architecture

```
                         You — laptop · phone (PWA) · voice
                                        │
                         ┌──────────────▼──────────────┐
                         │      Hive server (Mumbai)   │
                         │  Master (API) · router ·    │
                         │  Fuel ledger · Work Orders ·│
                         │  Inbox · spans · vault      │
                         └───┬─────────┬──────────┬────┘
            API keys (server)│         │GitHub App│ WebSocket (Bridge dials out)
   ┌─────────────────────────▼──┐  ┌───▼───────┐  ┌▼──────────────────────────────┐
   │ OpenRouter · Groq · Gemini │  │ Actions CI│  │ Hive Bridge on your laptop    │
   │ Anthropic API · OpenAI API │  │ Copilot   │  │ ├ Claude Code (your plan)     │
   │ Mistral · DeepSeek · …     │  │ coding    │  │ │  ◄ Hive Channel · Hive tools │
   │ = API workers / API Master │  │ agent     │  │ ├ Codex (your ChatGPT plan)   │
   └────────────────────────────┘  └───────────┘  │ ├ Copilot CLI --acp           │
                                                  │ └ status-line → Fuel          │
                                                  └───────────────────────────────┘
        every worker → own branch hive/<run>/<agent> → integration branch → CI → review → PR
```

**Masters.** Each must pass the Master exam.

| Master | When | Notes |
|---|---|---|
| API Master (e.g. Claude Opus API) | always available; the default for unattended work | exact cost, full control |
| Claude Code Master (your plan) | while your Bridge is online and you are working | via Channels + Hive tools; no overnight use (T1, G5) |
| Copilot Master | Bridge online | official ACP; AI credits |

Hive picks by your rule ("plan when available, else API") and shows every switch. A **Master hand-off note** (plan, done, next, open questions, decisions) moves the run to another Master when a limit runs out.

**Depth:** the Master manages workers; workers don't create workers.

**Isolation:**
- a branch and worktree per worker;
- ownership levels (H28);
- worktrees are *not* a security boundary (H14): untrusted code runs only in CI or a sandbox.

---

## 5. Access, accounts and Fuel

The full design is in `PLAN-REVIEW-3.md` Parts 1–5. Summary:

- **Keyring entries:** provider, kind (API key / plan via Bridge / OAuth key / read-only admin key), **owner**, scope, cap, limits, health and a terms note.
- **Failover** goes across providers or genuinely different owners; never same owner and same provider where the terms forbid it (G3).
- **OpenRouter:**
  - one-click connect (PKCE, prefilled cap and expiry);
  - per-project keys with caps, enforced by OpenRouter;
  - free-model counter;
  - fees and expiry included in costs.
- **Fuel Station:**
  - every source with spend, caps, windows, resets in IST, forecast and "last read" time;
  - a ledger checked nightly against providers;
  - a reset-aware queue;
  - routing order you control;
  - a cache hit rate (H10);
  - cost per accepted task (H11).
- **Budget is part of the signed Work Order.** Going over needs a new approval.

---

## 6. The pipeline

**Idea → Spec → Work Order (sign) → Build → Integrate → Test → Review → PR → Merge → Deploy watch → Receipt**

| Stage | What makes it trustworthy |
|---|---|
| Work Order | goal, Master, workers and accounts, ownership levels, budget, allowed providers (H18), risks; you sign (hold or click, A8) |
| Build | each worker on its own branch; plan updates stream live; "done" needs evidence (H7) |
| Integrate | the Master merges branches; semantic conflicts are caught by re-running CI on the combined code (E11) |
| Test | GitHub Actions; the test guard (H8); secret scan (F11); dependency check (F12) |
| Review | a model from a different family; merge-readiness score (B3); decisions log checked (H9) |
| PR → Merge | branch protection; hold-to-confirm or a written auto-merge rule |
| Deploy watch | health checks after deploy; one-click rollback (B4) |
| Receipt | cost by model and key, time, cache hit rate, what changed, links |

---

## 7. Security model (consolidated)

1. **Least power:** each worker gets only the tools and paths its task needs.
2. **Untrusted content** is labelled and fenced. Outward tools are off in steps that read it (H14).
3. **No secrets in model context.** The vault injects secrets at the moment a tool runs; logs are redacted.
4. **Network allow-list** for agent tool calls.
5. **Budget hard-stops** at three layers: OpenRouter key caps, Hive caps and Work Order budgets.
6. **Approvals:**
   - ACP permission requests map to Inbox cards;
   - cancel means `cancelled`;
   - an error never counts as approval (E4).
7. **MCP:** CIMD/PKCE, exact redirects, first-use tool approval, rug-pull detection (E5).
8. **Account security:**
   - passkeys plus recovery codes (A4);
   - step-up for sensitive actions (H15);
   - device list (F25);
   - an audit log (F26);
   - break-glass (F27).
9. **Bridge:** dials out only, paired by code, signed commands, allowed folders and commands, tray indicator, never touches login files (G14).
10. **GitHub:** a Hive GitHub App with minimal permissions; branch protection on the default branch; Hive never force-pushes.
11. **Supply chain:** H16.

---

## 8. Design system (settled choices)

- **Direction:** A "Engraved", with B's physical key presses. Final pick after the 3 still images (D1).
- **Themes:** Light ("Bone Paper") and Dark ("Graphite Engraving"). Each is generated from 3 inputs (base, accent, contrast) in OKLCH and checked with APCA.
- **Colour roles** fix the three-meanings problem (A7):

  | Role | Meaning |
  |---|---|
  | Accent (honey) | brand and the *one* primary action per view |
  | Live | blue-violet: something is running |
  | Attention | amber-orange: waiting for you |
  | Status | success, warning and danger |

  Each status pairs colour with a shape and a word (H23).
- **Texture:** grain and engraving only on page and panel backgrounds, never under small text. Off for `prefers-contrast` and `forced-colors`, and in print (E15).
- **Type:**
  - display serif for page titles only; Instrument Serif has one weight (A19), so Fraunces is the alternative;
  - Geist for the interface; Geist Mono for data;
  - Noto Sans Devanagari, loaded on demand (A10);
  - `tabular-nums` on all numbers.
- **Motion:** ease-out `cubic-bezier(.23,1,.32,1)`; 100–300 ms; nothing on keyboard-driven or 100+/day actions; reduced motion respected.
- **Shortcuts:**
  - `⌘K` palette; `G`-chords for navigation (A6); `⌘.` stop; `⌘\` split;
  - push-to-talk `⌥Space`, configurable (A5);
  - **Peek on `Space`** only when a list row has focus;
  - every single-key shortcut can be remapped or turned off (WCAG 2.1.4).
- **Hold-to-confirm** only for merge, deploy, delete and revoke, always with a click alternative (A8).
- **Project seals:** guilloché patterns generated from the project name (F13).
- **Sound:** off by default (F22).

Details: `UI-SYSTEM-RESEARCH.md` (tokens, layers, loading rules).

---

## 9. Pages

| Page | Purpose | Tier |
|---|---|---|
| Sign in & setup | passkey autofill, recovery codes, the 4-step setup (H4) | 0 |
| **Home** | Inbox (needs you) → live runs → today's Fuel strip; morning Brief card (H2) | 1 |
| **Fuel Station** | every key, plan and limit; ledger; forecast; routing order | 1 |
| **Keyring** | add and connect accounts, owners, caps, terms cards | 1 |
| **Run** (mission) | Plan / Comb / Score views over one agent list; stream; approvals; Rail; receipt | 1 |
| **Work Order** | draft, edit, sign; templates (Playbooks) | 1 |
| Review Deck | file cards, test guard, reviewer notes, merge-readiness | 1 |
| Projects / Project | CI, PRs, runs, Dossier with decisions log (H9), seal, allowed providers | 1 |
| Bridge | paired machines, agents, versions, folders, pause | 1 |
| Chat | any model, compare, attachments, continue in another model | 2 |
| Agents & Models | catalogue (H26), Master exam, scoreboard | 2 |
| Extensions | MCP servers, skills, search providers, GitHub App | 2 |
| Control Room (admin) | server health, disk (H31), backups, uptime, audit, devices, AWS countdown, break-glass | 1 |
| Security Centre | approvals given, "always" rules, MCP tools, sessions | 2 |
| Ideas → Product | idea board → spec → repo → first Work Order | 3 |
| Settings | theme, shortcuts, voice, sounds, quiet hours, passkeys | 0 |
| `/design` | the living style guide | 0 |

---

## 10. UI parts

The full table of 35 parts (states, motion and accessibility) is in `PLAN-REVIEW-2.md` Part U, plus the Fuel Station parts in `PLAN-REVIEW-3.md` Part 5. Additions this round:

| Part | States and rules |
|---|---|
| **Evidence chip** (H7) | verified ✓ (commit, CI, diff) · claimed · failed. Click for proof links. |
| **Test-guard flag** (H8) | red banner on the file card: "3 tests removed, 1 skipped". Needs an explicit approve. |
| **Decision record** (H9) | D-number, text, author (Master or you), status (active or vetoed), dependants count |
| **Freshness tag** | "live" · "1 min old" · "offline — 3 min old" (H20). Used on every remote number. |
| **Step-up sheet** (H15) | passkey prompt with the reason ("Confirm to deploy Nexora") |
| **Master badge** | which Master is running, and why; a switch history on click |
| **Terms card** (H17) | provider, rule summary, date checked, source link, status (ok, caution, blocked) |

---

## 11. Feature list, in tiers (H1)

**Tier 0: Foundation (nothing visible works without it)**
- design tokens, both themes, the `/design` page, the shell, ⌘K;
- passkeys, recovery codes, step-up, sessions and devices;
- SQLite schema, the vault, the audit log, backups to S3, uptime alert;
- the single SSE stream with replay, and the local-first cache;
- move the server to Mumbai and set AWS budget alarms.

**Tier 1: Your main goals (first daily-usable Hive)**
- Keyring with owners, OpenRouter PKCE connect, per-project capped keys;
- **Fuel Station**: ledger, forecast, resets, routing order, alerts;
- API Master + API workers, the Master exam, hand-off;
- Work Orders with budgets, Playbooks, the pipeline to PR, the test guard, evidence chips, the secret scan;
- GitHub App with webhooks and CI fix loops;
- Inbox (notify, question, review) and the PWA with Web Push;
- **Bridge v1**: Claude Code through Channels, Copilot CLI `--acp`, status-line usage;
- Control Room.

**Tier 2: Power**
- Codex on the Bridge; Copilot coding agent; the Comb and the Score;
- Replay and Explain; run forking; model scoreboard; conflict forecast;
- Chat v2; Extensions (MCP with full safeguards); Security Centre;
- voice push-to-talk (Sarvam); merge-readiness; rollback; preview deploys.

**Tier 3: Delight and growth**
- conversation voice, voice brief, Ideas → Product, presence, heat strip;
- living numbers, sound kit, focus sessions, shortcut coaching;
- A2A; Sign in with ChatGPT registration; Antigravity (if it offers ACP).

---

## 12. Infrastructure and operations

| Item | Plan |
|---|---|
| Server | Move to **Mumbai** (A2). t3.micro is enough for Tier 0–1 at one user. Upgrade the AWS plan before ~14 May 2027 (A1), with an in-app countdown. |
| Heavy work | CI in GitHub Actions; agents on your laptop through the Bridge; an on-demand sandbox only if needed later (D3) |
| Data | SQLite (WAL); nightly encrypted backup to S3 with 30-day retention; a monthly restore test (A9) |
| Spans and ledger | raw data kept 30 days; summaries kept forever (H31) |
| Monitoring | external uptime check; systemd restart; disk, memory and CPU in the Control Room; errors logged with alerts |
| Updates | "Update Hive" in the Control Room: pull, build, migrate, health-check, automatic rollback on failure |

---

## 13. Phases

Each phase ends with tests, screenshots in both themes and your review.

1. **Design stills:** A/B/C → you pick → Sign in, Home, Fuel Station and Run designed in detail.
2. **Tier 0:** foundation (§11).
3. **Accounts and Fuel:** Keyring, OpenRouter, Fuel Station. You can use Hive as your spending dashboard from here.
4. **Master and pipeline:** API Master, workers, Work Orders, CI, PR, Inbox, PWA.
5. **Bridge v1:** Claude Code via Channels, Copilot ACP; Master switching.
6. **Tier 2**, in order of your choice.
7. **Tier 3.**

---

## 14. Decisions you need to make

All earlier questions, deduplicated, with my recommendation. (R) = recommended.

| # | Decision | Options | My recommendation |
|---|---|---|---|
| D1 | Design direction | A Engraved · B Instrument · C Cartographer · mix | A + B's key presses (R) |
| D2 | Default Master | API Opus · Claude Code on plan when online · choose per run | Plan when online, else API (R) |
| D3 | Where heavy work runs | laptop Bridge · on-demand EC2 · sandbox service | Bridge + Actions now; sandbox later (R) |
| D4 | Autonomy | always you merge · auto-merge by written rule | You merge; rules allowed per project later (R) |
| D5 | Voice in v1? | yes (Sarvam) · later | Tier 2 (R) |
| D6 | Subscriptions you have | Claude Pro/Max · ChatGPT Plus/Pro · Copilot Pro/Pro+ · Google AI Pro | — you tell me |
| D7 | GitHub App instead of a personal token | yes · no | Yes (R) |
| D8 | Old Hive data | import · archive read-only · start empty | Archive read-only (R) |
| D9 | Server region | move to Mumbai · stay in Stockholm | Mumbai (R) |
| D10 | Laptop OS for the Bridge | macOS · Windows · Linux | — you tell me |
| D11 | OpenRouter keys | Hive creates per-project keys (management key) · you paste keys | Hive creates them (R) |
| D12 | Plan-powered work only while you're at the laptop | accept · discuss | Accept; needed for the terms (R) |
| D13 | Sign in with ChatGPT for hosted Hive | apply to OpenAI · Bridge only | Bridge only for now (R) |
| D14 | Home page | Inbox-first Home (H2) · separate dashboard | Inbox-first (R) |
| D15 | Sounds | off by default · on | Off (R) |
| D16 | Project seals | automatic · automatic with re-roll | With re-roll (R) |
| D17 | Default daily cap | ₹ amount across all keys | e.g. ₹300/day; you decide |
| D18 | Fonts | Instrument Serif · Fraunces for titles | See both in the stills (R) |
| **Q-H29** | "Multiple accounts" means… | only provider accounts · also more people logging in to Hive | — you tell me |
| Admin | Optional `www` DNS record, server reboot, delete the empty "Hive redesign" artifact | — | — you tell me |

---

## 15. Contradictions settled

| # | Earlier text | Conflict | Settled |
|---|---|---|---|
| 1 | REDESIGN §7, §9.11: hold **Space** to talk | Space types spaces and scrolls pages (A5); Peek also uses Space (F17) | Talk = `⌥Space` (configurable); Peek = `Space` on a focused list row only |
| 2 | §9.5: every outward action is hold-to-ship | A8 overuse | Hold only for merge/deploy/delete/revoke, with a click option |
| 3 | §8: amber = main action + live + selected | A7 | Roles in §8 |
| 4 | §11: "Copilot becomes the Master" | Clashes with GitHub Copilot (H27) | The word "Copilot" is only GitHub Copilot |
| 5 | §9.12: drag to reorder the Keyring | Drag-only (E16, WCAG 2.5.7) | Drag + "Move up/down" + keys |
| 6 | §1, §3: Gemini CLI as a machine worker | T5 (plans stopped 18 Jun 2026) | Gemini via API only |
| 7 | §1: Claude Code on your plan as an ACP machine agent | T1, G1 | Only through official Claude Code + Channels |
| 8 | §3: Codex cloud via GitHub issues | G4 (codex-action is API-key only) | Copilot agent automatic; Codex and Claude cloud drafted for you to send |
| 9 | §4: multiple accounts per provider with failover | G3, T6 | Owner field; no same-owner failover where forbidden |
| 10 | §9.8: needle slows near the limit | Distorts data (H6) | Exact value; colour and label change instead |
| 11 | §13: Accounts in phase 4 | Your main focus (H1) | Accounts and Fuel in phase 3, right after the foundation |

---

## 16. Sources added this round

- OpenTelemetry GenAI agent spans:
  - [spec](https://opentelemetry.io/docs/specs/semconv/gen-ai/gen-ai-agent-spans/)
  - [Dash0 explainer](https://www.dash0.com/knowledge/opentelemetry-genai-semantic-conventions-explained)
  - [Datadog OTel ingestion](https://docs.datadoghq.com/llm_observability/instrument/otel_instrumentation/)
- Prompt caching:
  - [OpenRouter docs](https://openrouter.ai/docs/features/prompt-caching)
  - [OpenRouter: caching + sticky routing](https://openrouter.ai/blog/tutorials/prompt-caching-sticky-routing/)
  - [arXiv 2601.06007](https://arxiv.org/html/2601.06007v2)
  - [TrueFoundry](https://www.truefoundry.com/pt/blog/openrouter-prompt-caching-when-it-saves-money-and-when-it-quietly-costs-more)
  - [DEV (unconfirmed TTL claim)](https://dev.to/whoffagents/anthropic-silently-dropped-prompt-cache-ttl-from-1-hour-to-5-minutes-16ao)
- Agent failure modes:
  - [arXiv 2605.29442 (20,574 sessions)](https://arxiv.org/pdf/2605.29442)
  - [Parallel-agent lessons](https://dev.to/battyterm/5-lessons-from-running-ai-coding-agents-in-parallel-53on)
  - [Subagent post-mortem](https://dev.to/dibi8/multi-agent-pipeline-postmortem-5-ways-subagent-orchestration-goes-wrong-2026-i0e)
  - [Several agents in one repo](https://dev.to/whynext/what-happened-when-i-let-several-ai-agents-loose-in-one-repo-3eoh)
  - [Why multi-agent fails](https://dev.to/crabtalk/why-multi-agent-workflows-fail-in-production-5d2a)
  - [Four agents, one codebase](https://hackernoon.com/four-ai-coding-agents-one-codebase-and-a-coordination-problem)
- Earlier sources: see each earlier document.
