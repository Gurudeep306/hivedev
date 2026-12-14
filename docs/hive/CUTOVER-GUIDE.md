# Switching hivedev.in to the new Hive

About 10 minutes. You can undo the switch for 14 days.

## Before you start
1. **Update the preview.** On the server, run:
   ```bash
   curl -fsSL https://raw.githubusercontent.com/Gurudeep306/hivedev/claude/youthful-darwin-wijb7u/hive/deploy/install-preview.sh | sudo bash
   ```
   From now on the installer saves its settings in `/etc/hive/hive-new.env`, and running it again never changes the address.
2. **Unlock any passkey-locked keys** in Keyring on new.hivedev.in. A locked key opens only with the passkey that locked it, and that passkey belongs to new.hivedev.in. The check below stops the switch if any key is still locked.
3. **Make sure you know your password.** Your passkeys stay on new.hivedev.in, so on hivedev.in you sign in with your password the first time. Your recovery codes work too.

## The switch
1. **Check.** This changes nothing:
   ```bash
   sudo bash /opt/hive-new/hive/deploy/cutover.sh --check
   ```
2. **Switch:**
   ```bash
   sudo bash /opt/hive-new/hive/deploy/cutover.sh
   ```
   The script:
   - backs up the new Hive;
   - stops the old Hive and archives it to `/var/backups/hive/`;
   - points the new Hive at hivedev.in;
   - updates Caddy;
   - confirms that https://hivedev.in answers as the new Hive.
   If any step fails, it puts everything back.

## After the switch (only you can do these)
1. **Passkeys.** Open https://hivedev.in and sign in with your password. Then Settings → Passkeys → **Add passkey**. Remove the old ones, which are marked "made for new.hivedev.in".
2. **GitHub.** Control Room → GitHub → **GitHub App addresses**. Hive has already moved the webhook. Copy the **Setup URL** and **Callback URL** into the app's settings on GitHub; the card links to that page.
3. **Phone.** Install the app again from https://hivedev.in.

Paired Bridges keep working. They switch to hivedev.in by themselves the next time they connect. new.hivedev.in keeps accepting Bridge connections and GitHub webhooks, and sends people on to hivedev.in.

## Undo, and tidying up
- **Undo** (within 14 days): `sudo bash /opt/hive-new/hive/deploy/cutover.sh --rollback`.
  - The old Hive comes back on hivedev.in.
  - The new Hive goes back to new.hivedev.in, with everything made in the meantime.
- **Tidy up** (after 14 days): `sudo bash /opt/hive-new/hive/deploy/cutover.sh --finish`.
  - It removes the old Hive's code, service and data.
  - The archive in `/var/backups/hive/` stays.

## How it was tested
- `hive/deploy/test/dryrun.sh` runs the switch in a throwaway Ubuntu 24.04 container with real Caddy, the real new Hive and a stand-in old Hive. It checks 34 things, including:
  - the locked-key refusal;
  - a failure half-way that puts everything back;
  - the switch itself, and running it a second time;
  - rollback, switching again, and the tidy-up.
- Unit tests cover the Caddyfile rewrite (`apps/server/test/caddy-cutover.test.ts`).
- Unit tests cover the address move: passkeys, the passkey lock, the webhook, and Bridges following the move.
