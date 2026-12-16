# Security

Hive holds keys to people's AI subscriptions and GitHub repositories, so security reports matter more than anything
else here. Thank you for taking the time.

## Report a vulnerability

**Please don't open a public issue.** Report it privately on GitHub: open the repository's **Security** tab and choose
**Report a vulnerability**. Include what you found, how to reproduce it, and what an attacker could do with it.

You'll get a reply in that private thread. Once a fix is out, we credit you in the CHANGELOG unless you'd rather not
be named.

## Supported versions

| Version | Supported |
|---|---|
| 0.1.x (newest) | Yes |
| Older | No: update first |

Servers installed with `deploy/setup.sh` update themselves every 5 minutes. Docker users pull the newest image.

## What's in scope

The server (`apps/server`), the web app (`apps/web`), the Bridge (`apps/bridge`), the installers in `deploy/`, and the
Docker image. Reports about a provider's own service (an AI API, GitHub) belong with that provider.

## How Hive is built to be safe

- Sign-in with passkeys; a fresh check (step-up) before anything sensitive; recovery codes.
- Keys are sealed per person, and can be locked behind a passkey.
- Every action is in an append-only audit log. Break-glass signs everyone else out and stops all runs.
- The Bridge works only in folders you add and runs only the programs you allow, and never reads your agents'
  login files.
- The ₹0 guard blocks anything that costs money unless the owner allows it, with a cap per source.
- Isolation tests cover every route; a secret scan runs on every run's changes. The full review is in
  [`docs/hive/SECURITY-REVIEW.md`](../docs/hive/SECURITY-REVIEW.md).
