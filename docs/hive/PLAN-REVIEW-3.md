# Hive redesign: review round 4 — subscriptions, multiple accounts, spending limits

> **Superseded as the plan by [MASTER-PLAN.md](MASTER-PLAN.md) (14 Dec 2026).** This file is kept as the research record; where they disagree, MASTER-PLAN wins.

Status: research only. Nothing here has been built.
Read with: `REDESIGN-PLAN.md`, `UI-SYSTEM-RESEARCH.md`, `PLAN-REVIEW.md`, `PLAN-REVIEW-2.md`.
Checked on 14 Dec 2026. Items marked **(verify)** come from weaker sources and need checking before they are built.

This round answers your main goal:

> Use OpenRouter and other providers with multiple accounts, see every spending limit in one place, and use Claude Pro, Codex and other subscriptions on one platform, with the best one as Master.

---

## Part 1. The short answer

| You want | Allowed? | How Hive should do it |
|---|---|---|
| Use your **Claude Pro/Max plan** inside Hive | ❌ Not by Hive calling Claude with your plan. Anthropic forbids third-party apps from using, storing or relaying plan logins. | ✅ **Through the official Claude Code app, signed in by you.** Hive talks to it through Claude Code's official **Channels** feature (an MCP server that pushes events into your open session) plus a Hive MCP toolbelt. Claude Code stays unmodified. Hive never sees your login. |
| Use your **ChatGPT plan (Codex)** inside Hive | ⚠️ Partly. "Sign in with ChatGPT" now lets plans be used in other apps. It is self-serve only for **open-source / local** apps; hosted commercial apps need OpenAI's approval. | ✅ Run the official **Codex** app on your own machine, signed in by you, and Hive drives it through the **Hive Bridge** (Part 3). Later: Hive's local Bridge can use Sign in with ChatGPT as an open-source local app. |
| Use **GitHub Copilot** (which includes Claude and GPT models) | ✅ Yes, officially. Copilot CLI has an official ACP server mode (`copilot --acp`), and Copilot's coding agent can be assigned GitHub issues. | ✅ The cleanest legal way to get Claude and GPT models on a subscription in one platform. Billing has been in "AI credits" since 1 Jun 2026. |
| **Gemini** on a Google AI Pro/Ultra plan | ❌ Gemini CLI stopped serving Google AI Pro, Ultra *and* Code Assist individual plans on 18 Jun 2026. Google moved them to **Antigravity**. | Use the Gemini **API** (AI Studio key) in Hive. Antigravity CLI as a Bridge agent only if it offers ACP **(verify)**. |
| Many **OpenRouter accounts** | ❌ OpenRouter Terms §7 forbid "multiple accounts as a single user". Extra accounts or keys also don't raise rate limits ("we govern capacity globally"). | ✅ **One account, many keys**: a key per project or agent, each with its own spending cap. OpenRouter enforces the caps itself, so they hold even if Hive has a bug. |
| Several **legitimately separate** accounts (personal + work, a friend's own key, different providers) | ✅ Yes | ✅ The Keyring, with an "owner" label on every account (Part 4). |
| See **every spending limit** in one place | ✅ Mostly | ✅ The **Fuel Station** (Part 5). Exact where the provider has an API, Hive's own count where it doesn't. |

Sources for each row are at the end.

---

## Part 2. Errors in the earlier plan (round 4)

Numbering continues from E20.

### 🔴 Critical

**G1. Claude Code through ACP on your plan breaks Anthropic's terms.**
REDESIGN-PLAN §1 said Claude Code on your plan could be a "machine agent".
- The common Claude Code ACP adapter is built on the **Claude Agent SDK**.
- Anthropic says Agent SDK products "should use API key authentication".
- The February 2026 wording said plan logins used "in any other product, tool, or service — including the Agent SDK — … is not permitted".
- So Hive must **not** drive Claude Code through an SDK adapter with your plan.

*Fix:* the only plan-powered route is the **unmodified `claude` app signed in by you**, connected through **Channels** (Part 3). Any Claude worker that Hive itself drives uses an API key.

**G2. The Gemini fact was wrong in scope.**
The plan said Gemini CLI's *free* tier ended. Google's FAQ says Gemini CLI stopped serving **Code Assist individual, Google AI Pro and Google AI Ultra** plans from 18 Jun 2026, so paid plans too.
*Fix:*
- Remove "Gemini CLI on your plan" from machine workers.
- Gemini goes through the API.
- Antigravity is a later option, after it is checked **(verify)**.

**G3. Same-owner failover could get your accounts banned.**
The Keyring's "when one account hits a limit, move to the next" works only across **different providers** or **truly different owners**. Failing over between two Claude plans or two OpenRouter accounts owned by you is limit-dodging. Anthropic's terms assume "ordinary, individual usage". OpenRouter forbids it outright.
*Fix:*
- Every account has an **owner** and a **plan type**.
- The router refuses same-owner, same-provider failover where the provider's terms forbid it, and says why.
- Failover order runs between providers instead.

**G4. "Cloud workers via GitHub issues" was too loose.**
- **Codex's GitHub Action** supports only API keys or OpenAI OIDC, not ChatGPT plans.
- **`@codex` / `@claude` mentions** are run by the vendor's own GitHub app under *your* plan. Hive posting them automatically as you is grey.
- **Copilot's coding agent** is officially assignable through GitHub.

*Fix:*
- Copilot cloud agent: automatic is fine.
- Codex cloud and Claude cloud: Hive **drafts** the request and you send it with one click. Or use API keys.

**G5. A plan used through Claude Code is still "individual use".**
Even through Channels, running your Claude plan as a 24/7 unattended worker farm can break "ordinary, individual usage".
*Fix:*
- Claude-plan sessions run only while you are working: the session is open on your machine.
- Plan sessions are never scheduled overnight. Hive suggests an API or Copilot route for unattended work.
- Hive shows a "plan use" note on such runs.

### 🟠 Real bugs

**G6. Gemini limits are per project, not per key.**
Several keys from one Google Cloud project share one quota. Gemini has no API that reports remaining quota (only the AI Studio page), and daily limits reset at **midnight Pacific**, which is 13:30 IST.
*Fix:*
- The Keyring groups Gemini keys by project.
- Hive counts usage itself.
- Reset times are shown in IST.

**G7. Every provider resets at a different time and in a different way.**

| Provider | How its limits reset |
|---|---|
| OpenRouter free models | daily at **00:00 UTC** (05:30 IST); failed requests count too |
| Gemini | daily at midnight Pacific |
| Groq | `requests` headers are **per day**, `tokens` headers are **per minute**; easy to mix up |
| Claude plans | a rolling **5-hour** window plus a **7-day** window from a time set per account |
| ChatGPT/Codex plans | Plus: 5-hour + weekly; Pro: weekly only. Shared with ChatGPT chat since Dec 2026 |
| Copilot | monthly AI credits |

*Fix:* one "Resets" column in the Fuel Station, always in IST with a countdown. The model behind it stores *type of window*, *reset time* and *time zone* for each limit.

**G8. Codex use now eats your ChatGPT chat allowance.**
Since December 2026 the Plus/Pro allowance is shared between ChatGPT and Codex.
*Fix:* the Fuel Station shows one shared "ChatGPT plan" meter, not a separate Codex meter. It warns before heavy runs: "this may use ~30% of your weekly ChatGPT allowance" **(estimate)**.

**G9. Exact spend for Anthropic and OpenAI needs Admin keys.**
- Anthropic's Usage & Cost API needs an `sk-ant-admin…` key.
- OpenAI's `/v1/organization/costs` needs an org-owner Admin key.
- These keys can manage the whole organisation; leaking one is worse than leaking a normal key.

*Fix:*
- Admin keys are optional and stored in a separate vault slot.
- They are used only for reading costs and never sent to any model.
- Without them, Hive uses its own ledger (Part 5).

**G10. Daily limits that count failures.**
OpenRouter free-model failures count toward the 50 or 1,000 per day.
*Fix:* the router stops retrying a failing `:free` model after 2 tries and moves on, so retries don't burn the daily quota.

**G11. OpenRouter fees and expiry were missing from costs.**
- Card top-ups cost 5.5% (minimum $0.80).
- Credits can expire after 365 days.
- BYOK is free up to a monthly allowance, then 5%.

*Fix:* the Fuel Station shows the "real ₹ cost" including fees, and warns 30 days before credits expire.

**G12. Plan limits can't be read by an API.**
Neither Claude nor ChatGPT plans have a public usage API.
*Fix:*
- **Claude:** Claude Code's official **status line** gets `rate_limits.five_hour` and `seven_day` (`used_percentage`, `resets_at`) on every update. A small status-line script, which is your own setting and not a change to Claude Code, forwards these numbers to the Hive Bridge. Fields can be missing until the first reply. Observed format: epoch seconds **(verify)**.
- **Codex:** `/status` shows percent left. When a third-party app reaches its weekly cap, the error is `subscription_sharing_usage_limit_exceeded` **(verify)**.
- Hive shows "last seen 2 min ago" on these meters, never a fake live value.

**G13. The Master can't be "any model".**
This extends E6. With plans in the picture there are three kinds of Master with different abilities (Part 6). The plan treated them as one.

**G14. The Bridge is a new attack surface.**
A program on your laptop that receives work from a website could be hijacked.
*Fix:*
- The Bridge connects **out** to hivedev.in; it opens no ports.
- It is paired once with a code shown in Hive, using a device key.
- Every command is signed by the server.
- The Bridge runs agents only inside folders you allowed, with a list of allowed commands.
- A tray icon shows "Hive is using your machine", with a pause button.
- The Bridge itself never reads or uploads `~/.claude` or `~/.codex` login files.

### 🟡 Polish

**G15.** Show the plan name and price on each subscription card ("Claude Pro · $20/mo") so the cost per task can be compared with API prices ("this run would have cost $3.10 on the API").
**G16.** Billing currencies differ (USD for APIs, INR for Indian plans). Store the original currency and show ₹ with the date's exchange rate.
**G17.** A per-key OpenRouter cap can be changed by you on OpenRouter's site. Hive re-reads `/api/v1/key` before long runs instead of trusting its stored copy.

---

## Part 3. The design for subscriptions: Hive Bridge + Channels

```
   hivedev.in (Hive server)                         Your laptop
┌───────────────────────────┐   outbound only  ┌───────────────────────────────┐
│ Master · router · Fuel    │◄────WebSocket────│  Hive Bridge (small app)      │
│ Work Orders · approvals   │                  │   ├─ Claude Code (official,   │
│ API workers (keys)        │                  │   │   signed in by you)       │
│ OpenRouter / Groq / ...   │                  │   │   ◄─ Hive Channel (MCP)   │
└───────────┬───────────────┘                  │   │   ─► Hive toolbelt (MCP)  │
            │                                  │   ├─ Codex (official, ChatGPT │
            │ GitHub API                       │   │   login, app-server/ACP)  │
            ▼                                  │   ├─ Copilot CLI --acp        │
   Copilot coding agent, CI, PRs               │   └─ status-line → Fuel data  │
                                               └───────────────────────────────┘
```

How each subscription plugs in:

1. **Claude Pro/Max → Claude Code + Channels.**
   - You start `claude --channels hive` yourself, signed in with your plan.
   - The Hive Channel (an MCP server run by Claude Code on your machine) pushes Work Orders, review comments and CI results into your session.
   - The Hive toolbelt MCP gives Claude Code tools: `hive_get_task`, `hive_report_progress`, `hive_spawn_worker` (hands work to API, OpenRouter or Copilot workers), `hive_request_approval`, `hive_open_pr`.
   - Channels is official (shipped Mar 2026) and needs a claude.ai login. A server must be named in `--channels` and has a sender allow-list. Events arrive only while your session is open.
2. **ChatGPT plan → Codex.**
   - The official Codex app is signed in by you on your machine. Headless machines can sign in with `codex login --device-auth`.
   - The Bridge drives it through OpenAI's app-server protocol or an ACP adapter **(verify which is officially supported)**.
   - Later: register the Bridge as an open-source "Sign in with ChatGPT" app, with a per-app cap set in ChatGPT → Settings → Usage.
3. **Copilot → Copilot CLI `--acp` and the Copilot coding agent.**
   - Official from GitHub (public preview since Jan 2026).
   - Gives you Claude and GPT models on your Copilot plan.
   - It also runs in the cloud through issue assignment, so it doesn't need your laptop on.
4. **Everything else → API keys on the server** (OpenRouter, Groq, Cerebras, Gemini, Mistral, DeepSeek, Anthropic or OpenAI API).

**Trade-off:** plan-powered workers need your laptop on and Claude Code open. That is also what keeps it within "individual use". Unattended work at night goes to API, OpenRouter and Copilot cloud.

---

## Part 4. Multiple accounts, done safely

Every Keyring entry has:

| Field | Example | Why |
|---|---|---|
| Provider | OpenRouter | |
| Kind | API key · plan (via Bridge) · OAuth-connected key · admin key (read-only) | different abilities |
| Owner | you · "Work (Acme)" · "Rahul's key" | blocks same-owner failover (G3) |
| Scope | project "Nexora" · agent "reviewer" · all | per-project budgets |
| Cap | $5 / week (set on OpenRouter itself) | hard stop outside Hive |
| Limits | 20 RPM, 1,000 RPD, resets 05:30 IST | Fuel Station |
| Health | ok · cooling down until 14:32 · failing · out of credit | router |
| Terms note | "OpenRouter: one account per person" | shown when adding a second |

**OpenRouter specifically (your main source):**
- **Connect with one click** using OpenRouter's OAuth PKCE. Hive prefills a spending `limit` and `expiry` (for example $10, 30 days). You approve it on OpenRouter, and Hive gets a key that only *you* can raise or revoke.
- **Per-project keys:** with an OpenRouter management key, Hive can create a key per project or agent, each with its own cap and reset (daily, weekly or monthly). Example: "Nexora — $3/day", "Reviewer — $1/day". OpenRouter blocks spending beyond the cap even if Hive misbehaves.
- **Guardrail budgets** (OpenRouter-side) appear in the `budgets` and `effective_budget` fields; Hive shows which limit will stop you first (`limit_source`).
- **Free models:** Hive shows `free_model_daily_requests` (used, limit, remaining) and the 20-per-minute cap. It knows that buying $10 once lifts the daily limit from 50 to 1,000 for good.

---

## Part 5. The Fuel Station (every limit in one place)

A full page plus a compact meter in the top bar.

### What Hive can read, per source

| Source | Spend | Limits | How | Accuracy |
|---|---|---|---|---|
| OpenRouter key | daily / weekly / monthly / all-time, BYOK separate | key cap, budgets, free-model daily count | `GET /api/v1/key` (light polling, backoff on 429) | exact |
| OpenRouter account | balance | — | `GET /api/v1/credits` | exact |
| Groq | Hive ledger | RPD and TPM remaining | `x-ratelimit-*` headers on every reply | exact (limits) |
| Anthropic API | exact with an admin key, else ledger | rate-limit headers | Usage & Cost API (admin) | exact / estimate |
| OpenAI API | exact with an admin key, else ledger | rate-limit headers | `/v1/organization/costs` (admin) | exact / estimate |
| Gemini API | Hive ledger | known plan quotas per project | no quota API | estimate |
| Claude plan | — (flat fee) | 5-hour % and 7-day %, reset time | status-line via Bridge | exact, delayed |
| ChatGPT plan (Codex) | — | 5-hour and weekly % | Codex `/status` via Bridge, error codes | delayed **(verify)** |
| Copilot | AI credits used | monthly credits | GitHub billing **(verify API)** | **(verify)** |

### Features of the Fuel Station

- **Hive's own ledger:** every request records model, tokens in and out, cache hits, price and key. Each night it is checked against provider APIs, and differences over 5% are flagged.
- **Forecast:** "At today's pace, Claude's weekly limit runs out Thu 14:00 IST" and "OpenRouter key 'Nexora' hits its $3 cap in ~2 h".
- **Reset-aware queue:** non-urgent work can wait for a window to reset ("Run when Claude resets at 18:40").
- **Routing order you control,** for example plans first (already paid), then free models, then cheap paid models, then premium paid models. Quality rules (Master exam scores) always apply.
- **Value view:** "This week your Claude plan did work worth ~$41 at API prices."
- **Alerts** at 50%, 80% and 100% of any cap, by push or email, following quiet hours.
- **Per-run receipt:** each run ends with a cost breakdown by model and key, including fees.

### UI parts for the Fuel Station

| Part | Design |
|---|---|
| **Source card** | Provider monogram, owner tag, plan or key name, main meter, "resets in 3 h 12 m", health light, "last read 1 min ago" |
| **Window meter** | Two stacked bars for 5-hour and 7-day. A tick shows the forecast position at the end of the window. Colour changes only past 80% and 100%, always with text. |
| **Cap ring** | For capped keys: a ring with $ used / $ cap, and the `limit_source` that will stop you first |
| **Reset timeline** | One horizontal 24-hour IST strip showing when every limit resets |
| **Ledger table** | Virtualised; filter by project, model, key and date; CSV export; ₹ and $ |
| **Route editor** | A list (drag *and* "Move up/down") of the routing order, with a live preview: "the next request would go to…" |

---

## Part 6. Choosing the Master

Three kinds of Master:

| Master | Runs on | Strengths | Limits |
|---|---|---|---|
| **A. API Master** (Claude Opus or GPT via API key, or OpenRouter) | Hive server | always on, unattended, full control, exact cost | you pay per token |
| **B. Claude Code Master** (your Claude plan, via Channels + Hive toolbelt) | your laptop | uses your flat-fee plan; Claude Code's own strong agent loop | only while you're working (G5); laptop must be on |
| **C. Copilot Master** (Copilot CLI `--acp` with Claude or GPT models) | laptop or Bridge | subscription, official ACP | AI credits; fewer controls **(verify)** |

**Recommendation:**
- Default to **B while you're at your laptop** and **A for unattended or scheduled work**. Hive switches between them automatically based on whether your Bridge is online, and tells you.
- Every Master candidate must pass the **Master exam** (E6). It is scored again monthly, because providers change models.
- **Master hand-off:** if the Master's limit runs out mid-run, Hive writes a hand-off note (plan, done, next, open questions) and gives it to the next eligible Master. You see "Master changed: Claude Code → Opus API (Claude weekly limit reached)".

---

## Part 7. More new features (this round)

1. **"Plan or pay?" hint:** before a run, Hive shows a cost and limit estimate per route: "Claude plan: ~12% of 5-hour window · OpenRouter: ~$0.40 · Copilot: ~9 credits".
2. **Key rotation reminders:** keys older than 90 days get a nudge, with one-click rotation for OpenRouter keys created by Hive (management key).
3. **Leak watch:** OpenRouter keys created by Hive have a short expiry by default. Any key seen in a diff, log or chat is disabled at once (with F11).
4. **Bridge status pill** in the top bar: "Bridge: MacBook · Claude Code ✓ · Codex ✓ · Copilot ✓". Click it to see each agent's version and sign-in state (signed in or not; never the login itself).
5. **Weekly "fuel report"** (voice or text): spend by project, best-value model, limits that ran out, and a suggestion ("Move reviews to Groq to save ~$4/week").
6. **Sandbox mode for new keys:** a new key first runs a tiny test call, then the Master exam if you choose, before it enters the routing order.
7. **Terms card per provider:** a short, dated summary of each provider's rules (multiple accounts, automation, plan use) with a link to the source. It is shown when you add an account, so you don't break rules by accident.
8. **Budget per Work Order:** the signed Work Order includes its budget and which accounts it may use. Going over needs a new approval.

---

## Part 8. New questions

- **Q6.** Is it acceptable that Claude-plan and Codex-plan work only runs while your laptop is on and you're working (needed for the terms), with API/Copilot covering the rest?
- **Q7.** Which subscriptions do you actually have now: Claude Pro or Max, ChatGPT Plus or Pro, Copilot Pro or Pro+, Google AI Pro?
- **Q8.** Laptop OS for the Bridge: macOS, Windows or Linux?
- **Q9.** Should Hive create per-project OpenRouter keys automatically (this needs an OpenRouter management key), or will you create keys yourself and paste them?
- **Q10.** Do you want to apply to OpenAI's "Sign in with ChatGPT" programme for hosted Hive, or keep ChatGPT plan use on the local Bridge only?

---

## Sources

**Anthropic**
- [Legal and compliance (plan logins, Agent SDK, unmodified binary)](https://code.claude.com/docs/en/legal-and-compliance)
- [The Register, 20 Feb 2026](https://assets.theregister.com/2026/02/20/anthropic_clarifies_ban_third_party_claude_access/)
- [TechCrunch, 4 Apr 2026](https://techcrunch.com/2026/04/04/anthropic-says-claude-code-subscribers-will-need-to-pay-extra-for-openclaw-support/)
- [QCode (third-party, Dec 2026, unverified claims)](https://qcode.cc/en/claude-pro-max-oauth-third-party-harness-ban-policy)
- [Channels](https://code.claude.com/docs/en/channels) · [Channels reference](https://code.claude.com/docs/en/channels-reference)
- [Status line](https://code.claude.com/docs/en/statusline) · [Issue 45133 (rate_limits in status line)](https://github.com/anthropics/claude-code/issues/45133)
- [claude-code-action setup](https://github.com/anthropics/claude-code-action/blob/main/docs/setup.md)
- [Usage and Cost API](https://platform.claude.com/docs/en/api/usage-cost-api)

**OpenAI**
- [Sign in with ChatGPT quickstart](https://developers.openai.com/siwc/quickstart) · [Open-source plan usage](https://developers.openai.com/siwc/token-sharing-open-source)
- [Xenospectrum, Oct 2026](https://xenospectrum.com/en/chatgpt-sign-in-subscription-apps/)
- [Codex auth](https://learn.chatgpt.com/docs/auth) · [codex-action](https://github.com/openai/codex-action)
- [BetterClaw: shared limits, Dec 2026](https://www.betterclaw.io/blog/chatgpt-codex-shared-usage-limit)
- [Admin APIs](https://developers.openai.com/api/docs/guides/admin-apis.md)

**OpenRouter**
- [Limits and `/api/v1/key`](https://openrouter.ai/docs/api/reference/limits)
- [OAuth PKCE](https://openrouter.ai/docs/use-cases/oauth-pkce)
- [FAQ](https://openrouter.ai/docs/faq) · [Terms (31 Aug 2026)](https://openrouter.ai/terms)

**GitHub**
- [Copilot CLI ACP server](https://docs.github.com/en/copilot/reference/copilot-cli-reference/acp-server) · [ACP public preview](https://github.blog/changelog/2026-01-28-acp-support-in-copilot-cli-is-now-in-public-preview/)
- [Copilot premium requests and billing](https://docs.github.com/en/billing/concepts/product-billing/github-copilot-premium-requests)

**Google**
- [Gemini rate limits](https://aistudio.google.com/docs/rate-limits)
- [Gemini Code Assist FAQ (18 Jun 2026 shutdown)](https://developers.google.com/gemini-code-assist/resources/faqs)
- [Gemini CLI quotas](https://geminicli.com/docs/resources/quota-and-pricing)

**Groq**
- [Rate limits](https://console.groq.com/docs/rate-limits)
