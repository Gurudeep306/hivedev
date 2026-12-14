# Hive — Master Plan v3 (open source, multi-user, every membership)

> **History only.** The plan is now [FINAL-PLAN.md](FINAL-PLAN.md) + [UI-PREMIUM-V2.md](UI-PREMIUM-V2.md) (14 Dec 2026). Where this file disagrees, those win.

Status: **draft for discussion. Research and planning only; nothing is built.**
Date: 14 Dec 2026.
This file is **the plan**. The earlier files are the research record:
- `REDESIGN-PLAN.md`
- `UI-SYSTEM-RESEARCH.md`
- `PLAN-REVIEW.md`
- `PLAN-REVIEW-2.md`
- `PLAN-REVIEW-3.md`

Where they disagree with this file, **this file wins** (§17).

> **v4 amendments (14 Dec 2026):** [`PLAN-REVIEW-4.md`](PLAN-REVIEW-4.md) (zero-cost rule: free hosting, free voice, zero-cost Master order, errors J1–J16) and [`UI-PREMIUM-V2.md`](UI-PREMIUM-V2.md) (the premium design spec for every part, which replaces §10 and fixes U1–U20). Where they differ from this file, they win.

**What changed since v2:** you decided Hive will be **open source** and **used by many people**, with **every possible membership** connected. That changes the architecture, the legal model, accounts, security and the admin panel. All 31 issues from v2 (H1–H31) are now resolved in the plan (§15). This pass found 30 new issues (I1–I30); they are resolved in §16.

Contents:
1. Ground truths
2. Product, principles, and who it is for
3. How people run Hive (deployment modes)
4. Every membership: the connection matrix
5. Architecture
6. Accounts, keys and Fuel
7. Users, roles and the admin panel
8. The pipeline
9. Security and privacy
10. Design system
11. Pages
12. UI parts
13. Open-source project setup
14. Tiers and phases
15. H1–H31: how each is resolved
16. New issues I1–I30 and their fixes
17. Contradictions settled
18. Decisions for you
19. Sources

---

## 1. Ground truths (checked 14 Dec 2026)

| # | Fact | What it means for Hive |
|---|---|---|
| T1 | Anthropic: third-party developers may not offer Claude.ai login or route requests through plan credentials *on behalf of users*, and may not collect or store plan credentials. A user may sign in to the **unmodified Claude Code** with their own plan. | Hive never handles Claude logins. Claude Code runs on the user's own machine, signed in by that user. |
| T2 | Anthropic support (updated 15 Jun and 7 Oct 2026): when signed in with a Claude plan, **the Agent SDK, `claude -p` and third-party app usage still draw from subscription limits**. A planned split into a separate "Agent SDK credit" is **paused**, with advance notice promised. | The ACP adapter (`claude-agent-acp`, as used by Zed and OpenCode) on the user's machine is today's working route. **This corrects v2's G1**, which was too strict. The policy may change, so it gets a terms card. |
| T3 | Claude Code **Channels** (Mar 2026) push events from an MCP server into the user's open session. | A second Claude route that is fully native. It is the fallback if T2 changes. |
| T4 | OpenAI "Sign in with ChatGPT" plan usage is self-serve for **open-source and locally hosted** apps. Paid or remotely hosted commercial apps need approval. Users set per-app caps. ChatGPT and Codex share one allowance (Dec 2026). | Open-source Hive qualifies for its **local Bridge**. The official Codex ACP agent also works. |
| T5 | GitHub officially supports Copilot subscriptions in OpenCode through a **formal partnership** (Jan 2026). Copilot CLI has an official ACP mode. | Hive uses Copilot CLI `--acp` (official). A direct Copilot login in Hive would need GitHub's approval. |
| T6 | The ACP registry (Sep 2026) lists **39 agents**, including Claude Agent, Codex, GitHub Copilot, Google Antigravity, Gemini CLI, Cursor, Devin, Factory Droid, Amp, Auggie, Junie (JetBrains), Kimi CLI, GLM Agent, Qwen Code, Mistral Vibe, Grok Build, Cline, Kilo, OpenCode, Goose, Qoder, CodeBuddy and Poolside. | "Every membership" is possible: each vendor's own agent, signed in by the user, run through one protocol. |
| T7 | "Coding plans" (Z.ai GLM, Kimi, MiniMax, Alibaba, Ollama Cloud, OpenCode Go) give flat-fee access through API keys. Some are limited to **listed tools**. | They are model memberships: Hive uses the API key where allowed, or the vendor's own ACP agent where the plan is tool-limited. |
| T8 | Gemini CLI stopped serving Google AI Pro and Ultra plans (18 Jun 2026); Google points to **Antigravity**, which is in the ACP registry. OpenCode offers "Sign in with Google (AI Ultra)" as a pilot under terms where Google logs prompts. | Google plans go through the Antigravity ACP agent, with a privacy warning. |
| T9 | OpenRouter: one account per person; extra keys don't raise limits; reselling is forbidden. `GET /api/v1/key` gives caps and usage; OAuth PKCE creates capped keys. | Each user connects their **own** OpenRouter. A hosted Hive never resells. |
| T10 | India's DPDP Rules 2025: the main obligations apply from **13 May 2027**. | Anyone running a Hive for others in India becomes a data fiduciary. Self-hosting keeps that with each host. |
| T11 | AWS Free plan ends about 14 May 2027 (your account). | Your instance needs an upgrade plan. |

---

## 2. Product, principles, and who it is for

> **Hive is an open-source mission room for building software with every AI you pay for.** Connect all your memberships and keys: Claude, ChatGPT/Codex, Copilot, Google, Cursor, Kimi, GLM, OpenRouter and the rest. See every limit and rupee in one place. Pick the best Master, sign its Work Order, and watch a swarm build it on GitHub. Run it for yourself or for your team.

**Who it is for:**
1. **Solo builders** like you: self-host it and connect everything.
2. **Small teams** (2–20): one instance; each person brings their own memberships; shared projects.
3. **Contributors:** developers who add agents, providers and features.

**Principles:**
1. **Truthful.** Every number is real or marked as an estimate (~).
2. **Within the rules.** Hive never breaks a provider's terms for you. Every route has a dated terms card.
3. **Your logins stay yours.** Plan logins never leave your machine; the server never stores them.
4. **You hold the keys.** Outward actions need you, unless a written rule allows them.
5. **Fast everywhere,** including India.
6. **One system.** Tokens and parts, no one-off screens.
7. **Calm.** Motion and sound carry meaning only.
8. **Easy to run and easy to contribute to.** Install in one command; add an agent in one file.

---

## 3. How people run Hive (deployment modes)

| Mode | Who | Where | Notes |
|---|---|---|---|
| **Solo** (default) | one person | their own server (VPS/EC2), home server, or laptop | Simplest; privacy stays with the person |
| **Team** | 2–20 people | one server the team controls | Each member pairs their own Bridge and keys; the admin sets team caps |
| **Desktop-only** | one person | laptop only (server + Bridge in one app) | No server needed; runs stop when the laptop sleeps |
| ~~Public hosted service~~ | strangers | your server | **Not offered.** It would make you a data fiduciary (T10), need OpenAI's approval for plan use (T4), and fall under the terms against reselling or relaying (T1, T9). |

**hivedev.in** becomes:
- the project's website and docs;
- a **demo** with sample data;
- your own **Solo** instance on a separate subdomain (e.g. `app.hivedev.in`).

---

## 4. Every membership: the connection matrix

Two kinds of connection:
- **Agent memberships** run the vendor's own agent on the user's machine through the **Hive Bridge** (ACP). The login stays inside that agent.
- **Model memberships and API keys** are stored (encrypted) on the Hive server and called by Hive's own agent loop.

| Membership | Kind | Route | Status / caveat |
|---|---|---|---|
| **Claude Pro / Max / Ultra / Team** | agent | Bridge → `claude-agent-acp` (official Claude Code signed in by the user) | Works today (T2); policy paused, may change → fallback to Channels (T3), and you are warned |
| **ChatGPT Plus / Pro / Business / Go** | agent | Bridge → Codex ACP agent (Codex signed in by the user) | Works; shares the ChatGPT allowance |
| ChatGPT (direct models in Hive chat) | model | Bridge uses Sign in with ChatGPT (open-source local flow) | Tier 2; per-app cap in ChatGPT settings |
| **GitHub Copilot Pro / Pro+ / Business** | agent | Bridge → `copilot --acp` | Official; AI credits |
| Copilot coding agent (cloud) | cloud | GitHub issue assignment via the Hive GitHub App | Official; no laptop needed |
| **Google AI Pro / Ultra** | agent | Bridge → Antigravity ACP agent | Check its terms; privacy warning if prompts are logged (T8) |
| **Cursor** | agent | Bridge → `cursor-agent acp` | User's Cursor plan |
| **Devin, Factory Droid, Amp, Augment (Auggie), JetBrains Junie, Kiro, Qoder, CodeBuddy, Poolside, Mistral Vibe, Grok Build, Kilo, Cline, Goose, OpenCode** | agent | Bridge → their ACP command (from the registry) | Each uses its own login and billing |
| **Kimi membership** | agent or model | Bridge → `kimi acp`, or API key if the plan allows | Check the tool list |
| **Z.ai GLM Coding Plan** | agent or model | `glm-acp-agent`, or API key in allowed tools | Limited to listed tools → Hive asks to be listed, or uses ACP |
| **MiniMax M Plan, Alibaba Coding Plan, Ollama Cloud, OpenCode Go** | model | API key (OpenAI- or Anthropic-compatible endpoint) | Check each plan's tool rules |
| **OpenRouter** | model | OAuth PKCE (capped key) | Main multi-model source |
| **Direct APIs:** Anthropic, OpenAI, Google AI Studio, Mistral, xAI, DeepSeek, Groq, Cerebras, Together, NVIDIA, Sarvam, any OpenAI-compatible endpoint (LiteLLM, Ollama local) | model | API key | Exact cost |

**How the matrix stays current:**
- Hive reads the **ACP registry** every day.
- A new agent appears in "Add agent" with its install command.
- Each provider has a **terms card**: a summary, the date checked, a source link, and a status (ok / caution / blocked).
- Terms cards live in the repo as data files, so the community can update them through pull requests.

---

## 5. Architecture

```
  Users (browser · phone PWA · voice)
              │  HTTPS + one SSE stream per browser
  ┌───────────▼─────────────────────────────────────────────┐
  │  Hive server (Solo or Team)                             │
  │  web app · API · Master loop · router · Fuel ledger     │
  │  Work Orders · Inbox · spans · per-user vault · audit   │
  │  DB: SQLite (Solo/small team) or Postgres (team)        │
  └──┬───────────────┬──────────────────┬───────────────────┘
     │ API keys      │ GitHub App       │ WebSocket (each Bridge dials out)
  ┌──▼────────────┐ ┌▼──────────────┐ ┌─▼─────────────────────────────────┐
  │ OpenRouter,   │ │ Actions CI,   │ │ Hive Bridge — on EACH user's       │
  │ coding plans, │ │ Copilot cloud │ │ machine (npm CLI + optional tray)  │
  │ direct APIs   │ │ agent, PRs    │ │  ACP host: Claude Agent, Codex,    │
  │ = API workers │ └───────────────┘ │  Copilot, Antigravity, Cursor, …   │
  └───────────────┘                   │  worktrees · status-line → Fuel    │
                                      └────────────────────────────────────┘
```

**Key rules:**
- **A Bridge belongs to one user.** In Team mode, my Bridge never runs your work, so plans are never shared (T1).
- The server never receives plan logins. The Bridge only reports *that* an agent is signed in, and its usage.
- **Masters:**

  | Master | Where it runs |
  |---|---|
  | API model | server |
  | Claude Agent, Codex or Copilot | Bridge |

  Each must pass the **Master exam**. The rule "plan when my Bridge is online, else API" applies per user. A hand-off note carries a run to another Master when a limit runs out.
- **Workers** use a branch and a worktree each, with three ownership levels (owns / may edit with notice / read-only). Workers don't create workers.
- **Adapters** are plug-ins with one interface each:
  - `ModelProvider`: chat, stream, usage, limits;
  - `AgentAdapter`: ACP launch, auth check, usage;
  - `FuelSource`: read spend and limits.

  Contributors add a provider in one folder.

---

## 6. Accounts, keys and Fuel

- **Keyring (per user):** provider, kind (agent membership / model membership / API key / OAuth key / read-only admin key), owner, scope (project or agent), cap, limits, health, terms card.
- **No limit-dodging:**
  - no failover between two accounts of the same person at the same provider where the terms forbid it;
  - in Team mode, **never** use one member's membership for another member's work.
- **OpenRouter:** connect in one click (PKCE with a prefilled cap and expiry); optional per-project keys with caps (management key); free-model counter; fees and expiry included in costs.
- **Fuel Station** (per user, plus a team view for admins):
  - every source with spend, caps, 5-hour, weekly and monthly windows, resets in the user's time zone, forecast, and "last read" time;
  - a ledger checked nightly against providers;
  - a reset-aware queue;
  - routing order;
  - cache hit rate;
  - cost per accepted task.
- **Team caps:** the admin sets per-member and team budgets. Members see their own Fuel; the admin sees the totals.

---

## 7. Users, roles and the admin panel

| Role | Can |
|---|---|
| **Owner** | everything, including instance settings, backups, updates, and deleting the instance |
| **Admin** | invite and remove members, set team caps, see the audit log and team Fuel, manage the GitHub App |
| **Member** | own keys and Bridge, projects they are added to, runs |
| **Viewer** | read runs and receipts in shared projects; approve if allowed |

**Projects** have members with project roles (maintainer / contributor / viewer) and an allowed-providers list.

**Admin panel (Control Room):**
- users and invites;
- sessions and devices;
- team Fuel;
- audit log with filters and CSV export;
- server health (CPU, memory, disk, queue);
- backups and restore test;
- updates (with automatic rollback);
- GitHub App;
- terms-card status;
- break-glass (stop all runs, pause schedules);
- data export and deletion per user.

**Sign-in:**
- passkeys first, password fallback, recovery codes;
- step-up for sensitive actions;
- optional "Sign in with GitHub" for teams;
- optional OIDC (Google Workspace, Authentik) for bigger teams (Tier 3).

---

## 8. The pipeline

**Idea → Spec → Work Order (sign) → Build → Integrate → Test → Review → PR → Merge → Deploy watch → Receipt**

| Stage | Safeguards |
|---|---|
| Work Order | goal, Master, workers and memberships, ownership, budget, allowed providers, risks; signed with hold or click |
| Build | a branch per worker; live plan updates; "done" needs **evidence** (commit + CI + non-empty diff) |
| Integrate | CI re-runs on the combined code; semantic conflicts go back to the Master |
| Test | GitHub Actions; **test guard** (removed, skipped or weakened tests need approval; coverage floor); secret scan; dependency check |
| Review | a model from a different family; decision records checked; merge-readiness score |
| Merge | branch protection; hold-to-confirm, or a written per-project rule |
| Deploy watch | health checks; one-click rollback |
| Receipt | cost by model and membership, cache hit rate, time, evidence links |

**Playbooks:** saved Work Order templates with variables and schedules (in the user's time zone), shareable in a team.

---

## 9. Security and privacy

1. **Per-user vault.** Every user's secrets are encrypted with their own data key, which is wrapped by the instance master key. One member can never read another's keys, admins included.
2. **Tenant isolation:** every query is scoped to the user or project. Automated tests try cross-user access on every endpoint.
3. **Plan logins never reach the server** (§5).
4. **Untrusted content** (repos, issues, web, MCP output) is labelled. Outward tools are off in steps that read it.
5. **No secrets in model context;** logs are redacted.
6. **Network allow-list** for tool calls on the server and Bridge.
7. **Budget hard-stops** at three layers: provider cap, Hive cap, Work Order.
8. **ACP permission requests** become Inbox cards. A cancel answers `cancelled`; an error never counts as approval.
9. **MCP:** PKCE/CIMD, exact redirects, first-use tool approval, alerts when a tool's description changes.
10. **Accounts:** passkeys, recovery codes, step-up, device list, `__Host-` cookies with `SameSite=Strict`, sign-in rate limits.
11. **Bridge:**
    - dials out only;
    - pairing code;
    - signed commands;
    - allowed folders and commands;
    - tray or terminal indicator;
    - never reads agent login files.
12. **GitHub:** each instance creates **its own GitHub App** through GitHub's App Manifest flow (one click during setup), with minimal permissions and branch protection. No force-push.
13. **Supply chain:**
    - lockfile, `npm audit` and CodeQL in CI;
    - Renovate with a 7-day delay;
    - signed releases with provenance (npm and GitHub Actions attestations);
    - an SBOM per release.
14. **Privacy:**
    - no telemetry by default; optional, anonymous, opt-in crash reports;
    - per-project allowed providers;
    - a provider privacy label on each terms card ("logs prompts for training: yes/no/unknown");
    - per-user data export and deletion.
15. **`SECURITY.md`:** private disclosure through GitHub Security Advisories, a response target, and a supported-versions table.

---

## 10. Design system (unchanged decisions, plus open-source needs)

- **Direction:** A "Engraved" + B's key presses (D1). Two themes: Light "Bone Paper" and Dark "Graphite Engraving".
- **Colour roles:**

  | Role | Meaning |
  |---|---|
  | Accent (honey) | brand and the one primary action |
  | Live | blue-violet |
  | Attention | amber-orange: waiting for you |
  | Status | success, warning, danger |

  Every status has a shape and a word.
- **Texture** only on backgrounds; off for high contrast, forced colours and print.
- **Type:** serif display (Instrument Serif or Fraunces), Geist, Geist Mono, Noto Sans Devanagari on demand; `tabular-nums`.
- **Motion:** ease-out `.23,1,.32,1`, 100–300 ms, reduced motion respected.
- **Shortcuts:** `⌘K`, G-chords, `⌘.`, `⌘\`, talk `⌥Space`, Peek `Space` on a focused row. All remappable.
- **Hold-to-confirm** only for merge, deploy, delete and revoke, with a click option.
- **Open-source additions:**
  - all fonts must be open-licence (Geist and Noto are OFL; Instrument Serif and Fraunces are OFL; check each before use);
  - icons: Phosphor (MIT);
  - textures are generated in code (SVG or CSS), so there are no image licence problems;
  - **i18n from day one:** every string in message files (ICU format); English first, Hindi next, then community languages; CSS logical properties so right-to-left languages can be added later.
- **Project seals:** guilloché generated from the project name, with re-roll.

---

## 11. Pages

| Page | Purpose | Tier |
|---|---|---|
| Setup wizard | owner + passkey → GitHub App (manifest) → first key (OpenRouter PKCE) → pair Bridge (optional) → sample run | 0 |
| Sign in | passkey autofill, password, recovery code, invite acceptance | 0 |
| **Home** | Inbox (needs you) → live runs → today's Fuel strip; morning Brief card | 1 |
| **Fuel Station** | every membership and key, windows, resets, forecast, ledger, routing | 1 |
| **Keyring** | add keys and memberships, terms cards, owners, caps | 1 |
| **Bridge** | paired machines, installed agents (from the registry), sign-in state, folders, pause | 1 |
| **Run** | Plan / Comb / Score over one agent list; stream; approvals; Rail; receipt | 1 |
| Work Order + Playbooks | draft, sign, templates, schedules | 1 |
| Review Deck | file cards, test guard, reviewer notes, evidence | 1 |
| Projects / Project | CI, PRs, runs, Dossier, decisions, members, allowed providers, seal | 1 |
| **Control Room** (admin) | §7 | 1 |
| Agents & Models | catalogue, Master exam, scoreboard | 2 |
| Chat | any model or membership, compare, continue elsewhere | 2 |
| Extensions | MCP, skills, search providers | 2 |
| Security Centre | approvals, "always" rules, MCP tools, sessions | 2 |
| Ideas → Product | idea board → spec → repo → Work Order | 3 |
| Settings | theme, language, time zone, shortcuts, voice, sounds, quiet hours | 0 |
| `/design` | living style guide | 0 |
| Public site (hivedev.in) | landing, docs, demo, download, changelog | 1 |

---

## 12. UI parts

- The base set is in `PLAN-REVIEW-2.md` Part U (35 parts).
- The Fuel parts are in `PLAN-REVIEW-3.md` Part 5.
- The truth parts are in v2 (evidence chip, test-guard flag, decision record, freshness tag, step-up sheet, Master badge, terms card).

New in v3:

| Part | Rules |
|---|---|
| **Membership tile** | vendor monogram, plan name, route (Bridge/API), sign-in state, main limit meter, terms status. Never shows a login or key. |
| **Agent install row** | from the registry: name, version, command, "Install on MacBook". Shows install progress and the result. |
| **Role badge** | Owner / Admin / Member / Viewer, with a tooltip of what each can do |
| **Invite sheet** | email or link, role, expiry, projects |
| **Privacy label** | on providers: data retention and training use (yes / no / unknown), with a source link |
| **Language picker** | native names ("हिन्दी"), instant switch |

---

## 13. Open-source project setup

| Item | Plan |
|---|---|
| **Licence** | Server and web: **AGPL-3.0** (keeps hosted forks open). Bridge, adapters, the design-tokens package and the SDK: **Apache-2.0** (easy to reuse). Decision D-L. |
| **Name** | "Hive" clashes with Apache Hive, Hive Social, the Hive blockchain and others. Use **"Hivedev"** as the package and repo name and **Hive** in the UI, after a trademark search (D-N). |
| Repo | a monorepo: `apps/server`, `apps/web`, `apps/bridge`, `packages/tokens`, `packages/adapters/*`, `packages/sdk`, `docs/` |
| Install | Docker image (amd64 + arm64); one command, `docker compose up`; a one-line script for a VPS; the Bridge with `npx hivedev-bridge` (no code-signing cost), with a signed desktop app later |
| Config | one `.env` with documented defaults; setup wizard for everything else |
| Database | SQLite by default; Postgres for teams (one schema with migrations that are tested on both) |
| Upgrades | numbered migrations; backup before migrating; rollback; a "What's new" page in the app |
| Docs | the docs site on hivedev.in: install, connect each membership, terms cards, contributing, architecture, the adapter guide |
| Contributing | `CONTRIBUTING.md`, `AGENTS.md` (rules for AI coding agents), `CODE_OF_CONDUCT.md`, issue and PR templates, "good first issue" labels |
| Quality gates in CI | type check, unit tests, tenant-isolation tests, Playwright screenshots in both themes, axe accessibility checks, bundle budget, a lint rule blocking raw colours |
| Releases | semantic versions, changelog, signed artifacts, SBOM, Docker tags |
| Governance | you are maintainer and decide; a public roadmap; RFCs for big changes |
| Funding (optional) | GitHub Sponsors; no paid features in the core |

---

## 14. Tiers and phases

**Tier 0: Foundation**
- tokens, both themes, `/design`, shell, ⌘K, i18n setup;
- auth with passkeys, recovery codes, step-up, invites and roles;
- per-user vault, tenant scoping and its tests, audit log;
- SQLite + Postgres schema, migrations, backups;
- one SSE stream, local-first cache;
- Docker image and the setup wizard (including the GitHub App manifest).

**Tier 1: Daily-usable**
- Keyring, OpenRouter PKCE, direct APIs and coding-plan keys;
- Fuel Station;
- API Master + workers, Master exam, hand-off;
- Work Orders, Playbooks, pipeline to PR, test guard, evidence, secret scan;
- Inbox + PWA push;
- **Bridge v1** with Claude Agent, Codex and Copilot over ACP, plus status-line usage;
- Control Room;
- public site and docs.

**Tier 2: Every membership and power**
- all registry agents installable from the Bridge (Antigravity, Cursor, Kimi, GLM, Devin and the rest);
- Copilot cloud agent;
- Sign in with ChatGPT (Bridge);
- Comb and Score; Replay and Explain; forking; scoreboard;
- Chat v2; MCP extensions; Security Centre; voice push-to-talk (Sarvam); rollback; previews.

**Tier 3: Delight**
- conversation voice, Ideas → Product, presence, heat strip, living numbers, sound kit;
- OIDC; A2A; desktop-only app; more languages.

**Phases:**
1. Design stills and your pick.
2. Tier 0.
3. Accounts and Fuel.
4. Master and pipeline.
5. Bridge v1.
6. Public alpha (open the repo).
7. Tier 2.
8. Tier 3.

Each phase ends with tests, screenshots in both themes, and your review.

---

## 15. H1–H31 (from v2): how each is resolved

| # | Issue | Resolution in this plan |
|---|---|---|
| H1 | Scope with no priority | Tiers and phases (§14); accounts and Fuel come first after the foundation |
| H2 | Too many "home" places | Home = Inbox → runs → Fuel strip; the Brief is a card (§11) |
| H3 | Repeating instructions | Playbooks in Tier 1, shareable in teams (§8) |
| H4 | Empty first run | Setup wizard with a sample run (§11) |
| H5 | Fake progress in the Comb | Fill = plan steps done ÷ total; can go down; indeterminate when unknown (§12 truth parts) |
| H6 | Fuel needle slowing down | Exact value; colour and label change (§6) |
| H7 | "Done" is only a claim | Evidence chip: commit + CI + diff (§8) |
| H8 | Cheating tests | Test guard + coverage floor + reviewer check (§8) |
| H9 | Wrong decisions cascade | Decision records with veto (§8, Dossier) |
| H10 | Prompt-cache waste | Stable-first context, explicit TTL, sticky routing, cache hit rate in Fuel (§6) |
| H11 | Cheap models cost more | Cost per accepted task (§6) |
| H12 | No trace standard | OpenTelemetry GenAI-style spans, version pinned; optional OTLP export (§5) |
| H13 | No "why did it do that" | Each step stores prompt, model, settings and tool results, redacted (Explain, Tier 2) |
| H14 | Prompt injection | Labelled untrusted content; outward tools off (§9.4) |
| H15 | Stolen session | Step-up, `__Host-` cookies, device list (§9.10) |
| H16 | Supply chain | §9.13 |
| H17 | Provider rules change | Terms cards as community-maintained data, with status (§4) |
| H18 | Data in provider logs | Per-project allowed providers + privacy labels (§9.14) |
| H19 | Approvals happen on the phone | PWA + push in Tier 1 |
| H20 | Offline | Local cache with a freshness bar; risky actions disabled offline |
| H21 | Server down at 3 am | External uptime check, systemd restart, runs resume from checkpoints, status page off-server |
| H22 | Comb accessibility | The Comb is a layer over a list; arrow keys; text labels |
| H23 | Colour-blindness | Shape + word + colour; colour-blind simulation in screenshot tests |
| H24 | AI agents maintaining Hive | `AGENTS.md`, the token lint rule, `/design`, screenshot tests (§13) |
| H25 | Scattered docs | This file; `DECISIONS.md` once building starts |
| H26 | Model IDs change | Models as data, synced catalogue, the exam re-runs on change |
| H27 | "Copilot" naming clash | "Copilot" = GitHub Copilot only |
| H28 | File ownership too strict | Three ownership levels (§5) |
| H29 | Meaning of "multiple accounts" | **Answered by you: open source, many people.** Multi-user with roles (§7), plus many memberships per user (§4) |
| H30 | Schedule time zones | Schedules stored with an explicit zone; warning near limit resets |
| H31 | Disk growth on a small server | 30-day raw spans, summaries forever, monthly VACUUM, disk alarm at 70% |

---

## 16. New issues found in this pass (I1–I30) and their fixes

**Memberships and rules**
- **I1. v2's G1 was too strict about Claude.** Anthropic's support page says Agent SDK and `claude -p` usage signed in with your plan still draws from plan limits (T2). *Fix:* the Claude Agent ACP route on the user's own machine is the main route; Channels is the fallback; a terms card watches for the paused change.
- **I2. A shared Team instance could mix memberships.** *Fix:* a Bridge belongs to one user; one member's membership never runs another member's work (§5, §6).
- **I3. Tool-limited coding plans** (e.g. GLM: "only in supported tools"). *Fix:* the terms card says "use via its own agent (ACP)" until Hive is listed; Hive can apply to be listed.
- **I4. Google plan privacy:** OpenCode's Google AI Ultra pilot runs under terms where Google logs prompts and code. *Fix:* a privacy label and a warning on Google routes (§12).
- **I5. A direct Copilot login needs a partnership** (T5). *Fix:* use Copilot CLI `--acp`; apply to GitHub later (D-G).
- **I6. A public hosted Hive would break several terms** and bring DPDP duties. *Fix:* no public service; Solo and Team self-host only (§3).

**Multi-user**
- **I7. Secrets of one user readable by admins.** *Fix:* per-user data keys (§9.1).
- **I8. Cross-tenant data leaks** (the most common multi-user bug). *Fix:* scoped queries plus automated cross-user tests on every endpoint (§9.2).
- **I9. One GitHub token for everyone.** *Fix:* the instance GitHub App acts for the installation, and the user's identity is recorded on every action. Each user links their GitHub account so pull requests show who started them.
- **I10. Team budgets.** *Fix:* admin per-member and team caps (§6).
- **I11. Invites and offboarding.** *Fix:* expiring invites; removing a member revokes their sessions, Bridge and keys, and moves their runs to a project maintainer.
- **I12. Noisy Inbox in teams.** *Fix:* the Inbox shows items for *you*, with per-project notification settings and @mentions.
- **I13. Concurrent edits to the same Work Order.** *Fix:* versioned Work Orders; the second save sees "changed by Priya 1 min ago — review".
- **I14. Time zones per user.** *Fix:* each user's own zone; Indian number formatting only for the `en-IN` locale, otherwise the user's own locale.

**Open-source distribution**
- **I15. Name clash** with Apache Hive and others. *Fix:* "Hivedev" for packages, after a trademark search (§13).
- **I16. Licence not chosen.** *Fix:* AGPL server + Apache-2.0 Bridge/SDK (D-L).
- **I17. Desktop code-signing costs** (Apple Developer about $99/yr; Windows SmartScreen). *Fix:* Bridge v1 as an npm CLI; a signed desktop app later.
- **I18. Self-hosters on ARM and small machines.** *Fix:* multi-arch images; a memory target under 300 MB for Solo; documented minimums.
- **I19. Upgrades breaking data.** *Fix:* backup before migration, tested migrations, rollback (§13).
- **I20. Every instance needs its own GitHub App.** *Fix:* App Manifest flow in the setup wizard (§9.12).
- **I21. Your own keys in a public repo.** *Fix:* no secrets ever in the repo; secret scanning and push protection turned on; the current server's `/etc/hive/hive.env` stays private; demo mode uses fake providers.
- **I22. The demo could be abused** to spend money. *Fix:* the demo has fake providers only and resets every hour.
- **I23. Contributors add an agent wrongly.** *Fix:* the adapter interface + a test kit; terms cards need a source link to be merged.
- **I24. Fonts and icons licences.** *Fix:* only OFL/MIT assets; a licence list in `THIRD_PARTY.md`.
- **I25. Strings hard-coded in English.** *Fix:* i18n from Tier 0 (§10).

**Quality and operations**
- **I26. ACP agents differ in features** (some don't send plan updates or diffs). *Fix:* a capability table per agent. The UI hides what an agent can't do, and the Master exam records it.
- **I27. Agent versions change underneath you.** *Fix:* the Bridge pins agent versions per project and shows "update available", with a changelog link.
- **I28. A Bridge on a sleeping laptop stalls runs.** *Fix:* heartbeat; after 2 minutes offline the run pauses and the Inbox asks: "wait / move to API Master".
- **I29. A Team instance's Postgres needs backups too.** *Fix:* the backup job supports both databases; a monthly restore test.
- **I30. DPDP for Indian teams that self-host.** *Fix:* docs include a privacy-notice template and the data-export and deletion tools the Act expects (from 13 May 2027). This is not legal advice.

---

## 17. Contradictions settled

All 11 from v2 still apply (Space/⌥Space, hold-to-confirm, colour roles, "Copilot" naming, drag-only, Gemini CLI, Codex cloud, same-owner failover, needle, phase order). New:

| Earlier | Conflict | Settled |
|---|---|---|
| v2 / PLAN-REVIEW-3 G1: Claude plan only via Channels | T2 support article | Claude Agent ACP on the user's machine is the main route; Channels is the fallback (I1) |
| v2 §3: owner-only, one user | You: open source, many people | Solo + Team modes with roles (§3, §7) |
| v2 §4: Bridge on "your laptop" | Many users | One Bridge per user (§5) |
| PLAN-REVIEW-3: apply to OpenAI for hosted Hive | Open source qualifies locally | Use the open-source local flow in the Bridge (T4) |
| v2 D9: move *the* server to Mumbai | Each host chooses | Docs recommend a nearby region; your instance moves to Mumbai |

---

## 18. Decisions for you

| # | Decision | My recommendation |
|---|---|---|
| D1 | Design direction | A Engraved + B key presses |
| D2 | Default Master | Plan (Bridge) when online, else API |
| D3 | Heavy work | Bridge + GitHub Actions; sandbox later |
| D4 | Autonomy | You merge; per-project written rules later |
| D5 | Voice | Tier 2, Sarvam first |
| D6 | Your memberships today | — you tell me |
| D7 | GitHub App per instance (manifest) | Yes |
| D8 | Old Hive data | Archive read-only |
| D9 | Your instance region | Mumbai |
| D10 | Your laptop OS (to test the Bridge first) | — you tell me |
| D11 | OpenRouter per-project keys | Yes, optional per user |
| D12 | Plan work only when your Bridge is online | Accept |
| D13 | Home = Inbox first | Yes |
| D14 | Sounds off by default | Yes |
| D15 | Seals with re-roll | Yes |
| D16 | Default daily cap per user | You choose (e.g. ₹300) |
| D17 | Title font | Decide from the stills |
| **D-L** | Licence | AGPL-3.0 server + Apache-2.0 Bridge/SDK |
| **D-N** | Name for packages and repo | "hivedev", after a trademark search |
| **D-T** | Team size to design for | up to 20 users |
| **D-DB** | Postgres in Tier 0 or later | Tier 0 (schema tested on both from the start) |
| **D-G** | Apply to GitHub (Copilot) and OpenAI (hosted plan use) partnerships | Later, after the public alpha |
| **D-P** | Make the repo public at which phase | Phase 6 (public alpha), after a security review |
| Admin | `www` DNS, server reboot, delete the empty artifact | — you tell me |

---

## 19. Sources (new this pass)

**Anthropic**
- [Use the Claude Agent SDK with your Claude plan (support, updated 7 Oct 2026)](https://support.claude.com/en/articles/15036540-use-the-claude-agent-sdk-with-your-claude-plan)
- [Zed: What Anthropic's new Claude billing means (14 May, updated 16 Jun 2026)](https://zed.dev/blog/anthropic-subscription-changes)

**Subscriptions in other tools**
- [Zed: Use an existing subscription](https://zed.dev/docs/ai/use-an-existing-subscription)
- [OpenCode providers](https://opencode.ai/docs/providers)
- [GitHub: Copilot supports OpenCode (16 Jan 2026)](https://github.blog/changelog/2026-01-16-github-copilot-now-supports-opencode/)

**ACP registry**
- [Registry](https://agentclientprotocol.com/registry) · [registry.json, Sep 2026](https://cdn.agentclientprotocol.com/registry/v1/v2026.09.03-3006ae2/registry.json)
- [JetBrains: ACP agent registry](https://blog.jetbrains.com/ai/2026/01/acp-agent-registry/)

**Coding plans** (third-party comparisons; check each vendor)
- [Morph](https://www.morphllm.com/coding-plan) (could not be fetched; rate-limited)
- [codingplans.info](https://www.codingplans.info/en/)
- [agentpedia](https://agentpedia.codes/blog/best-ai-coding-plans-claude-max-chatgpt-pro-glm-kimi-minimax-2026)
- [embeddings.au](https://embeddings.au/ai-providers/coding-plans/)

**Ollama Cloud**
- [felloai](https://felloai.com/ollama-cloud/)
- [localaiscout](https://localaiscout.com/ollama-cloud/)

**DPDP Rules 2025**
- [PIB](https://pib.gov.in/PressReleasePage.aspx?PRID=2190655)
- [SCC Online](https://www.scconline.com/blog/post/2025/12/26/digital-personal-data-protection-rules-2025-key-highlights/)
- [YourStory](https://yourstory.com/2025/11/digital-personal-data-protection-dpdp-rules-2025-rollout-over-18-months)

**Licences**
- [TechCrunch guide](https://techcrunch.com/2025/01/12/open-source-licenses-everything-you-need-to-know/)
- [Sim: Apache vs fair-code](https://www.sim.ai/library/apache-2-0-vs-fair-code)
- [Agent licences](https://dev.to/zarq-ai/open-source-ai-agent-licenses-what-you-need-to-know-2g5e)

Earlier sources are listed in each earlier document.
