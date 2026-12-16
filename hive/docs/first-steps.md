# First steps

## 1. Claim your Hive

Open your Hive's address. Enter the **setup code** (from the server log, or the `setup-code` file in the data
folder), your name, a username and a password. You become the **owner**. Save the recovery codes it shows you: they
are the way back in if you lose your passkey and password.

## 2. Add a passkey

**Settings → Account & security → Add a passkey.** A passkey (Face ID, Touch ID, Windows Hello or a security key) is
how you sign in, and how Hive checks it's really you before anything sensitive (a "fresh check").

## 3. Connect GitHub

**Admin panel → GitHub → Create on GitHub.** Hive creates its own private GitHub App, owned by you, and keeps its keys
sealed on your server. Then **Install on repositories** and choose which repositories Hive may work on.

## 4. Pair your laptop (the Bridge)

**Bridge → Pair a machine.** The dialog walks you through it:

1. Have Node.js 22 or newer on that computer.
2. Download the Bridge from your Hive (one file), or `npm install -g @hivedev/bridge`.
3. Pair it with the command shown. The code works once, for 10 minutes.
4. Share a project folder: `hive-bridge folders add ~/code/my-project`.
5. Start it and leave it running: `hive-bridge start`.

Each agent signs in on that computer on its own (for example, run `claude` once and log in). Hive never sees those
logins. Agents work **only in folders you add** and run **only the programs you allow**.

**Agents & Models** then shows the agents the Bridge found. Before an agent can lead runs it takes a short **Master
exam** on your machine.

## 5. Add a project

**Projects → Add project:** pick a repository the GitHub App can see, and the folder on your laptop that holds it.
Project rules decide who merges (you, or Hive for small, fully checked changes), the merge method, and an optional
health address Hive watches after each merge.

## 6. Invite people (optional)

**Admin panel → Members → Invite** makes a link you send yourself (Hive doesn't send email). Roles: **admin** (runs
the Hive with you), **member** (their own keys, Bridges and runs), **viewer** (looks, doesn't change).

Next: [Getting work done](work.md).
