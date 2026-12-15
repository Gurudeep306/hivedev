# Running your Hive

The **Admin panel** (owner and admins) sits inside Settings.

## Overview

CPU, memory and disk (warned over 70%), the ₹0 guard and this month's spend, the hosting reminder (set where Hive runs
in **Server**, and Hive warns you before free hosting ends), the database size, and the **Version** card:

| State | Meaning |
|---|---|
| Up to date | Running the newest version on its branch. |
| Update coming | A newer version exists; the server picks it up within about 5 minutes. |
| Update failed | The newest version didn't build or start, so the server went back. It retries when a newer one lands. |
| Can't check | GitHub couldn't be reached just now. |
| Not managed | Not installed with `setup.sh` (for example Docker), so it doesn't update itself. |

## Members

Change roles, disable or enable people, and make invite links. **Manage** on a person shows:

- **Signed-in devices**, each with **Sign out**;
- **Export**: a JSON file of everything they own (passwords, keys and tokens are listed but not included);
- **Delete**: choose someone (an active member or admin) to take over their projects, Work Orders and runs, then type
  their username to confirm. Their Playbooks move too, switched off until the new owner signs them. Hive shows what
  moved.

Only the owner can manage admins. Nobody can delete the owner.

## Backups

Encrypted backups run nightly at 02:30 server time; **Back up now** makes one any time. **Test restore** proves a
backup opens; Hive also tests one every month and tells the owner in the Inbox if it fails.

- **Recovery kit:** the instance key that opens your backups. Keep it somewhere safe, away from the server.
- **Pull to your computer:** a token to fetch the newest backup with curl, or `hive-bridge backup pull`.

## Audit log

Everything anyone did, newest first. It can't be edited. Filter by action, person and date range, and export as CSV.

## Break-glass

**Server → Use break-glass** is for when you think someone got in. With one fresh check it:

- signs out everyone except you and disconnects their Bridges;
- stops every active run and pauses new ones (by hand, Scout or Playbooks);
- deletes Bridge pairing codes, the backup pull token and other people's push subscriptions.

Hive shows what it did. Remove what you don't trust, then **Resume**.

## Updates

Servers installed with `setup.sh` update themselves every 5 minutes, with a backup first and an automatic rollback.
Docker installs update when you pull a newer image. **What's new** at the bottom of the side menu lists what changed.
