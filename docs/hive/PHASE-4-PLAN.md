# Hive — Phase 4 build plan: Bridge and Masters

Follows FINAL-PLAN v5 §4–§7, §10, §12–§15, §17 (phase 4). Facts checked 14 Dec 2026.

## Facts this phase stands on

| # | Fact (checked 14 Dec 2026) | Consequence |
|---|---|---|
| P1 | The ACP TypeScript SDK is now `@agentclientprotocol/sdk` (2.15.0); `@zed-industries/agent-client-protocol` is deprecated. Stable = ACP v1; v2 is a preview. | Use the SDK's **stable v1** entrypoint, pinned. |
| P2 | The ACP registry is served at `cdn.agentclientprotocol.com/registry/v1/latest/registry.json` (47 agents today). Each agent has an `npx`/`uvx` package with exact version, or per-OS binaries with a sha256. | The Bridge installs agents from the registry, pinned by version, verifying sha256 for binaries. The server reads the registry daily. |
| P3 | Claude Agent: `@agentclientprotocol/claude-agent-acp` (0.117.1). Codex: `@agentclientprotocol/codex-acp` (2.14.1). Copilot: `@github/copilot --acp` (stdio, NDJSON; **public preview**). Antigravity: binary, `antigravity acp`. | Phase 4 targets these three first, then Antigravity; the rest come from the registry in phase 7. |
| P4 | Each agent signs in on its own (its own login on your machine). | The Bridge **never reads login files**; it asks the agent (ACP `initialize` → auth methods, and a session attempt) whether it is signed in. |

## What phase 4 delivers

1. **Bridge pairing and link** (server)
   - "Pair a Bridge" gives a one-time 8-character code (10 minutes, your account only).
   - On your machine: `node hive-bridge.mjs pair https://hivedev.in CODE`. The Bridge makes its own Ed25519 key; the server returns a Bridge token (stored hashed) and the server's public key.
   - The Bridge **dials out** over WebSocket (`/api/bridge/ws`); nothing listens on your machine.
   - **Every command from the server is signed** (Ed25519, instance signing key), carries the Bridge id, a sequence number and a 60-second expiry; the Bridge drops anything else. Bridge replies are bound to its token.
   - Presence: heartbeat every 15 s; offline after 45 s; events on the live stream.
   - Revoke from the Bridge page (step-up) or `hive-bridge unpair`.
2. **Bridge CLI** (`apps/bridge`, plain Node, served by your own Hive as one file: no npm publishing, ₹0)
   - `pair`, `start` (foreground, with a visible status line in the terminal), `status`, `folders add|remove|list`, `agents list|install|check`, `backup pull`, `unpair`.
   - **Allowed folders only:** the server refers to folders by id, never by path.
   - **Allowed commands only** for agent terminals (a per-folder list; default: git, the project's package manager, test runners).
   - **ACP host:** starts the agent, answers its file and terminal requests inside the worktree only, and passes permission requests to Hive. *Cancel answers `cancelled`; an error is never an approval.*
   - **Worktrees:** one branch and one `git worktree` per worker, under the Bridge's own folder.
   - **Usage → Fuel:** Claude 5-hour and 7-day use from Claude Code's status line, **only after you agree to the exact settings change** (shown in full); Codex limits from what it reports. *Both verified on a real machine before they are shown as exact; until then marked "~".*
3. **Agents & Models page** and **Bridge page** (web)
   - Bridges: machines, OS, version, online state, folders, agents (version, signed in or not), last seen; pair and revoke.
   - Agents: the registry catalogue with terms cards, installed agents per Bridge, a **Try** session (one prompt, streamed), and the Master exam scoreboard.
   - Keyring memberships (Claude, Codex, Copilot, Antigravity) turn from "Waiting for Bridge" to their real state.
4. **Master exam**
   - About 10 scripted tool-use tasks in a scratch repo the Bridge creates (read a file, edit one, run tests, fix a failing test, follow a plan, refuse an out-of-folder write, ask permission, etc.), scored by checks, not by a model.
   - Results kept per agent and version; re-run when the version changes.
5. **Master order and hand-off** (the logic and its tests; runs that use it arrive in phase 5)
   - Order: best subscription agent on your online Bridge that passed the exam → Copilot cloud agent (when your Bridge is offline and the GitHub App is installed) → a paid API Master only if you added and allowed one → otherwise **wait** with the reason.
   - Free-tier models never act as Master.
   - Hand-off note: plan, done, next, decisions, open questions; every switch shown.
6. **Tests** (no real AI calls): a **fake ACP agent** (scripted, via the SDK) and an in-process fake Bridge; tests for pairing, signatures (forged, replayed, expired, wrong Bridge), isolation (a Bridge only serves its own user), folder and command limits, cancel/permission rules, exam scoring and master order.

## Data (new tables)

- `bridges`: id, user, name, OS, version, public key, token hash, paired, last seen, revoked.
- `bridge_agents`: bridge, agent id, version, installed, signed-in state, capabilities, checked.
- `bridge_folders`: bridge, folder id, label (paths stay on your machine).
- `exam_results`: agent, version, bridge, score, task results, ran at.

## Order of work (each step committed and pushed when done)

1. Fake ACP agent + shared Bridge protocol (message schemas, signing) — `packages/bridge-protocol`.
2. Server: tables, pairing, WebSocket link, signed commands, presence, revoke, tests.
3. Bridge CLI: pair, start, folders, policy, agents from the registry, ACP host, worktrees, tests with the fake agent.
4. Agent checks, Try session streamed to the browser, usage readings.
5. Master exam, master order, hand-off.
6. Web: Bridge page, Agents & Models page, Keyring membership states; screenshots in both themes and on a phone.
7. Review: you pair your laptop's Bridge with a local Hive and try Claude / Codex / Copilot for real (the only step that needs your machine and memberships).

## Needed from you (doesn't block steps 1–6)

- Your laptop's operating system (FINAL-PLAN §20).
- Which memberships you have today, so step 7 starts with those.

## Not in phase 4

Work Orders, runs, Inbox cards, PR flow (phase 5); every other registry agent and the Copilot cloud agent itself (phase 7, the order logic already allows for it); a tray icon (phase 7).
