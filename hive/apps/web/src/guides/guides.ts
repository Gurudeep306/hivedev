import type { Step } from '../ui/Walkthrough';

// Every set-up flow, step by step. `clip` names a real recording in /guides (made by scripts/record-guides.mjs from
// the real Hive, or by scripts/record-outside.mjs on the companies' own sites). `outside` says where a step happens
// when it isn't in Hive. Keep these in step with the recorders' clip lists.

const here = () => (typeof location === 'undefined' ? 'https://hivedev.in' : location.origin);

/** Planned steps that end with a plan account answering in chat. Shared by the cloud box and plan account guides. */
const planTail = (where: string): Step[] => [
  { title: 'Add a plan account', text: `In “Your plan accounts”: Add account → pick the plan → give it a name → Runs on “${where}” → Add and sign in.`, clip: 'plan-add' },
  { title: 'Sign in on the company’s own page', text: 'Click “Open sign-in page”, sign in with your own account and copy the code it shows.', clip: 'claude-signin', outside: { url: 'https://claude.ai/login', site: 'claude.ai' } },
  { title: 'Paste the code and click Sign in', text: 'Your login stays on that machine, never on Hive’s server.', clip: 'plan-paste' },
  { title: 'Pick it in any chat', text: 'From any device. Add more accounts the same way.', clip: 'plan-chat' },
];

export const boxSteps = (): Step[] => [
  { title: 'Click “Connect GitHub”', text: 'In the Cloud box card on this page.', clip: 'box-connect' },
  { title: 'Click “Authorize” on GitHub', text: 'GitHub asks if Hive may manage your codespaces. That is all it asks for.', clip: 'gh-authorize', outside: { url: 'https://github.com/settings/applications', site: 'github.com' } },
  { title: 'Click “Make my cloud box” and confirm it’s you', text: 'It goes into your own GitHub account on your free quota. It takes about 3 minutes and pairs itself.', clip: 'box-make' },
  ...planTail('Cloud box'),
];

export const planSteps = (): Step[] => planTail('your cloud box or computer');

export const boxAppSteps = (): Step[] => [
  { title: 'Open “New OAuth App” on GitHub', text: 'github.com → Settings → Developer settings → OAuth Apps → New OAuth App.', clip: 'gh-oauth-new', outside: { url: 'https://github.com/settings/applications/new', site: 'github.com' } },
  { title: 'Fill it in and register', text: `Name: anything (e.g. Hive cloud box). Homepage URL: ${here()}. Callback URL: ${here()}/api/box/github/callback.`, clip: 'gh-oauth-register', outside: { url: 'https://github.com/settings/applications/new', site: 'github.com' } },
  { title: 'Generate a client secret and copy both', text: 'Copy the Client ID, click “Generate a new client secret” and copy it at once: GitHub shows it only once.', clip: 'gh-oauth-secret', outside: { url: 'https://github.com/settings/developers', site: 'github.com' } },
  { title: 'Paste them here and save', text: 'Client ID and secret below, check the repository and branch, then “Turn on cloud boxes”.', clip: 'box-app-save' },
];

export const keySteps = (p: { id: string; name: string; keyUrl: string; freeTier: boolean; costsMoney: boolean }): Step[] => {
  const site = new URL(p.keyUrl).host;
  return [
    { title: `Make a key on ${site}`, text: `Sign in${p.freeTier ? ' (a free account is enough)' : ''}, click Create key${p.costsMoney ? ' (add credits or a card there first)' : ''}, name it “Hive”, and copy it straight away.`, clip: `key-${p.id}`, outside: { url: p.keyUrl, site } },
    { title: 'Paste it in Hive and save', text: `Hive checks it with ${p.name} before saving it, sealed with your own key. (The recording shows Groq; every provider works the same way.)`, clip: 'key-add' },
    { title: 'Use it in any chat', text: 'Auto uses it when it fits, or pick it in the chat’s AI menu.', clip: 'key-chat' },
  ];
};

export const pairSteps = (): Step[] => [
  { title: 'Open “Pair a machine” and download the Bridge', text: 'Bridge page → Pair. Download hive-bridge.mjs (one file, from your own Hive; you need Node.js 22+).', clip: 'bridge-open' },
  { title: 'Run the pair command, then start it', text: 'In a terminal, in the folder you downloaded it to. Hive shows “Paired” and then “Connected” as it happens.', clip: 'bridge-pair' },
];

export const githubAppSteps = (): Step[] => [
  { title: 'Click “Create on GitHub”', text: 'Fill in an organization only if the app should belong to one.', clip: 'gh-app-start' },
  { title: 'Click “Create GitHub App” on GitHub', text: 'GitHub shows the app Hive asks for, with only the permissions it needs. GitHub then sends you back.', clip: 'gh-app-create', outside: { url: 'https://github.com/settings/apps', site: 'github.com' } },
  { title: 'Install it on the repositories you choose', text: '“Install on repositories” → Only select repositories → tick them → Install.', clip: 'gh-app-install', outside: { url: 'https://github.com/settings/installations', site: 'github.com' } },
];
