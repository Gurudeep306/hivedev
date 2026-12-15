# Hive user guide

Hive puts the AI you already pay for (Claude, ChatGPT/Codex, Copilot, Cursor, Antigravity…) and free models to work
on your GitHub repositories, on a server you own. You say what you want; Hive plans it, builds it with your agents,
checks it, has another AI family review it, and opens a pull request. You decide what gets merged.

**Try it first:** the [live demo](https://gurudeep306.github.io/hivedev/) runs in your browser with sample data
recorded from a real Hive. Nothing you do there is saved.

1. [Install Hive](install.md): Docker, one Ubuntu server, or Azure.
2. [First steps](first-steps.md): setup code, passkey, GitHub, your laptop, a project.
3. [Getting work done](work.md): Work Orders, runs, the Inbox, the Review Deck, Playbooks and Scout.
4. [Keys and cost](keys-and-cost.md): Your AIs, Fuel and the ₹0 guard.
5. [Running your Hive](admin.md): people, backups, break-glass, the audit log and updates.

Words used everywhere:

| Word | Meaning |
|---|---|
| **Bridge** | A small program on your own computer. Your coding agents run there, signed in as you. |
| **Work Order** | What you want built: the goal, the checks it must pass, who leads, the budget. Nothing runs until you sign it. |
| **Run** | One Work Order being built: plan → build → checks → review → pull request → merge. |
| **Master** | The agent that leads a run. Other agents can work on parts of it. |
| **Inbox** | Everything that needs you: questions, approvals, merges. |
| **₹0 guard** | Blocks anything that costs money unless the owner allows it. On by default. |
