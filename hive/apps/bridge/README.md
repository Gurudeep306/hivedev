# Hive Bridge

The Bridge runs **your own coding agents on your own machine** for your [Hive](https://github.com/gurudeep306/hivedev).
Your agents (Claude Code, Codex, Copilot CLI, Antigravity, Cursor, or any agent that speaks the
[Agent Client Protocol](https://agentclientprotocol.com)) sign in on this machine, as you. Hive sends them work; the
Bridge runs it here and sends back the results.

- It works **only in folders you add**, and runs **only the programs you allow** in each folder.
- It **never reads your agents' login files** and never sends your subscriptions' tokens to the server.
- It needs Node.js 22.13 or newer. It is one file with no dependencies.

## Install

```bash
npm install -g @hivedev/bridge
```

Or, with no install, download it from your own Hive (Bridge page → *Download*) and run it with `node hive-bridge.mjs …`.

## Use

```bash
hive-bridge pair https://your-hive.example.com <code>     # make the code on your Hive's Bridge page
hive-bridge folders add ~/code/my-project                 # share a project folder
hive-bridge agents check                                  # see which agents it found
hive-bridge start                                         # connect and wait for work (keep it running)
```

All commands:

| Command | What it does |
|---|---|
| `pair <hive address> <code> [--name <name>]` | Pair this machine with your Hive. |
| `start` | Connect and wait for work. |
| `status` | Show pairing, folders and agents. |
| `folders list \| add <path> [--label <l>] [--commands git,npm] \| remove <id>` | Choose where agents may work and what they may run. |
| `agents list \| check \| exam <id> \| install <id> \| add <id> <command> [args…] \| enable <id> \| disable <id>` | Manage agents. |
| `usage claude [--off]` | Let Hive's Fuel page see your Claude 5-hour and 7-day use (asks first). |
| `backup pull [file]` | Download your Hive's latest backup (owner only). |
| `unpair` | Remove this machine from Hive. |

Settings live in `~/.hive-bridge/` (or the folder in `HIVE_BRIDGE_HOME`).

## Licence

Apache-2.0. The Hive server and web app are AGPL-3.0; the Bridge is Apache-2.0 so you can run it anywhere.
