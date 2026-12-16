/** The "What's new" panel. Keep in step with hive/CHANGELOG.md (CI checks every version here has a heading there). */
export type Release = { version: string; date: string; title: string; items: string[] };

export const RELEASES: Release[] = [
  {
    version: '0.1.0', date: '2026-12-15', title: 'The first public release',
    items: [
      'Share an AI key with your team: teammates chat with it, the key and its limits stay yours.',
      'Reminders in your Inbox before a key expires or a free allowance runs out. Start free with OpenRouter, Groq, Gemini or Cerebras.',
      'Add PDFs, Word, PowerPoint and Excel files, or pictures, to a chat. Pictures go to an AI that can see them.',
      'Study mode: Scout teaches step by step and asks you questions. The Study page keeps your place in every topic.',
      'Links you paste are read and shown as cards.',
      'A new sign-in page: a strap of honey with bees on the left; Google, passkey or password on the right, plus a Team side and join codes.',
      'Teams: make a team with its own sign-in address and join code, manage people and roles, and let your company’s Google accounts in by domain.',
      'The Admin panel is one page now: a live status strip, a bar that follows your scroll, and press / to find any setting.',
      'Fold the side menu into a slim rail of icons (press [). Hover it to peek it open.',
      'Control Room → Members: see anyone’s signed-in devices and sign them out, export their data, or delete them and hand their work to someone you choose.',
      'Break-glass now stops runs, pauses Playbooks and revokes pairing codes, the backup pull token and other people’s push subscriptions, then shows you what it did.',
      'A Version card on the Admin overview shows the version running and the newest one, and whether an update is on its way.',
      'The audit log takes a date range.',
      'Run Hive with Docker: one image and a docker-compose.yml. The Bridge is ready as an npm package.',
      'Scout: one message starts, schedules or stops runs, and it asks you before a merge.',
    ],
  },
];

export const LATEST = RELEASES[0]!.version;
const KEY = 'hive-whatsnew-seen';
export const seenLatest = () => { try { return localStorage.getItem(KEY) === LATEST; } catch { return true; } };
export const markSeen = () => { try { localStorage.setItem(KEY, LATEST); } catch { /* private mode */ } };
