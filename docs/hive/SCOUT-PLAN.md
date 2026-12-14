# Scout: the agent that runs the hive for you (plan)

**The idea.** Hive is the hive, and every AI you pay for is a worker bee. Scout finds the work, sends the right bees and brings back the honey. You talk to Scout in plain words. It does the rest, and it comes to you only to merge or when something truly needs you.

## What you see
**Home becomes one box: "Ask Scout".** Under it there are two lists: *Running now* and *Needs you*.

What you type, and what Scout does:
- **"Add discount codes to the shop cart"**
  - picks the project;
  - writes the Work Order (goal, checks, risks);
  - starts the run;
  - watches it.
- **"Fix the login bug in my-app, the error is …"**: the same, with the error added to the Work Order.
- **"What's running?" / "Why did yesterday's run fail?"**: a plain answer, read from Hive's own records.
- **"Every Monday, update my dependencies"**: a Playbook on a schedule, made for you.

Scout writes a short line at each step, in the same conversation:
- "Building on your laptop with Claude Code…"
- "Tests failed once, Claude fixed it."
- "Codex reviewed it: no problems."

At the end it writes **"Ready to merge"**, with what changed in plain words and a **Merge** button.

All the other pages stay, under **Settings → Advanced**: Work Orders, Runs, Review Deck, Keyring, Fuel, Agents, Bridge, Playbooks and the Control Room. Nothing is removed; it just moves out of the way.

## What Scout decides on its own
1. **Which project.** It matches the request to your projects by name, repository and recent work. If two projects could fit, it asks: "Shop or Shop-admin?"
2. **The Work Order.** It drafts one with the AI that leads, the way "Draft with the Master" works today. Then it signs and starts it for you. You allowed this when you turned Scout on, and you can switch it off.
3. **Which bees.**
   - The **builder** is the best available AI, in Hive's master order: your laptop's agents first, then Copilot's cloud agent, then an API source you allowed.
   - The **reviewer** is from another company.
   - Everything stays inside the ₹0 guard and your plan limits.
4. **Routine questions, by fixed rules.** It answers these without asking you:

   | Situation | What Scout does |
   |---|---|
   | CI failed | Sends the error back to the builder (up to 3 times) |
   | A plan limit is reached | Waits for the reset, or switches to another builder you allowed |
   | Your laptop is offline | Waits up to 2 hours, then moves to Copilot's cloud agent if that's allowed |
   | The reviewer asks for changes | Sends them back to the builder (once) |
   | Copilot looks stuck | Nudges it once, then asks you |

## What Scout never does (fixed in code, not up to the AI)
- **Merge** without you pressing Merge.
- **Spend money:** the ₹0 guard decides, as today.
- **Approve removing or weakening tests:** that question always comes to you.
- **Ignore a secret found in the code:** that always comes to you.
- **Delete** projects, keys, people or branches it didn't make.
- **Reach outside** your shared folders and allowed commands. Same rules as now.
- **Go over limits:** it doesn't run more than 2 runs at a time, or more than 10 a day, unless you raise those limits.

Everything Scout does is in the audit log under the name "Scout", and you can stop it with one switch: Settings → Scout → Off.

## How it's built (mostly from what exists)
- **Scout's brain.** A read-only AI turn with the AI that leads, using the existing ask/spec code. It turns your message into one of a few actions: *new request*, *question*, *schedule*, *stop a run*. Hive's own code then carries the action out. The AI never calls Hive's endpoints directly.
- **Runs.** Started by the existing engine, unchanged.
- **The routine answers.** A small rules module that answers Inbox questions on these topics: CI, limits, offline, review and stuck. Every other topic goes to you.
- **New pieces:**
  - the Scout conversation (stored per person);
  - the Home box;
  - Settings → Scout (on/off, auto-start on/off, daily limit);
  - "Advanced" in the menu.

## Tests (no real AI, no real GitHub)
- A request typed to Scout ends at "Ready to merge" with no human step before the merge. That includes one CI failure, fixed on its own.
- A test-weakening change and a found secret always reach you.
- The ₹0 guard blocks a paid source even when Scout wants it.
- Two possible projects make Scout ask which one.
- "Off" stops Scout from starting or answering anything.
- A full browser check on desktop and phone.

## Order of work (each step pushed when done)
1. Scout's brain and actions, with tests.
2. The rules for routine answers, with tests.
3. Home box, Scout conversation, and Settings → Scout.
4. Menu: Home · Runs · Settings (→ Advanced).
5. End-to-end check, then put it live.

## What happens to the rest
- **The symlink fix** from the security review is done first; it's small and important.
- **The hivedev.in switch** is ready whenever you want to run it (`docs/hive/CUTOVER-GUIDE.md`).
- **The rest of Phase 6** (Docker, public repo, demo site) waits until Scout is done, unless you say otherwise.
