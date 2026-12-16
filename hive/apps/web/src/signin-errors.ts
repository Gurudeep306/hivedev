/** What each ?error= from the Google or GitHub round trip means, in plain words. */
export const SIGNIN_ERRORS: Record<string, string> = {
  google_off: 'Google sign-in isn’t turned on yet. The owner turns it on in Admin panel → Sign-in.',
  google_expired: 'That Google sign-in took too long. Try again.',
  google_cancelled: 'You cancelled the Google sign-in. Try again, or use another way below.',
  google_failed: 'Google didn’t confirm who you are. Try again in a moment.',
  no_account: 'No Hive account uses that Google account yet. Sign in another way, then connect Google in Settings.',
  wrong_domain: 'That Google account isn’t at this team’s domain. Use your work account.',
  code_invalid: 'That join code didn’t work. Ask your team for a new one.',
  email_unverified: 'Google hasn’t verified that email address yet. Verify it with Google, then try again.',
  account_off: 'This account is turned off. Ask an admin of this Hive.',
  team_unknown: 'There’s no team at that address. Check the spelling with your team.',
  sign_in_first: 'Sign in first, then connect Google in Settings.',
  google_taken: 'That Google account is already connected to someone else on this Hive.',
  github_off: 'GitHub sign-in isn’t turned on yet. The owner turns it on in Admin panel → Sign-in.',
  github_expired: 'That GitHub sign-in took too long. Try again.',
  github_cancelled: 'You cancelled the GitHub sign-in. Try again, or use another way below.',
  github_failed: 'GitHub didn’t confirm who you are. Try again in a moment.',
  github_taken: 'That GitHub account is already connected to someone else on this Hive.',
  throwaway: 'That email is from a throwaway-inbox service. Use an email you keep.',
  banned: 'This account can’t use this Hive.',
  waiting: 'Your account is waiting for an admin to approve it. You can sign in once they do.',
  bot_check: 'Do the quick check that you’re a person below, then press the button again.',
};

/** What Settings shows after the Connect Google round trip (?google=…). */
export const LINK_RESULT = (code: string, who = 'Google') => code === 'linked' ? null : SIGNIN_ERRORS[code] ?? `${who} didn’t connect. Try again.`;
