# Hive — Phase 5 build plan: Pipeline

Follows FINAL-PLAN v5 §3, §6, §7, §10–§15 and §17 (phase 5). Facts checked 14 Dec 2026. Builds on phase 4 (Bridge, agents, Master exam, master order, hand-off note).

## Facts this phase stands on

| # | Fact | Consequence |
|---|---|---|
| F1 | A GitHub App acts as itself with a short JWT (RS256, signed with the app's private key, at most 10 minutes) and as an installation with a token from `POST /app/installations/{id}/access_tokens` (1 hour; can be limited to one repository and to a smaller set of permissions). | The server signs the JWT with `node:crypto` (no library). Tokens are minted per action, limited to the project's repository, and kept in memory only. |
| F2 | CI results come from two GitHub APIs: check runs (`GET /repos/{o}/{r}/commits/{sha}/check-runs`, GitHub Actions and most CI) and commit statuses (`GET /repos/{o}/{r}/commits/{sha}/status`, older CI). A failed check run carries `output.title/summary/text` and annotations (file, line, message). | Hive reads both. A CI failure goes back to the Master with the check's own summary and annotations, not with downloaded logs (zip logs are big and need more rights). |
| F3 | Webhooks `check_run`, `check_suite`, `workflow_run`, `pull_request` and `push` reach the instance (it is public over HTTPS). Deliveries can be missed. | Webhooks only nudge; Hive also polls every 30 s while it waits, so a missed delivery never stalls a run. |
| F4 | `POST /repos/{o}/{r}/pulls` opens a PR; `PUT /repos/{o}/{r}/pulls/{n}/merge` merges it (`merge_method` squash/merge/rebase, `sha` guards against a moved head). Branch protection makes the merge fail with 405/409 and a reason. | Hive never works around protection: the reason is shown and the run waits. |
| F5 | `GET /repos/{o}/{r}/dependency-graph/compare/{base}...{head}` lists added and removed dependencies with known vulnerabilities, when the dependency graph is on for the repo. | Used when available; otherwise Hive lists changed manifest and lock files and says the vulnerability check was not available. |
| F6 | Web Push needs VAPID keys and encrypted payloads (RFC 8291/8292). The `web-push` npm package (4.0.0, MPL-2.0) does both. Browser push services (Google, Mozilla, Apple) are free. iOS supports Web Push for installed home-screen apps (16.4+). | Use `web-push`. Push carries only a title and a link, never code or secrets. |
| F7 | ACP sessions report plan updates (`plan` entries), messages, tool calls with file locations, and permission requests. | The Run page shows the agent's live plan and stream; permission requests become Inbox cards. |
| F8 | The GitHub App manifest asked for `contents:write, pull_requests:write, issues:write, checks:read, actions:read, metadata:read`. Commit statuses need `statuses:read`. | Add `statuses:read` to the manifest. An app created before the change is asked to accept the new permission (GitHub shows the owner a prompt); until then Hive reads check runs only and says so. |

## What phase 5 delivers

### 1. Projects
- A **project** ties together: a GitHub repository (via the Hive GitHub App installation), the default branch, a Bridge folder that holds a clone of that repository (folder id, never a path), and the project's rules.
- **Rules:** allowed providers (a subset of your Keyring), CI required (yes/no), coverage floor (optional), merge rule (always hold-to-confirm, or a written auto-merge rule: CI green + test guard clean + no high review findings + diff under N lines), deploy health URL (optional), max workers.
- **Seal:** sealing a project freezes its rules; changing a sealed rule needs step-up and is written to the audit log and the Dossier.
- **Members:** the project's owner adds members (viewer / member). A member's runs use **their own** Bridge and Keyring, never anyone else's.
- **Dossier:** a project's running notes (written by runs: what was done, decisions, receipts), newest first, searchable.
- **Decision records:** numbered per project (D-1, D-2, …), written by the Master from a fixed block in its final message. You can veto one; runs that cited it are flagged.
- Pages: **Projects** (list with last run, open PRs, CI state) and **Project** (Overview, Dossier, Decisions, Members, Rules).

### 2. Work Orders
- Fields: goal, project, Master (picked by the master order; you can choose another agent that passed the exam), workers (0–3; agent each), ownership per worker (paths it **owns** / **may edit with notice** / **read-only**), budget (max agent turns, max wall time, max paid spend, default ₹0), allowed providers (within the project's), risks, acceptance checks (plain sentences plus "CI must pass").
- **Idea → Spec (optional):** the Master drafts the goal, acceptance checks and risks in a read-only session; you edit before signing.
- **Versioned:** every edit makes a new version; only the latest signed version can run.
- **Signing:** hold-to-confirm (1.2 s) plus step-up if the last one is older than 10 minutes. The signature records who, when, and the SHA-256 of the exact Work Order. Nothing runs unsigned.
- Pages: **New Work Order** (form with live master-order explanation and the ₹0 guard's verdict) and **Work Order** (versions, diff between versions, signature).

### 3. Runs
A run is a state machine kept in the database, so a restart resumes it where it stopped.

| Stage | What happens | What keeps it honest |
|---|---|---|
| Plan | the Master gets the Work Order in a worktree on branch `hive/run-<id>` and writes its plan (ACP plan updates) | the plan is shown live; no files change in this stage (writes are refused) |
| Build | the Master works; workers (if any) each get a worktree branched from the run branch and a sub-goal from the Master's plan | each worker's changed files are checked against its ownership: read-only touched → the change is refused and sent back; may-edit → a notice in the Inbox |
| Integrate | the Bridge merges worker branches into the run branch | a merge conflict goes back to the Master with the conflicting files |
| Evidence | the Bridge commits what's left, reports the commit, the diff stats and the changed files | **done needs evidence:** a commit on the run branch, a non-empty diff, and (if the project requires CI) green CI on that commit |
| Push | the server mints a 1-hour installation token limited to the repository and sends it in the signed command; the Bridge pushes with it in a one-off header | the token is never written to disk or logs |
| CI | wait for check runs and statuses on the pushed commit (webhook nudge + 30 s poll; "no CI found" after 10 minutes) | on failure the Master gets the failing checks' summaries and annotations and fixes; up to 3 rounds, then an Inbox question |
| Test guard | read the diff | removed test files, removed test cases, new skip markers (`.skip`, `xit`, `@pytest.mark.skip`, `t.Skip`, `@Disabled`, `#[ignore]`, …), fewer assertions in test files, changed CI/test config, and a coverage number below the floor (read from a check summary like `Coverage: 82.4%`) each need your approval |
| Checks | secret scan of added lines (known key patterns + high-entropy strings); dependency changes (F5) | a found secret blocks the run until removed; dependency changes are listed on the review card |
| Review | a reviewer of a **different family** from the Master reads the diff in a read-only session: another agent on your Bridge that passed the exam, else an allowed API model, else none ("no independent review", and you must review) | findings with file, line and severity; the **merge-readiness score is computed by Hive from facts** (CI, test guard, findings, size, secrets), never invented by a model |
| PR | the GitHub App opens a PR: goal, plan, evidence, test guard, review, decisions, draft receipt | branch protection is respected |
| Merge | hold-to-confirm in the Review Deck, or the project's written auto-merge rule | the merge uses the reviewed head SHA; if the head moved, it stops |
| Deploy watch | optional: poll the project's health URL every 30 s for 10 minutes after the merge | on failure an Inbox card offers **Revert**: a revert run (the Bridge reverts the merge commit on a new branch, PR, hold-to-merge) |
| Receipt | written when the run ends (merged, closed, cancelled or failed) | time per stage; cost by source: subscriptions ₹0 with usage-% change (exact or "~"), API cost from the ledger; evidence links; cache hit rate only where the provider reports cached tokens, else "—" |

- **Master hand-off:** when the Master's membership runs out (a fuel reading at its limit, or the agent says so) the run writes the hand-off note, picks the next Master by the master order, and continues. Every switch is shown in the run timeline.
- **Bridge offline mid-run:** after 2 minutes the run pauses at its last checkpoint and the Inbox asks: *wait* or *cancel*. (*Move to Copilot cloud* arrives with the Copilot cloud agent in phase 7; the card says so.)
- **Budget:** turns, wall time and paid spend are checked before each turn; at the limit the run pauses and asks.
- **Cancel** at any time: sessions are cancelled, worktrees kept until you discard them.
- Page: **Run** (stage timeline, live plan, stream of messages and tool calls, approvals inline, evidence, CI, review, receipt).

### 4. Inbox
- Three kinds: **notify** (FYI), **question** (choose an option), **review** (approve or decline with a reason).
- Sources: ACP permission requests during runs, test guard hits, CI giving up, budget limits, Bridge offline, merge waiting, deploy watch failures, ownership notices.
- Rules (from FINAL-PLAN §7): a cancelled or expired card answers `cancelled`; an error is never an approval; each card can be answered once; the answer is in the audit log.
- Page: **Inbox** (filters: needs you / all; keyboard: j/k, a approve, d decline).

### 5. Review Deck
- Runs waiting for your merge decision, one at a time: summary, merge-readiness score with its reasons, test guard hits, review findings next to the diff, CI checks, decisions.
- Diff viewer: file list, unified diff, findings pinned to lines; syntax colouring lazy-loaded (Shiki, only on this page).
- Actions: **Merge** (hold), **Ask for changes** (your note goes to the Master as a new build round), **Close**.

### 6. Home "Morning edition"
- In order: what needs you (Inbox), live runs with their stage, Fuel at a glance (the memberships that matter today), recent receipts, and the next scheduled Playbooks.

### 7. Playbooks
- A saved Work Order with `{{variables}}` (each with allowed values or a pattern) and an optional schedule (daily / weekdays / weekly at a time, in a time zone).
- You sign the Playbook once (template + variable rules + schedule + budget); each scheduled run is created from that signature and still obeys the budget, the ₹0 guard and the project's merge rule.
- Page: **Playbooks** (list, next run, last result; run now with variables).

### 8. PWA and push
- Web app manifest, icons, a service worker that caches the app shell only (never API responses), an install hint.
- Web Push: per-instance VAPID keys (sealed in settings), a subscription per device, sent for Inbox questions/reviews and run finished/failed; **quiet hours** (Settings, in your time zone) hold non-urgent pushes.
- Phone layout (UF6): bottom tab bar (Home, Inbox, Runs, Fuel), 44 px targets, sheets from the bottom.

## Data (new tables)

- `projects`: id, owner, name, repo (owner/name), installation id, default branch, bridge id, folder id, rules (JSON), sealed at.
- `project_members`: project, user, role.
- `decisions`: project, number, title, body, run, vetoed by/at.
- `dossier_entries`: project, kind, text, run, at.
- `work_orders`: id, project, version, body (JSON), body hash, created by/at, signed by/at.
- `playbooks`: id, project, name, template (JSON), variables, schedule, time zone, signed by/at/hash, next run at.
- `runs`: id, work order + version, project, user, stage, state, master (agent, bridge), branch, head SHA, PR number, budget used, timestamps.
- `run_steps`: run, stage, status, detail (JSON), started/ended (the timeline and checkpoints).
- `run_events`: run, kind, data (the stream; **30-day retention**, summaries kept in `run_steps`).
- `evidence`: run, kind (commit / diff / ci / guard / secrets / deps / review / merge / deploy), data, at.
- `receipts`: run, body (JSON), at.
- `inbox_items`: id, user, run, project, kind, title, body, options, state, answer, answered by/at, expires at.
- `push_subscriptions`: user, endpoint, keys, device label, created, last ok.

## New Bridge commands (signed, argument-checked like the rest)

`git.state` (base and head SHA, changed files, diff stats), `git.diff` (unified diff, capped at 2 MB), `git.commit` (commit leftovers with a message), `git.merge` (merge a worker branch; reports conflicts), `git.push` (with a one-time token header), `git.revert`, `worktree.add` / `worktree.remove`, and `session.start` with `mode: 'read-only'` (all writes and terminals refused, for plan and review).

## Tests (no real AI calls, no real GitHub)

- A **fake GitHub** behind the injected `fetch`: installations, tokens, refs, PRs, check runs/statuses, merges, dependency compare, webhooks with valid signatures; git pushes go to a local bare repository.
- The fake ACP agent learns run scripts: write a plan, change files, commit, fail CI once, add a `.skip`, touch a read-only path, ask permission, and review a diff with findings.
- Unit tests: state machine transitions and resume after restart, evidence rules, test guard patterns (each language), secret scan, ownership checks, merge-readiness score, reviewer family choice, budget limits, Inbox answer rules, Playbook schedules across time zones, signature hashes, push payloads, tenant isolation on every new endpoint.
- End to end: sign a Work Order → plan → build with a worker → push → CI fails then passes → test guard asks → review → PR → merge → deploy watch → receipt; plus cancel, Bridge offline pause, hand-off.
- Browser check (Playwright) of every new page in both themes and on a phone.

## Order of work (each step committed and pushed when done)

1. GitHub client (app JWT, installation tokens, API calls) + fake GitHub; manifest gains `statuses:read`; Projects (server + pages).
2. Work Orders: versions, Spec draft, signing (server + pages).
3. Bridge git commands and read-only sessions; run engine for Plan → Build → Integrate → Evidence → Push, with resume; Run page.
4. CI loop, test guard, secret scan, dependency check.
5. Review (family choice, findings, decisions), merge-readiness, PR, merge, deploy watch with revert, receipts, Dossier.
6. Inbox (cards, permission requests, Bridge offline pause, budget, hand-off during runs).
7. Review Deck and Home "Morning edition".
8. Playbooks and schedules.
9. PWA and Web Push, quiet hours, phone tab bar.
10. Full end-to-end and browser check; update new.hivedev.in; docs page for the pipeline.
11. Review with you: connect the GitHub App on new.hivedev.in, pick a test repository, pair your laptop, and run a real Work Order with your own agents (the only step that needs your machine and memberships).

## Needed from you (doesn't block steps 1–10)

- On new.hivedev.in: Control room → GitHub → connect the GitHub App, and install it on one test repository.
- Your laptop's operating system and which memberships you have (from phase 4, still open).

## Not in phase 5

Runs led by a paid API source or by Copilot’s cloud agent (until then a run needs an agent on your Bridge that passed the Master exam; the engine says so and pauses), Comb/Score, Replay/Explain, Chat, MCP extensions, Security Centre, voice (phase 7); the public repo, Docker image and full Control Room (phase 6); replacing hivedev.in (phase 9, only when you say so).
