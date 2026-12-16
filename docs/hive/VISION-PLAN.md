# Hive vision plan

Built from the owner's ~125 answers in `VISION-QA.md`. This is a plan only; nothing here is built yet.
Rules that still hold everywhere: ₹0 beyond existing subscriptions (the ₹0 guard stays on), no personal data in the repo,
tests never call real AI or real GitHub, numbers real or marked "~", and the design system
(Hive logo, Geist, dark by default, honey as the only accent, realistic bees). Every phase ends with tests, the UI audit
at 0 blocking, dark, light and phone checks, screenshots, and a push.

**Tagline:** "Your AI dev team, on your own subscriptions."
**Promise:** tell Scout what you want, and the hive plans it, builds it, proves it and ships it. Beginners never need to learn the hard parts first; experts get a tireless team.

## 1. Core ideas

| Idea | What it means |
|---|---|
| **Scout** | A realistic honeybee (real scout bees find new homes and lead the swarm), with honey highlights, no crown and no cartoon face. The owner chose to keep the existing name Scout (not Queen). Calm commander voice: "Three bees are on it. I'll call you when it's ready." Scout is both the guide and the planner: you talk to Scout, and Scout splits the work and directs the worker bees. Scout can read updates aloud if you turn that on (off by default). |
| **Levels** | Beginner / Builder / Expert, picked at sign-up and changeable any time. They set density, jargon ("change request" instead of "PR"), which pages show, plan detail, run view and the default automation. |
| **Bees = agents** | Visible roles: Planner (Scout), Coder, Tester, Browser tester, Reviewer, plus custom bees from a form. Each role can use a different AI (Claude, ChatGPT/Codex, Gemini, free/local). States: flying = working, resting = waiting, circling = needs you, always with a text label. |
| **Honeycomb** | A hex cell is one task and fills with honey as it moves Idea → Planned → Working → Review → Done. A merge plays a subtle honey-fill, not confetti. "Hive grows with you": beginners unlock features as their comb fills, while experts start fully unlocked. |
| **Proof, not talk** | Every run brings tests, browser-bee screenshots, a security scan, a second-AI review, a plain-language summary, before/after images, a live preview and the diff. |
| **Safety** | Agents never touch secrets, protected files are honoured, any run can be undone, Scout explains risk before a merge, big changes ask first, there is a daily cap per project and a pause near usage limits, and a kill switch stops everything. |

## 2. Screens (the layouts the owner chose)

- **Onboarding.** A full-screen Scout greeting with the level question and a progress honeycomb (step x of 5, skippable), then a setup checklist card on Home: level ✓, connect a code host, connect an AI, first task. The tour can be replayed from Help. Target: first merged change in **under 15 minutes**.
- **Home (desktop).**
  - Top: the "What do you want to build?" box (typing, voice, attachments).
  - Left: the live hive of running tasks with bees on them. Right: "Needs you" (questions, approvals, CI being fixed).
  - Below: recent work. Starter chips: Fix a bug, Add a page, Write tests, New project.
- **Home (phone).** Inbox-first: big swipeable cards for approvals and questions (before/after, Undo/Merge), the build box on top, a "3 bees working" strip, and a bottom tab bar (Home, Board, Inbox, Scout, Me).
- **Plan approval.**
  - Scout first asks at most 3 multiple-choice questions when the goal is vague.
  - The plan card then shows a bee per step with ~time, risk, files touched, ~% of the AI limit and where the work lands (from the project rule), with Edit plan and Start.
- **Run page.**
  - Beginners see a story feed: what each bee did, in plain words, ending with Preview and Merge.
  - Experts see a hive scene on top, steps on the left, and Preview · Changes · Log tabs on the right, with Stop and Undo.
- **Result.** A before/after slider, Scout's summary, tests/CI/review ticks, a risk line, and Open preview ↗ · Changes · Undo · Merge.
- **Board.** A hex grid grouped by stage that toggles with Kanban. Tasks can be assigned to people or bees, and the board syncs both ways with GitHub Issues.
- **Projects.** Cards with a health hex, host, live/preview link, tasks, bees, CI rate and merge rule. "New project" offers three ways: from an idea, from a starter (website, full-stack app, mobile app, API/bot/script) or by import.
- **Scout panel.** A floating bee at the bottom right opens a side panel that knows the current page and offers suggested questions ("Why did CI fail?", "Explain this change", "What's a PR?"). **⌘K** opens a spotlight to start, go to or ask anything. Global search covers runs/PRs, code, docs, people and settings.
- **AI connections** (Fuel and Bridges merged). Provider cards with a fuel gauge, reset time and the roles using that provider, plus a Bridge status line (this computer, cloud Bridge).
- **Automations.**
  - Beginners get a sentence builder: "When [CI fails] on [shop], [a bee fixes it] and [ask me before merge], limit [5 a day]".
  - Experts get a node graph.
- **Help center.** Search, topic cards with 30-second clips, a glossary, replay tour, feedback, Discord and Ask Scout. The same docs appear on the landing site.
- **Settings.** The current left nav, plus Level, Scout (voice, sound, read-aloud), Notifications, Guardrails, Approved AI providers and Backups to your own cloud.
- **Editor.** An embedded Monaco editor for quick edits, pair mode (you code, Scout hints) and "Explain this" on any file or diff.
- **Landing (hivedev.in).**
  - Hero: realistic SVG bees build honeycomb cells that morph into the app UI.
  - The tagline, then Try the demo / Self-host free.
  - A 60-second video, the GitHub star count and Sponsors.
- **Existing expert pages.** Playbooks, Control, Backups, Keyring and Work orders stay for Builder/Expert or unlock as the hive grows. Fuel and Bridges become AI connections.

**Premium feel**, all four together:
- motion and micro-interactions (bee flight, honey fills, smooth transitions);
- Geist typography and spacing;
- speed: pages usable in under 1s, animations light, paused off-screen and off under reduced motion;
- depth: glass panels, soft shadows and a honey glow.

Sound is off by default; an optional soft buzz plays when work is ready.

## 3. Clever automation (the hard parts Hive does for you)
1. **Auto-detect and set up.** Read the repo, find the build and test commands, and add missing CI and a preview config as a reviewed change.
2. **Secrets wizard.** Spot the keys a project needs and walk the user through getting and storing each one. Values never reach agents.
3. **Fix my environment.** When something won't build or run, Scout diagnoses it and offers a fix.
4. **Connect everything.** GitHub App, deploy provider and domain DNS, step by step, with a live check after each step.
5. **Split big goals.** "Build me a shop" becomes ordered tasks on the board.
6. **Self-healing runs.** A stuck bee is retried with another approach or another AI, within caps.
7. **Limit-aware scheduling.** Work moves to an AI with spare limit, or waits for the reset (Fuel data).
8. **Merge-conflict solver** for parallel runs. The queue runs about 3 tasks at a time by default.
9. **Always-on recipes.** Fix failing CI, answer review comments, weekly dependency updates, labelled issue → PR, scheduled tasks, auto-triage of new issues, and a nightly health report.
10. **Automation by level.** Beginners: Scout asks before merge. Experts: auto-merge when green. Each project has a rule: always PR, auto-merge when green, or push direct.

## 4. Platform
- **Code hosts:** GitHub, GitLab, Bitbucket and local folders through one host layer, all four together (owner's choice).
- **Sign-in:** passkey (exists), GitHub, Google and an email magic link.
- **Email:** a free tier (Resend/Brevo) that stops sending when the quota is used up; self-hosters can use their own SMTP.
- **Notifications:** in-app inbox, push (PWA), email digests, and Slack/Discord/Telegram webhooks.
- **Bridge:** three ways to run it, and the guide picks the easiest:
  - a desktop app (Mac/Windows/Linux) that signs in and pairs on its own;
  - `npx hive-bridge` with a pairing code;
  - a cloud Bridge that stores tokens encrypted, per user and revocable, and logs every use.
- **No AI yet:** a small shared quota from free-tier models on hosted Hive, then help connecting Gemini's free tier, Ollama or a free API.
- **Ask Scout:** runs on the user's own subscription through the Bridge, so it costs the instance nothing.
- **Voice:** browser speech by default, or local Whisper through the Bridge.
- **Images:** sketch or screenshot → matching UI, a bug report with a screenshot, and design feedback.
- **Previews and deploys:** free tiers of Vercel/Netlify/Cloudflare Pages on the user's own account, plus one-click deploy on merge (Render too).
- **Memory:** project notes Scout writes (readable and editable), learning from reviews, Playbooks (exist) and a code map.
- **Stats:**
  - work done (time saved shown as ~);
  - subscription usage;
  - quality: tests added, CI pass rate, reverted runs;
  - per bee and provider.
- **Teams:**
  - per-project members (only members see a project's runs);
  - comments on runs and an activity feed;
  - admins can set an approved AI providers list.
- **Public REST API** with webhooks and API keys.
- **Privacy:**
  - no training on your code and no third-party trackers;
  - opt-in anonymous counts;
  - self-serve export and delete.
- **Apps and access:**
  - PWA with read-only offline (answers queue and sync later), plus a desktop app;
  - 13+ with a student-friendly tone.
- **Languages:** English first (prompts accepted in any language), then Hindi, then other Indian languages.
- **Learning:** quests while building, a Learn section and pair mode.
- **Community and funding:**
  - an opt-in showcase gallery;
  - GitHub Discussions, Discord and an in-app feedback button with a screenshot;
  - What's new, which Scout also mentions once;
  - free and open source, funded by sponsors.
- **hivedev.in:** a landing page, demo and docs, plus a free hosted Hive on the existing server only. Hard caps on users and storage come from measuring the server (numbers to be proposed later), with a waitlist when full.

## 5. Build order (vertical slices)
Each slice works end to end before the next starts.

| Phase | Slice | Done when |
|---|---|---|
| **1** | **Beginner path.** Scout art (SVG), the level choice and full-screen greeting, the checklist card, the new Home (B), plan card with clarifying questions, the beginner run story feed, the Result view (summary, before/after, Undo/Merge), jargon-free beginner copy, glossary tooltips, and the collapsible icon sidebar and phone tab bar. | A fresh beginner reaches a merged change on the demo seed in under 15 minutes ~, with every screen at 0 blocking in the audit. |
| **2** | **Scout everywhere.** The side panel (page-aware) and ⌘K spotlight, global search, the Help center, Ask Scout on the user's own AI, error messages with one-click fixes, and What's new mentions. | Every page has the bee button; the questions on each page come with tested answers from fixtures. |
| **3** | **Proof and safety.** Tester, browser and reviewer bees with mixed providers, the security scan, Undo for any run, protected files, the risk explanation, caps, the pause near limits and the kill switch. | Every run shows tests, screenshots, a review and the risk line. Undo works on merged runs. |
| **4** | **Board and teams.** Hex/Kanban board, two-way Issues sync, assigning work to people or bees, per-project members, comments and the activity feed. | A board task assigned to a bee starts a run, and closing the issue on the host closes the task. |
| **5** | **Automation.** Recipes (sentence builder, then node graph), CI fix, review replies, dependency updates, issue → PR, schedules, triage, nightly report, splitting big goals, self-healing, limit-aware scheduling and the conflict solver. | Each recipe has a test with a fake host and a fake AI, and caps are enforced. |
| **6** | **Projects and shipping.** Auto-detect and set up, the secrets wizard, fix-my-environment, starters, new project from an idea, previews and one-click deploy on free tiers, and connect-everything. | A starter goes from idea to a live preview link on a free tier ~. |
| **7** | **Reach.** GitLab, Bitbucket and local hosts, GitHub/Google/magic-link sign-in, email, push and chat webhooks, the AI connections page, desktop app, cloud Bridge, voice and images. | The same end-to-end test passes on all four hosts (all fakes). |
| **8** | **Grow and learn.** "Hive grows with you" unlocks, quests, the Learn section, pair mode with Monaco, Explain this, the showcase, stats, the public API, offline PWA, Hindi, and the landing hero with the 60s video. | The landing page and demo are live; Hindi strings cover the beginner path. |

## 6. Things to settle before or while building (honest flags)
- **Using consumer subscriptions from a cloud Bridge** may break some providers' terms of use, because those subscriptions are meant for personal use on your own device. Before phase 7 we check each provider's current terms, and the cloud Bridge stays off for any provider where it isn't allowed. The desktop app and `npx` stay the default.
- **A shared free AI quota on hosted Hive** has to come from free tiers only, with the ₹0 guard on. If a free tier disappears, the quota does too.
- **All four code hosts at once** roughly triples the host work and its testing. The owner chose this; phase 7 builds the host layer first so GitHub is not slowed down.
- **The hosted Hive caps** wait on a measurement of the real server (CPU, RAM, disk). I'll propose numbers then.
- **Videos for Help and the landing page** are recorded with Playwright from the demo seed (free), not filmed.
- **The ⌘K and keyboard work** comes from the "Linear's speed" choice, even though the accessibility round didn't pick shortcuts.

## 7. How each UI part gets your sign-off
Before building each screen I'll show the layout (as in the questions) and then a real screenshot in dark, light and phone, and ask whether it matches what you imagined. Nothing ships until you say yes.
