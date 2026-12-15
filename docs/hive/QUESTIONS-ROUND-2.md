# Questions, round 2

These cover the asks from 15 Dec 2026:
- easier AI connections, and the Grok failure;
- cloud agents that work with the laptop off;
- catalogs that update themselves;
- the admin panel;
- extensions;
- UI issues;
- study mode.

**How to answer:** reply with the number and your answer, for example "12: b". Short is fine. Skip anything you don't mind about: the part in **[brackets]** is what I'll do if you skip it.

## A. Grok and connecting AIs

1. When Grok failed, did you mean **Grok by xAI** (x.ai, Elon Musk's company) or **Groq** (groq.com, the free fast one)? **[I've fixed both]**
2. What did the screen say when it failed? A screenshot or the exact words help. **[I've fixed the two likely causes]**
3. Does your xAI account have credits, or are you on a free credit programme? xAI keys don't work with $0 credit. **[I assume no credits]**
4. Grok costs money per request. Should Hive let you use it, with a monthly cap you choose? That means turning the ₹0 guard off for that one source. **[No: it stays off until you say so]**
5. Which AIs do you use most today? Name them all. **[Claude, ChatGPT, Gemini, Groq, OpenRouter free]**
6. Should "Paste any key" be the first thing on the Keyring page, above the list? **[Yes]**
7. Should Hive suggest the best **free** AIs to connect first, with a one-click "Get a free key" for each? **[Yes: Groq, Gemini, OpenRouter, Cerebras]**
8. For providers that offer "Sign in with…" instead of a key (OpenRouter has this), should Hive always prefer the sign-in button? **[Yes]**
9. Should Hive warn you a few days **before** a key expires or a free allowance runs out? **[Yes, in Inbox]**
10. When one AI fails mid-answer, should Hive switch to the next one without asking, or ask first? **[Switch, and say so in one line]**
11. Should every person in your Hive bring their own keys, or should the owner's keys be shared with members? Sharing is allowed by some providers' terms and not others. **[Own keys only; the owner can share free ones]**

## B. Cloud agents (laptop off)

12. Where should the cloud agents run?
    - (a) on the same Azure server as Hive (₹0, but small: ~1 GB memory, one agent at a time);
    - (b) a bigger free server you sign up for (Oracle Cloud Always Free: 4 cores, 24 GB; needs a card for identity checks, ₹0);
    - (c) both, using the bigger one when it's there.

    **[(a) now, (c) later]**
13. Is it OK for Hive to add 2 GB of swap on the Azure server so agents fit? It slows things a little but stops crashes. **[Yes]**
14. Which memberships do you have, and which plan? Claude (Pro / Max 5x / Max 20x), ChatGPT (Plus / Pro), Google AI (Pro / Ultra), GitHub Copilot (Pro / Pro+). **[Claude Max, ChatGPT Plus]**
15. Claude's server sign-in gives a token that lasts about a year. Is it OK for Hive to keep that token sealed in its vault, used only by you? **[Yes]**
16. ChatGPT/Codex needs "device code login" switched on once in ChatGPT → Settings → Security. Fine to show that as step 1? **[Yes]**
17. Google changed how Gemini CLI signs in with AI Pro/Ultra this year. If that sign-in isn't possible on a server, is a free Gemini API key good enough for Google? **[Yes]**
18. Should cloud agents be usable from **chat** too, not only in Build? For example, "Ask Claude (your plan)" in the AI picker. **[Yes]**
19. If both the laptop and the cloud are on, which goes first? **[The laptop: faster, and it has your files]**
20. Should other people in your Hive be able to sign in **their own** memberships on the cloud agents? Each login is used only by its owner, as the plans' terms require. **[Yes, own login only]**
21. Can cloud agents read and write your GitHub repositories (through Hive's GitHub App), like the laptop Bridge does? **[Yes, same rules]**
22. How long can one cloud job run before Hive stops it? **[30 minutes]**
23. Should Hive pause cloud jobs when the server is low on memory or disk, and tell you? **[Yes]**
24. Do you want a "Sign in again" reminder when a membership sign-in stops working? **[Yes, Inbox and push]**

## C. Catalogs that update themselves

25. Hive now checks, once a day: models.dev (providers and models), OpenRouter (free models), the MCP Registry (extensions), the ACP registry (agents) and Hive's own feed. Is once a day right? **[Yes; admins can press "Check now"]**
26. models.dev lists ~300 providers. Should all of them show in "Add a source", or only when you search? **[Only when you search, plus a "More providers" button]**
27. When a new **free** model appears, should Hive tell you? **[Yes, one weekly digest]**
28. Should Hive switch Auto to a new free model by itself if it's better, or ask first? **[Ask first]**
29. Should model prices be shown in ₹ (at the rate set in Admin) or US$? **[₹ with US$ in small text]**
30. Should Hive's own feed file (in this repo) be editable from the Admin panel, so you can fix a provider without code? **[No: edits go through the repo]**
31. Should new coding agents from the ACP registry appear as "New" on the Agents page? **[Yes]**

## D. Admin panel

32. You said the admin panel should be built differently. Which do you prefer?
    - (a) its own area with one row of tabs at the top;
    - (b) its own area with its own sidebar replacing the main one;
    - (c) one long page of cards, like a dashboard.

    **[(a)]**
33. Should Settings then hold **only** your own things (account, memory, notifications)? **[Yes]**
34. What should the admin Overview show first? Pick your top 3: health, people, spending, failing keys, backups, updates, catalogs, extensions, activity. **[Health, things needing attention, spending]**
35. Should admins see charts (requests per day, per AI, per person)? **[Yes, last 30 days]**
36. Should there be "admin" and "owner" levels, with only the owner able to change money and danger settings? **[Yes, as now]**
37. Do you want an "invite by link" with an expiry and role, shown big on the People tab? **[Yes]**
38. Should admins be able to see each person's usage, but never their chats or keys? **[Yes]**
39. Should the Admin panel work fully on phone? **[Yes]**
40. Should the Admin panel be hidden from the main menu for non-admins (not just greyed out)? **[Hidden]**

## E. Extensions

41. By "extensions", did you mean MCP servers (tools the AI agents can use, like Graphify, GitHub, databases, browsers)? Or something else too, like themes or plug-ins for Hive itself? **[MCP servers]**
42. Show **only open-source** extensions, or all of them with an "Open source" badge? (Graphify itself is listed in the registry but shows no source code link.) **[All, open-source first, with a filter]**
43. Who can install an extension: only admins, or anyone for themselves? **[Admins for the whole Hive; anyone for themselves]**
44. Should extensions update by themselves when a new version comes out, or wait for a click? **[Wait for a click; show "Update available"]**
45. Extensions that need a key (e.g. a GitHub token): should Hive ask for it when installing and keep it sealed? **[Yes]**
46. Should chat (Scout) also use extensions, not only coding agents? This needs more work (tool calling). **[Yes, after the cloud agents]**
47. Any extensions you definitely want first? E.g. GitHub, filesystem, browser (Playwright), web search, Notion, Google Drive, Graphify. **[GitHub, Playwright, Graphify]**
48. Should Hive block extensions that can run commands on the server unless an admin agrees? **[Yes]**

## F. UI issues

49. Which pages feel worst? Please list them, or send screenshots. **[I'll review every page]**
50. What exactly feels wrong: too much text, too crowded, hard to find things, ugly colours, slow, broken on phone? **[All of these get checked]**
51. Do you mostly use Hive on a phone or a computer? **[Both, phone first for chat]**
52. The main menu has many items (Build, Work, Your AI, Account). Should it be shorter, e.g. Chat, Library, Build, AIs, Settings, with the rest inside them? **[Yes, shorter]**
53. Do you want light mode as the default for new users, or keep dark? **[Keep dark, per the design rules]**
54. Should the "Add a passkey" button at the top stay until you add one? **[Show it once a day, then a small dot]**
55. Any app you'd like Hive to feel like? E.g. ChatGPT, Claude, Perplexity, Notion, Linear. **[Claude and Linear]**
56. Should every page have a short "what this page is for" line, or is that too much text? **[One short line]**

## G. Study mode (half built)

57. Is study mode still wanted now, or should it wait until the cloud agents and admin panel are done? **[Finish it after the admin panel]**
58. In study mode, should the tutor quiz you at the end of a topic? You said no quizzes earlier. **[No quizzes, as you said]**
59. For YouTube links, if there's no transcript, should Hive try to make one by listening to the audio? It's slow and may need a free speech service. **[No, say so instead]**
60. Should study progress show on the home screen ("Continue: Photosynthesis, step 3 of 5")? **[Yes]**

## H. Everything else

61. Your phone or browser: should Hive send push notifications for finished cloud jobs and new free models? **[Jobs yes, models weekly]**
62. Do you want Hive to be in more languages than English (e.g. Hindi, Kannada)? **[Not now]**
63. Will other people (friends, classmates, a team) use your Hive soon? How many? **[2–5 people]**
64. Should the public site hivedev.in let anyone sign up, or invite-only? **[Invite-only]**
65. Is there a deadline, such as a demo, a submission or a launch? **[None]**
66. What matters most if time is short: (a) cloud agents, (b) easy connections, (c) admin panel, (d) extensions, (e) UI polish, (f) study mode? Put them in order. **[b, a, e, c, d, f]**
67. Do you have the Azure student credit still, and until when? Hive reminds you before free hosting ends. **[I assume yes, for the year]**
68. Is it OK to make the Azure server bigger only if it stays free (student credit)? **[Ask me first every time]**
69. Should I keep sending screenshots after every piece, or only at the end of each part? **[After each part]**
70. Anything I haven't asked that you'd like Hive to do? **[–]**
