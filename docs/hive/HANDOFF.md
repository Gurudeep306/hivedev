# Handoff: continue "make the features final"

Read this first in a new session. Branch: `claude/youthful-darwin-wijb7u` (push only there, no PR unless asked).
Plan being followed: `docs/hive/FEATURES-FINAL-PLAN.md` (finishes part B of `docs/hive/CUTOVER-AND-PHASE-6-PLAN.md`).

## Done so far
- Scout steps 1–5: done and live.
- B1: done. `docs/hive/SECURITY-REVIEW.md` is written.
- B2, server side: done and tested (server 127/127, bridge 54/54).
  - **Break-glass** (`POST /api/admin/break-glass`, owner + step-up) does all of this:
    - signs everyone else out and disconnects their Bridges;
    - pauses runs (`runs.paused`) and cancels the active ones;
    - deletes pairing codes, the backup pull token and other people's push subscriptions;
    - returns counts.
  - `POST /api/admin/resume` needs step-up and lifts the pause.
  - **The pause is enforced** in `engine.create`, which returns 409 `runs_paused`; Playbooks and Scout respect it too.
  - **Version check:** `GET /api/admin/version` returns `{running, newest:{sha,at,message}, state: current|pending|failed|unknown|unmanaged, branch, repo, startedAt}`.
    - `deploy/setup.sh` now sets `HIVE_REPO`, `HIVE_BRANCH` and `HIVE_ROOT` in the unit.
  - **People:**
    - `GET /api/admin/users/:id/sessions` lists a person's sessions.
    - `DELETE /api/admin/users/:id/sessions/:sid` ends one (step-up).
    - `GET /api/admin/users/:id/export` gives a JSON export with secrets marked `[not exported]` (step-up).
    - `DELETE /api/admin/users/:id` with body `{handTo}` hands the person's work to someone else, then deletes them (step-up). The heir can't be a viewer, disabled, or the same person; nobody can delete the owner.
  - **Audit log:** takes `?from=YYYY-MM-DD&to=YYYY-MM-DD`.
  - **Restore test:** when the monthly restore test fails, each owner gets an Inbox card.
  - **Tests:** `apps/server/test/people.test.ts` (new) and the break-glass test in `control.test.ts`.
- Personal names are scrubbed from the tests: the default test username is `owner`.

- B2, web UI: done (Control.tsx). UI audit: 0 blocking across 120 page views. Checked in dark, light and at phone width.
  - **Members:** each person you may manage gets a "Manage" dialog. It lists their signed-in devices, each with a Sign out button, and has an Export button (step-up first). It also has a Delete button: a hand-over picker (active members, admins and the owner; never viewers or disabled people), confirmed by typing their username, and it shows the moved counts afterwards.
  - **Overview:** a Version card shows the running and newest short sha, a state pill and the newest commit message.
  - **Server (Instance):** after break-glass, a card shows the counts it returned. Resume handles step-up through api().
  - **Audit log:** from/to date inputs.
- CI: fixed the bridge typecheck error that made `hive-ci` fail on 81bc994 and 9d1b2cc.

- B3: done.
  - `hive/Dockerfile`: one image holding the server, the web app and the Bridge file. It runs as a non-root user, keeps its data in `/data`, has a health check, and takes `HIVE_COMMIT` as a build arg.
  - `hive/docker-compose.yml`: the `hive` service, plus an optional `https` profile with Caddy.
  - `hive/deploy/test/docker.sh` builds the image and checks it end to end: 11/11 pass here. Run it with `CA_FILE=/root/.ccr/ca-bundle.crt` in a cloud container (start `dockerd` first).
  - `.github/workflows/hive-image.yml` runs on a `v*` tag: an amd64 smoke test, then an amd64+arm64 push to `ghcr.io/<owner>/hive` using GITHUB_TOKEN. actionlint is clean.
  - The Bridge npm package `@hivedev/bridge` is ready to publish: the bin is `hive-bridge`, it has no runtime dependencies (bundled), and it includes a README and an Apache-2.0 LICENSE. `test/package.test.ts` covers it, and `npm pack` plus a global install was tried here.

- B5: done.
  - LICENSE files: AGPL-3.0 (the official text) in `apps/server` and `apps/web`, Apache-2.0 in `apps/bridge` and `packages/tokens`. There's no root LICENSE because the root also holds the old v1 code.
  - New files: root `README.md` (the repo layout), `hive/README.md`, `CONTRIBUTING.md`, `SECURITY.md`, `CODE_OF_CONDUCT.md` (Contributor Covenant 2.1; reports go through GitHub's private reporting) and `CHANGELOG.md`.
  - **What's new:** a button above the person card in the side menu, with a honey marker until the newest release has been opened. The dialog lists the releases from `apps/web/src/whatsnew.ts`.
  - **CI budgets:** `hive/scripts/budgets.mjs` runs in hive-ci after the build. Limits: web JS 200 KB gz (measured 172.5), CSS 27 KB gz (22.9), Bridge 1100 KB (937). It also checks that the release notes match CHANGELOG and the package versions. The image workflow fails over 500 MB (measured ~424 MB).
  - A missing run now shows a proper page with an h1, which clears the last 2 UI-audit warnings.
  - Links to GitHub files use the branch `claude/youthful-darwin-wijb7u`, because `main` has no `hive/` yet. Move them to `main` after a merge (grep for `youthful-darwin`).

- B4: done.
  - **User guide** in `hive/docs/`: install, first steps, work, keys and cost, and running your Hive.
  - **Static demo:** `VITE_DEMO=1 pnpm --filter @hivedev/web build` → `apps/web/dist-demo`. It uses a hash router and relative paths, no live stream and no service worker, and shows a "Demo · sample data" pill.
    - `api()` answers from `src/demo/fixtures.json`. Changes are refused with a toast. Normal builds drop the replay code and its data entirely.
    - The fixtures are recorded from a real Hive. `apps/bridge/scripts/demo-seed.ts` starts the real server, the real Bridge, the fake agents, a fake GitHub and a fake model (no internet), with 3 runs (merged, waiting at merge, asking a question), a Playbook, a tested backup and 4 people. `apps/web/scripts/demo-record.mjs` then crawls every page and saves the GET answers, and refuses to write anything that looks like a secret.
    - A crawl of every page and detail page, served under `/hivedev/`, had 0 JavaScript errors and 0 failed requests, on desktop and phone.
  - `.github/workflows/hive-pages.yml` publishes the demo to GitHub Pages. hive-ci also builds the demo.

- UI audit against the seeded Hive (real runs, keys, ledger): fixed what only shows up with data. Light-theme copper is now `oklch(0.54 0.15 50)` (≥ 4.6:1 on every light surface), the agent streams and the Fuel ledger are keyboard-reachable regions, the run stream's text is back on the type scale, and the small links and buttons have bigger hit targets. Now 0 blocking, 0 warnings across 120 page views.
  - Run the audit with data: start `apps/bridge/scripts/demo-seed.ts`, then `HIVE_RUN=<a run id> HIVE_URL=http://localhost:4500 HIVE_USER=owner HIVE_PASS=demo-password-123 node scripts/ui-audit.mjs`.

- Run page fixes: the steps list no longer overflows its card (it shared `.timeline` with the fuel chart, so it is now `.steps-tl`), and the event stream scrolls itself instead of the page.
- **Vision Q&A done.** The owner answered ~125 questions (`VISION-QA.md`). The plan built from them is in `VISION-PLAN.md`: 8 vertical-slice phases, with phase 1 being the beginner path with Scout. The owner asked for **plan only for now**; don't build until they approve. Each UI part needs their sign-off (layout, then screenshots).

## Next, in order
0. Wait for the owner to approve `VISION-PLAN.md`, then start phase 1.
1. **Final check.**
   - All test suites, the UI audit and the crawl.
   - Confirm the live site: `/api/health` on hivedev.in should show the pushed commit about 5 minutes after the push.
   - Screenshots of every page, and a report to the user.

## Rules (from the user)
- Plan before working. Commit and push after each finished piece.
- Spend ₹0 apart from existing subscriptions; the ₹0 guard stays on.
- Never put the user's name or email in the repo.
- Tests never call real AI or real GitHub.
- No model names in commits or code.
- Every number shown must be real, or marked "~".
- UI: keep the Hive logo and Geist fonts, dark by default, honey as the only accent, realistic bees.

## Local testing
- Server tests: `cd hive/apps/server && npx vitest run`.
- Bridge tests: `cd hive/apps/bridge && npx vitest run`.
- `hive/deploy/test/*.sh` needs Docker, so it won't run in a cloud container without Docker.
- UI audit: `HIVE_URL=http://localhost:4100 HIVE_USER=owner HIVE_PASS=… node apps/web/scripts/ui-audit.mjs`, run against a built server seeded with an owner account.

## For the user

**Recording the guide steps on other sites** (GitHub, claude.ai, Groq, …). These need your own accounts, so they
can't be recorded here. On your computer, in the `hive/` folder, after `pnpm install`:

    node apps/web/scripts/record-outside.mjs --list      # which steps, which are done
    node apps/web/scripts/record-outside.mjs             # record them all (or --only=gh-authorize,key-groq)

It asks for your GitHub login, name and emails (kept in memory only) and hides them, avatars, email/password boxes
and anything key-like before recording. A browser opens on each step: get there, press Enter, do it, press Enter. Watch
each clip, then commit `apps/web/public/guides/`. Hive's own steps are re-recorded with
`node apps/web/scripts/record-guides.mjs` against the demo (`pnpm --filter @hivedev/bridge exec tsx scripts/demo-seed.ts`).
- Turn on GitHub Pages: Settings → Pages → Source "GitHub Actions". Then Settings → Environments → github-pages → allow the branch `claude/youthful-darwin-wijb7u` (by default only `main` may deploy). The demo then lives at https://gurudeep306.github.io/hivedev/.
- Turn on private vulnerability reporting (repo Settings → Code security → Private vulnerability reporting). SECURITY.md and CODE_OF_CONDUCT.md send reports there.
- Publish the Bridge (needs your free npm account, plus a free npm organisation called `hivedev` for the `@hivedev` scope, or rename the package):
  `cd hive/apps/bridge && npm login && npm publish`
- First Docker image: `git tag v0.1.0 && git push origin v0.1.0`. GitHub Actions builds the image and publishes it as a package. Make the package public once in GitHub → Packages.
- Turn on cloud boxes: on GitHub, go to Settings → Developer settings → OAuth Apps → New OAuth App. Use homepage `https://hivedev.in` and callback `https://hivedev.in/api/box/github/callback`. Register it, generate a client secret, and paste the ID and secret in Hive → Settings → GitHub → Cloud boxes. The repository is this one (owner/hivedev); the branch must contain `.devcontainer/hive-box/`.
- Release the AWS Elastic IP 13.50.86.2 and terminate the EC2 instance.
- Enter your hosting provider in Admin → Server.

## Chat-first pivot (15 Dec 2026)
- The owner changed direction: Hive is now a normal AI chat first, with the coding Hive as **Build**. The answers are in `CHAT-QA.md` and the plan in `CHAT-PLAN.md`.
- The VISION-PLAN phase 1 code was dropped. It is kept only as the local git tag `phase1-dropped` and was never pushed.
- **Slice 1, chat and side panel:**
  - Server: `src/chat/chat.ts` (Auto routing, streaming, the `HOUSE` free no-key model, which the setting `chat.house=false` turns off) and `src/routes/chats.ts` (`/api/chats…`, `/api/chat/sources`, `/api/previews` and the sandboxed `/preview/:token`). Migration `0008_chat`. Tests are in `test/chat.test.ts`.
  - Web: `pages/Chat.tsx` (`/` and `/c/:id`), plus `chat/` (artifacts parser, Markdown, Panel, ChatList) and `styles/chat.css`. The old Home moved to `/build`.
  - Demo: `bridge/scripts/demo-chat.ts` streams canned answers, so the demo never reaches the internet.
- **Slice 1** is pushed and live on hivedev.in (355b960). The UI audit showed 0 blocking and 0 warnings.
- **Slice 2** (pushed as work in progress, audit **not run yet**):
  - Server, all tested (138 server tests pass):
    - web search with sources (`src/chat/search.ts`): your own Tavily or Brave key, then DuckDuckGo lite, then Wikipedia;
    - memory: `<remember>` tags, the setting `memory.<uid>`, and `/api/memory`;
    - full-text chat search: `/api/chats?q=`;
    - folders: `chats.folder`;
    - share links: `/api/chats/:id/share` and the public `/api/shared/:token`;
    - library: `/api/library`;
    - migration `0009_chat_share`.
  - Web: Search toggle and source cards in the chat, a "Memory updated" note, the Share dialog, `pages/Library.tsx` (`/library`), `pages/Memory.tsx` (`/settings/memory`), `pages/Shared.tsx` (`/s/:token`, public), folders and search in the sidebar, and a Web search group in Keyring.
  - Demo: canned search and memory answers in `bridge/scripts/demo-chat.ts`.

- **Slice 2 audited** (ba7e8f7): Library and Memory are in the UI audit. Fixes: the Share button no longer covers the text, Library tabs scroll on phones, and the chat's source cards are `.cites` (they used to clash with Fuel's `.sources`). The demo was re-recorded.
- **Slice 3: unique tricks** (built, tested, audited with 0 blocking and 0 warnings):
  - Server (`src/chat/chat.ts`, `src/routes/chats.ts`, 4 new tests in `test/chat.test.ts`, 142 server tests pass):
    - `mode: 'all'` asks up to 4 AIs at once. It streams `cands`/`cdelta`/`cdone` and saves `meta.candidates`. `POST /api/chats/:id/messages/:mid/pick {index}` makes the chosen answer the reply.
    - Automatic second opinion: `needsCheck()` decides whether a question is about facts, code or maths, and another AI checks the answer (events `checking`/`check`, saved as `meta.check`). It is skipped when the user asked for something to be made, and turned off with `check: false`.
    - Swarm: automatic when `isBigJob()` (words like "complete" or "detailed" plus "plan", "report" or "guide"), or forced with `mode: 'swarm'`. A planner splits the job into 3–6 parts, the bees write them in parallel round-robin across AIs (`swarm` events), then one AI merges them, streamed. Saved as `meta.swarm`.
    - Radar: `GET /api/chat/radar` lists every source in Auto order, with the % left on its tightest meter, the refill time, today's requests and `next`.
  - Web: `chat/Tricks.tsx` (VoteCards, CheckNote, SwarmHive with a live comb and real bees, RadarMeter, useRadar), `pages/Radar.tsx` (`/radar`, "Free limits" in the sidebar, shortcut G M). The + menu gains "Ask every AI" and "Swarm" chips. Each answer has a "Turn into" menu (slides, document, chart, web page, picture).
  - The demo has canned vote, second-opinion and swarm chats (`bridge/scripts/demo-chat.ts`; the bees write slowly enough to watch).
  - Not done yet: the "ask me before switching AI" remembered choice from Round 9 (Auto still switches and says so), and the "merged best answer" from Round 7.

## Premium pass and account limits (15 Dec 2026)
- Research notes and the rules now in use: `docs/hive/research/premium-ui.md` (motion curves, press scale .97, no
  loops over 5 s, composer patterns). The easing tokens changed to `cubic-bezier(.23,1,.32,1)` and
  `cubic-bezier(.77,0,.175,1)`.
- Hexagons use the shared SVG gradients `hx-honey`, `hx-face`, `hx-edge` and `hx-shine` from `BeeDefs` (`ui/Bees.tsx`).
  `RestingBee` is now a lit 7-cell cluster with no drawn bee.
- Chat: no example prompts, file cards, drop zone, Jump to latest, one-time focus sweep. The side panel CSS moved to
  `styles/panel.css` (loaded with the lazy Panel) to keep first-load CSS under 30 KB.
- Limits: the Bridge parses Claude Code `rate_limit_event` and Codex `rate_limits` lines plus the limit error text
  (`readLimitLine`, `limitFromError` in `apps/bridge/src/plans.ts`) and stores them in `accounts/<id>/limits.json`.
  The server keeps them on `bridge_plans` (migration `0012_plan_limits`). A failed plan ask with a fresh hit sends the
  chat event `{t:'limit', label, resetsAt, switchTo}`. Tests: `bridge/test/limits.test.ts`, `plans-e2e.test.ts`,
  `server/test/plan-limits.test.ts`. The fake program takes `HIVE_FAKE_USED` (0–1; 1 means used up).

## Final premium pass (15 Dec 2026)
- Front page rewritten for the chat (`pages/Welcome.tsx` + `styles/welcome.css`, lazy-loaded so it never counts
  against first-load CSS). `HoneyLight` in `ui/Bees.tsx` replaces `LiveHive` everywhere (front page, sign-in, Build).
- The owner liked the bees filling cells but found bright honey too much: keep the comb faint and edge-lit; filled
  cells fade back. Rules are in `DESIGN-SYSTEM.md` ("Premium pass").
- "Keyring" is called "Your AIs" in the UI (route is still `/keyring`).

## Sign-in, teams, one-page admin, folding menu (15 Dec 2026)
- Sign-in (`pages/SignIn.tsx`, `ui/Art.tsx`, `ui/HoneyStrap.tsx`, `styles/auth.css`): the owner liked the old diagonal
  honey **strap** and asked for it back, premium. `HoneyStrap` is its own component (glossy cells, wax caps, glow,
  light sweep, bees topping up half-full cells, pointer bee). Personal | Team switch, Google (G mark; when off it says
  who turns it on), passkey, password; Team finds a team by address (`/api/teams/lookup/:slug` answers
  `{found:false}` for unknown addresses, not a 404); join codes. `?error=` codes are in `src/signin-errors.ts`.
- Teams (`pages/Teams.tsx`, `styles/teams.css`): `/teams` and `/teams/:slug`. The demo seeds team `acme` (4 people,
  domain acme.design) and `platform`.
- The owner disliked the two-column admin inside Settings: the **Admin panel is now one page at `/admin`**
  (`pages/Admin.tsx`, `styles/admin.css`), composed of the section components in `Control.tsx` plus
  `SignInSettings.tsx`. Old `/settings/<admin tab>` and `/control/<tab>` addresses redirect to `/admin#section`.
- The side menu folds into an icon rail with a honey-hex active marker and hover-peek (`ui/Shell.tsx`, end of
  `hive.css`). Shortcut `[`.
- Budgets: all-chunks JS 460 KB and all CSS 50 KB (first load unchanged: 200 KB JS, 30 KB CSS).
- Owner to do: create the Google OAuth client (Admin panel → Sign-in walks through it), then try Settings → Account →
  Connect Google.

## Build-all, part 1: files, pictures, links, study (15 Dec 2026)
- Plan for the rest: `docs/hive/BUILD-ALL-PLAN.md` (8 parts, in order). The owner asked for everything finished first.
- Pictures: table `chat_files` (migration 0014), `POST /api/chats/:id/send` takes `images` (base64, 4 max, first bytes
  checked), `GET /api/chat-files/:id` (owner only). `canSee()` in `chat/chat.ts` guesses from the model name; Auto
  sorts seeing AIs first; a blind AI gets the names and `meta.blind`. Tests: `test/chat-pictures.test.ts`.
- Files are read in the browser (`web/src/chat/files.ts`): pdf.js for PDFs, a tiny zip reader (DecompressionStream)
  for docx/pptx/xlsx, pictures shrunk to 1600 px.
- Study web: the Study toggle, `StudyStrip` and `LinkCards` in `pages/Chat.tsx`, `pages/Study.tsx` + `styles/study.css`.
  `/?study=1&ask=…` starts a study chat. Demo: three study chats and a picture chat (`bridge/scripts/demo-comb.jpg`).

## Build-all, part 2: several keys, team pool, reminders (15 Dec 2026)
- Table `key_shares` and `ledger.by_user_id` (migration 0015). `providers/pool.ts`: `cantShare` (memberships, locked
  keys, and keys that can cost money without a monthly cap), `sharedWith`, `sharesOf`, `poolOf`. `sourcesFor` adds
  shared keys after your own (`askedBy`, `sharedBy` on the source); the ledger row's `userId` is the key's owner and
  `byUserId` is who asked. Routes: `PUT /api/keyring/:id/shares {teamIds}`, `GET /api/keyring/shared`; team pages get
  `pool`; removing or leaving a member deletes their shares in that team. `GET /api/teams` now includes `id`.
- Reminders: `record()` in `providers/fuel.ts` sends 80% and 100% to the Inbox; `expiryReminders()` (hourly job) at
  7 days, 1 day and expiry, once each (stored in `fuel_alerts` with meter `expiry`). Expired keys are skipped by chat.
- Tests: `test/key-pool.test.ts`.

## Build-all, part 3: catalogs, skills, what's new (15 Dec 2026)
- `catalogs.seen` (migration 0016): first-seen time per id (0 = there on the first fetch). `recent(hive, id, days)`
  lists ids first seen lately; `newModels(hive, providerId)` marks models. `NEW_DAYS` = 14.
- New catalog `skills`: GitHub tree API (`git/trees/HEAD?recursive=1`, unauthenticated, 1 call per repo) plus raw
  `SKILL.md` files; `parseSkill`/`frontmatter` check the agentskills.io rules. Repos: `SKILL_REPOS` plus `skillRepos`
  in `hive/catalog/hive.json` (max 10). `allowed-tools` is stored as a request only.
- `catalog/news.ts`: `whatsNew()` (`GET /api/catalog/whats-new?days=`), `weeklyNote()` in the hourly job (once per ISO
  week, setting `news.week`, only to people with a session seen in 30 days, only if free models or free sources are new).
- Routes: `GET /api/catalog/skills`; `/api/catalog` providers and `/api/keyring/:id/models` carry `new`.
- Web: Admin → Catalogs (`pages/AdminCatalogs.tsx`), "New this week" card and New tags on Your AIs, `.tag.new`.
- Demo: `bridge/scripts/demo-catalogs.ts` answers the catalog URLs and adds entries on "day 2".
- Fix: `.adm` and `.adm-sec` use `minmax(0, 1fr)` columns; before, Admin sections were wider than a phone screen.

## Next session: do this first
1. Check that `curl https://hivedev.in/api/health` shows the latest commit.
2. Slice 4 from `CHAT-PLAN.md`:
   - a canvas in the side panel (mind maps, planning, mood boards, comparing answers side by side, which can reuse the vote cards);
   - study mode (step-by-step explaining that asks you questions, summaries, progress tracking);
   - custom bees (name, instructions, AI and files) with a public gallery.
3. Then slices 5–7: voice, daily tasks set up from chat and delivery, the team office, then the landing page and sign-up.
4. For every new page: add it to `APP` in `web/scripts/ui-audit.mjs` and to the `PAGES` list in `demo-record.mjs`, run the audit until it shows 0 blocking, re-record the demo, push, then send screenshots in dark, light and phone.

## Build-all, part 4: extensions (16 Dec 2026)
- Plan: `docs/hive/EXTENSIONS-PLAN.md`. Tables `extension_installs` (userId null = for everyone), `extension_blocks`,
  `extension_approvals` (migration 0017). Types `InstallSpec`, `McpServerSpec`, `SkillDoc` in `db/schema.ts`.
- New catalog `plugins` (`catalog/sync.ts`): `.claude-plugin/marketplace.json` of `PLUGIN_MARKETS` (plus
  `pluginMarkets` in `hive/catalog/hive.json`); `pluginSource()` resolves `./path`, `git-subdir`, `url`, `github`.
- `extensions/ext.ts`: `plainLine` / `tryAsking` / `touches` (each card's own words), `toolSpec` (pinned `npx -y
  pkg@v`, `uvx pkg==v`, `docker run --rm -i --read-only …`), `skillSpec`, `pluginSpec` (.mcp.json, plugin.json,
  `skills/*/SKILL.md`, `commands/*.md`; `${CLAUDE_PLUGIN_ROOT}` servers, hooks, LSP and agents are listed as skipped),
  keys in the vault as item `extension:<installId>`, `mcpFor` (only approved servers with their required keys),
  `noteSessionTools` / `toolsChanged` (Inbox note), `skillsFor` (chat `/name`), `updateTools` (daily, after catalogs).
- Routes `routes/extensions.ts`: `GET /api/extensions?kind&q&only&offset`, `/installed`, `POST /install`,
  `PATCH|DELETE /:id`, `POST /:id/update|check|approve`; admin `GET /api/admin/extensions`,
  `PUT|DELETE /api/admin/extensions/block` (DELETE takes `?kind&ref`).
- Bridge: `src/mcp.ts` (`probe` stdio/http, `toolsHash`, `forSession` with a 24 h cache; only npx/uvx/docker are
  started); `session.start` takes `mcp` and returns `mcp` (seen hashes); new command `mcp.probe`.
  `AgentHost.newSession(…, mcpServers)` and `mcpCaps`. Test stand-in: `bridge/test/fake-mcp.mjs`.
- Web: `pages/Extensions.tsx` + `styles/extensions.css` (`CombPrint` fingerprint), nav item under AI, G E, palette.
  Demo: `demo-catalogs.ts` answers the plugin marketplace and plugin files; the seed installs and blocks a few.
- Tests: `server/test/extensions.test.ts`, `bridge/test/mcp.test.ts`, plugins in `catalogs.test.ts`.

## Build-all, part 5: people and usage (16 Dec 2026)
- `GET /api/admin/usage?days=7..90` (`routes/usage.ts`, admin only). From `ledger`, grouped by whole UTC days and by
  `coalesce(by_user_id, user_id)` (who asked). Returns `perDay`, `byAi`, `byPerson`, `people` (last seen = latest
  session or request, AIs = keyring entries, Bridges not revoked) and `attention` (high/mid/low with the section to
  open). Counts only: no prompt, note or model text leaves this route (the test checks it).
- Attention rules: a person with 5+ requests this week and 25%+ failed; an AI with 10+ requests and 20%+ failed; no
  backup in 2 days or none restore-tested; a catalog with an error; keys ending within 7 days; accounts unused 60 days.
- Web: `pages/AdminUsage.tsx` (`UsageSection`, `Attention`), styles at the end of `styles/admin.css` (`.us-*`).
  Section `usage` in `Admin.tsx`; `Attention` sits under the status strip and hides when empty. The daily chart is
  HTML columns (honey worked, copper failed, 2 px gap) with a tooltip, keyboard focus and a Table view.
- Demo seed adds 30 days of ledger rows for owner, dev, meera (failing lately) and sam.
- Test: `server/test/usage.test.ts`.

## Build-all, part 6: sign-up and safety (16 Dec 2026)
- Plan: `docs/hive/SIGNUP-SAFETY-PLAN.md`. Migration 0018: `users.pending_at`, `banned_at`, `ban_reason`;
  identity provider and challenge kind gain `github`.
- `auth/safety.ts`: `signupMode` (setting `signup.mode`, old `signup.open` still read), `THROWAWAY` + admin extras
  (`signup.safety`), `bannedEmail`, `emailProblem`, Turnstile keys sealed with the instance key and `checkHuman`
  (`hive.fetch` to siteverify), `houseCap` (Hive free daily cap for new accounts; Hive free calls now go to the ledger
  as provider `house`). `auth/pending.ts`: `markPending` (disabled + Inbox note to admins), `offMessage`.
- `auth/github-signin.ts` + `routes/signin.ts`: both Google and GitHub end in one `finish()` (link, sign in, team join,
  new account under the mode, ban, throwaway and bot-check rules). The bot check runs at `/start?human=token`.
- Routes: `PATCH /api/admin/signup {mode}`, `PUT|DELETE /api/admin/signin/github|turnstile`,
  `PUT /api/admin/signin/safety`, `POST /api/admin/users/:id/approve|decline|ban|unban`. CSP allows Cloudflare only
  when Turnstile keys exist.
- Web: `SignInSettings.tsx` (mode, Google, GitHub, bot check, new accounts), People shows the waiting list and Ban,
  `ui/Turnstile.tsx`, GitHub buttons on sign-in/sign-up and in Settings, request-sent screens.
- Demo: approval mode with Riya waiting, Sam banned, GitHub sign-in on with demo keys.
- Test: `server/test/safety.test.ts` (fake GitHub and Turnstile).

## Build-all, part 7: artifact upgrades (17 Dec 2026)
- Slides: `slidesOf` in `web/src/chat/artifacts.ts` gives each slide a `layout` (title, section, bullets, columns,
  quote, stat), detected from content or a `Layout:` line. `SlideCard`, the PowerPoint export and the PDF print all
  follow it. Presenter overlay `.sv-pres` (clock + next title). The chat system prompt explains the layouts.
- Documents: `web/src/chat/docx.ts` builds a real .docx with the `docx` package (MIT, lazy-loaded). `DocView` edit mode
  has a toolbar (`mdWrap`), shortcuts, a word count and a split live preview in full screen.
- Charts: Table view (uses `.tbl`) and SVG download. Web pages: Desktop/Tablet/Phone widths, Reload, numbered code.
  The `/preview/` CSP is now `sandbox allow-scripts allow-modals` with `connect-src 'none'` and `form-action 'none'`
  (tested in `server/test/chat.test.ts`).
- CSS budget: all pages sit at the 50 KB line; duplicate rules were merged and dead ones pruned to make room.
- Demo: the slides chat shows every layout; a Pomodoro web-page chat was added.

## Build-all, part 8: final check (15 Dec 2026)
- `bash hive/scripts/ci-local.sh`: all passed (same checks as GitHub; 182+ server tests, bridge, tokens, budgets).
- UI audit against the demo: 188 page views, 0 blocking, 0 warnings. The audit's theme script now tolerates sandboxed
  frames (web-page previews have no storage).
- Crawl (every internal link, signed out and signed in as the owner): 5 public pages and 74 app pages, no broken links,
  no server errors, no console errors.
- Screenshots of every page in dark, light and phone: `shots/final/` (not committed).
- Live site: hivedev.in runs d3e9f1e (Part 7), answers on every public page over HTTPS with HSTS, CSP and frame-deny headers, and updates
  itself from this branch within ~5 minutes of a green push.
- Still owner-only: Google OAuth client, GitHub OAuth app (also for GitHub sign-in), Turnstile keys, GitHub Pages and
  private vulnerability reporting, npm publish of the Bridge and tag v0.1.0, releasing the old AWS Elastic IP and
  instance, the hosting provider in Admin → Server, and the outside-site clips.

## Settings and Admin restructure

- **Settings** (`web/src/pages/Settings.tsx`): one column with a search box and a tab row (Account, Security, Chat & AI,
  Appearance, Memory, Scout, Notifications, Your activity, Advanced). The old side menu is gone.
  - Security lives at `/settings/security`. Old `/settings?google=…|github=linked|recovered` links redirect there.
  - Chat & AI preferences are saved per person on the server (`chat.prefs.<uid>`, `GET/PUT /api/chat/prefs`) and added
    to the system prompt in `chat/chat.ts`. They are deleted along with the user.
  - Appearance: the theme (Dark, Light or System, saved on the account), plus text size, width and motion (saved per
    device in localStorage `hive-look`, applied before paint by `public/theme.js`).
- **Admin** (`web/src/pages/Admin.tsx`): five tabs (`GROUPS`). Each section has a `group`. A `#hash` names either a tab
  or a section; a section opens its tab and scrolls to it.

## Admin policies

- `server/src/lib/policy.ts` holds limits, the announcement, passkey-only, retention and the weekly summary. Each is a
  row in `settings`: `admin.limits`, `admin.announce`, `admin.passkeyOnly`, `admin.retention`, `admin.weekly`.
- Routes are in `server/src/routes/admin-policy.ts`, tested in `test/admin-policy.test.ts`.
- Limits:
  - the daily cap is checked in `POST /api/chats/:id/send` (429 `daily_limit`);
  - the AI allow-list filters `sourcesFor` (ids: provider, `house`, `plan:<program>`).
- Passkey-only is checked in `requireRole` for admin and above (owner may also use a recovery code).
- Retention and the weekly summary run from the hourly job; each does its work at most once a day or week.
- Account deletion is shared: `server/src/lib/erase.ts` (Admin → Delete and retention).
- Web: `web/src/pages/AdminPolicy.tsx`; the announcement banner is `Announcement` in `ui/Shell.tsx`.

## Models plan, part 1: picker and "Your models"

- The plan and the owner's answers are in `docs/hive/MODELS-SCOUT-PLAN.md`. Build it in that order.
- `GET /api/chat/models` returns, for each model: access, maker, strengths, whether it sees pictures or uses tools,
  context, % left, reset time, today's use, status and star. `PUT /api/chat/stars` saves stars (`chat.stars.<uid>`).
- Web: `web/src/chat/Models.tsx` has `ModelPicker` (chat box) and `ModelsPanel` (side bar). They share one list
  (`useModels`). `/?ai=<id>` starts a new chat with that model.
- The all-CSS budget is now 64 KB (the owner chose this); first load stays 30 KB.

## Models plan, part 2: the Models page

- New catalogs (Admin → Catalogs shows each one's errors), all read daily:
  - `or-models`: OpenRouter's full list, with prices, abilities and the Artificial Analysis index in `benchmarks`;
  - `arena`: LMArena on Hugging Face, through the free dataset viewer's `/filter` API. Categories: overall, coding,
    maths, hard prompts, writing, web dev and vision;
  - `hf`: the top 1,000 Hugging Face downloads;
  - `rates`: US$ to ₹ from open.er-api.com.
- `server/src/catalog/world.ts` joins them by `modelKey()` (lowercase, no provider prefix, no effort level, no date).
  - Each category's rating is scaled 0–100.
  - Hive score = the mean of LMArena overall and the AA index, each scaled; with only one of them it's marked `~`.
  - Speed comes from the ledger: output tokens ÷ latency over the last 30 days, needing at least 3 answers.
  - The list is cached; it's rebuilt when a catalog changes or new ledger rows arrive (at most once a minute).
- Routes in `routes/models.ts` (public, rate-limited):
  - `GET /api/models` (filters, sort, paging);
  - `GET /api/models/m/:key`; signed in, the answer adds `yours` and `have`;
  - `GET /api/models/compare?keys=`.
- Auto: `taskOf()` sorts the free keyed sources by `taskScore()` for that kind of ask; `chatModel` prefers a
  scored model.
- Inbox: `strongFreeNote` and `retiringNote` in `catalog/news.js`, run hourly; `weeklyNote` links to `/models`.
- Web: `pages/Models.tsx` (list, `ModelPage`, `Compare`, `PublicModels` frame for signed-out visitors),
  `styles/models.css`. `/keyring?add=<provider>` opens the add form; `/?q=` fills the chat box.
- The demo (`apps/bridge/scripts/demo-catalogs.ts`) serves a sample leaderboard, downloads and rate.

## Models plan, part 3: logos everywhere and the working bee

- Logos: `apps/web/public/logos/*.svg`, from the LobeHub icon set (MIT). `LICENSE` is in the same folder.
  - They're served from Hive itself, so no visitor's browser calls another site.
  - Colour files use a fixed light tone in place of `currentColor`, because the tile is always dark.
- `ui/Logo.tsx`:
  - `logoId(...names)` maps a model, maker, provider or plan name to a file. The `RULES` regex list is checked in order.
  - `<Logo of=[…] size badge working src label />` draws a dark tile.
    - One-colour logos are drawn with a mask (the `MONO` set).
    - With no known logo it shows a monogram; `house` shows the Hive mark.
    - `badge` adds the provider's logo in the corner.
    - `src` uses a picture and falls back to the monogram if it fails to load.
  - `working`: a bee circles the tile while that model works, with a soft honey ring. Both stop with reduced motion.
- CSS classes are `.lgo` and `.lg-*` in `hive.css`. Don't use `.lg`: it's the large-button size.
- Where logos are used:
  - chat: the model picker, Your models, the live "working" row (with the bee) and each reply's footer;
  - Models: list, detail (40 px), compare and the paid-route rows;
  - Your AIs: entries, Start free, catalog, shared keys;
  - Plans, Fuel, Free limits, Agents and the admin provider table;
  - Extensions: cards and the Manage dialog. While installing, the bee circles the card's logo.
- Extension and plugin pictures come through `GET /api/extensions/icon?kind=&ref=` (signed in, rate-limited).
  - Source: the extension's own icon (MCP registry `icons[0]`), else its GitHub owner's avatar.
  - Fetching: `extensions/icon.ts` uses `checkUrl` on every hop, https only and picture types only.
  - Limits and safety: at most 200 KB, and SVGs with scripts or event handlers are refused.
  - Cache: kept in memory for 7 days, and a miss for 1 day.
  - No picture: the route answers 204, so the page shows the monogram with no console error.
  - In the list, `pic` holds the route's address; the raw icon address is never sent to the browser.

## Models plan, part 4: Team up

- Table `team_ups` (migration `0019_team_ups.sql`). `parts` is JSON: each part has its candidates (`cands`), the pick
  and who picked it (judge, you or only), and the judge's reason.
- `server/src/chat/teamup.ts` `TeamRunner` (`hive.team`) runs on the server, not in the request:
  - planning (`PLAN_PROMPT`; one part `The whole answer` when the job doesn't split);
  - running: `votersFor(n)` gives 3 voters, or fewer when you have fewer AIs. They are rotated per part, best-scored
    first (`taskScore`);
  - judging: `JUDGE_PROMPT` asks for `{"pick","why"}`, read by `readPick`. If no judge answers, the longest answer is
    kept and the panel says so;
  - merging: the result is saved as an assistant message with `meta.mode = 'teamup'` and `meta.teamup`. Changing a
    pick after the end merges again into the same message.
  - "Step by step" stops in `plan` and in `review`. `approve`, `pick`, `retry` and `stop` move it on.
  - At most 3 running per person. A restart marks running ones `failed` with a note.
  - `tell()` sends an Inbox notice with a link to `/c/<chat>?team=<id>`, plus a push.
- Plan accounts never vote (same rule as Auto). Paid keys vote only when the ₹0 guard allows them, as in `sourcesFor`.
- Routes (`routes/teamups.ts`, signed in):
  - `POST /api/teamups` (applies the daily cap);
  - `GET /api/teamups`, `/board` and `/recipes`;
  - `/:id` with `approve`, `pick`, `retry` and `stop`;
  - recipes (stored in settings, `teamup.recipes.<uid>`, 50 max).
- Web:
  - `chat/TeamPanel.tsx` (lazy, with `styles/teamup.css`) sits in the side-panel slot and polls every 1.2 s while
    running;
  - in `pages/Chat.tsx`: a Team up toggle, and the "big job" offer (`isBig`, which matches the server's `isBigJob`);
  - the chat now sends `mode: 'single'` unless you chose otherwise, so the old automatic swarm doesn't run from the
    web app;
  - `pages/TeamUps.tsx` at `/team-ups`.
- Demo: two seeded Team ups (`tu_demo_done`, `tu_demo_review`) plus a recipe. The demo judge answers in JSON.

## Models plan, part 5: Builder

- Tables `builds`, `build_files`, `build_tasks`, `build_checkpoints`, `build_messages` (migration `0020_builder.sql`).
  A checkpoint keeps the whole project as JSON (`files`); the newest 60 are kept, plus every task's starting point.
- `server/src/build/builder.ts` `Builder` (`hive.builder`):
  - `BUILD_PROMPT` asks for whole files between `=== FILE: path ===` and `=== END ===`, and `=== DELETE: path ===`.
    `readEdits` reads them (strips a stray code fence) and `cleanPath` refuses absolute paths, `..` and odd names.
  - `ask()` runs in the background (one at a time per project); `liveOf()` holds the text being written, which the web
    app polls. The best-scored coder goes first; with a screenshot, AIs that can see.
  - Tasks: the first ask (or edit) opens a task with branch `hive/<n>-<slug>` and `baseId` = the newest checkpoint.
    `keep` closes it; `drop` restores `baseId`; `marks()` compares the files with `baseId`.
  - `pullRequest()` commits the task's changed files to its branch through the Git data API
    (`GitHub.commitFiles`: tree, commit, ref) and opens one pull request; later pushes update the same branch.
  - `importRepo()` reads text files from a repository the GitHub App can reach (300 files, 2 MB, no build output).
  - `bundle()` inlines a page's CSS, scripts and small pictures, and adds a small script for Pick (element picking),
    page links and error reports (`postMessage` to the parent, checked against the iframe's window).
- Limits: 300 files, 400 KB a file, 2 MB a project.
- Previews moved to `lib/previews.ts` (shared by chat artifacts and the Builder). Builder previews are served from
  `/preview/b/<token>`, whose sandbox also allows forms (`form-action 'none'` still blocks sending them anywhere);
  chat previews keep the stricter sandbox.
- Templates: `server/src/build/templates.ts` (site, app, pwa, python), all plain files with no build step.
- Routes (`routes/builds.ts`, your own projects only): `GET/POST /api/builds`, `/templates`, `/:id` (GET, PATCH,
  DELETE), `/:id/files` (PUT), `/ask`, `/stop`, `/restore`, `/checkpoints/:cid`, `/keep`, `/drop`, `/pr`, `/preview`.
- Web: `pages/Builder.tsx` (`/make`) and `build/Workspace.tsx` (`/make/:id`, full height like the chat) with
  `build/Panes.tsx` (preview, code, map, timeline) and `build/lib.ts` (map graph, test ticks, line diff, highlighter,
  zip). `?view=code|map|timeline&file=path` opens a pane directly. Styles: `styles/builder.css` (lazy).
- Demo: three projects; "Crumb & Co. bakery" has an open task with two AI changes and is linked to `acme/docs`. The
  demo AI answers builder asks with whole files. The demo now reports the model it was asked for.

## Models plan, part 6: Scout on every page
- **Web:** `apps/web/src/scout/`. `Dock.tsx` is the perched bee plus the chat panel; it is lazy-loaded by `ui/Shell.tsx`
  900 ms after the page loads. `Queen.tsx` is the top-down queen (SVG). `pages.ts` holds the hand-written
  "Explain this page" text. Styles: `styles/scout.css` (lazy).
  - Position, hidden, tips, voice and the "seen pages" list live in localStorage (`hive.scout.*`).
  - `#scout` in a URL opens the panel; the UI audit uses `/library#scout`.
  - A chat Scout starts opens `/c/<id>?q=…&send=1`; `pages/Chat.tsx` sends that question once.
- **Server:** `src/scout/helper.ts`.
  - `planFor(text)` reads the ask by rules (no AI): explain, limits, open, chat, teamup or build.
  - `Helper.run` does it after your OK; `Helper.undo` takes it back within a day.
  - Each action is logged in the `scout_actions` table (migration `0021_scout_actions.sql`).
  - Routes in `routes/scout.ts`: `POST /api/scout/plan`, `POST /api/scout/do` (members and up),
    `GET /api/scout/log`, `POST /api/scout/log/:id/undo`.
  - Test: `test/scout-helper.test.ts`.
- The older Scout (runs agent on Build → Overview) is unchanged.
- **Budget:** all CSS is ~62.6 / 64 KB gzipped. The next parts need room: trim older page styles first.
- **Next (owner's round 4):** every model of every connected key in the chat picker, grouped by service;
  Auto setting "Best possible" or "Only my picks". Then chat extras.

## Full-site checks, all models, chat extras (part 7)
- **Check 1, menus and layout:** `apps/web/scripts/ui-poke.mjs` signs in on desktop and phone, opens every menu trigger on
  every APP page and every chat, and fails on a pop-up cut by the screen or a scroll box. Run it like the audit
  (same `HIVE_*` env). `useMenu()` in `ui/kit.tsx` gives a menu open/close, Escape, outside click and the flip/shift.
- **Theme bug:** `main.tsx` applied `me.user.theme` in the root loader, which runs on every navigation. Now once per load.
- **All models:** a picker id is `<entry id>~<model id>` (`MODEL_SEP` in `chat/chat.ts`). `resolvePick` checks the key
  really lists the model; `keyModels` caches a key's list for 10 min. `/api/chat/models` returns the key's own row and then
  every other model on it (`of`, `thinks`, `locked`). Pref `auto: 'best' | 'picks'` (default best).
- **Branches:** table `chat_branches` (migration `0023_chat_branches.sql`). `ChatService.fork/branches/switchTo`. Retry now
  forks the old answer instead of deleting it. Routes: `GET /api/chats/:id/branches`,
  `POST /api/chats/:id/messages/:mid/fork`, `POST /api/chats/:id/branches/:bid/switch`.
- **Share links:** `share_expires_at`, `share_pass_hash` on `chats` (migration `0022_share_expiry.sql`). The reader sends
  the password in `x-share-password`.
- **Project notes:** settings key `chat.notes.<user>.<folder>`; `GET/PUT /api/chat/folders/:folder/notes`.
- **Skills menu:** `GET /api/chat/skills`.
- **Scheduled asks** (`chat/schedule.ts`, table `scheduled_asks`, job every 60 s, 10 per person): answer goes to a new chat, Inbox and push.
- **Prompt library** (`routes/prompts.ts`, Library → Prompts): members publish (20/hour), admins hide, authors delete.
- **Long documents** (`chat/docs.ts`, table `chat_docs`): files past 60k characters are sent as `docs`, cut into ~1,400-character
  parts by `[Page n]` marks, and searched (BM25) on every turn; the top parts (~14k characters) go in the system prompt with
  their pages, and the AI is told to cite them. Up to 5 per chat, 3 per message, 6M characters each. Browser reads up to 500 pages.
- **Voice:** read aloud uses the best free voice on the device (neural/natural first). No AI voice: the only one on a supported key is paid (Groq, ~$22 per million characters), which the ₹0 rule rules out. Round 3 is complete.
- **Budget:** all CSS ~63.3 / 64 KB gzipped: new screens must reuse existing classes.

## Chat overhaul, part 1: real thinking and steps

- Server `chat/chat.ts`: `stream()` reads `delta.reasoning_content` / `reasoning` / `thinking` and a leading `<think>` block
  (`thinkSplitter`), returns `ChatResult.thinking`. New stream events `think` and `step`; `meta.thinking {text, ms}` and
  `meta.steps [{k, label, ms}]` are stored with each answer (steps are only things Hive really did).
- Bridge `plans.ts` `readAskLine` returns `think` for Claude Code `thinking_delta`, Codex `reasoning` items and Antigravity
  thought lines; `link.ts` sends them as `text` events with `thought: true`; `askPlan` routes them to `onThink`.
- Web `chat/Thinking.tsx`: the Thinking card (live sheen and clock, step timeline, reasoning with a honey rule).
- Tests: `server/test/thinking.test.ts`, bridge `limits.test.ts`. The demo AI streams a short reasoning for chat questions.
- The owner raised the all-pages CSS budget to 72 KB for the chat overhaul (first load stays 30 KB).
- Next parts: deep research, study quiz/flashcards, Team up board, pictures draft→full, answer look + attachments + panel.
  After the chat: sign-in bees that all follow the cursor and light the cells under it (owner asked).

## Chat overhaul, part 2: research and source cards

- Server `chat/research.ts`: `research()` (plan queries with the user's free AIs → `webSearch` per query, two at a time →
  `merge` → `readLink` best pages → deep: one gap round), `researchPrompt` (BM25 passages per page via docs.ts), and
  `quotes()` (the source sentence with the most word overlap with the answer's sentences citing [n]; none if under 3 words).
  `send()` takes `research: 'quick'|'standard'|'deep'`; meta keeps `research` and `sources[].quote`. Plain web search gets quotes too.
- `GET /api/favicon?host=` fetches from DuckDuckGo's icon service (cached a day, 64 KB max, image types only), else a letter SVG.
- Web: depth menu on Search (`DEPTH` in Chat.tsx), `Sources`/`SourceCard`/`Fav`, citation popover in `Body` (portal).
- Demo: research prompts, `DEMO_PAGES`, demo lookup is public. Tests: `server/test/research.test.ts`.

## Chat overhaul, part 3: quiz and flashcards

- Server: tools `quiz` and `cards` (SYSTEM formats + TOOL_HINT in chat.ts). The AI answers with one ```quiz
  (`{title, questions:[{q, choices, answer, why}]}`) or ```cards (`{title, cards:[{front, back}]}`) JSON block.
- Web: `artifacts.ts` gives them `play` segments (not panel kinds; `Tool = Kind | PlayKind`). `chat/Play.tsx` (lazy) renders
  `Quiz` and `Cards` inline; picks are saved in localStorage `hive.play.<key>`. Results buttons send follow-ups via `onAsk`.
  Styles in `styles/play.css`.
- Demo answers in demo-chat.ts (`QUIZ`, `CARDS`). Test: `server/test/play.test.ts`.

## Chat overhaul, part 4: Team up live board and team picker

- Server: `team_ups.team` (migration 0027) holds the picked team `{id, role: writer|judge|editor, focus?}[]`; `cleanTeam()`
  caps it (4 writers, one judge, one editor). `drive()` resolves members with `resolvePick` (plan accounts allowed when
  picked); writers write every part with "Your angle on this team: …"; the judge and editor go first in their lists.
  Writers' and the editor's text streams into `cands[k].text` / `merge.text`, saved at most every 350 ms (`soon()`).
  `judge.missed` names your judge when another one had to judge.
- Web: `chat/TeamPick.tsx` (lazy, in the Team up split button; saved in localStorage `hive.team.members`), TeamPanel board
  (`tu-flow` stages, `tu-card` + `Feed`, `tu-hand` hand-offs, `tu-editor`), polling at 700 ms while running.
- Tests: `server/test/teamup.test.ts` ("you pick the team…").

## Chat overhaul, part 5: pictures

- Web `chat/pictures.ts`: one queue for the free picture service (1 picture / ~45 s per network). Fetches with `fetch()`
  (CORS ok), reads 402/429 "Retry after Ns" or `Retry-After`, waits and retries (≤6), keeps the blob + object URL per
  `shape:seed:prompt`, remembers the last success in localStorage `hive.pic.last`. `usePicture(req, ask)` and `useClock`.
- Panel `ImageView`: shapes Square/Wide/Tall, live stage (timer / countdown), real steps, prompt card, versions strip
  from the cache (no extra requests). Keyed by `art.key:done` so the seed uses the whole prompt. Chat `PicCard` shows the
  same picture inline. Seed = `seedOf(prompt)`, so the chat and panel share one request.
- Not done: a true "small draft, then full" needs two pictures, which the free tier spaces 45 s apart. It needs a picture
  key (e.g. a Pollinations key on the server); left for the owner set-ups.

## Chat overhaul, part 6: answers, attachments and the panel

- Streaming: `chat/stream.ts` — `useSmooth(text, on)` reveals the live text at ~1/8 of the backlog per frame on word
  boundaries (off with reduced motion); `blocks()` splits Markdown at blank lines outside fences; `closeOpen()` closes an
  open fence, bold or code span in the block being written; `headingMap()` keeps heading levels the same across blocks.
  `StreamMarkdown` in `Markdown.tsx` memoizes finished blocks (`.md-b`, `display: contents`); caret on `.md-live`.
- Code: `chat/code.ts` (lazy, with `styles/code.css`) — `highlight()` is a small tokenizer (comments, strings, numbers,
  keywords, calls; diff lines); `decorate()` wraps each `<pre>` in `figure.md-code` with a header (language, lines, Wrap,
  Copy). Not `.code`: that name is a global style in hive.css.
- Maths and diagrams (the owner asked for them and for a bigger budget, 16 Dec 2026):
  - `chat/mathmark.ts` (a marked extension, always loaded, tiny) marks `$…$`, `\(…\)`, `$$…$$` and `\[…\]` as
    `span.math` / `div.math-block` with `data-tex`. Prices stay text: TeX between dollars may not start or end with a
    space and the closing `$` may not be followed by a digit; code spans and `\$` are left alone.
  - `chat/maths.ts` (lazy) typesets with KaTeX (HTML + MathML, `trust: false`); a formula that fails shows as mono text.
    Styles: `styles/math.css` plus KaTeX's CSS. KaTeX is pinned to Mermaid's version (0.18) so there is one copy.
  - `chat/diagrams.ts` (lazy) draws ```` ```mermaid ```` blocks in a `figure.md-diagram` card (kind, Source, Copy, SVG),
    with `securityLevel: 'strict'`, Hive's colours (oklch tokens turned into rgb through a 1-px canvas, as Mermaid can't
    read oklch) and a redraw when the theme changes. While the block is still streaming it shows "Drawing diagram…"
    (`pre.dg-wait`, in chat.css). Wide diagrams keep a readable width on phones and scroll in their card.
  - `vite.config.ts` leaves out Mermaid's optional ELK layout (~450 KB gz; a diagram asking for it shows its source)
    and never inlines fonts as data: URLs (the CSP's `font-src 'self'` blocks them).
  - Budget: `scripts/budgets.mjs` measures everything reached only through `maths-*.js` / `diagrams-*.js` as one
    on-demand group ("web maths & diagrams", ~1056 KB gz today for all diagram kinds, limit 1200 KB). One flowchart
    loads only its own chunks. First load and the app-chunk limits are unchanged.
  - The demo answers "Explain compound interest with a formula and a diagram" (chat 17); the audit view is `chat-maths`
    (`HIVE_MATHS`). Maths glyphs are exempt from the audit's type-scale rule (TeX sizes scripts at 70%), not the 11 px floor.
- Pictures: `chat/Viewer.tsx` (lazy, a `<dialog>`; styles at the end of panel.css). "Ask about a part" crops on a canvas
  from the natural size and returns a `PicFile` via `picFrom()` (files.ts). Only for sent pictures (same-origin
  `/api/chat-files/…`).
- Panel: tabs = the latest artifact of each kind; width in `--ap-w` on `.chat`, saved in localStorage `hive.panelWidth`
  (380 px to chat width − 480); `lineDiff()` (LCS, 1,500 lines) for **Changes**; the ask bar sends "Change the … (version
  n): … Reply with the whole updated … block." with `tool = kind`; the chat bubble hides that last line. HtmlView has
  Edit/Save in Code view (uses the same `onSave` as documents).
- Demo: `CODE` and `DOC_V2` answers in demo-chat.ts (for code blocks and the Changes view).

## Sign-in bees: the swarm follows the pointer

- `ui/HoneyStrap.tsx`: 7 bees (`fly`), size 2.5. Modes per bee: `work` (fill the strap's edge, as before), `swarm` (rings
  around the pointer, radius 54/80/106, each bee eases at its own rate so far ones trail), `land` (pointer still for
  650 ms: fly to the nearest unfilled, unclaimed cell within 150), `perch` (fills it, rests, rejoins). Touch: a tap acts
  as a still pointer for 4.2 s. Listeners are on `.art` (the brand and claim cover the comb).
- Light: per-cell value eased up in ~70 ms and down over ~700 ms (pointer radius 92, bee radius 30), drawn by a pool of
  56 `.lit` polygons that move to lit cells; opacity quantized to 1/40 to skip writes.
- Fills off the strap (`k < EDGE`) drain after 14 s (`.hy-pour.drain`), then can be filled again.
- Speed: three SVGs (`.hs-base` comb + honey + resting bees, painted once; `.hs-shine` the sweep, clipped with a
  clipPath; `.hs-live` everything that moves), each `will-change: transform`. No CSS/SVG blur filters in the live layer
  (shadows are radial gradients; wing blur and drop-shadow are off for the strap's flyers). Measured in headless
  Chromium without a GPU: moving the pointer costs nothing over idle (~36 fps there, the sandbox's ceiling).


## Chat reading aids (16 Dec 2026)
- `chat/Reading.tsx` (lazy, with `styles/reading.css`): `SelectAsk` shows a floating bar for a selection inside an answer
  (`.msg.bot .md`): Ask about this → `quote` state in Chat.tsx, shown as `.cp-quote` above the box and sent as `> …` lines
  before the message; Explain → sends at once; Copy. `ChatMap` (3+ questions, ≥1180 px wide, hidden with the side panel)
  lists the questions (`#m-<id>` on `.msg.you`), marks the one in view and scrolls to it.
- A user message that starts with `> ` lines shows them as `.you-q` above the bubble; Edit keeps the quote.
- Budgets: the owner raised all CSS to 80 KB and app chunks to 500 KB for this; first load is unchanged.
