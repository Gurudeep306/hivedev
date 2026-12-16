# Hive security review

Date: 15 Dec 2026 · Scope: the new Hive in `hive/` (server, web app, Bridge) as it runs on hivedev.in.
Every fix listed here has a test. Re-run this review before each public release.

## How it was checked
| Check | Result |
|---|---|
| `pnpm audit` (all packages, dev included) | **No known vulnerabilities** |
| Secret scan of the tree (`apps/server/scripts/secret-scan.ts`) | 9 hits, **all test fixtures** (the AWS documentation example key, generated test keys, fake `gsk_…` strings). No real secret. |
| Secret search across the whole git history (AWS, GitHub, OpenAI/Anthropic/OpenRouter, Slack, Google keys, private keys) | Only the same test fixtures |
| Tenant isolation: every registered route, called signed out, as another member, as a viewer and as an admin (`test/isolation.test.ts`) | Every call refused or empty; no 500s |
| Live headers on hivedev.in | CSP `default-src 'self'; script-src 'self'`, `frame-ancestors 'none'`, HSTS (1 year, subdomains), `nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: same-origin`, COOP `same-origin`, camera and location off |
| Cross-site writes on hivedev.in | A POST without the `x-hive` header → 403; with another site's `Origin` → 403 |
| Full browser crawl of every page | No console errors, no failed requests |

## Area by area
| Area | How it's protected | Tests |
|---|---|---|
| Sign-in and sessions | scrypt password hashes (same work whether or not the account exists), passkeys (WebAuthn, checked against this site only, one-time challenges), recovery codes used once; session cookie `__Host-hive`, HttpOnly, Secure, SameSite=Strict, 30 days, stored as a SHA-256 hash | `auth.test.ts` |
| Step-up | Sensitive actions need a passkey or password check from the last 10 minutes; the last sign-in method can't be removed | `auth.test.ts`, `step-up.ts` |
| Guessing | Rate limits on password login, recovery codes, password step-up and setup | `auth.test.ts` "rate-limits password guessing" |
| CSRF | Every write needs the `x-hive` header and a same-site `Origin`; cookies are SameSite=Strict | live check above |
| Vault | Secrets sealed with AES-GCM, bound to their owner and item (can't be moved); optional passkey-locked keys (PRF) so a server break-in can't open them | `vault-audit-stream.test.ts`, `lock.test.ts` |
| Roles | Owner, admin, member, viewer; admins can't manage admins; viewers change nothing | `auth.test.ts`, `isolation.test.ts` |
| Bridge | Pairing codes are single-use and short-lived; every command to a Bridge is signed and checked; agents work only in folders you add; worktree tools refuse paths and symlinks outside the work folder | `bridges.test.ts`, Bridge tests |
| GitHub | Hive's own GitHub App, keys sealed on the server; webhooks checked with HMAC-SHA256 in constant time before anything is read | `control.test.ts` |
| Search and ask | Results only from your own projects; members, viewers and admins can't find another person's words | `isolation.test.ts` |
| Live updates (SSE) | Each event goes only to its owner (or admins for admin events); missed events replay per user | `vault-audit-stream.test.ts` |
| Runs | Weakened tests and found secrets always stop for you; secrets are removed and the branch squashed before any push; nothing merges without you; ₹0 guard on by default, Scout can't lift it | Bridge `pipeline.test.ts` |
| Push notifications | Only to public HTTPS hosts (no internal addresses) | `push.test.ts` |

## Findings and fixes
| # | Finding | Severity | Fix |
|---|---|---|---|
| 1 | Empty PATCH bodies on `/api/me` and `/api/projects/:id` answered 500 | Low | Fixed; covered by the "nothing answers 500" isolation test |
| 2 | The session answer endpoint checked the request before sign-in | Low | Fixed: sign-in first |
| 3 | Deleting another person's push subscription said "not yours" instead of "not found" | Low (tells that an id exists) | Fixed: 404 |
| 4 | Worktree tools could follow a symlink out of the work folder | **High** | Fixed: refused; test "worktree tools refuse symlinks that point outside the work folder" |
| 5 | A dev-only esbuild advisory | Low (dev server only) | Overridden to a patched version |
| 6 | Signed-out pages asked `/api/auth/me` and logged a 401 each time | Info | Fixed: `/api/setup` says whether you're signed in |
| 7 | Hosting details defaulted to an old provider and date | Info | Fixed: "Not set" until the owner fills it in |

## Open points (not bugs)
- **The repository is public.** It holds no personal details or secrets. The only server detail is the old AWS
  address in `AZURE-GUIDE.md`; release that address in AWS (the guide shows how), after which it means nothing.
- **The old Hive (`client/` at the root)** is in the repo and its history. It isn't served any more.
- **Single server:** the master key lives on the same machine as the data. Passkey-locked keys (above) are the
  answer for keys that matter most; the docs say this plainly.
