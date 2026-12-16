# Hive vision: questions and answers

The owner's answers to the vision questions. Each round adds to this file, and the plan is built from it.

## Round 1: who and what
- Main user: all kinds of users (solo developers, teams, beginners and non-coders).
- First 5 minutes should feel like: "it just did it", "I'm in control", "this is free" and "this is beautiful". All four.
- AI tools: Claude (Code/Pro/Max), ChatGPT/Codex, Gemini, free/local models (Ollama, Kimi…).
- Output: GitHub PRs, direct to main, a live preview link, and download/zip.

## Round 2: adapting to people
- Pick a level at start (Beginner / Builder / Expert); it can be changed at any time.
- Starting work: chat box, templates, voice and screenshot/sketch. All four.
- New projects: both starter kits and build-from-an-idea.
- Merge rule: a per-project setting (always PR, auto-merge when green, or push direct).

## Round 3: look and feel
- Style: mixed by level. Friendly and illustrated for beginners, dense and calm for experts.
- Bees: a bee guide character, agents shown as bees working in the hive, and honeycomb visuals.
- Home: a "What do you want to build?" box first, with recent work below.
- Devices: desktop web, phone (approve on the go), an installable PWA and a desktop app with the Bridge built in.

## Round 4: guide and helper
- The bee guide is named and friendly (the name is still to be decided) and can be turned off.
- Beginner guide: a step-by-step setup tour, explain-as-you-go tooltips and short videos/GIFs.
- After a run: a plain-language summary, before/after screenshots, a live preview, and a code diff for experts.
- An "Ask Hive" helper on every page that knows which page you're on.

## Round 5: helper AI and automation
- Ask Hive runs on the user's own subscription through the Bridge (₹0 to the instance).
- The bee guide was first named Queen (confident and in charge). **Changed by the owner: keep the existing name Scout.** Scout is drawn as a realistic honeybee.
- Automatic work: fix failing CI, answer review comments, dependency updates, and issue → PR.
- Also: scheduled tasks, a nightly health report, auto-triage of new issues and a visual recipes/workflow builder.

## Round 6: safety and teamwork
- Limits: a daily run cap per project, a pause near usage limits, ask before big changes, and a kill switch.
- Notifications: in-app inbox, push, email and Slack/Discord/Telegram.
- Agent questions: wait for me, pausing only that run.
- Teamwork: visible roles (planner, coder, tester, reviewer) with hand-offs, and the AI provider can be mixed per role.

## Round 7: Scout, languages, teams
- Scout talks like a calm commander: "Three bees are on it. I'll call you when the PR is ready."
- Scout is both the planner and the guide. You talk to Scout, and Scout splits the work and directs the worker bees.
- Languages: English first (prompts accepted in any language), then Hindi, then other Indian languages.
- Teams: shared projects and roles, comments on runs, assigning work to people or bees, and an activity feed.

## Round 8: board and hosts
- Board: Kanban plus a honeycomb toggle.
- Two-way sync with GitHub Issues.
- Hosts: GitHub, GitLab, Bitbucket and plain git/local folder (order being confirmed).

## Round 9: hosts, previews, deploy, pricing
- Hosts: GitHub, GitLab, Bitbucket and local folders, all four together through one host layer.
- Live previews: free hosting tiers (Vercel/Netlify/Cloudflare Pages) on the user's own account.
- Deploy: one-click deploy (connect Vercel/Netlify/Cloudflare/Render, deploy on merge).
- Pricing: free and open source, funded by donations/sponsors.

## Round 10: sign-in, hivedev.in, landing, accessibility
- Sign-in: passkey, GitHub, Google and email magic link.
- hivedev.in: both a landing page with demo and docs, and a free hosted Hive with fair-use limits.
- Landing page: a live bee-animation hero, a 60-second video demo and a try-it-now demo (no comparison table).
- Accessibility: light/dark/system only was picked (reduced motion is still respected by default, as now; no larger-text toggle or command palette requested).

## Round 11: cost, email, showcase, rewards
- Hosted Hive uses only the existing server, with hard caps on users and storage and a waitlist when full.
- Email: a free-tier service (Resend/Brevo) that stops sending when the quota runs out.
- Showcase: an opt-in public gallery of things built with Hive.
- Rewards: "Hive grows with you". The honeycomb fills as you ship.

## Round 12: unlocks, guardrails, proof, run view
- Features unlock gradually for beginners; experts start fully unlocked.
- Guardrails: never touch secrets, an undo button for any run, protected files, and Scout explaining risks before a merge.
- Proof: tests for every change, a browser bee that clicks through the app, a security scan and a second-AI review.
- Run page: an animated hive with bees per role, the plain step list, a live terminal/log for experts and a live preview.

## Round 13: Bridge, no-AI users, memory, stats
- Bridge setup: all three (desktop app, one command, a cloud Bridge), with the guide picking the easiest.
- No AI subscription: first a small shared free quota on hosted Hive, then help connecting a free option (Gemini free tier, Ollama, a Kimi-style free API).
- Memory: project notes Scout writes, learning from reviews, Playbooks and a code map.
- Stats: work done (time saved marked ~), subscription usage, quality, and per-bee/provider results.

## Round 14: tokens, starters, editor, speed
- The cloud Bridge stores tokens encrypted, per user and revocable, and logs every use.
- Starters: website/portfolio, full-stack web app, mobile app, and API/bot/script.
- Editor: a full IDE in the browser (VS Code style).
- Goal: from sign-up to the first merged PR in under 15 minutes.

## Round 15: editor, search, custom bees, API
- Editor: an embedded Monaco editor inside Hive (light on the server).
- Global search: runs and PRs, code in projects, docs and help, people and settings.
- Custom bees: a simple form (name, role, instructions, which AI).
- A public REST API with webhooks, API keys and docs.

## Round 16: voice, images, speed
- Voice input: both browser speech (the default) and local Whisper through the Bridge.
- Scout can read short updates aloud. This is optional and off by default.
- Images: build a matching UI from a sketch or screenshot, report a bug with a screenshot, and get design feedback.
- Performance: fast first, delight second. Pages are usable in under 1s, and animations are light and pause off-screen.

## Round 17: onboarding and help
- First screen after sign-up: Scout greets you and asks your level.
- The tour is skippable and can be replayed from Help.
- Errors: a one-click fix when the cause is known; otherwise Scout investigates and offers to fix it.
- Glossary: hover/tap tooltips, a glossary page, Ask Scout, and plain words instead of jargon in beginner mode ("change request" for PR).

## Round 18: privacy and priority
- Privacy: no training on your code, self-serve export and delete, no third-party trackers, and opt-in anonymous usage counts.
- Visibility: per-project members (only people added to a project see its runs).
- Offline: read-only offline. Answers are queued and sync when back online.
- Priority: all four equally (beginner ease, power and automation, look and delight, trust and safety).

## Round 19: how to build
- Sequence: vertical slices. The beginner flow end-to-end first (Scout, level pick, chat box, first PR), then automation, then the extras.
- **Workflow for now: plan only.** Write the plan; no building yet.
- Art: hand-built SVG + CSS bees in a realistic style.
- Avoid: cartoonish or childish looks, clutter, a chatbot-only product, and lock-in to one AI vendor.

## Round 20: layout
- Desktop nav: a collapsible sidebar with icons.
- Phone nav: a bottom tab bar (Home, Board, Inbox, Scout, Me).
- Ask Scout: a floating bee button at the bottom right that opens a side-panel chat.
- Density follows the level, and can be changed in settings.

## Round 21: starting a goal
- After you type a goal, Scout shows a plan to approve (bees, time ~ and risk), and you click Start or edit it.
- Scout asks at most 3 quick multiple-choice questions for vague goals.
- Estimates are shown and marked ~ ("~10 min, ~5% of your Claude limit").
- Several goals can run at once, with a queue and a parallel limit (e.g. 3).

## Round 22: small touches
- Empty states: Scout, one sentence and one clear action.
- Sound is off by default; an optional soft buzz plays when a PR is ready.
- Merge celebration: a subtle honey-fill animation in a hex cell.
- A single honey accent; projects get a small hex icon.

## Round 23: admin, docs, community
- Admin: an approved-AI-providers list, the existing one-click updates, and backups to the user's own free cloud (Drive/Dropbox/S3).
- Docs: a Help center inside the app with search and Scout, mirrored on the landing site.
- Community: GitHub Discussions, a Discord server, and an in-app feedback button with a screenshot.
- Announcements: the What's new panel, plus Scout mentions each new feature once.

## Round 24: bees and inspiration
- Bee states: flying means working, resting means waiting and circling means it needs you. Each state also has a text label (honey is the only colour).
- A honeycomb hex cell is one task, and it fills with honey as the task moves to Done.
- Scout is a realistic honeybee (honey highlights, no crown, no cartoon face).
- Inspiration: Linear's speed and keyboard use (so ⌘K and shortcuts after all), Vercel's preview links, Notion's simplicity and Duolingo-style guidance.

## Round 25: learning
- Guidance: both short quests while building and a separate Learn section.
- Pair mode: the user writes code in Monaco while Scout hints and reviews.
- "Explain this" on any file or diff, using the user's own AI.
- Audience: 13+, with a student-friendly tone.

## Round 26: purpose
- Tagline: "Your AI dev team, on your own subscriptions."
- Pains to remove: all of them (babysitting AI tools, paying for many tools, not knowing whether AI code is right, hard setup).
- Success in 6 months: users and stars, PRs merged through Hive, and beginners shipping their first app.
- Deliverable now: a plan doc in the repo plus a summary.

## Round 27: existing pages and gaps
- Existing expert pages: merge where it simplifies (Fuel + Bridges → AI connections) and hide by level.
- Hosted fair-use numbers: decide after measuring the real server.
- Owner's words: "make this website as automated and as easy to use as possible, with the complicated tasks covered cleverly by the website, all features as advanced as possible, and the most premium UI for each part, checking with me that the UI matches my thinking."

## Round 28–32: UI for each part (chosen from layout previews)
- Home: **B**, a build box on top, the live hive on the left and "Needs you" on the right, with recent work below.
- Plan approval: **A**, a plan card with a bee per step, ~time, risk, files, ~% of limit, where it lands, and Edit/Start.
- Run page: **story feed for beginners, hive scene + steps + live preview (tabs Preview·Changes·Log) for experts**.
- Result: **A**, a before/after slider, Scout's plain summary, risk, and Open preview/Changes/Undo/Merge.
- Board: **A**, a hex grid grouped by stage (Idea → Planned → Working → Review → Done) that toggles with Kanban.
- Scout: **both**, the bee button opens a context-aware side panel with suggested questions, and ⌘K opens a spotlight.
- Onboarding: **a full-screen greeting with the level choice, then a setup checklist card on Home**.
- AI connections: **A**, provider cards with fuel gauges, reset time, roles and the Bridge status.
- Phone: **A**, inbox-first with swipeable approval cards and the bottom tab bar.
- Help: **A**, search, topic cards with 30-second clips, glossary, replay tour, feedback, Discord and Ask Scout.
- Automations: **a sentence builder for beginners and a node graph for experts**.
- Projects: **A**, cards with a health hex, host, preview link, tasks, bees, CI rate and merge rule.
- Landing hero: **A**, realistic bees build honeycomb cells that morph into the app UI, with the tagline, Try demo / Self-host and a video.
- Settings: keep the left nav, and add Level, Scout, Notifications and Guardrails.
- Premium feel: motion and micro-interactions, typography and spacing, speed, and depth and materials. All four.

## Round 33: clever automation
- Auto-detect the stack and set up (test/build commands, missing CI, preview config), a secrets wizard, "fix my environment", and connect everything (GitHub App, deploy, DNS) with checks.
- Split big goals into ordered board tasks, self-healing runs (retry with another approach or AI), limit-aware scheduling, and a merge-conflict solver.
- The default automation level follows the user's level: beginners are asked before merge, and experts get auto-merge when green.
