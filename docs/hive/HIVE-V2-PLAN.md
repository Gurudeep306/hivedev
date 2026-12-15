# Hive v2: the plan

Written 15 Dec 2026, from 230 answers given over three question rounds. This replaces
the older plans (FINAL-PLAN, CUTOVER-AND-PHASE-6, REDESIGN, B2–B6) wherever they
disagree. The engine that already works (laptop bridge, run pipeline, CI loop, test
guard, secret scan, ₹0 guard, Scout) is kept underneath. The website on top is rebuilt.

---

## 1. What Hive v2 is

A **free public website** at **hivedev.in** where anyone signs up, connects the AIs they
already pay for (or free tiers), and then **chats with "bees"** that write code in their
GitHub repos, **fully automatically**, while they watch live.

- It feels like **ChatGPT** for chat, **Devin** for watching code being built, and
  **Linear** for the task board (Q20).
- It is built for the **computer first** (Q12). On a phone it is chat-first (Q91), and
  Telegram covers the rest (Q92).
- Users bring their own AI (Q17). Hive is free (Q18). There is a donation button (Q208).
- The code is open source and can be self-hosted with one command (Q209, Q210).

### Names (full bee theme, Q15)

| Thing | Name |
|---|---|
| AI agents | **Bees** (Claude bee, Codex bee, Gemini bee…) (Q61) |
| The assistant that runs everything | **Scout** (Q62) |
| Task board | **Honeycomb** (Q63) |
| Usage dashboard | **Nectar** (Q64) |
| Board columns | Flowers → Buzzing → Tasting → Honey (Q159), and users can add custom columns (Q41) |
| Characters | A **bee family**: Scout plus one bee per AI (Q106) |

The writing style uses bee puns everywhere (Q98). Errors get a playful title and a plain
explanation underneath (Q97).

### Removed (Q10)

Work Orders, Playbooks, and the Inbox/Review Deck are removed as separate pages.

- Work Orders become chat messages and tasks.
- Playbooks become schedules written in plain words (Q145).
- The Inbox becomes the bell, the "Needs you" list in the sidebar and Scout's messages in chat (Q95, Q176).

---

## 2. Look and feel

> **Update after the mockup review:** the user rejected the new dark, rounded,
> colourful mockups. Decision: **keep the design that is live on hivedev.in**
> (warm light theme plus its dark theme, Geist font, the orange Hive "H" logo,
> the honeycomb art). Do not change colours, fonts or the logo. What changes is
> motion and polish: bees fly into the comb and fill cells, the comb glows under
> the mouse and a bee follows it, working bees show running tasks, the logo
> draws itself. Premium and calm, not cartoonish; no bee puns everywhere. The
> table below is kept for history; where it disagrees with this note, this note
> wins. The mockups in `mockups/v2/` are superseded.

| Choice | Answer |
|---|---|
| Theme | **Dark by default** (Q58). **3 colour themes** to pick from in the mockups: golden, amber and a third (Q59, Q103, Q170) |
| Font | **Rounded and friendly**, Nunito-style (Q74), with monospace for code |
| Shapes | **Very rounded** cards and buttons (Q105) |
| Background | Plain dark. The honeycomb pattern appears only on empty areas and the sign-in page (Q104) |
| Mascot | A bee family: cute bees, animated bees at work (Q57, Q106) |
| Animations | Bees fly around running tasks; progress bars fill like honey; a **small** celebration on merge (bees plus a toast); page transitions (Q60, Q83, Q169). Motion is **snappy, about 150 ms** (Q168) |
| Sounds | None (Q84) |
| Density | The user picks roomy or compact (Q73) |
| Detail | Simple by default, with an **Expert toggle** (Q14). Expert mode adds: Code/Terminal open first, model and token details, raw settings, compact layout (Q107) |
| Accessibility | Reduce-motion setting, bigger-text option, keyboard-friendly, high contrast (Q109) |
| AI logos | **Real logos** (Q77) in the AI picker, chat avatars, hex cells and Nectar jars (Q151), drawn as a **bee wearing the logo** (Q152). ⚠ See honest note N1 |
| Languages | English for now; every string is written so it can be translated later (Q166) |
| Browsers | Modern browsers, last 2 versions (Q213) |
| Speed | Feels instant: skeleton loaders, cached pages (Q212) |
| Offline | A banner appears, and messages queue until the connection returns (Q211) |

### Layout on a computer (Q71, Q72, Q94, Q123, Q167)

```
┌──┬──────────┬───────────────────────────────┬─────────────────────┐
│🐝│ Workspace│  [Cmd+K search]   🔔  👥  🍯🍯🍯 │                     │
│  │ + New    ├───────────────────────────────┤  Live panel         │
│◉ │ Needs you│  tab · tab · tab   (chat tabs)│  Steps│Code│Terminal│
│  │ ──────── │                               │       │Preview      │
│◉ │ Chats    │   🐝 bubbles…                  │                     │
│  │ Projects │                               │  (resize, collapse, │
│+ │ Live bees│  ┌──────────────────────────┐ │   pop out, opens    │
│  │          │  │ [bee▾][project▾] 📎 🎙 / │ │   itself on a task) │
│🛡│ ● Laptop │  └──────────────────────────┘ │                     │
│  │ Nectar ▓▓│                               │                     │
└──┴──────────┴───────────────────────────────┴─────────────────────┘
```

**Icon rail** (far left):
- your personal space;
- one icon per workspace, with a dot when something there needs you;
- **+** to create or join a workspace;
- the **admin shield** at the bottom, visible only to the owner (Q167 replaces Q89).

**Sidebar**:
- the "Needs you" list pinned at the top (Q176);
- chat history (folders, pins, search, archive) (Q25, Q114);
- projects;
- live bees;
- a laptop status dot (Q181);
- a small Nectar meter.

**Top bar**: Cmd+K search, bell dropdown (Q122), teammates online (Q121), and small Nectar jars (Q123).

**Live panel**: tabs for Steps, Code, Terminal and Preview (Q78).
- It can be dragged to resize, collapsed, popped out into its own window, and opens by itself when a task starts (Q124).
- The timeline shows **every action** (Q140).
- Code is a **full mini-IDE**: file tree, tabs, search and edit, built on Monaco (Q155).
- You can **type into the terminal** (Q156). This is logged and asks for a step-up sign-in.

**Shortcuts**: Cmd+K, plus a list of all shortcuts on "?" (Q90).

**Phone**: chat first. The sidebar slides in, and the live panel becomes a tab (Q91).

---

## 3. Every feature, by area

### 3.1 Sign-up, sign-in, onboarding (FIRST, Q19)

**Sign-in methods**: Google, GitHub, email + password, passkey (Q16).
- Email verification is required (Q24).
- Recovery: an email reset link, recovery codes, or a code sent via Telegram (Q200).

**Sign-in page**: fully animated, with bees flying behind the form (Q85).

**Sign-up asks for** (Q23, Q163):
- name, role and team size;
- what you want to build;
- which AIs you have (this pre-selects the bee cards).

**Sign-up rules**:
- Joining is by **invite codes**: users can invite friends (Q137).
- Captcha is off (Q207).
- When the server is full, sign-up pauses (Q203).

**Owner**: the first sign-up becomes the site owner. It is **locked to the owner's email**, so nobody else can take it (Q221, Q223). The owner email lives only in the server's settings file, never in the public repo.

**Onboarding**: Scout guides you in chat with big answer buttons (Q21, Q87).
1. **Connect AIs first** (Q22). Bee cards are laid out in a grid like an app store (Q100). You connect them through the laptop app plus API keys (Q29). Free API tiers are offered too (Q30).
2. Connect GitHub.
3. Run a **guided demo task**: a safe first task, such as improving the README (Q164).
4. Take a **tour**: a bee points at each area once (Q165).

**Emails**: welcome, weekly recap, security alerts and invites (Q199). They are sent through **Brevo's free plan** (300/day) (Q226).

### 3.2 Home dashboard (Q175, Q177–Q180)
- A big greeting: "Good morning, <name> 🐝".
- Widgets you can drag to rearrange:
  - the live bees strip;
  - today's honey (tasks merged today, plus your streak);
  - a row of Nectar jars;
  - recent chats and projects.
- Starter ideas are personal when possible (open issues, failing CI) and generic otherwise.
- Scout's morning plan, issue spotting and Nectar tips (Q144).

### 3.3 Chat (Q5, Q6, Q25–Q28, Q75, Q76, Q108, Q111–Q114, Q142, Q153, Q154, Q183–Q197)
- **Bubbles**, each with a bee avatar.
- **Input box**:
  - a bee picker (Scout picks when none is chosen);
  - a project picker;
  - attach and mic buttons;
  - **/ commands**;
  - **@bee, @person, #file, #task, #project**.
- **Chat tabs** across the top. **Branch chat** forks a chat from any message.
- **Organising chats**: date groups, pins, search, folders, auto titles, archive, and export to Markdown or PDF.
- **History** length is the user's choice (Q47).
- **Message actions**: copy, edit, retry; **ask another bee**; make it a task; thumbs up or down.
- **Compare**: split chat sends one message to 2–3 bees; **race mode** has 2 bees build the same task.
- **While a bee thinks**: a buzzing bee plus a collapsible stream of its thoughts.
- **Memory**: project notes and personal memory, both viewable and editable.
- **Code**:
  - syntax highlighting with line numbers;
  - open the file in the side editor;
  - download;
  - a diff view;
  - **Apply** turns the code into a small task, branch and PR (Q141).
- **Files that open inline**:
  - PDF viewer;
  - images, GIFs and video (lightbox, zoom);
  - Word, Excel and PowerPoint;
  - code, JSON tree, CSV table, Markdown.
- **Rich blocks** bees can post: charts, Mermaid diagrams, sortable tables, small forms and buttons.
- **Link cards**: GitHub PR/issue, Figma and website previews. Bees read links. PR cards show live status.
- **When a message turns into a task**: a live hex **task card** appears in the chat, and the reply grows a ticking **step checklist** (Q108, Q191).
- **Screenshots**:
  - taken after every UI change;
  - a before/after slider;
  - phone and desktop widths side by side.
- **Live app preview**: a small card in the chat plus the full view in the live panel.
- **Point and ask**: click an element in the preview and say "make this blue".
- **Clips**: a bee records a short clip of the feature, which is also added to the PR. You can record your own screen.
- **Canvas**: a docs canvas, an HTML/React sandbox, and export to slides or PDF.
- **Voice**: input, plus a hands-free **voice chat mode**.
- **Specs**: drop in a PDF spec and Scout turns it into tasks for you to approve.

### 3.4 Bees at work (Q7, Q8, Q27, Q32–Q40, Q45, Q46, Q118, Q128, Q146, Q171–Q174, Q217)
- **Fully automatic**. A task starts as soon as it is asked for.
- **Which bee does what**: Scout picks, and you can override with role slots (planner, coder, reviewer).
- **Review**: a **second bee always reviews** before merge.
- **Hard stops**, always: tests weakened, secrets, big deletes, database or deploy changes. Bees may run any command in the project.
- **Merge**: to main through a PR. Hive deploys.
- **Undo**: a big Undo button on each task, plus automatic revert when errors appear after a deploy.
- **When you are asked to review**: a plain summary, with the diff one click away (Q96).
- **Tests**: bees **always add tests** (Q118).
- **When a bee runs out of its limit**:
  - Q32 said "ask me" mid-task;
  - Q128 says "switch bee + tell me" when a jar is nearly empty;
  - Rule: when the jar is near empty, switch and tell you. When it runs out mid-task with no other bee available, ask you.
- **Night shift**: queue tasks for night, when limits reset (Q146).
- **Where bees run**: on your laptop (the laptop app, Q34) or in the cloud on **your own GitHub Actions free minutes plus Copilot** (Q33, Q174).
- **Laptop folders**: bees use only folders you chose, and ask before touching any other (Q217).
- **How many at once**: you choose (Q35).
- **App secrets**: stored encrypted in Hive's vault (Q173).
- **New projects** (Q116) can start from:
  - an existing repo;
  - an idea (bees create the repo);
  - a starter kit: **Next.js, Vite+React, Express, FastAPI** (Q229);
  - a zip or folder.
- **Templates**: built-in ones plus your own (Q115).
- **Estimates**: Scout estimates time and Nectar before starting (Q161).
- **Big tasks**: Scout splits them into smaller tasks (Q162).
- **App previews** (Q117): a live preview from the laptop, preview links from Vercel or Netlify, and screenshots.
- **PRs inside Hive** (Q157): a PR list per project, live CI checks, GitHub review comments shown and answerable in Hive, and a merge queue.
- **Stepping in**: you can type to the bee while it works (Q46).

### 3.5 Honeycomb board (Q41–Q44, Q79, Q80, Q125, Q126, Q159–Q162)
- A grid of **hexagon cells**. Each cell shows:
  - the bee's avatar;
  - a progress bar;
  - Nectar used;
  - PR and tests status.
- **Bees move the cells by themselves.** Cells glow when a task needs you.
- **Clicking a cell** opens its chat with the live panel.
- **Tasks come from**: chat, a new-task form, GitHub Issues (two-way sync), or a schedule written in plain words.
- **Views**: filter by bee, project or person; list view; timeline view; saved views.
- **People and comments**: assign tasks to people; comments with @mentions (Q120).
- **Public share link** for a task (Q48, Q147):
  - a story timeline;
  - the diff;
  - an animated **replay**;
  - a "Built with Hive" button.

### 3.6 Nectar (Q31, Q49, Q50, Q81, Q127–Q130, Q148)
- **Honey jars**, one per AI, showing % left and when it resets. Click a jar for its detail page:
  - charts;
  - use per project and per task;
  - ₹ saved.
- **Alerts** at 80%.
- **Streaks.**
- **Weekly recap**, in the app and on Telegram.
- **Public "best bee" leaderboard**, ranked by success rate, speed, cost and thumbs.

### 3.7 Telegram and notifications (Q11, Q53–Q56, Q95, Q149, Q228)
- **Bot: @HiveScoutBot.** It talks as Scout and has buttons (Merge, Stop, Retry).
- **Full control** from Telegram.
- **Events**: task done, needs me, failed or reverted, daily summary.
- **Quiet hours.**
- **Inside the app**: a bell dropdown, the "Needs you" list in the sidebar, Scout's messages in chat, and glowing cells on the board.

### 3.8 Teams (Q65, Q119–Q121)
- **Workspaces** on the icon rail.
- **Roles**: Owner, Admin, Member, Viewer.
- **Team features**: shared chats, presence avatars, shared AI keys, tasks assigned to people, comments.

### 3.9 Projects page (Q99)
- The project's own Honeycomb.
- Deploy status and link.
- Bee settings.
- An activity feed.

### 3.10 Settings and security (Q88, Q133, Q134, Q143)
- **Layout**: a list of sections on the left.
- **Scout's personality**: cheerful, calm or minimal.
- **Security**:
  - active sessions;
  - 2FA and passkeys;
  - a vault view (masked, rotate or delete);
  - an audit log.
- **Your data**: self-serve **export of everything** and **delete account**.

### 3.11 Laptop / desktop app (Q34, Q101, Q214–Q216)
- **Platforms**: Mac, Windows and Linux.
- **Two parts**: a tray icon and a **full Hive window**.
- **The tray** shows:
  - online status and which AIs it found;
  - running bees;
  - pause/resume all;
  - an "Open Hive" button.
- **Install and updates**: download from hivedev.in; it updates itself.

### 3.12 Public side (Q86, Q190, Q202, Q206)
- **Front page**:
  - a hero with a demo video;
  - the live leaderboard;
  - a gallery of shared tasks;
  - features and an FAQ.
- **Showcase pages**: a page per project, plus a personal portfolio page.
- **Writing**: a blog/changelog, and docs that Google can index.
- **Link previews**: nice Open Graph images.
- **Status**: a status page and Telegram uptime alerts.
- **Legal**: simple drafts of the Terms and Privacy pages. The operator is named as "Hive", and the contact is the owner's Gmail, which lives in server settings, not the repo (Q68, Q224, Q225).

### 3.13 Help (Q138)
- Ask Scout.
- Docs pages.
- A feedback button with a screenshot.
- A "What's new" popup.

### 3.14 Owner admin panel (Q66, Q135, Q136, Q201)
- Same look as the app, with sections on the left. Opened from the shield on the rail.
- **People**: the user list with ban.
- **Usage**: every user's usage.
- **Messages and switches**: announcements, feature switches.
- **Server**: health, sign-up controls (open, closed, invite codes, pause when full).
- **Moderation**: of public pages.
- **Log in as a user**: only with that user's consent, and logged.
- **Analytics**: private and self-hosted. Visits, sign-ups and the funnel, with no third-party trackers.

### 3.15 Integrations and API (Q131, Q132)
- **Public API plus webhooks**: **now** (in the first version).
- **Later**:
  - Vercel and Netlify (deploys and previews come earlier, with bees at work);
  - Slack and Discord;
  - Linear and Jira;
  - GitLab and Bitbucket.

### 3.16 Platform (Q203–Q207, Q219–Q221)
- **Database**: **Postgres now** (Q204), on the same Azure VM.
- **Backups**: daily, encrypted, **pushed to a private GitHub repo** (Q205).
- **Abuse protection**: rate limits, plus blocking bad repos (Q207).
- **Code privacy**: users' code is **never stored on Hive's server**. It stays on their laptop and in GitHub (Q67). Hive keeps chat text (as long as the user chooses), task status, screenshots and clips.
- **Moving to v2**: start fresh, and the existing data is wiped (Q219). A backup is taken first.
- **Going live**: each finished piece goes live on hivedev.in as soon as it works (Q220).

---

## 4. Honest notes (things to know before we start)

- **N1 Logos.** The Claude, OpenAI, Gemini and Copilot logos are trademarks.
  - A plain logo used only to say "this is Claude" is usually fine.
  - A **cartoon bee wearing the logo** changes the logo, which brand rules usually forbid.
  - I will build it so the art can be swapped by one setting. If anyone complains, we switch to plain logos in hex badges.
- **N2 Subscriptions** (Claude Pro/Max, ChatGPT Plus) work only through their own apps (Claude Code, Codex) running on the user's laptop. That is why the laptop app matters. A website alone cannot use them.
- **N3 Desktop app.** It is free to build (Tauri). Without paid code-signing (Apple about $99/yr, plus a Windows certificate):
  - macOS and Windows show an "unknown developer" warning on first install;
  - auto-update still works (through GitHub Releases).
- **N4 Google sign-in** needs a free Google Cloud OAuth client. **You** create it; I will give exact steps when that piece is ready (Q227). Until then, GitHub, email and passkey work.
- **N5 Email (Brevo)** needs a free Brevo account and 3 DNS records at BigRock. I will give the steps.
- **N6 Telegram.** You create @HiveScoutBot in BotFather (free, 2 minutes) and paste the token in the admin panel.
- **N7 Server size.**
  - The Azure B1s has 1 GB of RAM. Postgres, Hive and Caddy fit with the 2 GB swap, for a few dozen users.
  - Sign-ups pause when it is full (Q203).
  - Live app previews, screenshots and clips run on the **user's laptop or their GitHub Actions**, not on our server.
- **N8 Voice chat** uses the browser's built-in speech (free). It works best in Chrome and Edge; Safari and Firefox are partial.
- **N9 Office files.** Word, Excel and PowerPoint preview in the browser, but complex PowerPoint layouts can look slightly off.
- **N10 "Hive deploys" (Q39)** needs the user to link Vercel or Netlify (free tiers) per project, or to have a deploy step in GitHub Actions.
- **N11 Typing into the terminal (Q156)** runs real commands. It is limited to the folders you chose, needs a fresh sign-in (step-up) and is logged.
- **N12 Scope.** Everything above is many months of work for one builder. You said "just keep working" (Q232), so I build in the order below, put each piece live the day it works, and keep going.

---

## 5. Build order

Each step is committed, pushed, tested, and **live on hivedev.in** before the next one starts (Q220). The first public version is aimed at **~2 weeks** (Q70) and is phases 1–3.

| # | Phase | What's in it |
|---|---|---|
| **0** | **Design pick** | Mockup page with 3 colour themes (main screen, board, Nectar, sign-in). **You pick one** |
| **1** | **Foundation** | Postgres; workspaces and roles; new design system (theme, rounded font, bee family art, motion); new app shell (icon rail, sidebar, top bar, live panel frame); Cmd+K; density/expert/reduced-motion settings; translatable strings; owner email lock; wipe old data (with a backup) |
| **2** | **Sign-up and onboarding** | Email+password with verification (Brevo), GitHub sign-in, passkeys, recovery codes and reset, Google sign-in (once your OAuth client exists); animated sign-in page; sign-up questions; invite codes; Scout onboarding chat with buttons; bee cards (connect AIs, laptop app pairing, free tiers); guided demo task; bee tour; welcome email |
| **3** | **Chat and live panel** | Everything in 3.3 except voice chat mode and canvas. Includes the live panel (Steps, Code, Terminal, Preview) wired to the existing run engine; screenshots; inline task cards |
| 4 | Bees at work, part 2 | Second-bee review, role slots, race mode, estimates, auto-split, templates, new project from idea/kits/zip, PR list, merge queue, comments sync, night shift, low-Nectar switching, app secrets, Vercel/Netlify, mini-IDE editing, typing into the terminal, clips, point-and-ask |
| 5 | Honeycomb | Hex board, bee columns, custom columns, filters, list and timeline views, saved views, GitHub Issues sync, plain-words schedules, assignees, comments |
| 6 | Nectar | Jars, detail pages, charts, ₹ saved, 80% alerts, streaks, weekly recap, leaderboard |
| 7 | Telegram and notifications | @HiveScoutBot with full control, quiet hours, bell, all emails |
| 8 | Teams | Workspace rail, roles, invites, shared chats, presence, shared keys |
| 9 | Desktop app | Tauri tray app plus full window for Mac, Windows and Linux, auto-update |
| 10 | Public side | Front page, share pages with replay, showcase and portfolio pages, blog, docs, Open Graph images, status page, Terms and Privacy drafts, donations |
| 11 | Owner admin | Everything in 3.14 |
| 12 | API and the rest | Public API and webhooks (started in phase 3), Slack/Discord, Linear/Jira, GitLab/Bitbucket, voice chat mode, canvas, data export and delete, backups to a private GitHub repo, one-command self-host |

### How each piece is checked
- Server and bridge tests pass (never calling real AI or real GitHub).
- Typecheck is clean.
- A browser check with screenshots.
- The live site reports the new commit.
- I tell you exactly what to click to see it.

### What I need from you, and when

| When | What |
|---|---|
| Now | Pick a colour theme from the mockups |
| Phase 2 | Brevo account and DNS records (steps given); Google OAuth client (steps given) |
| Phase 7 | Create @HiveScoutBot in BotFather |
| Phase 12 | A private GitHub repo for backups |
| After the new site is confirmed | Terminate the old AWS EC2 server and release its Elastic IP (from AZURE-GUIDE step 4) |
