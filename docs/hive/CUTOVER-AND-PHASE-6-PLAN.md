# Cut-over and Phase 6: plan

Two parts:
- **Part A (phase 9):** the new Hive takes over hivedev.in, with a way back for 14 days.
- **Part B (phase 6):** the public alpha.

Part A comes first. That way everything after it goes live on hivedev.in as soon as it's done.

## Facts this plan rests on (checked in the code, 14 Dec 2026)

**What runs now**
- **hivedev.in:** Caddy sends it to the old Hive (service `hive`, code in `/opt/hive`, data in `/var/lib/hive`).
- **new.hivedev.in:** goes to the new Hive (service `hive-new`, port 4101, `/opt/hive-new`, `/var/lib/hive-new`).
- Both run on the same server.

**What is tied to the new.hivedev.in address today**
- **Passkeys.** Each passkey belongs to one site name (`HIVE_RP_ID`, the host name). A passkey made on new.hivedev.in can't sign in on hivedev.in, and that can't be changed. Your password and recovery codes still work.
- **Passkey-locked keys (Keyring lock).** They open only with the passkey that locked them. If they're still locked at the switch, they can never be opened again.
- **GitHub App addresses** (from the manifest): the webhook URL, the install "setup URL" and the sign-in callback.
  - Hive can change the webhook URL itself (`PATCH /app/hook/config`).
  - GitHub has no API for the two callback addresses, so you change those in GitHub's settings.
- **Paired Bridges.** Each one saved `wss://new.hivedev.in/api/bridge/ws`.
- **The phone app (PWA) and push.** They belong to the site they were installed from.
- **The preview installer.** It always writes `new.hivedev.in`, so running it again after the switch would quietly undo it.

## Part A: cut-over

### A1. Code changes (made and tested first, then shipped to new.hivedev.in)
1. **The installer remembers its settings.**
   - It keeps them in `/etc/hive/hive-new.env`: the domain, port and branch.
   - Running it again never changes the domain back.
   - `install.sh` becomes the main installer. `install-preview.sh` stays, as a short wrapper.
2. **Each passkey records its site name.**
   - New column `rp_id`. At start-up, rows that don't have one are filled in with the site name Hive is running under, which is new.hivedev.in on the preview.
   - Signing in only offers passkeys for the current site.
   - Settings → Passkeys marks the old ones "made for new.hivedev.in", with a remove button.
   - After the switch, a banner asks you to add a passkey for hivedev.in.
3. **The GitHub webhook moves by itself.** At start-up, Hive checks the app's webhook URL and fixes it if it's wrong, then records that in the audit log.
4. **A GitHub App card in the Control Room.** It shows:
   - the exact callback addresses GitHub should have;
   - whether the last sign-in used an old one;
   - a link to the app's settings page on GitHub.
5. **Bridges follow the move.**
   - The server includes its public address in the signed welcome message.
   - A Bridge saves the new address when it changes, so the next start connects straight to hivedev.in.
   - Until then, the old address keeps working (see A2, step 5).

### A2. `hive/deploy/cutover.sh` (you run it once, with sudo)
Every step is checked. If a step fails, the script puts back what it changed and stops.

1. **Check first.**
   - `hive-new` is running and healthy.
   - Caddy has a hivedev.in block.
   - There's enough free disk.
   - Nobody has passkey-locked keys. If someone has, the script names them and stops; unlock them in Keyring, then run it again.
2. **Back up the new Hive** with SQLite's online backup, into `/var/backups/hive/pre-cutover-<time>/`.
3. **Archive the old Hive.**
   - Stop `hive` and turn off its automatic start.
   - Pack `/var/lib/hive` and `/opt/hive` into `/var/backups/hive/old-hive-<date>.tar.gz`, readable by root only.
   - The old files stay where they are, unchanged, for the rollback.
4. **Point the new Hive at hivedev.in.** The settings file and service get `HIVE_ORIGIN=https://hivedev.in`, then it restarts and is checked for health.
5. **Caddy.** First the current Caddyfile is saved to `Caddyfile.pre-cutover-<time>`. Then:
   - **hivedev.in** (and www, if it's there) → the new Hive.
   - **new.hivedev.in** → still sends the Bridge connection (`/api/bridge/*`), Bridge downloads (`/bridge/*`) and GitHub webhooks to the new Hive. Everything else goes to the same page on hivedev.in (308 redirect).
   - Caddy checks the file before reloading. If the check fails, the old file goes back.
6. **Confirm.** Through Caddy, `https://hivedev.in/api/health` must answer as the new Hive. If it doesn't, the script rolls back by itself.
7. **Write `/var/backups/hive/cutover.json`.** It records when the switch happened and the date the rollback window ends (switch day + 14).

The script's other commands:
- **`cutover.sh --check`:** runs step 1 only and changes nothing.
- **`cutover.sh --rollback`:** puts back the saved Caddyfile, sets the new Hive back to new.hivedev.in and starts the old `hive` again. Anything made on hivedev.in in the meantime stays in the new Hive's data.
- **`cutover.sh --finish`:** works only after the 14 days. It removes the old code, service and system user. The archive file stays.

**How it's tested before you run it:**
- unit tests on sample Caddyfiles (plain, with www, with other sites, with comments, already switched);
- the whole script run in a Docker container (Ubuntu 24.04, real Caddy, systemctl stubbed): cut over, run it again (no change), roll back, cut over again.

### A3. What only you do
1. Run the installer once more, so the A1 changes reach new.hivedev.in.
2. Run `cutover.sh --check`, then `cutover.sh`.
3. Sign in on hivedev.in with your password and add a passkey. Then remove the old ones in Settings.
4. In GitHub, open the app's settings and change the two callback addresses to hivedev.in. The Control Room card shows the exact text.
5. On your phone, install the app again from hivedev.in.

## Part B: Phase 6, public alpha

### B1. Security review, with fixes
**What gets reviewed**
- sign-in, sessions and step-up;
- CSRF and headers;
- rate limits;
- the vault and the lock;
- Bridge pairing and signed commands;
- GitHub tokens (app, installation, user);
- webhooks;
- API agent tool limits;
- search and ask (no data from other users or projects);
- uploads and paths;
- SSE events (each user sees only their own).

**Automated checks**
- `pnpm audit`.
- A secret scan of the tree that will be published.
- **Tenant-isolation tests on every endpoint:**
  - each test lists every registered route;
  - every route is called signed out, as another member and as a viewer;
  - each call must get a refusal;
  - a route can be left out only with a written reason.

**Write-up:** `docs/hive/SECURITY-REVIEW.md` lists each finding, how serious it is and the fix. Every fix gets a test.

### B2. The full Control Room
Already there: server health, hosting countdown, ₹0 guard, backups, recovery kit, people and invites, break-glass. Added:
1. **Sessions and devices.** All signed-in sessions for every person, with sign-out per session.
2. **Audit log filters** (person, action, date range) and a CSV download.
3. **Break-glass covers everything.** It also stops running runs, pauses Playbook schedules, and revokes temporary tokens (push tokens, Bridge pairing codes and the backup pull token). "Resume" undoes the pauses.
4. **Monthly restore test.**
   - The latest backup is restored to a temporary folder, its integrity is checked, and its rows are counted.
   - The result is shown in the Control Room. A failure lands in the owner's Inbox.
5. **Per-person export and deletion.**
   - **Export:** everything one person owns, as JSON; secrets are listed but not included.
   - **Deletion (offboarding):**
     - signs them out and revokes their Bridges and keys;
     - hands their projects and runs to a maintainer you pick;
     - then deletes the person.
   - Both need step-up and are recorded in the audit log.
6. **Updates with automatic rollback.**
   - The installer adds a small root helper (systemd `hive-update.path` and `hive-update.service`) and changes the code layout to `/opt/hive-new/releases/<commit>` with a `current` link.
   - The Control Room shows which commit is running and which is newest on the branch. **Update** needs owner and step-up.
   - The helper builds the new version alongside the running one, moves `current` over and restarts. It checks health for 60 seconds and goes back to the previous release if that check fails.
   - The last three releases are kept.
7. **Terms-card status.** One card lists every provider's terms check, with its date and anything flagged.
8. **The GitHub App card** from A1.

### B3. Install anywhere
- **Docker:**
  - a `Dockerfile` (built in stages; ends with Node 22 slim, runs as non-root, data in `/data`);
  - `docker-compose.yml` with a volume and optional Caddy;
  - tested here: build, start, health, setup code, run again with the same data.
- **Images for both kinds of server:** the GitHub Actions workflow builds amd64 + arm64 images for GHCR when a version tag is pushed. It's free for public repositories, so it runs only in the public repo.
- **`install.sh`** works on any Ubuntu/Debian server: `DOMAIN=example.com`.
- **Bridge package** `hivedev-bridge`: ready to publish, so `npx hivedev-bridge pair …` works. Publishing it needs your npm account, which is free.

### B4. Docs and a static demo on GitHub Pages
- **The demo:**
  - the real web app, built with `VITE_DEMO=1`;
  - API calls are answered in the browser with sample data: a project, runs at different stages, a Review Deck, Fuel and the Inbox;
  - a banner says "Demo: nothing here is real", and actions show what would happen;
  - there's no server and nothing is stored.
- **The docs:** Markdown in the repo (quick start, Docker, VPS, Bridge, agents, Keyring and the ₹0 guard, Work Orders and runs, security). The Pages front page links the docs and the demo.
- **Pages workflow:** builds and publishes both on every push to `main` in the public repo.

### B5. Release files and stricter CI
- **Licences:** AGPL-3.0 for the server and web app; Apache-2.0 for the Bridge and tokens.
- **Repository files:**
  - `README`, `CONTRIBUTING.md`, `AGENTS.md`, `CODE_OF_CONDUCT.md`, `SECURITY.md`;
  - `THIRD_PARTY.md`, generated from the dependencies' licences;
  - issue and PR templates.
- **Versions:** version `0.6.0-alpha`, `CHANGELOG.md`, and a "What's new" panel in the app that reads the changelog.
- **CI adds:**
  - a first-load JS budget (≤ 170 KB gzip);
  - axe accessibility checks on the main pages, in both themes;
  - a licence check.

### B6. The fresh public repository
- **`hive/deploy/export-public.sh`** builds a clean copy:
  - the new Hive at the root, plus its docs;
  - none of the old Hive's code or history, and no server details (IP addresses, host names other than the example domain);
  - a secret scan must pass;
  - one first commit.
- **I create the repo as private** in your account: name `hive` unless you choose another. I push the copy there.
- **You make it public** once you've read B1's write-up. Pages and GHCR start working when it's public.
- **This repo (`hivedev`) stays private** as the archive, and your server keeps updating from it until you choose otherwise.

### Definition of done
- Every item above works from start to finish.
- All tests pass: server, Bridge, the new isolation tests and the Docker run.
- The full browser check passes on desktop and phone, in both themes. It also covers the new Control Room, the demo and the passkey banner.
- The docs are written.
- Nothing costs money: everything runs on free tiers, and the ₹0 guard stays on.

## Order of work (each one committed and pushed when it's done)
1. A1 + A2 with their tests. Then you update new.hivedev.in and run the switch (A3).
2. B1: security review and fixes.
3. B2: Control Room.
4. B3: Docker and install.
5. B5: release files and CI.
6. B4: docs and demo.
7. B6: the public repository.
8. Full check, update hivedev.in, report.

## Not changed
- The hosting stays as it is.
- Free tiers never lead.
- Nothing paid runs unless you turn the ₹0 guard off.
- The old Hive's data is archived, not deleted.
