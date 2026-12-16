# Hive on Azure: one website, hivedev.in, that updates itself

You do this once, in about 20 minutes. After that, every change is pushed to GitHub and the server installs it
by itself within about 5 minutes. If a new version doesn't start, the server goes back to the previous one
on its own.

What it uses: one small server in its own resource group, called `hive`, in your **Azure for Students**
subscription. It is paid from your student credit, not your card. Your other server (nexora-api) is not touched.

## Step 1: create the server (about 15 minutes, mostly waiting)
1. Open https://portal.azure.com and sign in.
2. Click the **>_** button (Cloud Shell) at the top, right of the search bar.
   - If it asks, choose **Bash**.
   - If it asks about storage, choose **"No storage account required"**, then pick your Azure for Students subscription.
3. Paste this line and press Enter:

   ```bash
   curl -fsSL https://raw.githubusercontent.com/Gurudeep306/hivedev/claude/youthful-darwin-wijb7u/hive/deploy/azure.sh | bash
   ```

4. Wait. It prints "still installing…" every half minute. At the end it shows:
   - an **IP address** (for example `20.193.x.x`);
   - a **setup code**. Copy it.

If it stops with a message, send me a screenshot. Running the same line again is safe: it picks up where it was.

## Step 2: point hivedev.in at the server (5 minutes)
Open the place where you bought or manage **hivedev.in**, in its **DNS** settings:

| Type | Name | Value |
|---|---|---|
| A | `@` | the IP address from Step 1 |
| A | `www` | the same IP address |

- Change the existing `@` and `www` records that point to the old AWS address (13.50.86.2). Don't add second ones.
- **Delete** the `new` record (new.hivedev.in). There is only one website now.

## Step 3: open the website
1. Wait 5–10 minutes, then open **https://hivedev.in**.
2. It asks for the **setup code**. Paste it, then choose your username and password.
3. On Home, add a passkey when it asks.
4. You're the owner, so **Admin panel** is in the menu (Members, GitHub, Backups, Audit log).
5. In Admin panel → GitHub, connect the GitHub App again. This is a fresh install, so the old connection isn't there.

## Step 4: stop paying for AWS (after hivedev.in works)
In the AWS console, region Stockholm:
1. **EC2 → Instances** → select the Hive server → **Instance state → Terminate**.
2. **EC2 → Elastic IPs** → select 13.50.86.2 → **Actions → Release**. An Elastic IP that isn't attached to a server costs money, so don't skip this.

The old Hive's data goes with it. The new Hive starts fresh, as agreed.

## What happens by itself from now on
- Every 5 minutes, the server checks GitHub for a new version.
- **New version found:**
  1. builds it next to the running one;
  2. backs up the database;
  3. switches over;
  4. checks that it's answering.
- **If the new version doesn't come up**, it goes back to the previous version and database within about a
  minute, and doesn't try that version again.
- **If Hive stops answering**, it is restarted.
- **HTTPS certificates** renew by themselves.
- **Security updates** for Ubuntu install by themselves.
- **No remote login is open** on the server: only the web ports, 80 and 443.

To see what's running yourself, open **https://hivedev.in/api/health**. The `commit` value is the version.
