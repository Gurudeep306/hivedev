# Part 4: Extensions (plan)

One page, `/extensions`, for three kinds of add-on, open source first:

| Kind | Where it comes from | What installing does |
|---|---|---|
| **Tools** (MCP servers) | The official MCP Registry (CC0), already synced daily as the `extensions` catalog | Your agents get the tools in every new session (ACP `session/new` `mcpServers`, through your Bridge) |
| **Skills** (`SKILL.md`) | The `skills` catalog (open GitHub repos) | Type `/name` in a chat and Hive follows that skill's instructions for the reply |
| **Plugins** | Open plugin marketplaces (`.claude-plugin/marketplace.json`, e.g. `anthropics/claude-plugins-official`), a new daily catalog `plugins` | Hive opens the plugin and installs its parts it can run: its MCP servers as tools, its skills and commands as `/` skills. Parts it can't run (hooks, language servers, files that need the plugin folder) are listed as skipped |

## Saying what each one does, in its own words
Registry text is often "An MCP server for X". Each card gets:
- **A plain line** that starts with a verb ("Looks up …", "Lets your AI …"), made from the item's own description with the
  boilerplate removed, so no two cards say the same sentence.
- **"Try asking"**: an example request built from the item's own nouns and its kind.
- **What it touches**: chips worked out from the spec, e.g. *Runs on your computer*, *Online service*, *Needs a key*,
  *Signs in with OAuth*, *Instructions only* (skills).
- **A fingerprint**: a small honeycomb glyph drawn from a hash of the name, so each one is recognisable at a glance.

## Rules
- Each person installs for themselves. Keys an extension needs go into the vault (sealed with that person's key).
- Admins can **block** an extension (it disappears from everyone's sessions and can't be installed) or **install it
  for everyone** (people still add their own keys).
- Versions are **pinned** at install. A daily check updates by itself only when it is safe: same way of running, no new
  required keys. Otherwise the card shows "Update ready".
- Stdio servers run **only on your own Bridge** (`npx -y pkg@version`, `uvx pkg==version`, `docker run --rm -i
  image:version`); the server never runs them. Remote servers go to agents that say they support http/sse.
- **Tool check**: the Bridge starts the server once, reads `tools/list`, and Hive shows the tools. Approving stores a
  hash of the definitions. Before each session the Bridge checks the hash again (cached for a day); if the tools
  changed, that server is left out and you're asked again (an Inbox note).

## API
- `GET /api/extensions?kind&q` — the catalog with your status (installed, everyone, blocked, update).
- `POST /api/extensions/install {kind, ref, secrets?, everyone?}`, `DELETE /api/extensions/:id`,
  `PATCH /api/extensions/:id {enabled?, secrets?, autoUpdate?}`, `POST /api/extensions/:id/update`.
- `POST /api/extensions/:id/check` (Bridge `mcp.probe`), `POST /api/extensions/:id/approve {hash}`.
- Admin: `PUT|DELETE /api/admin/extensions/block {kind, ref, reason}`.
- Bridge: `session.start` gets `mcpServers`; new command `mcp.probe`.

## Tests (stand-ins only)
A fake MCP server script for the Bridge probe; server tests for install, secrets in the vault, block, everyone,
auto-update rules, `/skill` in chat with the fake provider, and the `mcpServers` handed to `session.start`.
