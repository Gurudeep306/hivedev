# Finishing the features: plan

Date: 15 Dec 2026. This finishes the approved Phase 6 plan (`CUTOVER-AND-PHASE-6-PLAN.md`, part B) plus the last
step of Scout. Every step is committed, pushed and goes live on its own, with its tests. The UI follows
`DESIGN-SYSTEM.md` and passes `pnpm ui:audit`.

## Where things stand (checked in the code today)

| Area | Built | Missing |
|---|---|---|
| Scout | brain, rules, Home box, settings, 7 end-to-end tests | test: the ₹0 guard wins over Scout; test: a found secret reaches you; a live browser walk-through |
| B1 Security review | isolation tests on every route, fixes, secret scan | the written review (`SECURITY-REVIEW.md`), `pnpm audit` run, re-check of each listed area |
| B2 Control Room | health, hosting, ₹0 guard, backups, monthly restore test, recovery kit, people, invites, audit filters + CSV, terms cards, GitHub card, auto-update with rollback (server side) | sessions of every person; break-glass that also stops runs, pauses Playbooks and revokes tokens; restore-test failure in the owner's Inbox; per-person export and deletion with hand-over; "running vs newest version" card; audit date range |
| B3 Install anywhere | `install.sh`, Azure scripts | Dockerfile + compose (tested), image workflow, Bridge as an npm package |
| B5 Release files | — | LICENCE files, README, CONTRIBUTING, SECURITY, CODE_OF_CONDUCT, CHANGELOG + "What's new" in the app, CI budgets |
| B4 Docs and demo | guides in `docs/hive` | user docs, a static demo (sample data, no server) on GitHub Pages |
| B6 Public repo | **the `hivedev` repo is already public** | decide below |

## Order of work
1. **Scout 5:** the two missing tests, a browser walk-through of Scout on desktop and phone.
2. **B1:** run each check in the list, fix what's found, write `SECURITY-REVIEW.md`.
3. **B2:** the six missing Control Room parts, each with tests and UI.
4. **B3:** Docker (built and run here), image workflow, Bridge package.
5. **B5:** licences, repository files, changelog and "What's new".
6. **B4:** docs and the static demo.
7. **Full check:** every test, UI audit, crawl with no errors, screenshots, live.

## Decisions taken (change any if you want)
- **Public repo:** because `hivedev` is already public, it becomes the public repo. No second repo. Its tree has no
  personal details; the only server detail is the old AWS address in the Azure guide, which goes once you've
  released it.
- **npm publishing** of the Bridge needs your free npm account: I make it ready, you run one command.
- **Docker images** are built by GitHub Actions on a version tag (free for public repos).
- Nothing costs money; the ₹0 guard stays on.
