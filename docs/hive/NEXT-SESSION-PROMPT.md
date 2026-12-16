# Prompt for the next session

Copy everything below the line into a new Claude Code session on the repo `gurudeep306/hivedev`,
branch `claude/youthful-darwin-wijb7u`.

---

Continue building Hive. It's a chat-first AI app in the pnpm monorepo `hive/`; the live site is hivedev.in. Work only on the branch
`claude/youthful-darwin-wijb7u`. Don't open PRs.

**Read first:**
- `CLAUDE.md`
- `docs/hive/BUILD-ALL-PLAN.md` (the plan)
- `docs/hive/HANDOFF.md` (what is done, file by file; read the "Build-all, part 1/2/3" sections)
- `docs/hive/DESIGN-SYSTEM.md`
- `docs/hive/research/reports/Hive best tech by part.md` (the technology choices)

**Where things stand.** Parts 1–3 are done, pushed, and both GitHub checks (hive-ci, hive-pages) passed:
1. Chat: files, pictures, links, study mode
2. Several keys per AI, team pool, reminders, Start free
3. Catalogs: skills, New marks, weekly free-models note, Admin → Catalogs

**Do next, in order, one part at a time.** For each part: a short plan first, then build, test, audit, commit and push.

4. **Extensions.** An `/extensions` page for MCP tools and skills, open source first.
   - Data comes from the existing `extensions` catalog (MCP Registry) and the `skills` catalog (`GET /api/catalog/skills`).
   - Each person installs for themselves. Keys go in the vault.
   - Admins can block an extension, or install it for everyone.
   - Pin versions. Safe updates install themselves.
   - Hand installed tools to the user's agents through ACP `session/new` `mcpServers`, using the Bridge.
   - Run stdio servers only on the user's own Bridge. Hash tool definitions when approved and ask again when they change.
   - The table `extensions` and the type `ExtensionSpec` already exist in `apps/server/src/db/schema.ts`.
5. **Admin: people and usage.**
   - For each person: last seen, connected AIs, requests and errors. Never show content.
   - Charts over 30 days: per day, per AI and per person, using `ledger.byUserId`.
   - An Overview list of things that need attention.
6. **Sign-up and safety.**
   - Sign-up can be open, by invite only, or with approval; admins approve and ban.
   - Cloudflare Turnstile, used once the owner adds keys.
   - A small daily limit on the free no-key AI for new accounts.
   - Block throwaway email domains.
   - GitHub sign-in, once the owner registers the OAuth app.
7. **Artifact upgrades:** slides, documents, charts and web pages, following the research report.
8. **Final check:** all tests, the full UI audit, a crawl, screenshots in dark, light and phone, and the live site
   (`curl https://hivedev.in/api/health` shows the running commit).

After that, offer the remaining `CHAT-PLAN.md` slices: custom bees, voice, daily tasks, team office.

**Rules (must keep):**
- Plan before building.
- ₹0 spend apart from the user's existing subscriptions; keep the ₹0 guard on.
- Never put the user's name or email in the repo.
- No model names in commits or code.
- Tests never call real AI, GitHub or Google; use the stand-ins: `fake-provider`, `FakeGitHub`, `fake-agent`, a fake fetch.
- Numbers are real, or marked "~".
- Design:
  - the Hive logo and Geist fonts;
  - dark by default;
  - honey is the only accent colour;
  - realistic bees, nothing cartoonish, no bee puns.
- Before every push:
  - run `bash hive/scripts/ci-local.sh`;
  - run the UI audit against the demo server and fix it until it shows 0 blocking and 0 warnings;
  - add new pages to `APP` in `hive/apps/web/scripts/ui-audit.mjs` and to `PAGES` in `demo-record.mjs`.
- Budgets:
  - First-load CSS under 30 KB gzipped (now about 27.6 KB).
  - Styles used by only one page go in a lazy CSS file imported by that page.
  - Grid columns that hold page sections use `minmax(0, 1fr)`, so nothing runs wider than a phone screen.
- After each push, confirm hive-ci and hive-pages passed with
  `gh api "repos/Gurudeep306/hivedev/actions/runs?head_sha=<sha>"`. No failing checks.
- Send screenshots in dark, light and phone width after UI work. Update `CHANGELOG.md` and `HANDOFF.md` for each part.
- Commit footer:
  ```
  Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
  Claude-Session: <this session's link>
  ```

**Demo server, for the audit and screenshots:**

```bash
cd hive/apps/bridge && npx tsx scripts/demo-seed.ts > demo.log
```

- It serves http://localhost:4500; sign in as `owner` / `demo-password-123`.
- Wait for `chats: ch_` to appear in the log.
- Restart it after every `vite build`.
- The audit needs `HIVE_CHAT`, `HIVE_STUDY`, `HIVE_PIC` and `HIVE_MATHS` (chat ids 1, 12, 15 and 17 from the log) and `HIVE_RUN` (the first `r_` id).
- The catalog sample data is in `scripts/demo-catalogs.ts`.

**Owner-only jobs.** Leave these, and remind the user only at the end:
- Create the Google OAuth client.
- Register the GitHub OAuth app.
- Turn on GitHub Pages and private vulnerability reporting.
- Publish the Bridge to npm and tag v0.1.0.
- Release the AWS Elastic IP 13.50.86.2 and terminate that EC2 instance.
- Enter the hosting provider in Admin → Server.
- Record the outside-site clips.
