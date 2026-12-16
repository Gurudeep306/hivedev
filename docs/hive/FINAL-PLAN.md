# Hive — Final Plan (v5)

**Status: final plan, ready for approval. Nothing is built yet.**
Date: 14 Dec 2026.

**This plan is made of two files:**
1. **`FINAL-PLAN.md`** (this file): what Hive is, how it works, what gets built, in what order, and how it is checked.
2. **`UI-PREMIUM-V2.md`**: the design system and every UI part and page. It is part of this plan; §11 lists the fixes made to it here.

Every other file in `docs/hive/` is now **history**: research, earlier drafts and review rounds. They are kept as the record. **If anything disagrees, these two files win.** §19 shows how each earlier issue was resolved.

**Fixed rules from you:**
- open source, used by many people;
- every possible membership connected;
- a very premium UI in every part;
- **nothing costs money except the AI subscriptions;**
- **hosting stays as it is for now** (EC2 "hive-worker", Stockholm, hivedev.in) and can change later.

Contents:
1. Facts the plan stands on
2. What Hive is
3. Principles
4. How it runs
5. Every membership
6. Architecture
7. Masters, workers and runs
8. Accounts, keys and Fuel
9. Users and the admin panel
10. Security and privacy
11. Design (summary + final fixes)
12. Pages
13. Technology
14. Data model
15. Quality: testing, performance, accessibility
16. Open source and release
17. Build order (phases)
18. Risks and fallbacks
19. Issue register
20. Defaults chosen (change any time)
21. Sources

---

## 1. Facts the plan stands on (checked 14 Dec 2026)

| # | Fact | Consequence |
|---|---|---|
| F1 | Anthropic: third-party developers may not offer Claude.ai login, route requests through plan credentials *on behalf of users*, or collect or store plan credentials. Users may sign in to unmodified Claude Code themselves. | Hive never handles Claude logins. Claude Code runs on each user's own machine, signed in by that user. |
| F2 | Anthropic support (updated 7 Oct 2026): Agent SDK, `claude -p` and third-party app usage, when signed in with a Claude plan, **still draw from subscription limits**. A planned change is **paused**, with notice promised. | Claude Agent over ACP on the user's machine is the main Claude route. Fallback: Claude Code **Channels**. |
| F3 | OpenAI "Sign in with ChatGPT" plan use is self-serve for **open-source and local** apps. ChatGPT and Codex share one allowance. | Codex over ACP on the Bridge; Sign in with ChatGPT later, inside the Bridge. |
| F4 | GitHub: Copilot CLI has an official ACP mode. Copilot billing is in AI credits. Direct Copilot logins in third-party apps exist through partnerships. | Copilot over ACP on the Bridge; Copilot cloud agent through GitHub issues. |
| F5 | The ACP registry lists ~39 agents: Claude Agent, Codex, Copilot, Antigravity, Gemini CLI, Cursor, Devin, Factory, Amp, Auggie, Junie, Kimi, GLM, Qwen, Mistral Vibe, Grok, Cline, Kilo, OpenCode, Goose and more. | "Every membership" = run each vendor's own agent through one protocol. |
| F6 | Gemini CLI stopped serving Google AI Pro and Ultra plans (18 Jun 2026); Antigravity is in the ACP registry. | Google plans through Antigravity, with a privacy label. |
| F7 | OpenRouter: one account per person; limits are global; caps per key; `GET /api/v1/key` gives usage; OAuth PKCE creates capped keys. | One account and many capped keys per user. |
| F8 | Free tiers can use prompts for training. Gemini unpaid use: Google may use prompts, and humans may review them. | Privacy labels; private projects block free tiers. |
| F9 | Your AWS Free plan ends about **14 May 2027**; the account must then be upgraded or it closes. AWS may charge for the public IPv4 address. | Hosting stays for now; **reminders start 1 Mar 2027**; check the bill now. |
| F10 | GitHub Actions is free for public repos. | Hive's own CI costs nothing. |
| F11 | India DPDP Rules: main duties from 13 May 2027. | Self-host model; privacy tools built in. |

---

## 2. What Hive is

> **Hive is an open-source mission room for building software with every AI you pay for.** Connect all your memberships: Claude, ChatGPT/Codex, Copilot, Google, Cursor, Kimi, GLM, OpenRouter and the rest. See every limit in one place. Choose the best Master, sign its Work Order, and watch a team of agents build it on GitHub, end to end, from your laptop or phone. Run it for yourself or your team, for ₹0 beyond your subscriptions.

---

## 3. Principles

1. **Truthful:** every number is real, or marked "~" as an estimate.
2. **Within the rules:** no route breaks a provider's terms. Every route has a dated terms card.
3. **Your logins stay on your machine.** The server never sees plan logins.
4. **You hold the keys:** outward actions need you, unless you wrote a rule.
5. **₹0 by default:** nothing in Hive adds a cost unless you turn it on, and Hive warns you when it would.
6. **Premium = restraint + precision + speed + seven signature moments.**
7. **One system:** tokens and parts only.
8. **Easy to run, easy to contribute to.**

---

## 4. How it runs

| Mode | Who | Where |
|---|---|---|
| **Solo** | one person | their server, home machine or laptop |
| **Team** | 2–20 people | one server; each person brings their own Bridge and keys |
| **Desktop-only** | one person | laptop only (server + Bridge in one process) |

There is **no public hosted service** (terms and DPDP; see the v3 reasons in history).

**Your instance:**
- stays on the EC2 server at **hivedev.in** for now;
- the new Hive replaces the old one through a **cut-over** (§17 phase 9);
- passkeys use the domain `hivedev.in`, so subdomains also work.

The docs site and the demo go on **GitHub Pages** (free).

**Hosting reminder (not a change):** your AWS plan ends about 14 May 2027. Hive's Control Room shows a countdown from 1 Mar 2027 with the free options (laptop + Tailscale, Oracle Always Free, your own device), so the move can be decided later.

---

## 5. Every membership

| Membership | Route | Notes |
|---|---|---|
| Claude Pro / Max / Ultra / Team | Bridge → Claude Agent (ACP), signed in by the user | F2; fallback: Channels |
| ChatGPT Plus / Pro / Business / Go | Bridge → Codex (ACP) | shared ChatGPT allowance |
| GitHub Copilot Pro / Pro+ / Business | Bridge → `copilot --acp`; cloud: Copilot coding agent through issues | coding agent availability depends on the plan **(check per plan)** |
| Google AI Pro / Ultra | Bridge → Antigravity (ACP) | privacy label |
| Cursor, Devin, Factory, Amp, Augment, JetBrains Junie, Kiro, Qoder, CodeBuddy, Poolside, Mistral Vibe, Grok, Kilo, Cline, Goose, OpenCode, Qwen Code | Bridge → their ACP command | from the registry; installed in one click |
| Kimi, Z.ai GLM coding plans | their ACP agent, or an API key where the plan allows | tool-limited plans use ACP |
| MiniMax, Alibaba, Ollama Cloud, OpenCode Go | API key | check each plan's tool rules |
| OpenRouter | OAuth PKCE (capped key) | main multi-model source; `:free` models |
| Free tiers: Groq, Cerebras, Gemini (AI Studio), NVIDIA | API key | **best effort; training labels** |
| Paid APIs: Anthropic, OpenAI, Mistral, xAI, DeepSeek, Together, any OpenAI-compatible | API key | **only if the user adds them** (they cost money) |

**Kept current by:**
- daily reading of the ACP registry;
- **terms cards** as data files in the repo, each with: summary, date checked, source link, status (ok / caution / blocked), cost label (free / subscription / pay-per-use) and privacy label (training, human review).

Community pull requests update them. A card older than 90 days shows "re-check".

---

## 6. Architecture

```
 Users: browser · phone PWA · voice
        │ HTTPS · one SSE stream per browser (Last-Event-ID replay)
 ┌──────▼─────────────────────────────────────────────────────────────┐
 │ Hive server (Node 24, one process)                                 │
 │ web app · API · Master loop · router · Fuel ledger · Inbox         │
 │ Work Orders · spans · per-user vault · audit · jobs · Web Push     │
 │ DB: SQLite (default) or Postgres (teams)                           │
 └──┬───────────────────────┬───────────────────────┬─────────────────┘
    │ API keys              │ Hive GitHub App       │ WebSocket (Bridges dial out)
 ┌──▼──────────────┐  ┌─────▼────────────────┐  ┌───▼────────────────────────────┐
 │ OpenRouter,     │  │ Actions CI, PRs,     │  │ Hive Bridge (one per user)     │
 │ free tiers,     │  │ Copilot coding agent,│  │ npm CLI · ACP host · worktrees │
 │ coding plans,   │  │ webhooks             │  │ Claude Agent · Codex · Copilot │
 │ optional paid   │  └──────────────────────┘  │ Antigravity · Cursor · …       │
 └─────────────────┘                            │ usage → Fuel · nightly backup  │
                                                └────────────────────────────────┘
```

- **The Bridge** (one per user):
  - dials out only;
  - pairs with a code;
  - every command is signed;
  - works only in allowed folders, with allowed commands;
  - shows a visible indicator;
  - never reads agent login files.
- **Adapters** are plug-ins with one interface each:
  - `ModelProvider`: stream, usage, limits;
  - `AgentAdapter`: ACP launch, auth check, capabilities, usage;
  - `FuelSource`: spend and limits.

  Plus a **capability table** per agent (plan updates, diffs, permissions, usage reporting).
- **Live updates:** one SSE stream per browser (SharedWorker), event ids, replay, 15 s heartbeat.
- **Never build on the 1 GB server.** Releases are built in GitHub Actions and the server downloads the finished build (fixes K3).

---

## 7. Masters, workers and runs

**Master order (zero-cost):**
1. your subscription agent on your Bridge (the best one that passed the exam);
2. **Copilot cloud agent** when the Bridge is offline;
3. a paid API Master, **only** if you added a paid key and allowed it;
4. otherwise the run **waits** and the Inbox says so.

Free-tier models never act as Master. They do small jobs (summaries, labels, commit messages) only.

**Master exam:** about 10 scripted tool-use tasks, scored; re-run when a model or agent version changes.

**Master hand-off:** when a limit runs out, Hive writes a note (plan, done, next, decisions, open questions) and moves the run. You see every switch.

**Workers:**
- a branch and a worktree each;
- ownership levels (owns / may edit with notice / read-only);
- no worker creates more workers;
- **a Bridge only runs its own user's work.**

**A run:**

| Stage | What happens and what keeps it honest |
|---|---|
| Idea → Spec | optional; the Master writes a spec |
| **Work Order** | goal, Master, workers and memberships, ownership, budget, allowed providers, risks; you **sign** it (hold or click) |
| Build | live plan; "done" needs **evidence** (commit + CI + non-empty diff) |
| Integrate | CI runs again on the combined code; semantic conflicts go back to the Master |
| Test | GitHub Actions; **test guard** (removed, skipped or weakened tests need approval; coverage floor); secret scan; dependency check |
| Review | a model from a different family; decision records; merge-readiness score |
| PR → Merge | branch protection; hold-to-confirm or a written per-project rule |
| Deploy watch | health checks; one-click rollback |
| **Receipt** | cost by source (₹0 for subscriptions, with usage %), time, evidence, cache hit rate |

**Also part of runs:**
- **Playbooks:** saved Work Orders with variables and schedules (stored with a time zone).
- **Decision records:** numbered decisions written by the Master; you can veto one, which flags the work built on it.
- **Inbox:** notify, question or review. ACP permission requests become review cards. A cancel answers `cancelled`; an error is never an approval.
- **Bridge offline mid-run:** after 2 minutes the run pauses at a checkpoint, and the Inbox asks "wait / move to Copilot cloud".

---

## 8. Accounts, keys and Fuel

- **Keyring (per user)** records for each entry:
  - kind, owner, scope, cap and limits;
  - health;
  - terms, cost and privacy labels.
- **No limit-dodging:** no same-owner failover where the terms forbid it, and never one member's membership for another's work.
- **OpenRouter:**
  - one-click connect with a cap and expiry;
  - optional per-project capped keys;
  - the free-model daily counter;
  - fees and expiry shown.
- **Fuel Station** (per user, plus a team view):

  | Source | What it shows | How |
  |---|---|---|
  | Claude plan | 5-hour and 7-day % with reset times | Claude Code status line via the Bridge; the Bridge offers to add the status-line setting **with your consent** |
  | Codex | 5-hour and weekly % | `/status` or errors via the Bridge |
  | Copilot | AI credits | **verify** the GitHub API |
  | OpenRouter | exact | `/api/v1/key` |
  | Groq | exact limits | response headers |
  | Gemini | Hive's own count | no quota API exists |
  | GitHub Actions minutes | minutes left | GitHub API |
  | Paid APIs (if any) | ledger or admin API | — |

  Plus: resets shown in the user's time zone with countdowns, forecasts, a reset-aware queue, routing order, cache hit rate, cost per accepted task, and alerts at 50/80/100%.
- **Ledger:** every request recorded; nightly reconciliation where an API exists.
- **"₹0 guard":** the Control Room lists everything that costs money and warns before any setting would add cost.

---

## 9. Users and the admin panel

- **Roles:**
  - **Owner:** everything, including backups, updates and deleting the instance;
  - **Admin:** members, caps, audit, GitHub App;
  - **Member:** their own keys, Bridge and projects;
  - **Viewer:** read, and approve where allowed.
- **Project roles:** maintainer / contributor / viewer, plus an allowed-providers list (Private projects block free tiers).
- **Invites:** links you copy and send (no paid email). They expire.
- **Offboarding:** revokes the member's sessions, Bridge and keys, and moves their runs to a maintainer.
- **Control Room (admin panel):**
  - users and invites; sessions and devices;
  - team Fuel; audit log (filters, CSV);
  - server health (CPU, memory, disk; alarm at 70%);
  - backups and a monthly restore test; updates with automatic rollback;
  - GitHub App; terms-card status; the ₹0 guard;
  - the **AWS countdown** (from 1 Mar 2027);
  - break-glass (stop all runs, pause schedules, revoke temporary tokens);
  - per-user data export and deletion.
- **Sign-in:**
  - passkeys first (autofill), password fallback, 10 recovery codes;
  - step-up (a fresh passkey check within 10 minutes) for keys, merges, deploys, Bridge pairing and exports;
  - optional "Sign in with GitHub" for teams.

---

## 10. Security and privacy

1. **Per-user vault:**
   - each user's secrets are encrypted with their own data key, wrapped by the instance key;
   - admins can't read members' keys;
   - **optional "locked keys"**: a key can be wrapped with a key derived from your passkey (WebAuthn PRF where supported), so it is usable only while you are signed in, never by unattended runs (fixes K8).
2. **Tenant isolation:** every query is scoped to a user or project; automated cross-user tests run on every endpoint.
3. **Plan logins never reach the server.**
4. **Untrusted content** is labelled; outward tools are off while it is being read.
5. **No secrets in model context;** logs are redacted.
6. **Network allow-lists** for tool calls on the server and the Bridge.
7. **Budget stops** at three layers: provider cap, Hive cap, Work Order.
8. **MCP:** PKCE/CIMD, exact redirects, approval on a tool's first use, alerts on description changes.
9. **Cookies:** `__Host-`, `SameSite=Strict`; sign-in rate limits; CSRF header; strict Content Security Policy.
10. **GitHub:** one App per instance (manifest flow), minimal permissions, branch protection, no force-push.
11. **Supply chain:**
    - lockfile, `npm audit`, CodeQL;
    - Renovate with a 7-day delay;
    - signed releases with provenance; SBOM;
    - no install scripts by default.
12. **Privacy:**
    - no telemetry, with opt-in anonymous crash reports;
    - privacy labels;
    - export and deletion;
    - a DPDP-ready privacy notice template (not legal advice).
13. **`SECURITY.md`** with private reporting through GitHub advisories.
14. **Backups:**
    - nightly and encrypted, kept on the server for 7 days;
    - **pulled by your Bridge to your laptop** (free);
    - optional encrypted copy to a private GitHub repo;
    - a monthly restore test.

---

## 11. Design (summary + final fixes)

The full specification is **`UI-PREMIUM-V2.md`**: materials and light, colours, type scale, icons, motion, sound, 50+ components, 17 pages and the seven signature moments.

**Final fixes made here (apply on top of UI-PREMIUM-V2):**

| # | Fix |
|---|---|
| UF1 | **Accessibility target: WCAG 2.2 AA**, plus APCA checks. Fully usable by keyboard. Minimum target size 24 px. |
| UF2 | **Browser support:** the latest two versions of Chrome, Edge, Firefox and Safari; iOS 17+ for the PWA. Newer CSS (`corner-shape`, `field-sizing`, anchor positioning, `interpolate-size`) is enhancement only, with fallbacks. |
| UF3 | **Density setting:** Comfortable (36 px rows) / Compact (28 px), per user. |
| UF4 | **Text size setting:** 90–125%. The layout is tested at 200% browser zoom. |
| UF5 | **Calm mode** turns off signature moments, sounds and texture in one switch. |
| UF6 | **Phone layout (PWA)** for Inbox, approvals, Fuel, run status and voice. Bottom tab bar, 44 px targets, sheets from the bottom. |
| UF7 | **Right-to-left ready** through CSS logical properties (no RTL language at launch). |
| UF8 | **Copy style guide:** sentence case, plain verbs, no blame ("The key was rejected", not "You entered a wrong key"), numbers as digits, and the same words everywhere (one glossary). |
| UF9 | **Error messages** always say what happened, why, and what to do next, with a button for it. |
| UF10 | **Loading rule** (NN/g): nothing under 300 ms; a skeleton from 0.3 to 10 s; above 10 s, progress with a time estimate. |

---

## 12. Pages

| Page | Phase |
|---|---|
| Setup wizard (owner + passkey → GitHub App → first key → Bridge pairing → sample run) | 2 |
| Sign in · invite acceptance · recovery | 2 |
| `/design` style guide | 1 |
| Settings (theme, density, text size, language, time zone, shortcuts, voice, sounds, Calm mode, quiet hours) | 2 |
| **Keyring** · **Fuel Station** | 3 |
| **Bridge** (machines, agents, versions, folders) | 4 |
| Agents & Models (catalogue, Master exam, scoreboard) | 4 |
| **Home "Morning edition"** (Inbox → live runs → Fuel) | 5 |
| **Work Order** · Playbooks | 5 |
| **Run** (Plan / Comb / Score, stream, approvals, receipt) | 5 |
| **Review Deck** | 5 |
| Projects · Project (Dossier, decisions, members, allowed providers, seal) | 5 |
| **Control Room** | 2 (basic) → 6 (full) |
| Chat · Extensions (MCP) · Security Centre | 7 |
| Ideas → Product | 8 |
| Public docs + static demo (GitHub Pages) | 6 |

---

## 13. Technology (all free and open source)

| Layer | Choice | Why |
|---|---|---|
| Language | TypeScript everywhere | one language for server, web and Bridge |
| Runtime | **Node 24 LTS** | current LTS; Node 22 leaves maintenance in Apr 2027 |
| Monorepo | pnpm workspaces | `apps/server`, `apps/web`, `apps/bridge`, `packages/{tokens,adapters,sdk,ui}` |
| Server | **Fastify** + Zod | fast, typed, good SSE and WebSocket support |
| Database | **Drizzle ORM** on SQLite (better-sqlite3, WAL) or Postgres | one schema for both |
| Jobs | a jobs table in the DB (no Redis) | nothing extra to run on 1 GB |
| Web | **React 19 + Vite + React Router (data mode)** | view transitions need data mode |
| Accessible parts | **React Aria Components** (Apache-2.0) | the best keyboard and screen-reader behaviour, unstyled |
| Styling | plain CSS + CSS Modules + tokens as CSS variables (from `tokens.json`, W3C format) | no runtime cost; the lint rule blocks raw colours |
| Streaming markdown | Streamdown | safe with partial markdown |
| Code / diffs | Shiki (custom Bone/Graphite themes), lazy-loaded | matches the themes |
| Numbers | NumberFlow | rolling digits |
| Icons / fonts | Phosphor; Geist, Geist Mono, Instrument Serif or Fraunces, Noto Devanagari (all OFL/MIT) | free |
| Agents | ACP TypeScript SDK; MCP TypeScript SDK | the standards |
| Voice (free) | browser speech recognition; Whisper (Transformers.js) opt-in; Kokoro / SvΔra speech output | ₹0 |
| Push | Web Push (VAPID) | free |
| Testing | Vitest, Playwright, axe-core, a fake provider and a fake ACP agent | §15 |
| Docs | Astro Starlight on GitHub Pages | free |
| CI/CD | GitHub Actions (public repo); releases on GitHub; Docker images on GHCR | free |

*(The old Express/node:sqlite app stays running until the cut-over.)*

---

## 14. Data model (outline)

- `users`, `passkeys`, `sessions`, `devices`, `recovery_codes`, `invites`, `roles`
- `vault_items` (per-user encrypted), `keyring_entries`, `bridges`, `bridge_agents`
- `projects`, `project_members`, `allowed_providers`, `decisions`, `dossier_entries`, `playbooks`
- `work_orders` (versioned), `runs`, `run_steps`, `spans`, `approvals`, `evidence`, `receipts`
- `ledger` (requests, tokens, cost, source), `fuel_readings`, `budgets`, `alerts`
- `terms_cards` (synced from the repo), `models_catalogue`, `agent_capabilities`, `exam_results`
- `inbox_items`, `push_subscriptions`, `audit_log`, `jobs`, `settings`

**Retention:**
- raw spans: 30 days; summaries: forever;
- ledger: forever;
- audit log: 1 year;
- monthly VACUUM (SQLite).

---

## 15. Quality: testing, performance, accessibility

**Tests (all run in CI, free):**
- unit tests for core logic; integration tests with the **fake provider** and **fake ACP agent** (no real AI calls);
- **tenant-isolation tests** on every endpoint;
- end-to-end tests of the full pipeline on a scratch repo with fake agents;
- visual screenshots in both themes, at desktop and phone sizes, in Calm mode and at 200% zoom;
- axe accessibility checks plus a manual screen-reader pass each phase (NVDA and VoiceOver);
- migration tests on SQLite and Postgres; a backup restore test.

**Performance budgets (CI fails above them):**

| Metric | Budget |
|---|---|
| first-load JS | ≤ 170 KB gzip |
| LCP | ≤ 1.8 s on "Fast 4G" from India to your current server (re-measured after any hosting change) |
| INP | ≤ 150 ms |
| CLS | ≤ 0.02 |
| server memory | ≤ 300 MB at idle |

**Definition of done for each phase:**
- the phase's features work end to end;
- all tests pass;
- screenshots are reviewed by you;
- the docs page is written;
- no new cost (₹0 guard).

---

## 16. Open source and release

| Item | Decision |
|---|---|
| Licence | **AGPL-3.0** for the server and web app; **Apache-2.0** for the Bridge, adapters, tokens and SDK |
| Name | "Hive" in the interface; **`hivedev`** for the repo and packages (after a free trademark search, no registration) |
| **Repository** | **Start a fresh public repo** for the new Hive (fixes K1). The current `Gurudeep306/hivedev` has 174 commits of old Hive history, server details and old code, so it stays **private** as the archive. |
| Files | `README`, `LICENSE`s, `CONTRIBUTING.md`, `AGENTS.md`, `CODE_OF_CONDUCT.md`, `SECURITY.md`, `THIRD_PARTY.md`, issue and PR templates |
| Install | `docker compose up` (amd64 + arm64); a VPS script (systemd + Caddy, as on your server now); `npx hivedev-bridge` |
| Releases | semantic versions, changelog, signed artifacts and SBOM, "What's new" in the app |
| Governance | you are the maintainer; a public roadmap; RFCs for big changes |
| When public | phase 6 (public alpha), after a security review and a secret scan of the new repo |

---

## 17. Build order (phases)

Built with your subscriptions (Claude Code, Codex, Copilot). Each phase is a GitHub milestone, with one pull request per feature and your review at the end of each phase.

| # | Phase | Delivers |
|---|---|---|
| 1 | **Design** | Stills of directions A/B/C made in code (Sign in, Home, Fuel Station; both themes) → you pick → the `/design` page with tokens and every core component |
| 2 | **Foundation** | monorepo, server, DB + migrations, auth (passkeys, recovery, step-up, invites, roles), per-user vault, audit, SSE stream, setup wizard + GitHub App manifest, Settings, basic Control Room, backups (server + Bridge pull) |
| 3 | **Accounts and Fuel** | Keyring, OpenRouter PKCE, free tiers, coding-plan keys, terms cards, Fuel Station, ledger, alerts, the ₹0 guard |
| 4 | **Bridge and Masters** | the Bridge CLI (pairing, ACP host, worktrees, usage), Claude Agent / Codex / Copilot, Master exam, master order, hand-off, Agents & Models page |
| 5 | **Pipeline** | Work Orders, Playbooks, runs, evidence, test guard, CI loop, review, PR/merge, receipts, Inbox, PWA + push, Home, Projects, Review Deck |
| 6 | **Public alpha** | fresh public repo, docs + static demo on GitHub Pages, Docker image, security review, full Control Room |
| 7 | **Every membership + power** | all registry agents, Copilot cloud agent, Comb/Score, Replay/Explain, Chat, MCP extensions, Security Centre, free voice |
| 8 | **Delight** | Ideas → Product, presence, conversation voice, more languages, OIDC |
| 9 | **Cut-over** (can happen any time after phase 5) | new Hive on hivedev.in replaces the old one: archive the old DB read-only, then switch Caddy to the new server and keep the old one for 14 days for rollback |

---

## 18. Risks and fallbacks

| Risk | Fallback |
|---|---|
| Anthropic ends plan use through ACP | Channels; if that also ends, Claude via the user's own API key or Copilot's Claude models |
| OpenAI or GitHub change plan access | the terms cards flag it; routes are switched off; other memberships continue |
| AWS account ends (May 2027) | countdown from Mar 2027; backups already on your laptop; free hosting options documented |
| A free tier disappears | "best effort" routing means no run depends on it |
| ACP spec changes | pinned SDK version; adapter tests with the fake agent |
| Scope creep | phases and the definition of done; new ideas go to the roadmap, not the current phase |
| The 1 GB server runs out of memory | no builds on the server; a 300 MB budget; agents run on Bridges, not the server |
| AI-written code quality | CI gates, test guard, screenshots, your review per phase |

---

## 19. Issue register (every issue from every round)

| Round | Issues | Where resolved |
|---|---|---|
| Round 2 (`PLAN-REVIEW.md`) | A1–A20 | A1/A9 → §8–§10 backups and countdown; A2 (Mumbai) → **deferred by your choice** (hosting stays); A3 → §10; A4 → §9; A5/A6 shortcuts, A7 colours, A8 hold, A10 Devanagari, A11 twin views, A12 rail labels, A16 monograms, A17 texture, A18 Enter-sends, A19 font weights → UI-PREMIUM-V2; A13 cost ranges → §8; A14 Actions minutes → Fuel; A15 PWA → UF6, phase 5; A20 weak sources → terms cards |
| Round 3 (`PLAN-REVIEW-2.md`) | E1–E20 | E1 → §13 data router; E2 → UI live-region rules; E3 → §6 SSE; E4 → §7 Inbox; E5 → §10.8; E6 → Master exam; E7 → §15 budgets; E8 → theme script; E9 → locale formats; E10 → haptics rule; E11 → §7 integrate; E12 → optimistic-update rules; E13 → Streamdown; E14 → focus rules; E15 → texture rules; E16 → no drag-only; E17 → "~" costs; E18 → server-side runs; E19 → 429 failover; E20 → old data archived (§17 phase 9) |
| Round 4 (`PLAN-REVIEW-3.md`) | G1–G17 | G1 **corrected** by F2; G2 → F6; G3 → §8; G4 → §5; G5 → §7 (plans only from the user's own Bridge); G6–G12 → Fuel table; G13 → Master order; G14 → Bridge rules; G15–G17 → Fuel |
| v2 (`MASTER-PLAN` v2) | H1–H31 | all in §7–§17 (see the v3 table in history; unchanged) |
| v3 | I1–I30 | all in §4–§16; I6 → §4; I15–I16 → §16 |
| v4 (`PLAN-REVIEW-4.md`) | Z1–Z19, J1–J16 | Z1/J3/J4 → **hosting kept**, countdown + bill check (§4); Z2 → check the AWS bill; Z3 → §10.14; Z4–Z5 → free voice; Z6–Z19 → §13, §16; J1 → Master order; J2 → privacy labels; J5–J13 → apply when hosting changes; J14–J16 → ₹0 guard and labels |
| UI (`UI-PREMIUM-V2.md`) | U1–U20 | fixed in that file |
| **This final pass** | K1–K12 (below) | fixed here |

**K1–K12: issues found in this final pass**

| # | Issue | Fix |
|---|---|---|
| K1 | The current repo has old history and server details and can't simply be made public | fresh public repo; the old one stays private (§16) |
| K2 | The phase order put the Bridge after the pipeline, but zero-cost Masters need the Bridge first | Bridge and Masters moved to phase 4, pipeline to phase 5 (§17) |
| K3 | Building the app on the 1 GB server could run out of memory | builds in Actions only (§6) |
| K4 | The new and old Hive both want hivedev.in | the cut-over plan (§17 phase 9) |
| K5 | The Mumbai move was in Tier 0 but hosting stays | removed; the LCP budget is measured against the current server (§15) |
| K6 | No technology choices were fixed | §13 |
| K7 | No data model or retention | §14 |
| K8 | A server break-in would expose all keys (the master key is on the same box) | optional passkey-locked keys (§10.1); the docs say this risk plainly |
| K9 | No browser or accessibility target | UF1, UF2 |
| K10 | No phone layout defined | UF6 |
| K11 | No definition of done | §15 |
| K12 | Changing your Claude Code settings for Fuel needs consent | the Bridge asks first and shows the exact change (§8) |

---

## 20. Defaults chosen (change any time)

You asked for a final plan, so every open question has a default. Tell me any you want changed.

| Topic | Default |
|---|---|
| Design direction | **A "Engraved"** + B's key presses (you confirm after the stills in phase 1) |
| Title font | decided from the stills (Instrument Serif vs Fraunces) |
| Hosting | **as it is** (EC2, Stockholm, hivedev.in); review in Mar 2027 |
| Domain | keep hivedev.in |
| Master | best subscription agent on your Bridge → Copilot cloud → wait |
| Autonomy | you merge; per-project rules later |
| Voice | free in-browser voice, phase 7 |
| Home | "Morning edition", Inbox first |
| Sounds | off |
| Seals | automatic, with re-roll |
| Daily cap per user | ₹0 for paid sources (none added); free and subscription sources limited only by their own quotas |
| Private projects | block free tiers |
| OpenRouter keys | Hive creates per-project capped keys (optional) |
| Licence | AGPL-3.0 + Apache-2.0 |
| Name | Hive / `hivedev` |
| Team size | up to 20 |
| Database | SQLite by default; Postgres supported from phase 2 |
| Old Hive data | archived read-only at the cut-over |
| Public repo | fresh repo, made public in phase 6 |

**Only two facts are still needed, and neither blocks phase 1:**
1. which memberships you have today, so testing starts with those;
2. your laptop's operating system, so the Bridge is tested on it first.

---

## 21. Sources

All sources are listed in the history documents:
- `REDESIGN-PLAN.md`
- `UI-SYSTEM-RESEARCH.md`
- `PLAN-REVIEW.md`
- `PLAN-REVIEW-2.md`
- `PLAN-REVIEW-3.md`
- `MASTER-PLAN.md`
- `PLAN-REVIEW-4.md`
- `UI-PREMIUM-V2.md`

The key ones are below.

**Anthropic**
- [Legal and compliance](https://code.claude.com/docs/en/legal-and-compliance)
- [Agent SDK with your Claude plan](https://support.claude.com/en/articles/15036540-use-the-claude-agent-sdk-with-your-claude-plan)
- [Channels](https://code.claude.com/docs/en/channels)
- [Status line](https://code.claude.com/docs/en/statusline)

**OpenAI**
- [Sign in with ChatGPT quickstart](https://developers.openai.com/siwc/quickstart)
- [Codex auth](https://learn.chatgpt.com/docs/auth)

**GitHub**
- [Copilot CLI ACP server](https://docs.github.com/en/copilot/reference/copilot-cli-reference/acp-server)
- [Copilot supports OpenCode](https://github.blog/changelog/2026-01-16-github-copilot-now-supports-opencode/)
- [Actions pricing 2026](https://resources.github.com/actions/2026-pricing-changes-for-github-actions/)

**ACP**
- [Registry](https://agentclientprotocol.com/registry)

**OpenRouter**
- [Limits](https://openrouter.ai/docs/api/reference/limits)
- [OAuth PKCE](https://openrouter.ai/docs/use-cases/oauth-pkce)
- [Terms](https://openrouter.ai/terms)

**Google**
- [Gemini API terms](https://ai.google.dev/gemini-api/terms)
- [Gemini Code Assist FAQ](https://developers.google.com/gemini-code-assist/resources/faqs)

**Other tools**
- [Zed: use an existing subscription](https://zed.dev/docs/ai/use-an-existing-subscription)
- [OpenCode providers](https://opencode.ai/docs/providers)

**AWS**
- [Public IPv4 charge](https://aws.amazon.com/blogs/aws/new-aws-public-ipv4-address-charge-public-ip-insights/)

**India**
- [DPDP Rules (PIB)](https://pib.gov.in/PressReleasePage.aspx?PRID=2190655)
