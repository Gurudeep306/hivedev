// What each page is for, in two or three plain lines, for "Explain this page". Written by hand: no AI, no cost.
export type PageHelp = { name: string; what: string; can: string[] };

const P: [RegExp, PageHelp][] = [
  [/^\/c\/[^/]+$/, { name: 'This chat', what: 'One conversation with an AI. Everything it makes (documents, slides, charts, code) opens on the right.', can: ['Edit any message you sent and ask again.', 'Switch the AI for the next answer from the box at the bottom.', 'Press Team up to have several AIs split the work.'] }],
  [/^\/$/, { name: 'New chat', what: 'Ask anything. Auto picks a free AI first, so most questions cost nothing.', can: ['Attach files or pictures with the paper clip.', 'Pick an AI yourself from the box.', 'Turn on web search for fresh facts.'] }],
  [/^\/make\/[^/]+/, { name: 'This project', what: 'A project you build by asking. The builder edits the files, and you see the result live on the right.', can: ['Click Pick, then any part of the preview, to ask about just that part.', 'Every change is a checkpoint: open Timeline to compare or go back.', 'Keep or drop a task; with GitHub linked, each task can become a pull request.'] }],
  [/^\/make$/, { name: 'Builder', what: 'Your projects: websites, apps, small tools and Python scripts that you make by asking.', can: ['Start from a template, from a sentence, or from a GitHub repository.', 'Download any project as a zip.'] }],
  [/^\/team-ups/, { name: 'Team ups', what: 'Big asks split between several AIs. Each part is answered by more than one, the best is picked, and the parts are merged.', can: ['Open any Team up to see each part and who answered it.', 'Save a split you like as a recipe.'] }],
  [/^\/models\/compare/, { name: 'Compare models', what: 'Two or more AIs side by side: scores, speed, price and what each can do.', can: ['Add or remove a model from the top.', 'Press Try it to ask one of them in a new chat.'] }],
  [/^\/models\/./, { name: 'Model page', what: 'One AI: what it is good at, its scores, limits and where you can use it.', can: ['Try it in a chat.', 'If none of your AIs runs it, add a free key for it first.'] }],
  [/^\/models/, { name: 'Models', what: 'Every AI Hive knows about, with free ones marked. Scores come from public tests and are dated.', can: ['Filter by free, open, can see pictures or can use tools.', 'Pick two or more to compare.'] }],
  [/^\/keyring/, { name: 'Your AIs', what: 'The AI services you connected. Keys are encrypted and never shown again after you add them.', can: ['Add a free key from a service to unlock more AIs.', 'See how much of each free limit you used today.'] }],
  [/^\/library/, { name: 'Library', what: 'Everything AIs made for you across chats: documents, slides, charts, pages and code.', can: ['Search, filter by kind, and open any item in its chat.', 'Download as a file.'] }],
  [/^\/extensions/, { name: 'Extensions', what: 'Tools, skills and plugins that let AIs do more, like reading a web page or using a calculator.', can: ['Turn one on to let AIs use it in chats.', 'Each shows what it can reach before you turn it on.'] }],
  [/^\/study/, { name: 'Study', what: 'Learn a topic with an AI tutor that explains step by step and checks what you understood.', can: ['Start a topic, or keep one going.'] }],
  [/^\/settings\/appearance/, { name: 'Appearance', what: 'How Hive looks: dark or light, text size and motion.', can: ['Turn off motion here or in your system settings.'] }],
  [/^\/settings\/memory/, { name: 'Memory', what: 'What AIs remember about you between chats. Nothing is kept unless you allow it.', can: ['Read, edit or delete anything remembered.'] }],
  [/^\/settings\/scout/, { name: 'Scout settings', what: 'What Scout may do in your code projects: whether it starts runs by itself, and how many at a time or per day.', can: ['Turn Scout’s code work on or off.', 'The bee on every page has her own options: open her and press the menu. Ctrl + . hides or brings her back.'] }],
  [/^\/settings/, { name: 'Settings', what: 'Your account, security, chat defaults and how Hive looks.', can: ['Set your default AI, answer length and language under Chat & AI.'] }],
  [/^\/admin/, { name: 'Admin', what: 'Run this Hive: people, limits, which AIs are allowed, usage and the audit log.', can: ['Set a daily limit per person.', 'Post an announcement for everyone.'] }],
  [/^\/inbox/, { name: 'Inbox', what: 'Things that need you: questions from running work, reminders and scheduled answers.', can: ['Answer straight from here.'] }],
  [/^\/build/, { name: 'Build with agents', what: 'Bigger code work on your own repositories, run by coding agents on your laptop or on GitHub.', can: ['Write a Work Order, start a run, and review before anything is merged.'] }],
  [/^\/teams/, { name: 'Teams', what: 'People you work with, and what you share with them.', can: ['Invite someone with a link or a code.'] }],
];

export const helpFor = (path: string): PageHelp => P.find(([re]) => re.test(path))?.[1] ?? { name: 'This page', what: 'A part of Hive. Ask me what you want to do and I’ll take you there.', can: [] };
