# Extensions/skills, free AI providers and ₹0 public sign-up for Hive (as of 15 Dec 2026)

Scope: (A) extension and skill ecosystems for AI agents (MCP, ACP, Agent Skills), (B) free AI providers and models, (C) ₹0 public sign-up and abuse protection. Hive is a self-hosted, AGPL-3.0 app (React 19 + Vite, Fastify + SQLite on a 1 GB VM) where users bring their own keys.

Method note: I fetched primary pages where possible: the MCP Registry OpenAPI file, the ACP session-setup page, the MCP authorization spec, the agentskills.io spec, the MCP Registry terms, Cloudflare Turnstile docs, Google AI Studio terms and the Groq rate-limit page. Some facts come from secondary aggregators. Those are marked **(secondary)** or **(unverified)**. Where a page was summarised by a fetch tool, I quote the numbers it returned.

---

## A1. MCP: Official Registry API, other catalogs, ACP mcpServers, remote OAuth, security

### Takeaway
Hive should use the Official MCP Registry `/v0.1` as its only catalog source for sync. It is the one catalog with an open spec, CC0 data and incremental sync. Use `updated_since` plus cursor paging, and read the `_meta` status fields. Smithery and PulseMCP need keys and have unclear reuse terms. Pass servers to agents with ACP `mcpServers` shapes, and only send `http`/`sse` when the agent reports support for them. Treat every server as untrusted: pin tool definitions, require approval, and run stdio servers in a sandbox.

### Cited Findings
**Official MCP Registry API (from the repo's OpenAPI spec)**
- The spec defines only the `/v0.1` base path (no `/v0` paths). Endpoints:
  - `GET /servers`: one record per server version.
  - `GET /servers/{serverName}/versions`.
  - `GET /servers/{serverName}/versions/{version}`: accepts `latest`.
  - Optional `PUT`/`DELETE` on a version, plus `PATCH .../versions/{version}/status`.
  - `PATCH /servers/{serverName}/status`: changes all versions in one transaction.
  - Optional `POST /publish`.
  
  — [registry openapi.yaml](https://raw.githubusercontent.com/modelcontextprotocol/registry/main/docs/reference/api/openapi.yaml)
- `GET /servers` query parameters:
  - `cursor`: opaque. Reuse the exact `metadata.nextCursor`.
  - `limit`: the spec sets no maximum.
  - `search`: substring match on the name.
  - `updated_since`: RFC3339.
  - `version`: `latest` or an exact version.
  - `include_deleted`: default false, but **always true when `updated_since` is set**.
  
  The response `metadata` has `nextCursor` (null or empty means the last page) and `count`. — [openapi.yaml](https://raw.githubusercontent.com/modelcontextprotocol/registry/main/docs/reference/api/openapi.yaml)
- The status enum is `active | deprecated | deleted`. `_meta["io.modelcontextprotocol.registry/official"]` carries `status`, `statusMessage`, `statusChangedAt`, `publishedAt`, `updatedAt` and `isLatest`. **Deprecation does not clear `isLatest`**, so check `status` separately. — [openapi.yaml](https://raw.githubusercontent.com/modelcontextprotocol/registry/main/docs/reference/api/openapi.yaml)
- Registry terms (effective 2025-09-02):
  - The registry is "in preview; breaking changes or data resets may occur".
  - It is provided "as is", with no guarantee of safety.
  - Users must be 18+.
  - Submitted metadata ("Registry Data") is dedicated to the **public domain under CC0 1.0**. This covers the data only, not the packages it points to.
  - Branding rule: you may say "This data comes from the Official MCP Registry" but not imply partnership or that you are the registry.
  - Subregistries may enrich the data, for example with GitHub stars or security scans.
  
  — [MCP Registry Terms of Service](https://modelcontextprotocol.io/registry/terms-of-service)
- The registry is meant for programmatic use by client apps and aggregators such as Smithery and PulseMCP, not for end users browsing directly. — [modelcontextprotocol.io registry docs (via search)](https://modelcontextprotocol.io/registry/about.md) **(secondary summary)**

**Other catalogs**
- Smithery Registry API: all endpoints require a bearer token. Its docs warn the API "may change". — [Smithery Registry API](https://smithery.ai/docs/registry)
- A blog claims Smithery's proxy shuts down on 31 Oct 2026 and smithery.ai continues as a directory run by Arcade.dev. — [Towards AI, "MCP Registries in Mid-2026"](https://pub.towardsai.net/mcp-registries-in-mid-2026-one-upstream-won-2ce541b92036) **(unverified; not confirmed on Smithery's own site)**
- PulseMCP has a "Sub-Registry API (v0.1)", the same shape as the official one. Access needs an API key and tenant ID obtained by contacting PulseMCP. Browsing is free. — [PulseMCP API docs](https://pulsemcp.com/api/docs/v0.1)
- Glama: listing is free, and boosted listings cost $49/month. — [Apideck MCP directories](https://www.apideck.com/blog/mcp-server-directories) **(secondary)**

**ACP `session/new` mcpServers shapes (agentclientprotocol.com)**
- stdio. All agents must support it, and it has no `type` field:
  ```json
  {"name":"my-tools","command":"/usr/local/bin/srv","args":["--port","0"],"env":[{"name":"TOKEN","value":"..."}]}
  ```
- HTTP:
  ```json
  {"type":"http","name":"remote-tools","url":"https://tools.example.com/mcp","headers":[{"name":"Authorization","value":"Bearer ..."}]}
  ```
- SSE: the same as HTTP with `"type":"sse"`. The page notes SSE is deprecated by the MCP spec.
- `env` and `headers` are arrays of `{name, value}`, not maps.
- Send `http`/`sse` only if the agent's `initialize` response has `agentCapabilities.mcpCapabilities.http`/`.sse` set to true. A missing or false flag means the transport is not supported. Stdio needs no flag.
- Security note: clients should not send stdio servers taken from workspace files or agent output until the user approves them.

— [ACP Session Setup](https://agentclientprotocol.com/protocol/session-setup)

**Remote MCP OAuth (MCP spec 2025-11-25, Authorization)**
- Authorization is OPTIONAL. HTTP transports SHOULD follow the spec. stdio SHOULD NOT, and takes credentials from the environment instead.
- The standards used are OAuth 2.1 (draft-13), RFC 8414, RFC 7591 (DCR), RFC 9728 (Protected Resource Metadata) and Client ID Metadata Documents (CIMD).

— [MCP Authorization spec](https://modelcontextprotocol.io/specification/2025-11-25/basic/authorization)

The spec's requirements:
- Servers MUST serve Protected Resource Metadata. Discovery happens through `WWW-Authenticate: Bearer resource_metadata="..."` on a 401, or through `/.well-known/oauth-protected-resource[/path]`.
- Clients MUST try both the RFC 8414 and OIDC discovery endpoints, in a defined order.
- Client registration priority: pre-registered client first, then CIMD (if the authorization server advertises `client_id_metadata_document_supported`), then DCR (`registration_endpoint`), then asking the user.
- A CIMD `client_id` is an HTTPS URL to a JSON document. It needs at least `client_id`, `client_name` and `redirect_uris`.
- Clients MUST use PKCE with S256. They MUST refuse to proceed if `code_challenge_methods_supported` is absent.
- Clients MUST send the RFC 8707 `resource` parameter in both the authorization and token requests.
- Tokens go only in the `Authorization: Bearer` header, never in the query string.
- Servers MUST validate the token audience and MUST NOT pass tokens through.
- Public clients MUST get rotated refresh tokens.
- Scope selection uses the `scope` from `WWW-Authenticate` first, then `scopes_supported`. A 403 `insufficient_scope` response leads to step-up authorization.

**Security for untrusted MCP servers**
- OWASP MCP Security Cheat Sheet:
  - Tool poisoning means malicious instructions hidden in tool descriptions, parameter schemas or return values.
  - Treat each MCP server as an untrusted, independent security domain.
  - Use strict JSON Schema and validate inputs.
  - Run local servers with minimal privileges and restricted file-system access. A bare chroot is not a sandbox.
  
  — [OWASP MCP Security Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/MCP_Security_Cheat_Sheet.html)
- An arXiv paper from March 2026 tested 7 major MCP clients. It found tool poisoning to be the most common client-side weakness, with most clients lacking static validation. — [arXiv 2603.22489](https://arxiv.org/html/2603.22489v1)
- The spec says annotations must be treated as untrusted but says nothing equivalent about `description`. Socket recommends pinning tool definitions at approval and re-prompting when they change. It also warns that `npx -y` runs whatever the registry serves at that moment, with no sandbox. — [Socket.dev MCP security glossary](https://socket.dev/glossary/mcp-security) **(vendor opinion)**
- A CSA draft guide reports more than 30 CVEs against MCP servers, clients and infrastructure in Jan–Feb 2026. — [CSA Agentic MCP Security Best Practices](https://labs.cloudsecurityalliance.org/agentic/agentic-mcp-security-best-practices/) **(draft, secondary)**

### Inferences
- **Sync recipe:** run a daily `GET /v0.1/servers?updated_since=<last_sync>&limit=100`, follow `nextCursor` until it is empty, and upsert by (name, version). Because deleted rows are always included when `updated_since` is set, a version whose `status` is `deleted` should hide the entry rather than be ignored. Show "deprecated" badges from `status`, not from `isLatest`. Keep the CC0 attribution line in the wording the terms allow.
- Do not scrape Smithery, Glama or PulseMCP. They need keys or have no clear reuse licence, and PulseMCP/Smithery largely mirror the official registry anyway.
- The ACP mapping is mechanical. Registry `packages[]` (npm/pypi/oci) become stdio `{command, args, env[]}`, and `remotes[]` (streamable-http/sse) become `{type:"http"|"sse", url, headers[]}`. Filter by the agent's `mcpCapabilities`.
- For Hive's own remote-MCP OAuth (if Hive connects to remote servers on a user's behalf), Hive can host a CIMD JSON at `https://<hive-host>/oauth/client-metadata.json`. That avoids DCR for authorization servers that support CIMD.
- Run stdio servers on the user's Bridge machine, never on the 1 GB Hive VM. Default to a container (for example `docker run --network none --read-only` with only the mounts the user picked). Pin package versions from the registry entry instead of `@latest`. Store a hash of tool names, descriptions and schemas on approval and re-ask when the hash changes. Show a per-tool permission prompt for write or exec tools. Log every call to the audit log.

### Gaps
- I did not fetch the registry's live rate limits or the actual maximum page size. The spec gives none, and I believe the API caps `limit` at 100 but have not verified this.
- Glama's API and licence, mcp.so's API and terms, and the Docker MCP Catalog (its `docker/mcp-registry` repo licence and image signing) were not verified. Fetch those pages directly if Hive needs them.
- Whether Smithery's shutdown claim is real is unverified.

---

## A2. Agent Skills (SKILL.md)

### Takeaway
SKILL.md is an open, very small format. It is a folder with YAML frontmatter (`name`, `description`, plus optional `license`, `compatibility`, `metadata`, `allowed-tools`) and Markdown, loaded progressively. Hive can index, validate and install skills into a Bridge agent's skills folder with no special runtime.

### Cited Findings
- Spec facts:
  - A skill is a directory with `SKILL.md`, plus optional `scripts/`, `references/` and `assets/`.
  - Required `name`: 1–64 characters of a–z, 0–9 and hyphens. No leading, trailing or double hyphen, and it must match the parent directory name.
  - Required `description`: 1–1024 characters.
  - Optional: `license`, `compatibility` (≤500 characters), `metadata` (a string→string map), and `allowed-tools` (a space-separated string, experimental).
  - Progressive disclosure: about 100 tokens of metadata at startup, the body (under 5000 tokens recommended, under 500 lines) when the skill is activated, and resources on demand.
  - Validator: `skills-ref validate ./my-skill`.
  
  — [agentskills.io Specification](https://agentskills.io/specification)
- agentskills.io says the format was originally developed by Anthropic, released as an open standard and adopted by many agent products. It links a client showcase instead of a fixed list. — [agentskills.io](https://agentskills.io/); spec repo [github.com/agentskills/agentskills](https://github.com/agentskills/agentskills)
- The `skills` CLI (npm) README says it supports OpenCode, Claude Code, Codex, Cursor "and 51 more". — [skills@1.5.9 README](https://unpkg.com/skills@1.5.9/README.md) **(vendor claim)**
- A blog says SKILL.md is supported by OpenAI Codex CLI, GitHub Copilot, Cursor and Vercel. — [DEV Community](https://dev.to/nathanielc85523/skillmd-goes-multi-ecosystem-how-the-agent-skills-standard-jumped-from-anthropic-to-openai-and-3oeg) **(unverified)**
- One source dates the open-spec publication to 18 Dec 2025. — [brainwires-skills docs.rs](https://docs.rs/crate/brainwires-skills/latest) **(single source)**

### Inferences
- Licensing is per skill, through the optional `license` field. Hive must show it and should default to "unknown licence, view only" when it is missing. `allowed-tools` should never auto-grant permissions in Hive. Show it as a request instead.
- Because the format is plain files, Hive can sync from GitHub repos (for example `anthropics/skills`) by fetching the directory tree and validating it with the spec rules above. No registry API is needed.

### Gaps
- I did not verify the licence of the `anthropics/skills` repo, the existence or API of a central skills registry or marketplace, or each agent's official docs (Gemini CLI, Copilot, OpenCode) on skill folders and paths. Fetch those agents' docs before hard-coding install paths.

---

## B. Free AI providers (Dec 2026)

### Takeaway
Free tiers in late 2026 are small and change often. The most useful ones for chat are Google AI Studio (Gemini, but prompts are used for training outside the EEA, UK and Switzerland, and use is restricted to users 18+), Groq and Cerebras (fast open models), OpenRouter `:free` (50 requests/day, or 1,000/day after a $10 lifetime purchase) and GitHub Models. Hive should show each provider's limits and training terms on a card and pull live limits rather than hard-code them.

### Cited Findings
- **OpenRouter:**
  - `:free` models are limited to 20 RPM.
  - The daily cap is 50 requests for accounts with less than $10 of purchased credits, and 1,000/day once $10 has been purchased.
  - The SDK exposes the remaining free-model requests per UTC day.
  - Some secondary sources say failed requests count toward the cap.
  
  — [OpenRouter limits docs](https://openrouter.ai/docs/api/reference/limits.md); [OpenRouter SDK FreeModelDailyRequests](https://openrouter.ai/docs/client-sdks/typescript/models/freemodeldailyrequests.md); failed-requests claim **(secondary)**
- OpenRouter's own comparison table (published 15 Jun 2026, updated 24 Sep 2026; limits checked against provider docs as of Apr 2026). — [OpenRouter blog: Free LLM APIs Compared](https://openrouter.ai/blog/tutorials/free-llm-apis-compared/) **(secondary for non-OpenRouter rows; written by a competitor)**

  | Provider | RPM | Daily or monthly cap | Other |
  |---|---|---|---|
  | Google AI Studio | 5–15 | 20–1,500/day | Context up to 1M |
  | Groq | 30 | 1,000/day | 128K context |
  | Mistral Experiment | variable | about 1B tokens/month | Requires opting into training |
  | Cerebras | 30 | about 1M tokens/day | |
  | Cloudflare Workers AI | high | about 10K neurons/day | 2K–8K context |
  | GitHub Models | 15 | 150–1,000/day | 8K–128K context |
  | Hugging Face | variable | rate-limited | |
  | NVIDIA NIM | high | about 1,000/day | |
  | Cohere trial | 10–20 | about 100/day | Non-commercial use only |

- **Groq:** the rate-limit page shows Developer-plan base limits. For example, `openai/gpt-oss-120b` gets 10 RPM, 100 RPD, 8K TPM and 200K TPD, and `qwen/qwen3.8-27b` the same. The page says the Free plan values are on a separate tab, which the fetch did not capture. — [Groq rate limits](https://console.groq.com/docs/rate-limits). **Conflict:** this does not match the blog's "30 RPM / 1,000 RPD" figure. Treat Groq's numbers as per-model and per-plan, and read them from the account limits page.
- **Gemini API:**
  - Google says limits depend on the usage tier, and per-model figures are shown in AI Studio.
  - Third-party figures conflict (for example 5 RPM for one 2026 Flash model, or 10 RPM and 250 RPD for 2.5 Flash).
  - The pricing page shows a Flash model priced at $0.75 per 1M input tokens until 31 Dec 2026, and $1.50 from 1 Jan 2027. That is a paid-tier change to watch.
  
  — [Gemini rate limits](https://ai.google.dev/gemini-api/docs/rate-limits); [Gemini pricing](https://ai.google.dev/gemini-api/docs/pricing); exact free numbers **(unverified)**
- **Gemini API terms (effective 23 Mar 2026):**
  - For Unpaid Services, Google uses prompts and responses "to provide, improve, and develop Google products … and machine learning technologies", and human reviewers may read them (after they are disconnected from the account).
  - In the EEA, UK and Switzerland, the paid data terms apply even to unpaid use, and API clients offered to users there must use **Paid Services only**.
  - Users must be 18+, and the API must not be used in clients directed at or likely to be used by people under 18.
  
  — [Gemini API Additional Terms](https://aistudio.google.com/docs/terms)
- **Mistral Experiment tier:** using it requires opting into data training. — [OpenRouter blog](https://openrouter.ai/blog/tutorials/free-llm-apis-compared/) **(secondary)**

### Inferences
- For chat quality at ₹0 (late 2026):
  - Gemini Flash-class models through AI Studio are likely the best free general chat. Note the training caveat and the EEA rule.
  - Groq and Cerebras serve large open models (gpt-oss-120b, Qwen) quickly, with tight daily token caps.
  - OpenRouter `:free` gives the widest model choice, but 50 requests/day is too little without the $10 purchase.
- Because Hive users bring their own keys, Hive itself is not the "API Client" offering Gemini to EEA users on unpaid keys. Still, a public instance should warn EEA/UK/CH users that Google's terms require paid keys there.
- **Card design:** each provider card in Hive's catalog should show "Free: yes / limits / trains on your prompts: yes / no / opt-in". Read live remaining quota where an API offers it (OpenRouter's key endpoint) instead of hard-coding numbers, since every source warns the limits change often.

### Gaps
- The following are **not verified** from primary pages in this pass:
  - Cerebras, NVIDIA build, GitHub Models, Cloudflare Workers AI (10K neurons/day), Hugging Face Inference credits, Pollinations text and Ollama Cloud free tiers.
  - Training terms for Groq, Cerebras, OpenRouter free endpoints (some upstream free providers log prompts) and GitHub Models.
- Fetch each provider's pricing or limits page before publishing numbers.

---

## C. ₹0 public sign-up and abuse protection

### Takeaway
Use GitHub and Google OAuth (both free) together with passkeys. Add Cloudflare Turnstile (free, unlimited challenges) on sign-up and sign-in, verified on the server. Apply strict per-account and per-IP limits for new accounts. Block disposable email with a vendored open-source list, for example the MIT-licensed `disposable-email-domains` npm package. Since users bring their own keys, Hive should never proxy a shared free key to anonymous users, because that is the main abuse magnet.

### Cited Findings
- **Google OAuth consent screen:**
  - Unverified apps that request **sensitive or restricted** scopes show an "unverified app" screen and are capped at **100 new users** until verified.
  - The screen also appears if the scopes in code differ from the consent screen configuration.
  - Internal Workspace-only apps are exempt.
  - Verification usually takes 24–72 hours, and longer for sensitive or restricted scopes.
  
  — [Google Cloud Help: Unverified apps](https://support.google.com/cloud/answer/7454865); [OAuth verification FAQ](https://support.google.com/cloud/answer/13463817)
- `openid`, `email` and `profile` are non-sensitive scopes, so a sign-in-only app should not hit the 100-user cap. **(Not confirmed by the fetched page. Check Google's scope classification and brand-verification requirements: logo, home page and privacy policy on a verified domain.)**
- **Cloudflare Turnstile Free plan:**
  - It is free, with unlimited challenges.
  - Up to 20 widgets per account and 10 hostnames per widget.
  - 7-day analytics lookback.
  - Excluded: China, any-hostname widgets, Ephemeral IDs and removing Cloudflare branding.
  
  — [Turnstile plans](https://developers.cloudflare.com/turnstile/plans/)
- **Turnstile server verification:**
  - Request: `POST https://challenges.cloudflare.com/turnstile/v0/siteverify` (form or JSON) with `secret`, `response`, optional `remoteip` and optional `idempotency_key` (a UUID for safe retries).
  - Tokens expire after 300 s, are single-use and are at most 2048 characters.
  - Response fields: `success`, `challenge_ts`, `hostname`, `error-codes`, `action` and `cdata`.
  - Error codes: `missing/invalid-input-secret`, `missing/invalid-input-response`, `bad-request`, `timeout-or-duplicate` and `internal-error`.
  - Repeat redemption is caught on an eventually consistent basis: Cloudflare aims to reject at least 99% of repeats received 5 s or more after the first success.
  
  — [Turnstile server-side validation](https://developers.cloudflare.com/turnstile/get-started/server-side-validation/)
- **Disposable email lists:**
  - The npm package `disposable-email-domains` is MIT.
  - The amieiro fork is MIT.
  - The arraypress library, which uses the upstream list, is GPL-2.0-or-later.
  
  — [npm disposable-email-domains](https://npmjs.com/package/disposable-email-domains); [amieiro/disposable-email-domains](https://fr.github.com/amieiro/disposable-email-domains); [arraypress/email-blocklist](https://github.com/arraypress/email-blocklist)
  
  The upstream repo is [disposable-email-domains/disposable-email-domains](https://github.com/disposable-email-domains/disposable-email-domains). I did not verify its licence; I believe it is CC0 (unverified).

### Inferences
- **GitHub OAuth App:** it is free. Request no scopes (or `read:user user:email`) and use `/user/emails` to get the verified primary address. Hive already has a GitHub App manifest flow, and a GitHub App can also act as the "Sign in with GitHub" provider. *(Not re-verified in this pass.)*
- **Server check:** in the sign-up and sign-in routes, verify Turnstile server-side. Check that `hostname` matches the instance and that `action` is the expected value. Reject `timeout-or-duplicate`. Send `remoteip`.
- **New-account limits (suggested, not sourced):**
  - Per IP: 3 sign-ups per day.
  - New accounts in their first 24 h: low chat request and token limits.
  - Higher limits after a passkey is added or the email is verified.
  - Per-route token buckets in SQLite or memory using `@fastify/rate-limit`.
  - Bring-your-own-key keeps model cost on the user. The main risks are then credential stuffing, spam accounts using Hive's server CPU or storage, and abuse of any shared demo key. Do not offer an anonymous shared key.
- **Disposable email:** vendor the MIT list into the repo (it is AGPL-compatible) and refresh it in the daily sync job. Avoid GPL-2.0-only lists because of licence-mixing concerns. The arraypress library is GPL-2.0-or-later, which is compatible with AGPL-3.0, but the MIT list is simpler.
- **Passkeys:** Hive already has passkeys (task #3/#10). Offering "passkey-first" sign-up after OAuth reduces password stuffing at no cost.

### Gaps
- I did not fetch these primary pages:
  - GitHub OAuth App docs (scopes, rate limits).
  - Google's scope-sensitivity classification and the brand-verification rules for apps that use only basic scopes.
  - Published abuse write-ups on free AI proxies (key scraping, reverse proxies reselling free tiers).
- The new-account rate-limit numbers above are design suggestions, not sourced facts.

---

## Recommendations (one per area)
- **(A) Extensions:** sync only from the Official MCP Registry `/v0.1/servers` (CC0, `updated_since` plus cursor, with `status` and `isLatest` from `_meta`). Map entries to ACP `mcpServers` (stdio, or http/sse after checking capabilities). Run stdio servers only on the user's Bridge in a container. Pin versions and tool-definition hashes, and require approval. Index SKILL.md skills from GitHub repos using the agentskills.io validation rules.
- **(B) Free AI:** default the "free" onboarding to Google AI Studio (Gemini Flash, with training and EEA caveats shown), Groq and Cerebras as fast fallbacks, and OpenRouter `:free` as the wide-choice option (explain the 50/day versus 1,000/day rule). Show live limits and training terms on provider cards.
- **(C) Sign-up:**
  - Sign in with GitHub and Google using basic scopes only, plus passkeys.
  - Cloudflare Turnstile (free) verified server-side.
  - Per-IP and new-account rate limits.
  - A vendored MIT disposable-domain blocklist.
  - No shared or anonymous model keys.
