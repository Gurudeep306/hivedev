# Your Hive cloud box

Hive made this Codespace for you. It runs your Hive Bridge, with the official Claude Code and Codex programs,
so your plan accounts answer in Hive's chat even with your laptop off.

- **Sign in to your plans from Hive** (Your AIs → plan accounts), not here. Each account has its own folder in
  `/workspaces/.hive-bridge/accounts`, which survives sleep.
- **It sleeps after 30 idle minutes.** Hive wakes it when a chat picks one of its accounts (about a minute).
- **Cost.** It is a 2-core box in your own GitHub account. GitHub's free personal quota covers ~60 hours a month;
  with GitHub's default $0 spending limit it simply stops when the quota is used.
- **Logs.** `tail -f /workspaces/.hive-bridge/bridge.log`
- **Delete it** from Your AIs in Hive. That deletes every sign-in on it.
