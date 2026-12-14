# Phase 5 — try it yourself

Phase 5 turns a signed Work Order into a merged pull request: plan → build → checks → review → merge → deploy watch, with evidence at every step and you in charge of every merge.

## Update new.hivedev.in

Run the installer again on the server. It fetches this branch, installs, builds and restarts `hive-new`. Your data stays.

```bash
curl -fsSL https://raw.githubusercontent.com/Gurudeep306/hivedev/claude/youthful-darwin-wijb7u/hive/deploy/install-preview.sh | sudo bash
```

## One-time setup (only you can do these)

1. **GitHub App.** Control room → GitHub → Connect. GitHub creates Hive's own app in two clicks. Then install it on **one test repository** (not a real product yet).
2. **Laptop.** Bridges → pair your laptop. Run `hive-bridge start`. Share the folder that holds your clone of the test repository.
3. **Agents.** Agents & Models → check agents → let Claude Code and Codex take the Master exam. A run needs one agent that passed. The reviewer is an agent from another family (Claude's work is reviewed by Codex, and the other way round).
4. **Project.** Projects → New project → pick the repository and your clone.

## A first run

1. **Work Orders → New.** Type an idea; "Draft with the Master" reads the repo (it can't change anything) and fills in the goal, checks and risks. Edit, save.
2. **Hold to sign.** Signing needs a fresh passkey/password check.
3. **Start a run.** Watch the stages on the Run page. The Master plans in a read-only session, builds in its own git worktree (your checkout is never touched), and Hive pushes a `hive/run-…` branch with a token limited to that one repository.
4. **CI.** If CI fails, the Master gets the failing output and fixes it (up to 3 rounds, then it asks you).
5. **Checks.** The test guard stops any change that skips, removes or weakens tests, until you decide. Secrets never leave your laptop: the branch history is scanned before every push.
6. **Review Deck.** Open it from the Inbox, Home or the Run page: the diff with the reviewer's findings under the lines, the merge-readiness score and why. **Hold to merge**, ask for changes with a note, or close.
7. **Deploy watch.** If the project has a health URL (Project → Rules), Hive watches it for 10 minutes after the merge. Three failures in a row open a revert pull request you can merge from the Inbox.
8. **Receipt.** Every run ends with time per stage, agent turns and cost from the ledger (memberships show as included).

## Also new

- **Home** is now a morning edition: what needs you, what's running, what finished and what was decided since yesterday.
- **Playbooks**: Work Orders you run again and again, with `{{values}}`. Sign once; each run's values must pass the Playbook's rules. Run on demand or on a schedule (daily, weekdays, weekly, in your time zone).
- **Phone**: install Hive (Share → Add to Home Screen on iPhone; Install app on Android). Settings → Notifications → turn on, set quiet hours. Questions, reviews and finished runs reach your phone.

## Gaps closed

- **Friendly names.** Runs, the Review Deck and the Bridge card say "Claude Code", "Codex", "OpenRouter · Kimi (model)" or "Copilot cloud agent" instead of internal IDs.
- **Review Deck without your laptop.** When your Bridge is away, the diff is read from the pull request on GitHub, and the Deck says so.
- **Search or ask (Ctrl/⌘K, or the search button on a phone).** Finds projects, Work Orders, runs, decisions, dossier notes, playbooks and Inbox items. "Ask about <project>" puts a read-only question to the Master.
- **API sources can review and lead.** Keyring → a source → pick its **model** (or "Not for runs"). If no Bridge agent of another family is free, an API source you allowed reviews the diff. A Work Order can name an API source as Master. It works in your worktree through your Bridge, with the folder's rules: no writes outside the worktree and only the allowed commands. Every call checks the ₹0 guard, the source's caps and the run's paid budget. Free tiers never lead.
- **Copilot-led runs.** Settings → **GitHub account → Connect** (once). A Work Order can pick "Copilot cloud agent (on GitHub)". Hive opens an issue as you and assigns it to Copilot. Then it waits for Copilot's pull request to settle and runs CI → checks → review → merge → deploy watch as usual. Fixes go back as `@copilot` comments. These runs don't need your laptop. Reverts use your Bridge if it's online, otherwise GitHub's "revert pull request".

### Before you try the new parts on new.hivedev.in
1. Re-run the installer (above).
2. **GitHub account connect** needs Hive's GitHub App to allow user authorization:
   - Callback URL: `https://new.hivedev.in/api/github/oauth` (an app created from the manifest already has it).
   - GitHub → Settings → Developer settings → your Hive app: check **"Request user authorization (OAuth) during installation"** is allowed, and leave **"Expire user authorization tokens"** on.
3. **Copilot** must be on your GitHub plan, with the cloud agent enabled for the test repository.
4. An **API source** needs its model set before it can review or lead. It stays blocked while the ₹0 guard is on, unless it is a membership or costs nothing.

### Honest limits
- Hive can't see when Copilot is "done". It treats the pull request as ready when the title has no "[WIP]" and the head hasn't moved for 3 minutes. It gives up after 90 minutes and asks you.
- Paid API cost is what the provider reports per call; where a provider reports nothing, the receipt marks it "~".
