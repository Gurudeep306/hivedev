/** What each ?error= from the Google round trip means, in plain words. */
export const SIGNIN_ERRORS: Record<string, string> = {
  google_off: 'Google sign-in isn’t turned on yet. The owner turns it on in Settings → Sign-in.',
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
};

/** What Settings shows after the Connect Google round trip (?google=…). */
export const LINK_RESULT = (code: string) => code === 'linked' ? null : SIGNIN_ERRORS[code] ?? 'Google didn’t connect. Try again.';
