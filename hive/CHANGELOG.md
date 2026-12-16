# Changelog

What changed in Hive, newest first. The app shows the same list under **What's new** (bottom of the side menu).
Format: [Keep a Changelog](https://keepachangelog.com/en/1.1.0/). Versions follow [SemVer](https://semver.org).

## [Unreleased]

### Added
- **Ask about any words in an answer.** Select text in an answer and a small bar offers *Ask about this* (the words sit
  above the box as a quote and go with your question), *Explain* (asks at once) and *Copy*. Sent quotes show above your
  message.
- **Chat map.** Long chats get a slim rail on the right with one mark per question; the one you're reading glows honey.
  Hover it to see every question and click to jump there.
- **Sign-in bees never sit still.** The two bees that used to rest on the honey now fly with the swarm (nine in all).
  A bee working a cell fans its wings and dips into the honey, the cell glows under it, and each bee takes its own
  cell, so they spread along the strap. Golden dust drifts up through the honey light.
- **Maths and diagrams in answers.** Formulas are typeset like a textbook (inline and on their own line, readable by
  screen readers), and prices like $5 stay plain text. Flowcharts, sequence diagrams, timelines, mind maps and other
  Mermaid diagrams are drawn in Hive's colours, with Source, Copy and SVG download, and redraw when you switch theme.
  Both load only when an answer has them, so everything else stays as fast.
- **Sign-in bees that follow you.** Move over the honeycomb on the sign-in page and the whole swarm (seven bigger bees)
  leaves its work and circles your cursor; the cells under it and under each bee glow honey and fade softly after you
  pass. Hold still and the bees land around the cursor and fill those cells with honey (with golden sparks); honey away
  from the strap drains back after a few seconds. On a phone, tap the comb. The art now draws in three layers (comb,
  shine, bees), so all of this runs as smoothly as the old single bee. Reduced motion keeps it a still picture.
- **Answers that read like a good page.** Answers now appear at a steady pace instead of in bursts, with a honey caret
  where the AI is writing; finished paragraphs are drawn once, so long answers stay smooth. Headings, lists, quotes,
  tables and links have calmer, editorial styling in Hive's colours.
- **Code blocks, done properly.** Each block shows its language and line count, with Wrap and Copy, and quiet colouring
  (honey keywords, grey comments and strings), drawn by Hive itself rather than a big library.
- **Pictures you add.** Bigger previews in the message box that open full screen. The viewer zooms (wheel, double-click,
  + and −), pans, steps between pictures with ← →, and downloads. **Ask about a part:** drag a box on a picture you sent
  and that part, cut out at full size, is added to your next message. Dropping files shows how many are coming.
- **A better side panel.** Drag its edge to make it wider or narrower (remembered on this device; double-click resets).
  Everything made in the chat sits in tabs. **Changes** compares a version with the one before, line by line.
  **Ask to change** at the bottom makes a new version from your words; select text first to change only that part.
  Web pages can be edited and saved in the Code view, like documents and canvases.
- **Pictures show how they're made.** A picture now appears right in the chat and in the panel, with its real steps:
  prompt written, waiting for a free slot (with the service's own countdown, and Hive retries by itself), painting with a
  live timer, then received with its size and file size. The finished picture sharpens in. Pick Square, Wide or Tall,
  copy the prompt, and Download reuses the picture instead of asking the service again. Hive asks for one picture at a
  time, because the free service allows one every ~45 s.
- **Team up, live.** The Team up panel is now a live board: Plan → Write → Judge → Merge lights up as the job moves,
  every AI on the team gets a card that shows its words as they're written (with a timer and word count), each part
  hands off to the judge with its reason, and the editor's merge streams in at the end.
- **Pick the team.** The arrow on Team up lets you choose who writes (up to 4, each with an optional angle such as "Be
  the skeptic"), who judges and who merges, including your Claude, ChatGPT or Gemini plan accounts. If your judge
  gives no clear pick, the board says so and names who judged instead.
- **Quiz me and flashcards.** In the + menu (or after any answer) Hive can make a quiz: one question at a time,
  keys 1–4 to answer, the reason shown after each pick, then a score with what you missed and buttons to explain your
  mistakes or turn them into flashcards. Flashcards flip, track what you knew, let you re-study the misses, and download
  for Anki as CSV. Your answers are kept on this device.
- **Research mode with Quick, Standard and Deep.** The arrow on the Search button picks how deep to go. Standard plans 3
  searches and reads up to 4 pages; Deep runs 5 searches, reads up to 10 pages, looks for gaps and writes a report with
  sections, a table and key takeaways. Each search and page read shows live in the steps.
- **Rich source cards.** Every source shows its site's logo, title and the exact line from it that the answer used
  (picked from the page's own text, never written by the AI). Hover or focus a citation number to see its source.
- **See how an answer was made.** When an AI reasons before answering (reasoning models on Groq, OpenRouter and others, or
  Claude Code and Codex through your Bridge), its own thinking streams live in a Thinking card with a timer, then folds
  away as "Thought for 12 s". Every answer also lists the real steps behind it: memory used, project notes and files
  searched, web search with how many results, links read, AIs skipped and why, who answered and how long it took, the
  second opinion and anything saved to memory. Hive never writes thoughts of its own; AIs that send none show only the steps.

### Changed
- **Sign-in is simpler.** Google, GitHub, or your email (or username) and password; the Team tab and join codes stay.
  Passkeys are no longer offered at sign-in or pushed anywhere (still optional in Settings → Security, e.g. for locking keys).
- **Sign-in art.** Bees are larger and cast soft shadows that follow how high they fly; golden sparks rise when one fills a
  cell; a honey light travels slowly round the sign-in card.

### Fixed
- **The bottom of the page no longer hides below the screen.** On a laptop the sidebar made the whole page scroll, so
  your name, theme switch and the bottom of the page only showed after scrolling; now the sidebar scrolls by itself with
  its foot pinned. Phones use the visible screen height (`dvh`), so the browser bar never covers the message box.
- **Hive free answered "Invalid model or alias".** Its streaming now refuses a reply-length limit, so Hive no longer sends one there.
- **A free key said "out for now" when only one model was refused.** Hive now picks a big general chat model, and when a
  model is refused (too large for the free tier, used up, retired) it tries the key's next model before giving up.
  The message now says why the AI refused.
- **The "100%" free-limit meter in the chat box was huge on the start screen.** Its font pointed at a name that doesn't exist.
- **The theme flipped between light and dark when you clicked in the side bar.** Every page change re-applied the theme
  saved on your account, undoing the side bar switch. The account theme is now applied once per load, and the switch saves it.
- **Menus under an answer were half hidden** (Turn into, Ask another AI, the + menu in a new chat on phone). Menus now open
  up or down and slide sideways to stay in view. A new check (`scripts/ui-poke.mjs`) opens every menu on every page.
- **On phones the send button could be pushed off the message box.** The AI picker shows just its logo there, and the
  mic and send buttons wrap together on the smallest phones. Scout now moves out of the way of the message box.

### Added
- **Better read-aloud voice.** Uses the most natural free voice your device has.
- **Long documents.** PDFs and Office files up to 50 MB or 500 pages (text files up to 10 MB). A long one stays with the
  chat and is searched in parts for every question, so the AI reads the pages that matter and cites them, like (p. 217).
- **Scheduled asks.** Settings → Chat & AI → Schedules: a question asked daily or weekly at your time; the answer lands in
  a new chat, your Inbox and a push (up to 10).
- **Prompt library.** Library → Prompts: anyone can share a prompt, everyone can use it, admins can hide one.
- **Every model on every key in the chat picker.** Grouped by service, with Free or Paid and what each can do (pictures,
  tools, thinking); paid ones stay locked behind the ₹0 guard. Settings → Chat & AI → *What Auto uses*: **Best possible**
  (the best-scoring free model on each key for the kind of ask) or **Only my picks**.
- **Chat extras.** Branches (asking again or editing a message keeps the old path; ‹ 2/3 › and a Branches list switch
  between them). Share links that expire after 1, 7 or 30 days and can need a password. Export a chat as Markdown, PDF or
  Word. Project notes on a chat folder that every chat in it reads. Read any answer aloud. `/` in the message box lists
  your skills and plugin commands.
- **Scout on every page.** A realistic queen bee, seen from above, perches at the edge of the screen. Drag her to
  any edge and she stays there; Ctrl + . hides her and brings her back. Open her for a chat: explain this page,
  check your limits and AIs, or say what you want. To start a chat, a Team up or a project she shows a plan in
  the thread and acts only after you press OK. Everything she did is in her Log, and each one can be undone for a
  day. Voice: speak instead of typing, and have answers read aloud (the browser's own voice). Tips are rare: at most
  one a day, on a page you haven't seen. All motion stops with reduced motion.
- **Builder: make a site, app or script by chatting.** (Builder in the side menu.)
  - Start four ways: describe it, a template, a GitHub repository, or files and folders from your device.
  - Templates: a website or landing page, a web app with sign-in and a database, an installable app (PWA), and a
    Python script that reads a CSV, with tests.
  - Three panes: files | project chat | preview, code, map and timeline. On a phone, one pane at a time.
  - The live preview runs in a sandbox at desktop, tablet or phone width. Errors on the page show with an "Ask to
    fix" button.
  - Point at things in the chat: type @ to name a file, press Pick and click a part of the page, select lines of
    code, or drop, paste or attach a screenshot.
  - The file tree marks added (A) and changed (M) files, shows who wrote each file (you, the template or an AI's
    logo), ticks files that have a test, and searches names and contents.
  - The map is drawn from the files themselves (what loads, imports or calls what). Click a box to open the file.
  - Each ask starts a task on its own branch; every change is a checkpoint. Keep a task to merge it, drop it to go
    back, or open a pull request on GitHub (one per task, updated when you push again). The timeline shows what
    changed in each checkpoint, line by line, and can go back to any of them.
  - Download the whole project as a zip. Anything that needs a server (the web app's server.js, Python) runs on your
    computer through Bridge or in your free cloud box; the preview says so.
- **Team up: many AIs on one big job.**
  - Press Team up in the chat box, or say yes when Hive offers it for a big ask.
  - A plan splits the job into parts, and 2–3 of your AIs write each part at once.
  - A judge AI picks the best answer for each part and says why. You can change any pick.
  - One AI merges the picks into a single answer in your chat.
  - "Run it all" goes to the end by itself; "Step by step" waits for your OK on the plan and before the merge.
  - It keeps going when you leave, and your Inbox and phone tell you when it's done.
  - A side panel shows a lane for each part, with every vote and the judge's reason ("How it was made").
  - New **Team ups** page: your history, your own model leaderboard from the votes, and saved recipes (splits you can
    reuse).
- **Real logos everywhere.** Each model, maker, provider, plan and agent shows its own logo in a small dark tile:
  - in the model picker, Your models, chat replies, the Models pages, Your AIs, Plans, Fuel, Free limits, Agents and
    admin;
  - the provider appears as a small corner badge;
  - with no known logo, a neat monogram.
- **A bee circles the logo while a model works.** It goes when the answer is done. Turn on "reduce motion" to stop it.
- **Extension, skill and plugin pictures:** their own icon, else their GitHub owner's picture. Hive fetches and keeps
  them, so your browser never calls those sites.
- **Models page** (`/models`, open without signing in):
  - every AI model with a public API or score, read daily from models.dev, OpenRouter, LMArena and Hugging Face;
  - a Hive score (0–100) blended from LMArena and Artificial Analysis, plus coding, reasoning, maths and writing scores;
  - speed measured in Hive's own chats, and prices in ₹ per million tokens with a Free badge;
  - filters, sorting and a column picker.
- **One model** (`/models/<name>`): a scores chart with its rank on each leaderboard, and how to get it (free key,
  cheapest paid, or a plan you have) with "Add to Hive". Also its details and a "Try it" box that opens a new chat
  with it.
- **Compare** up to four models side by side; the best value in each row is marked.
- **Auto picks by task:** for code, maths, writing or a quick question, the free AI that scores best for that kind
  of ask goes first. A key with no fixed model uses its best-scored model.
- **Inbox notes:**
  - a strong new free model, once;
  - a model one of your AIs uses is being retired;
  - the weekly roundup now lists the highest-scored new models.
- **New model picker.** The chat box opens a panel instead of a plain list:
  - Auto on top, then your starred models, grouped by access, maker or strength;
  - each model shows its free limit left (dimmed, with the time it's back, when it's out) and icons for "sees pictures" and "tools";
  - type to search, 1–9 picks, ↑↓ moves.
- **"Your models" in the side bar.** Every model you can use, with a limit ring, a status dot and today's requests.
  The reset time shows on hover. Click one to start a new chat with it. In the folded side bar it's one ring for the
  model Auto picks next.
- **Limits.** Admins can cap how many requests members and viewers make a day and pick which AIs they may use, for
  everyone or one person. Today's count shows next to each person. Admins and the owner are never limited.
- **Announcements.** One message (notice or warning) at the top of every page for everyone, for 1, 3 or 7 days or
  until removed. Each person can hide it.
- **Data retention.** The owner can have old unpinned chats and long-disabled accounts deleted by themselves once a
  day (30 days, 90 days or 1 year), see what is due now, and run it at once. Bans are kept.
- **Admin access.** "Admins must sign in with a passkey": admin tools refuse a password sign-in. It can only be turned
  on from a passkey sign-in, so it can't lock the owner out.
- **Sign out everywhere** for one person, from Manage in People.
- **Audit log:** a kind-of-action menu, click a name to see only them, "Load older", and CSV export up to 1,000 rows.
- **Reports:** usage as CSV by person, day or AI for 7, 30 or 90 days, and a weekly summary in every admin's Inbox.
- **Admin panel in five tabs.** Overview, People, AI & usage, Data & safety and Server, in place of one long page.
  Search still finds a setting in any tab and shows how many match in each. Old links such as /admin#signin open the right tab.
- **New Settings layout.** One column with a search box and tabs on top, like the Admin panel: Account, Security,
  Chat & AI, Appearance, Memory, Scout, Notifications, Your activity and Advanced. Press / to find a setting.
- **Chat & AI settings.** Pick the AI new chats start with, how long answers should be, the language to answer in,
  your own instructions for every chat, web search on by default, and Enter or Ctrl+Enter to send.
- **Appearance.** Dark, Light or System theme (follows your device), chat text size, a wide chat and reduced motion.
- **Privacy policy and terms.** Plain-language pages at /privacy and /terms, linked from the front page: what
  Hive keeps, what it sends to the AI you pick, and that it has no ads, trackers or analytics.
- **Better slides, documents, charts and web pages.** Slides pick a layout from what each slide holds: a section
  break, two columns (split by a line with `|||`), a quote with who said it, or one big number. PowerPoint and PDF keep
  those layouts, and Present shows a clock and the next slide's title. Documents download as real Word files
  (headings, lists, tables and quotes) and have an editor with a formatting bar, shortcuts (Ctrl+B, I, K, S), a word
  count and, in full screen, a live preview beside the text. Charts have a Table view and an SVG download. Web pages
  can be checked at desktop, tablet and phone width, reloaded, and read as numbered code; they still run in a sealed
  box with no network, forms or pop-ups.
- **Sign-up and safety.** Admin panel → Sign-in sets who can join: invite only, open, or open with approval (new
  accounts wait until an admin approves them in People, and admins get an Inbox note). Admins can ban someone with a
  reason; a banned person's email and linked Google or GitHub account can't sign up again. **Continue with GitHub**
  works once the owner registers a free GitHub OAuth app. An optional free bot check (Cloudflare Turnstile) guards
  sign-up once the owner adds its keys. Throwaway-inbox emails are refused (a built-in list plus your own domains),
  and brand-new accounts get a small daily allowance on Hive free (30 messages a day for their first 7 days by
  default); their own AIs are never limited.
- **People & usage.** Admin panel → Usage shows requests per day for the last 30 days (worked and failed), which
  AIs and which people use Hive most, and everyone's last visit, connected AIs and Bridges. It shows counts only,
  never what anyone asked. A **Needs attention** list under the status strip points to what to fix: someone whose
  requests keep failing, an AI that fails often, a missing or untested backup, a catalog that couldn't be read,
  keys about to end and accounts nobody has used for 60 days.
- **Extensions.** A new Extensions page (G E) for tools, skills and plugins, open source first. Tools are MCP servers
  from the official MCP Registry; skills are `SKILL.md` packs; plugins come from open plugin marketplaces, and Hive
  installs the tools and skills inside them (and lists the parts it leaves out). Every card says in a plain sentence
  what that one does, gives an example request to try, shows what it touches (your computer, an online service, a
  key) and has its own small honeycomb mark. Install just for you; keys are sealed in your vault. Your Bridge starts a
  tool once to list its tools for you to approve; if the list ever changes, Hive leaves that tool out and asks again.
  Approved tools go to your agents in every new session. Type `/name` in a chat to use a skill. Versions are pinned,
  and safe updates (same way of running, no new keys) install themselves. Admins can install one for everyone or
  block one for everyone.
- **Catalogs that say what's new.** Hive now also reads Agent Skills (folders with a `SKILL.md`, the open
  agentskills.io format) from open-source GitHub repositories, starting with anthropics/skills; each skill is checked
  (a lowercase name that matches its folder, a description) and keeps its own licence text. Hive remembers when it
  first saw every provider, model, extension and skill, and marks those from the last 14 days "New": in the Add source
  list, in model lists (Try and Settings) and in a "New this week" card on Your AIs. Once a week, people who used Hive
  this month get one Inbox note when new free models or free sources appeared. Admin panel → Catalogs shows each
  catalog's source, size, freshness, errors and what's new, with "Check now" for one or all.
- **Several keys per AI, a team pool and reminders.** Keep as many labelled keys for one provider as you like and pick
  any of them in chat. Share a key with your teams from its Settings: teammates can chat with it (they never see the
  key), Auto uses it after their own, its caps and the ₹0 guard stay yours, and Hive records who asked. Leaving a team
  takes your keys out of its pool; locked or paid-without-a-cap keys can't be shared. A team's page lists its shared
  AIs; Your AIs shows "Shared with you". Set a key's end date and Hive reminds you in the Inbox a week and a day before,
  then stops using it; allowances at 80% and 100% also go to the Inbox. A "Start free" card adds OpenRouter, Groq,
  Gemini or Cerebras in about a minute each.
- **Files and pictures in chat.** Add PDFs (read in your browser, up to 80 pages), Word, PowerPoint and Excel files,
  text and code, or up to 4 pictures, by the + menu, drag and drop or paste. Pictures go to an AI that can see them;
  Auto tries those first, and an AI that can't see says so. Pictures stay private to you.
- **Links you paste are read** (web pages and YouTube transcripts) and shown as cards above the answer.
- **Study mode.** Turn on Study in the chat box (or start from the new Study page, G U): Scout teaches one step at a
  time and asks you a question. A strip shows the topic and step, with quick replies (hint, another way, next step,
  quiz me, summary). The Study page lists every topic with its progress, to continue, finish or remove.
- **A new sign-in page.** A strap of glossy honey runs across the comb, lit from behind; bees land on its edge and top
  up half-full cells, which stay full, and one bee follows your pointer. The form sits on a card with a Personal | Team
  switch: Continue with Google (it says who turns it on when it is off), passkey, then password with show/hide and a
  Caps Lock warning. Team finds your team by its address and shows its ways in; "Have a join code?" lets you join with
  Google or a new account. On a phone the honey becomes a short banner above the form.
- **Teams.** Make a team with a name and its own sign-in address (it tells you while you type whether the address is
  free). A team's page shows its people and roles, the join code with copy, new code and turn off, the sign-in link,
  a Google domain for company accounts (Hive admins), rename, leave and hold-to-delete. Teams is in the side menu (G T).
- **Sign-in settings.** Admin panel → Sign-in turns on Continue with Google with your own free Google client: a
  four-step guide with the exact origin and redirect address to copy. Settings → Account can connect and disconnect
  Google accounts.
- **A one-page Admin panel** at /admin. One column: a live status strip (server, disk, people, ₹0 guard, version), a
  sticky bar of sections that follows your scroll, and a search that narrows the page (press /). Each section loads
  as you reach it. Old /settings/… admin links open the right section.
- **A foldable side menu.** Fold it into a slim rail of icons (the button by the logo, or press [); the page you're on
  sits on a lit honey hex. Hover the rail to peek the full menu over the page. It remembers your choice.
- **A new front page.** It opens on the chat: a live example window where an answer streams in and a chart opens
  beside it, a grid of what Hive does (each with a small working preview), Build side by side with a sample run, and
  plain answers to common questions.
- **A calmer, more finished look everywhere.** Quiet sans labels instead of capital monospace, lit cards, cleaner
  tables and tags, and one name for the AIs page ("Your AIs"). The honeycomb is faint and edge-lit, with real bees that
  fly in, fill a cell with a soft glow and let it fade. Empty pages show a bee filling its cells once; bars fill as a
  page opens; the loader is a hex filling with honey. The Library shows real previews of mind maps, plans, boards and
  comparisons.
- **Account limits.** Each plan account on Your AIs shows its own limits (for example "5-hour limit · 62% · resets
  in 2 h 14 min"), read from the official program's output. When an account runs out in a chat, the chat says which
  limit, when it resets, and offers your other accounts with one click. Hive never switches accounts by itself.
- **A calmer chat.** The chat opens on a clean start screen with no example prompts. The message box glows once
  when you focus it, attached files show as cards with their type and size, you can drop files anywhere on the chat,
  Backspace in an empty box removes the last file, and a "Jump to latest" button appears when you scroll up.
- **Lit honeycomb.** Every hexagon (the resting comb, the front-page comb, set-up steps) uses lit, bevelled cells
  with real honey shading instead of flat shapes.
- **Show-me guides.** Every set-up flow (cloud box, plan accounts, API keys, pairing a computer, the GitHub App, cloud
  box set-up) has a small box that plays real recordings of each step, with a pointer showing every click and the step
  written under it. Click it to open it large, zoom up to 200% and step through. Steps on other companies' sites show a
  link there until their recording is added.
- **Cloud box.** One click makes a free GitHub Codespace in your own GitHub account. It runs your Hive Bridge with the
  official Claude Code and Codex programs, so your plan accounts answer with your laptop off. It sleeps when idle, and
  a chat that picks one of its accounts wakes it ("Waking your cloud box…", up to ~2 minutes). You can wake it, put it
  to sleep, pair it again or delete it on Your AIs. The owner turns cloud boxes on once in Settings → GitHub.
- **Chat.** Hive opens on a normal chat with any AI you connected. Auto tries your free sources first and moves on
  when one is out (it tells you which answered), and a free no-key model answers when nothing is connected yet.
- **The side panel.** Slides build one by one, then show a thumbnail strip, a big view, present mode and PowerPoint
  and PDF downloads. Documents come as PDF, Word or Markdown and can be edited in place. Charts can switch between bar,
  line, area and pie, with PNG and CSV downloads. Pictures come from a free picture service, with more versions on
  request. Web pages run live in a sandbox. Everything keeps its versions (v1, v2…).
- Past chats in the side menu (search, pin, rename, delete). The coding Hive is under **Build**.

### Fixed
- The Admin panel no longer runs wider than a phone screen.

## [0.1.0] - 2026-12-15

The first public release of the new Hive: your own AI subscriptions and free models, working as one hive, on a
server you own.

### Added
- **Sign-in and people.** Passkeys, a password if you want one, recovery codes and a fresh check (step-up) before
  anything sensitive. Owner, admin, member and viewer roles; invite links; optional open sign-up.
- **Keyring and Fuel.** Keys are sealed per person, and can be locked behind a passkey. A catalogue of free and paid
  sources, each with a terms card. Fuel shows real usage and limits. The **₹0 guard** is on by default: nothing that
  costs money runs unless the owner allows it, and then only with a monthly cap per source.
- **Bridge.** Runs your own coding agents (Claude Code, Codex, Copilot CLI, Antigravity, Cursor or any ACP agent) on
  your own machine, only in folders you add and only with programs you allow. Pair it with a code; it reconnects
  itself. An exam checks each agent before it leads.
- **Work Orders and runs.** Write what you want, sign it, and a run plans, builds, checks, reviews and opens a pull
  request on your GitHub App. CI loop, test guard, secret gate, dependency check, Review Deck, receipts and a deploy
  watch. Playbooks repeat work on a schedule.
- **Inbox, Home and Scout.** Everything that needs you in one Inbox; Home's morning edition; Scout, a one-message
  agent that starts, schedules and stops runs and asks you before a merge.
- **Search or ask** (⌘K / Ctrl K) across projects, Work Orders, runs, decisions, Playbooks and Inbox.
- **Phone.** Install it as an app, with push notifications and quiet hours.
- **Control Room** (Admin panel). Server health, hosting reminder, ₹0 guard, encrypted nightly backups with a monthly
  restore test, a recovery kit, the audit log with filters, dates and CSV export, terms cards, the GitHub App and its
  addresses, and a version card (running vs newest).
- **People in the Control Room.** See and end anyone's sessions, export their data as JSON (secrets left out), and
  delete them with their work handed to someone you choose.
- **Break-glass.** One button signs everyone else out, stops and pauses runs, and revokes pairing codes, the backup
  pull token and other people's push subscriptions. Resume when it's safe.
- **Install anywhere.** One-command installer for Ubuntu with HTTPS and self-update with rollback, Azure scripts, a
  Docker image and `docker-compose.yml`, and the Bridge as an npm package (`@hivedev/bridge`).
- **User guide and a live demo.** A guide in `hive/docs`, and a demo that runs in the browser with sample data recorded
  from a real Hive (GitHub Pages).
- **What's new** at the bottom of the side menu.

### Security
- Isolation tests on every route, a secret scan, and a written security review (`docs/hive/SECURITY-REVIEW.md`).
- Tests never call real AI providers or real GitHub.

[Unreleased]: https://github.com/gurudeep306/hivedev/compare/v0.1.0...HEAD
[0.1.0]: https://github.com/gurudeep306/hivedev/releases/tag/v0.1.0
