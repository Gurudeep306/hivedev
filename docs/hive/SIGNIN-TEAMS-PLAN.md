# Sign-in page, Google sign-in and team sign-in: plan

Asked for (Dec 2026): a better sign-in page that brings back the richer honeycomb of the earlier design in today's
style, a complete "Continue with Google", and a way for a team to sign in to its own team space. The owner adds the
Google connection later, so everything works (and is tested) before it is turned on.

## The page

- Left: the honeycomb returns as a **honey band**. Cells in the band are filled with honey (a soft gradient with a top
  highlight), edges are hairlines, and bees fly in and fill new cells that stay filled. Calm, not bright. One bee
  follows the pointer. All motion stops for reduced-motion users.
- Right: a two-way switch, **Personal | Team**.
  - Personal: Continue with Google, Continue with passkey, then "or" and username + password.
  - Team: "Your team's address" (e.g. `acme`). Hive shows the team's name and its ways in: Google (only
    `@acme.com` accounts, if the team set a domain), passkey, password. Under it: "Have a join code?" to join a team.
- Google not set up yet: the button still shows; it explains that the owner turns it on in Settings → Sign-in.

## Google sign-in (OpenID Connect, code flow with PKCE)

- The owner pastes a Google OAuth client ID and secret in **Settings → Sign-in** (free; steps shown on that page).
  The secret is sealed with the instance key, like the GitHub App's.
- `GET /api/auth/google/start?next&team&join&link` stores a one-time state (10 minutes) and a cookie that binds it
  to this browser, then sends you to Google.
- `GET /api/auth/google/callback` checks state and cookie, swaps the code, reads who you are, then:
  1. a Google account already linked → signed in;
  2. `link` (signed in, from Settings) → links Google to your account;
  3. a team sign-in where your verified email is at the team's domain, or a valid join code → a new account joins
     that team as a member;
  4. open sign-up → a new member account;
  5. otherwise → back to sign-in with a plain reason.
- No automatic linking by email: Hive emails are not verified, so matching on them could hand over an account.
- The callback answers with a small page that moves on to the app, so the strict session cookie is sent.

## Teams

- A team has a name, an address (slug), an optional Google domain and a join code. Members are owner, admin or member.
- Any member of the Hive can make a team. Only Hive admins can set a Google domain, and public mail domains
  (gmail.com, outlook.com…) are refused, so a team can't open the Hive to everyone.
- A join code makes an account (or adds you) as a team member. Team admins can make a new code, which stops the old one.
- New screen **Teams** (`/teams`, `/teams/:slug`): your teams, make a team, members, join code, Google domain, leave.
- Shared keys, shared chats and the team pool build on this later (Part A of the roadmap).

## Tests (no real Google)

A fake Google answers the token and userinfo calls through `hive.fetch`. Tests cover: start → callback sign-in, state
mismatch, unknown account with sign-up closed, team domain join, wrong domain, join code, link from Settings, public
domain refused, team permissions.
