# Phase 5 gaps — plan

The five gaps left after Phase 5, closed end to end. Same rules as before: ₹0 beyond your memberships unless you allow paid sources, every merge yours, tests never call real AI or real GitHub.

## Facts this plan rests on

- **F1. Copilot's cloud agent can be started by API**, two ways: assign an issue to `copilot-swe-agent[bot]` (`POST /repos/{o}/{r}/issues/{n}/assignees` with `agent_assignment`), or the agent tasks API (`POST /agents/repos/{o}/{r}/tasks` with `prompt`, `base_ref`, `create_pull_request`). Both are in public preview. ([docs](https://docs.github.com/en/copilot/how-tos/use-copilot-agents/cloud-agent/use-cloud-agent-via-the-api), [changelog](https://github.blog/changelog/2025-12-03-assign-issues-to-copilot-using-the-api/))
- **F2. They need a user token.** GitHub App installation tokens are not accepted; a GitHub App *user-to-server* token is. Hive's GitHub App already has the user-authorization callback (`/api/github/oauth`), so each person connects their GitHub account once. Copilot work counts against their own Copilot plan.
- **F3. Copilot answers `@copilot` comments on its pull request** with new commits. That is how Hive sends CI failures and review changes back to it.
- **F4. Keyring entries have no model field yet.** An API source that leads or reviews needs one.
- **F5. Free tiers never lead** (Phase 3 rule, kept). Coding-plan subscriptions (Kimi, GLM, MiniMax, Alibaba, Ollama Cloud, OpenCode Go) are memberships you already pay for, so they may lead and review; their terms card is shown first. Pay-per-use APIs may lead only with the ₹0 guard off, a monthly cap, and a Work Order budget above ₹0.

## The gaps, in the order they'll be built

### G1. Friendly names everywhere
Runs, the Review Deck, Home, Receipts and the Inbox show "Claude Code on MacBook Pro" or "Codex", never `claude-acp`. The run API returns `masterName` and `reviewerName`.

### G2. Review Deck without the laptop
When the Bridge is offline, the diff comes from the pull request on GitHub. The fake GitHub gains `GET /pulls/{n}/files`, and a test covers it.

### G3. Search or ask (⌘K)
- **Search:** one box over projects, Work Orders, runs, decisions, dossier, Playbooks and Inbox cards. Keyboard first: ⌘K / Ctrl-K, arrows, Enter.
- **Commands:** "New Work Order", "Open Inbox" and so on.
- **Ask:** a question about a project's code goes to its Master in a **read-only** session on your clone (like the spec draft), and the answer shows in the palette, recorded in the ledger.

### G4. API reviewer fallback
If no agent of another family is on your Bridge, the review goes to an API source the Work Order allows:
- a coding-plan subscription, or a paid source within its cap;
- never a free tier whose terms let it train on your code;
- the model is set on the Keyring entry.

The reviewer sees only the diff and the Work Order. The call is checked by the ₹0 guard first and written to the ledger.

### G5. Runs led by an API source
Hive's own small agent loop. The model works in the run's worktree on your laptop through new Bridge commands (`wt.read`, `wt.write`, `wt.list`, `wt.run`), with the same rules as an ACP agent:
- only your shared folder;
- only allowed commands;
- read-only during planning.

It speaks a plain JSON tool protocol, so it works with any OpenAI-compatible API. After the build, the rest of the pipeline is the same. Every call is checked first:
- the ₹0 guard;
- the source's caps;
- the run's paid budget (`maxPaidInr`, converted at the owner's rate).

### G6. Runs led by Copilot's cloud agent
1. **Settings → GitHub account:** connect once (user-to-server OAuth through Hive's GitHub App; the token is sealed, refreshed when it expires, and never leaves the server).
2. **The run starts a Copilot task.** The prompt is the Work Order, on the default branch. Hive waits for Copilot's pull request and takes it from there: CI → checks → review → merge → deploy, as usual.
3. **Fixes go back by `@copilot` comment:** CI failures, test-guard "undo", review changes.
4. **Checks run on the GitHub diff**, since the code is already on GitHub. A secret found in a Copilot pull request blocks the merge, and you're told to rotate it.
5. **Reverts:** through your Bridge when it's online, otherwise GitHub's revert-pull-request.

These runs don't need your laptop.

### End to end
- Fake GitHub learns:
  - the OAuth code exchange;
  - the agent tasks API, with a fake Copilot that opens a pull request and answers `@copilot` comments with commits;
  - PR files;
  - compare;
  - revert.
- Fake provider learns the tool protocol.
- Pipeline tests cover:
  - an API-led run;
  - an API reviewer;
  - a Copilot-led run with a CI fix by comment;
  - the offline Review Deck;
  - search and ask.
- Then the full browser check again, plus the new flows.

## As built (differences from this plan)
- **G6 starts Copilot by assigning an issue, not through the agent tasks API.** The tasks API (`POST /agents/repos/{owner}/{repo}/tasks`) works only on Copilot Business/Enterprise. Assigning an issue to `copilot-swe-agent[bot]` works on every Copilot plan. Both need a user-to-server token, which is why there's a "GitHub account" connect.
  - Sources: docs.github.com/en/copilot/how-tos/use-copilot-agents/cloud-agent/use-cloud-agent-via-the-api; docs.github.com/en/rest/agent-tasks/agent-tasks; github.blog/changelog/2025-12-03-assign-issues-to-copilot-using-the-api.
- **Copilot's pull request** is the one whose author is Copilot and whose body links the issue. It's taken as ready once the head is new, has been quiet for 3 minutes, and the title has no "[WIP]" (timeout 90 minutes).
- **API agents** use Bridge commands `wt.list`, `wt.read`, `wt.write` and `wt.run`. These enforce the same worktree and command rules as ACP agents.
- **New setting `HIVE_GITHUB_WEB`** (default `https://github.com`): where the OAuth endpoints live. Tests point it at the fake GitHub.
- **Results:**
  - server 104/104;
  - Bridge 43/43, including the API-led, API-reviewer and Copilot-led pipelines;
  - browser check 30/30 on desktop and phone, no console errors.

## Not changed
Free tiers still never lead. Nothing paid runs until the owner turns the ₹0 guard off. hivedev.in stays as it is.
