# Cloud coding agents on the user's own AI plan (no user machine, no load on Hive's server) — as of 2026-12-15

Scope: options a self-hosted web app (Hive: Fastify on a 1 GB VM, ₹0 budget, already has a GitHub App) can trigger so that a coding agent runs on someone else's compute, billed to the *user's* plan. Sources fetched 2026-12-15 unless stated. "Unverified" = not confirmed in a primary source during this session.

## 1. GitHub Copilot cloud (coding) agent — trigger via API, plans, cost, GitHub App use

### Takeaway
Copilot's cloud agent is the cleanest "laptop-off" option for Hive: there is now a dedicated Agent Tasks REST API (`POST /agents/repos/{owner}/{repo}/tasks`) plus issue assignment to `copilot-swe-agent[bot]`, both public preview. Both need a **user** token (a GitHub App *user-to-server* token works; installation tokens do not), so Hive must hold each user's GitHub App user token. Cost is now metered in GitHub AI Credits (since 2026-06-01), not premium requests.

### Cited Findings
- Agent tasks API (public preview): `POST /agents/repos/{owner}/{repo}/tasks` with required `prompt`; optional `base_ref`, `model`, `create_pull_request`. List: `GET /agents/repos/{owner}/{repo}/tasks`, `GET /agents/tasks` (all of the user's tasks); one task: `GET /agents/repos/{owner}/{repo}/tasks/{task_id}` — [GitHub Docs: Use cloud agent via the API](https://docs.github.com/en/copilot/how-tos/use-copilot-agents/cloud-agent/use-cloud-agent-via-the-api)
- Task `state` values: `queued`, `in_progress`, `completed`, `failed`, `idle`, `waiting_for_user`, `timed_out`, `cancelled`. The page mentions no webhook for task state; polling is the documented method — [same page](https://docs.github.com/en/copilot/how-tos/use-copilot-agents/cloud-agent/use-cloud-agent-via-the-api)
- "The agent tasks API only supports user-to-server tokens" — PAT, OAuth app token, or GitHub App user-to-server token. "Server-to-server tokens, such as GitHub App installation access tokens, are not supported." — [same page](https://docs.github.com/en/copilot/how-tos/use-copilot-agents/cloud-agent/use-cloud-agent-via-the-api)
- Issue assignment (public preview): REST `POST /repos/{owner}/{repo}/issues/{n}/assignees`, `POST /repos/{owner}/{repo}/issues`, `PATCH /repos/{owner}/{repo}/issues/{n}` with assignee `copilot-swe-agent[bot]` and optional `agent_assignment` object. GraphQL: `createIssue`, `updateIssue`, `addAssigneesToAssignable`, `replaceActorsForAssignable` with header `GraphQL-Features: coding_agent_model_selection`; check availability via repository `suggestedActors` (login `copilot-swe-agent`). Needs a user token; fine-grained PAT needs metadata read + read/write on actions, contents, issues, pull requests; classic PAT needs `repo` — [same page](https://docs.github.com/en/copilot/how-tos/use-copilot-agents/cloud-agent/use-cloud-agent-via-the-api)
- Progress: "session logs show the work and tools used"; the agent produces PRs teammates can follow. "Cloud and GitHub Actions compute draw on the same monthly GitHub account allowance, separate from AI credits." — [GitHub Docs: About cloud agent](https://docs.github.com/en/copilot/concepts/agents/coding-agent/about-coding-agent)
- Some entry points open a PR automatically; others let you create the PR from session logs when Copilot finishes — [GitHub Docs: create a PR](https://docs.github.com/en/copilot/how-tos/use-copilot-agents/coding-agent/create-a-pr)
- Billing: usage-based billing with GitHub AI Credits took effect 2026-06-01 for all plans (announced 2026-04-27); cloud agent draws on the same credit pool as Chat/CLI; 1 AI credit = $0.01 — [GitHub changelog 2026-04-27](https://github.blog/changelog/2026/04/27/github-copilot-is-moving-to-usage-based-billing/); [Changelog 2026-06-01](https://github.blog/changelog/2026-06-01-updates-to-github-copilot-billing-and-plans/); [Docs: usage-based billing for individuals](https://docs.github.com/en/copilot/concepts/billing/usage-based-billing-for-individuals)
- Per search summary of the docs table (not fetched verbatim): Pro $10/mo with 1,000 base + 500 flex = 1,500 credits; Pro+ $39/mo with 3,900 + 3,100 = 7,000 credits. The 2026-06-01 changelog reportedly says new sign-ups for Student, Pro, Pro+ and Max were paused — [Docs: Copilot billing (individuals)](https://docs.github.com/en/copilot/concepts/billing-and-usage/individuals/billing); [Changelog 2026-06-01](https://github.blog/changelog/2026-06-01-updates-to-github-copilot-billing-and-plans/) — **verify; sources framed Pro allowance differently**

### Inferences
- Hive's existing GitHub App can drive Copilot on the user's behalf if it requests user authorization ("Request user authorization (OAuth) during installation") and stores per-user refresh tokens. All compute/AI cost then lands on the user's Copilot plan + their Actions allowance; Hive only makes a few HTTP calls and polls (or listens to `pull_request`/`issue_comment` webhooks it already receives for PR progress).
- Because the API is "public preview", Hive should feature-detect (`suggestedActors`) and fall back to issue assignment.

### Gaps
- Exact plan list (is Copilot Free included?) and per-session credit cost not confirmed on a fetched page.
- No documented webhook for agent task state; whether the `GET /agents/tasks` endpoint has rate limits is not stated.
- Whether new Pro sign-ups are still paused in Dec 2026 is unverified.

## 2. OpenAI Codex cloud — @codex, API/SDK, plans, GitHub setup

### Takeaway
Codex cloud is triggered from ChatGPT (web/desktop/mobile) or by `@codex` comments on GitHub PRs once the user connects GitHub in Codex settings. I found **no documented public API to start a Codex cloud task** from a third-party web app; the practical Hive integration is to post an `@codex ...` comment (as the user) on a PR.

### Cited Findings
- Cloud tasks start in ChatGPT: "On the web or in the desktop app, start a chat and choose Work in > Cloud. On mobile, open Codex"; repos come from the connected GitHub or GitLab account; environments are created by selecting repositories — [Codex cloud docs (learn.chatgpt.com)](https://learn.chatgpt.com/docs/cloud) (redirected from developers.openai.com/codex/cloud, 308)
- `@codex review` on a PR returns a standard GitHub review; `@codex security review` posts security findings; "If you mention `@codex` in a comment with anything other than `review`, Codex starts a cloud task using your pull request as context" (e.g. `@codex fix the CI failures`). Setup: set up Codex cloud, then in Codex settings turn on Code review for the repo; automatic reviews optional — [Codex code review in GitHub](https://learn.chatgpt.com/docs/third-party/github); [developers.openai.com/codex/integrations/github](https://developers.openai.com/codex/integrations/github)
- Plans: third-party sources say GitHub code review comes with Plus, Pro, Business, Edu and Enterprise — [Qodo glossary](https://www.qodo.ai/glossary/what-is-codex-code-review/) — **third-party, unverified**
- The Codex docs nav lists "Codex SDK" and "App Server", but the cloud page does not say either starts cloud tasks — [learn.chatgpt.com/docs/cloud](https://learn.chatgpt.com/docs/cloud)

### Inferences
- `@codex` in a PR comment must come from a GitHub user whose account is linked to a ChatGPT plan with Codex; a comment posted by Hive's GitHub App bot identity will most likely not trigger it, so Hive would post with the user's user-to-server token. (Inference, not documented.)
- Issues (not PRs) triggering is not documented on the pages fetched.

### Gaps
- Official plan matrix and usage limits for Codex cloud not fetched.
- Whether the Codex SDK can run *cloud* tasks (vs. local) is unconfirmed.
- OpenAI's ToS stance on third-party apps using ChatGPT-plan login (as opposed to API keys) not found in this session.

## 3. Claude Code GitHub Actions with a Pro/Max subscription token

### Takeaway
Officially supported: `claude setup-token` produces a long-lived OAuth token, stored as `CLAUDE_CODE_OAUTH_TOKEN` and passed to `anthropics/claude-code-action@v1` via `claude_code_oauth_token`. Runs use the user's Claude subscription and GitHub Actions minutes in the user's repo — zero load on Hive. Trigger by `@claude` comments (interactive mode) or any event incl. `workflow_dispatch` with a `prompt` (automation mode).

### Cited Findings
- `CLAUDE_CODE_OAUTH_TOKEN`: "an OAuth token that authenticates with your Claude subscription, available on Pro, Max, Ultra, Team, and Enterprise plans. Generate one by running `claude setup-token` locally." — [Claude Code GitHub Actions docs](https://code.claude.com/docs/en/github-actions)
- Quick setup `/install-github-app` offers "creating a long-lived token with your Claude subscription"; manual setup = install Claude GitHub App + secret + copy `examples/claude.yml`; repo admin needed — [same](https://code.claude.com/docs/en/github-actions)
- Interactive mode: no `prompt` input → responds to `@claude` in issue/PR comments, reviews, or new issue body/title; progress shown as a comment updated as it works. Automation mode: `prompt` input → runs on any event; results in workflow log by default — [same](https://code.claude.com/docs/en/github-actions)
- Triggering actor must have write access; bot actors are rejected unless in `allowed_bots` — [same](https://code.claude.com/docs/en/github-actions)
- Costs: GitHub Actions minutes + "If you authenticate with an OAuth token, runs use your Claude subscription instead of API billing." For org-shared secrets, use an API key "since an OAuth token is tied to the subscription of the person who ran `claude setup-token`." — [same](https://code.claude.com/docs/en/github-actions)
- Commits made with `GITHUB_TOKEN` don't trigger CI; let the action authenticate as the Claude GitHub App instead — [same](https://code.claude.com/docs/en/github-actions)

### Inferences
- Hive can (a) commit a `claude.yml` with `workflow_dispatch` inputs to the user's repo through its GitHub App (needs Workflows: write), (b) have the user paste their own `setup-token` output into a repo secret (Hive should not store it), then (c) call `POST /repos/{o}/{r}/actions/workflows/{id}/dispatches` and follow `workflow_run` webhooks. If Hive's bot dispatches the run, add it to `allowed_bots`.
- Hive must not itself hold and use the user's subscription OAuth token to call Claude (see §4); running the official action in the user's own repo is the sanctioned path.

### Gaps
- GitHub Actions free minutes (public repos free; 2,000 min/mo for private on GitHub Free) not re-verified on docs.github.com this session.
- 2026 known issues with `setup-token` (expiry, refresh) not researched — no sources found in budget.

## 4. Provider ToS on consumer plans in third-party apps; account sharing/rotation

### Takeaway
Anthropic explicitly forbids using Free/Pro/Max OAuth tokens in any product other than Claude Code and Claude.ai (including apps built on the Agent SDK); third-party products must use API keys. Hive must not proxy Claude subscriptions; it may only *trigger* official Anthropic surfaces that the user configured. Google moved consumer Gemini CLI access to Antigravity CLI on 2026-06-18.

### Cited Findings
- Anthropic compliance page (per The Register, 2026-02-20): "Using OAuth tokens obtained through Claude Free, Pro, or Max accounts in any other product, tool, or service — including the Agent SDK — is not permitted and constitutes a violation of the Consumer Terms of Service"; OAuth is "only intended for Claude Code and Claude.ai". Consumer Terms §3.7 bars automated access "except when you are accessing our Services via an Anthropic API Key" or as otherwise explicitly permitted — [The Register, 2026-02-20](https://www.theregister.com/2026/02/20/anthropic_clarifies_ban_third_party_claude_access)
- Timeline: Jan 2026 Anthropic took steps against tools "spoofing the Claude Code harness" (Thariq Shihipar); 2026-02-19 OpenCode removed Claude Pro/Max support citing "anthropic legal requests" — [The Register](https://www.theregister.com/2026/02/20/anthropic_clarifies_ban_third_party_claude_access)
- Reports that OpenCode later restored Claude subscription support — [Dealroom news](https://dealroom.co/news/168710-opencode-brings-claude-subscriptions-back-ten-months-after-anthropic-shu) — **unverified; no Anthropic announcement found**
- Gemini CLI README: "Free individual access and Google AI Pro / Ultra (Google One) moved to Antigravity CLI on June 18, 2026"; Gemini API key and Vertex AI remain listed auth options; headless `-p` mode with `--output-format stream-json` — [Gemini CLI README](https://cdn.jsdelivr.net/gh/google-gemini/gemini-cli@main/README.md)
- Headless runs reuse cached credentials or env-var auth — [Gemini CLI auth docs](https://geminicli.com/docs/get-started/authentication); issue reports browser OAuth hangs on SSH/headless — [gemini-cli#12121](https://github.com/google-gemini/gemini-cli/issues/12121) (user report)
- March 2026 reportedly limited free OAuth users to Flash-tier and added "more robust detection for policy-violating use cases" — [dev.to](https://dev.to/owen_fox/gemini-cli-free-tier-shut-down-6-fixes-that-work-2026-26hc) — **third-party, unverified**

### Inferences
- Safe pattern for Hive: user's subscription is only ever consumed by the vendor's own agent running in the vendor's cloud (Copilot, Codex, Jules) or the vendor's own CLI/action in the user's own Actions runner. Hive stores GitHub user tokens + optional vendor API keys (Jules API key), never consumer OAuth tokens.
- Rotating multiple accounts to evade limits or sharing one subscription among Hive users would breach typical consumer terms; Hive should enforce one-user-one-plan.

### Gaps
- No primary-source text fetched for OpenAI's or Google's consumer-plan third-party-use or account-sharing clauses.
- Antigravity CLI headless sign-in method not researched.

## 5. Google Jules — API, keys, quota, GitHub integration

### Takeaway
Jules has a REST API (alpha) with per-user API keys, so Hive can create sessions on the user's Jules plan and poll activities; the user must first install the Jules GitHub app in the Jules web app. Free tier: 15 tasks/day, 3 concurrent.

### Cited Findings
- Base `https://jules.googleapis.com/v1alpha`; header `X-Goog-Api-Key`; keys from Jules web app Settings, "at most 3 API keys at a time"; "alpha release ... experimental" — [Jules API docs](https://developers.google.com/jules/api)
- Endpoints: `GET /sources`, `POST /sessions` (`prompt`, `sourceContext.source` = `sources/github/OWNER/REPO`, `githubRepoContext.startingBranch`, optional `title`, `automationMode` (no PR by default), `requirePlanApproval`), `GET /sessions`, `POST /sessions/{id}:approvePlan`, `GET /sessions/{id}/activities`, `POST /sessions/{id}:sendMessage`; PR appears in session `outputs` — [same](https://developers.google.com/jules/api)
- Limits (rolling 24 h): Jules 15 tasks/3 concurrent; Pro 100/15; Ultra 300/60 — [Jules usage limits](https://jules.google/docs/usage-limits/)
- A forum thread titled "Jules' Discontinuation" exists; the official limits page shows no shutdown notice — [Google AI forum](https://discuss.ai.google.dev/t/jules-discontinuation/197011) — **unverified, check before building**

### Inferences
- Best fit for "bring your own plan" with zero Hive compute: user pastes a Jules API key into Hive's vault; Hive polls activities (no webhooks documented).

### Gaps
- No webhooks or API rate limits documented; Jules' long-term status unclear.

## 6. GitHub Codespaces API as a remote dev box

### Takeaway
Hive can create/start/stop a codespace in the user's account via REST, costing the user's free quota (120 h compute-equivalent + 15 GB-month on GitHub Free). A codespace could host Hive's Bridge, connecting outbound, but it stops on idle timeout and quota.

### Cited Findings
- `POST /repos/{owner}/{repo}/codespaces`, `POST /user/codespaces/{name}/start`, `POST /user/codespaces/{name}/stop`; classic PATs/OAuth tokens need `codespace` scope; "available for authenticated users, OAuth apps, and GitHub Apps" — [REST: Codespaces](https://docs.github.com/en/rest/codespaces/codespaces)
- Included: GitHub Free 120 hrs compute + 15 GB-month storage; Pro 180 hrs + 20 GB-month; usage multiplied by core count; no payment method → usage stops at quota — [Codespaces billing](https://docs.github.com/en/billing/concepts/product-billing/github-codespaces)

### Inferences
- 120 "hrs" multiplied by cores ≈ 60 h on a 2-core machine per month (consistent with the long-standing "120 core hours" figure).
- Creating codespaces via `/user/...` endpoints requires a user-to-server token with the Codespaces user permission (inference; exact fine-grained permission name not shown on the page).

### Gaps
- Default idle timeout (historically 30 min, max 240 min) and prebuild details not verified this session. Whether long-lived outbound agents are allowed under Codespaces terms not checked.

## 7. Other free low-friction remote dev boxes

### Takeaway
Not researched within budget; no verified findings.

### Cited Findings
- None.

### Inferences
- GitHub Actions runners (via claude-code-action or a Bridge-in-a-workflow job, max 6 h per job) and Codespaces are the only no-card options confirmed above.

### Gaps
- Firebase Studio / IDX, Gitpod/Ona, Google Cloud Shell, Replit, etc. not checked for 2026 status.
