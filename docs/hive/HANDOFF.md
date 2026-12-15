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

## Next, in order
1. **B3: Docker.**
   - Add a `Dockerfile` and `docker-compose.yml` for the server and web, plus a GitHub Actions workflow that builds the image on a tag (free).
   - Make the Bridge npm package ready to publish; publishing needs the user's npm account, so leave that step to the user.
2. **B5: release files.**
   - `LICENSE`: AGPL-3.0 for server and web, Apache-2.0 for Bridge and tokens.
   - `README`, `CONTRIBUTING`, `SECURITY`, `CODE_OF_CONDUCT`, `CHANGELOG`, and a "What's new" panel in the app.
   - CI budgets.
3. **B4: docs and demo.**
   - User docs.
   - A static demo build (`VITE_DEMO`).
   - A GitHub Pages workflow.
4. **Final check.**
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
- Release the AWS Elastic IP 13.50.86.2 and terminate the EC2 instance.
- Enter your hosting provider in Admin → Server.
