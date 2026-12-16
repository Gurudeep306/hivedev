# Getting work done

## Builder

**Builder** (side menu) makes a website, app or script by chatting. Start by describing it, from a template (site,
web app with sign-in, installable app, Python report), from a GitHub repository, or from files on your device.

- The screen has three parts: your **files**, the **project chat**, and **preview / code / map / timeline**.
- In the chat, type **@** to name a file, press **Pick** in the preview and click a part of the page, select lines in
  the code, or drop in a screenshot. The AI writes whole files; you watch them appear.
- Each ask starts a **task** on its own branch, and every change is a **checkpoint**. **Keep** merges the task,
  **Drop** goes back to where it started, and **Open PR** sends it to GitHub as one pull request.
- The **timeline** shows each checkpoint's changes line by line, and **Go back here** restores any of them.
- Web pages run in a sandboxed preview. Servers and Python run on your computer through Bridge or in your free cloud
  box; **Download** gives you the whole project as a zip.

## Work Orders

**Work Orders → New Work Order.** Say what you want built. You can start from a one-line idea and let Hive draft it.
A Work Order has:

- the **goal** and the **acceptance checks** it must pass;
- **who works on it**: the Master (lead agent) and any workers, each with the files they own;
- the **budget** (turns, minutes, and money: ₹0 unless the owner allows paid sources).

Before you sign, Hive shows who would lead and what it could cost. **Nothing runs until you sign it**, and every edit
makes a new version that needs a new signature.

## Runs

Start a run from a signed Work Order. A run moves through these stages, shown as a row of cells:

**Plan → Build → Integrate → Evidence → Push → CI → Checks → Review → PR → Merge → Deploy → Done**

- **Plan** is read-only. **Build** happens in a separate git worktree on your laptop, never in your own checkout.
- **Evidence** records the commits and the real diff. **CI** waits for your repository's checks and sends failures
  back to the Master.
- **Checks** include a test guard (a skipped or weakened test comes to you), a secret gate (a found secret is removed
  before anything reaches GitHub) and a dependency check.
- **Review** is done by an agent from a *different* AI family than the Master.
- The **pull request** carries the evidence, the review and a merge-readiness score.

Each run's page shows the timeline, the agents' decisions and a receipt at the end.

## The Inbox

Questions from agents, approvals and merges arrive as cards in the **Inbox** (and as push notifications if you turn
them on in **Settings → Notifications**, with quiet hours). Each card is answered once; a card that times out counts
as "no". Merging needs a fresh check.

## The Review Deck

Open a run's **Review** to read the change file by file (`J` / `K` move between files). It reads the diff from your
laptop, or from the pull request when your laptop is away.

## Playbooks

Work you repeat: a Work Order template with values you fill in, for example "Update dependencies for week {{week}}".
Sign a Playbook once; each run fills in its values (checked against a pattern) and needs no new signature, on demand
or on a schedule.

## Scout

**Settings → Scout.** Tell Scout what you want in plain words. It picks the project, writes the Work Order, starts the
run with your agents, fixes failing tests, and comes back to you to merge. It can also schedule repeat work as a
Playbook, and answer questions by reading the code without changing it. A weakened test, a found secret and every
merge stay your decision, and the ₹0 guard still applies.

## Search or ask

`⌘K` / `Ctrl K` (or `/`) searches projects, Work Orders, runs, decisions, Playbooks and the Inbox. `?` lists every
keyboard shortcut.
