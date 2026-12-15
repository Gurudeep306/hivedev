# Sign-up and safety (Build-all, part 6)

Who can join, how admins vet them, and how Hive keeps bots and throwaway accounts out. All free; everything that
needs an outside account (Turnstile keys, a GitHub OAuth app) stays off until the owner adds it.

## Who can join: three modes
Setting `signup.mode` replaces `signup.open` (old `true` reads as `open`).
- **Invite only** (default): people join with an invite link, a team join code or an allowed Google domain.
- **Open**: anyone can make a member account.
- **With approval**: anyone can ask; the account waits (`users.pending_at`) until an admin approves it. Waiting
  accounts can't sign in; they see "Waiting for approval". Admins get an Inbox note and a live badge.

## Approve and ban
- Admin → People shows a **Waiting** list with Approve and Turn down (turn down deletes the account).
- **Ban** (Manage dialog): disables the account, ends its sessions, keeps a reason, and stops the same Google or
  GitHub account and email from signing up again. Unban lifts it. Owners can't be banned.

## Bot check: Cloudflare Turnstile (free)
- The owner pastes a site key and secret in Admin → Sign-in. The secret is sealed with the instance key.
- With keys set, sign-up (password, Google, GitHub) needs a Turnstile token, checked server-side at
  `challenges.cloudflare.com/turnstile/v0/siteverify`. The widget script loads only on the sign-up page, and the CSP
  allows Cloudflare only when keys exist. Tests answer through `hive.fetch`.

## Throwaway emails
- A built-in list of common disposable domains plus the admin's own extra list. Google and GitHub sign-ups with
  those emails are refused with a plain message. On by default; admins can turn it off.

## New accounts: small daily limits on Hive free
- Accounts younger than 7 days get a daily cap on the free no-key AI (default 30 messages/day, admin-adjustable,
  0 = no cap for new accounts). Their own keys and subscriptions are never capped. Chat shows the cap and its reset.

## GitHub sign-in
- "Continue with GitHub" via a GitHub OAuth app the owner registers (client id + secret sealed like Google's).
  Code flow with state; verified primary email from `/user/emails`. Links to an existing account by GitHub id or by
  a verified email the account already has. Follows the same mode, ban, throwaway and Turnstile rules.
- Tests use FakeGitHub; nothing calls real GitHub.

## Where
- Server: `auth/safety.ts` (mode, disposable list, Turnstile, new-account cap), `auth/github-signin.ts`,
  routes in `routes/signin.ts` and `routes/invites.ts`, admin routes in `routes/admin-users.ts`, migration 0018.
- Web: Admin → Sign-in gets the mode picker, Turnstile, GitHub and safety settings; People gets the Waiting list
  and Ban; the sign-in page gets "Continue with GitHub", the bot check and the waiting screen.
