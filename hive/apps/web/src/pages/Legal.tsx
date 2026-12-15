import { useEffect } from 'react';
import { Link } from 'react-router';
import { Markdown } from '../chat/Markdown';
import { Mark } from '../ui/icons';

// Plain-language privacy policy and terms. Public (no sign-in), linked from the front page and from Google's
// sign-in screen. They describe what this code does; whoever runs a Hive is responsible for their own server.
const PRIVACY = `Hive is open-source software. This Hive runs on its own server, and **the person who runs it** (the admin) is
responsible for it. This page says what Hive keeps and why.

## What Hive keeps
- **Your account:** your name, username, and email if you give one. Your password is stored only as a one-way hash;
  passkeys store only their public key.
- **Google or GitHub sign-in:** if you use it, Hive keeps that account's id, email, name and picture, only to sign
  you in. Hive asks Google and GitHub for nothing else.
- **What you make:** your chats, files you upload, artifacts (slides, documents, charts, web pages), memory notes
  and settings.
- **Your AI keys:** sealed (encrypted) on this server. They are used only to talk to the AI you chose.
- **Counts, not content:** the number of requests per day and per AI, used for limits and the admin's usage page.
- **Security log:** sign-ins and admin actions, with the IP address, so the admin can spot misuse.

## What Hive sends elsewhere
- Your message goes to **the AI you pick** (with your own key or account, or Hive's free AI). That company's own
  privacy policy covers what it does with it.
- **Web search**, when you turn it on, sends your search words to the search service.
- Nothing else. Hive has **no ads, no trackers and no analytics**, and it never sells or shares your data.

## Your choices
- Delete any chat at any time; it is gone from the server.
- Turn memory off in Settings → Memory.
- Remove your AI keys in Your AIs.
- Ask the admin to delete your account; this removes your chats, files, keys and settings.

## Cookies
One cookie keeps you signed in. Your theme choice is kept in your browser. Nothing else.

## Changes
If this policy changes, the new version appears on this page and in What's new.
`;

const TERMS = `By using this Hive you agree to these terms. They are short on purpose.

## Using Hive
- Hive is free, open-source software, provided **as is**, without warranty. AI answers can be wrong: check
  important facts.
- Use it lawfully. Don't use it to harm others, break into systems, spread malware or spam, or make content that
  is illegal where you live.
- Follow the terms of the AI services you connect. You are responsible for your own keys and accounts.
- Don't try to get around limits, bot checks or other people's privacy.

## Your content
- What you write and make is yours. Hive keeps it only to show it back to you (see the
  [privacy policy](/privacy)).
- A share link you make lets anyone with the link read that chat until you turn the link off.

## Accounts
- Keep your passkey, password and recovery codes safe.
- The admin can approve, turn off or ban accounts that break these terms.

## The software
Hive's source code is under the GNU AGPL-3.0 licence. If you change it and run it for others, you share your
changes under the same licence.

## Changes
If these terms change, the new version appears on this page.
`;

function Legal({ text, title }: { text: string; title: string }) {
  useEffect(() => { document.title = `${title} · Hive`; }, [title]);
  return (
    <div>
      <header className="shared-bar">
        <Link to="/" className="shared-brand" style={{ minHeight: 40 }}><Mark size={22} /><b>Hive</b></Link>
        <span className="grow" />
        <Link className="btn ghost sm" to="/privacy">Privacy</Link>
        <Link className="btn ghost sm" to="/terms">Terms</Link>
      </header>
      <main className="page" id="main" style={{ maxWidth: 760 }}>
        <div className="page-h"><h1>{title}</h1></div>
        <Markdown text={text} />
      </main>
    </div>
  );
}

export const Privacy = () => <Legal text={PRIVACY} title="Privacy policy" />;
export const Terms = () => <Legal text={TERMS} title="Terms of use" />;
