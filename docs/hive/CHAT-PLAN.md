# Hive, chat first: the plan

Built from the answers in `CHAT-QA.md`. The VISION-PLAN phase 1 work is dropped; its code is not in the branch.
The aim is a normal AI chat that can also make things (slides, documents, charts, images, web pages), shown in a side
panel, plus a team office, a few tricks nobody else has, and the old coding Hive kept as **Build**.
It can do a lot behind the scenes, but the screen stays simple. Rules stay the same: ₹0 guard on, design system, tests never call real AIs.

## Slices (each one is pushed live to hivedev.in when it works)

1. **Chat and side panel** (done, live)
   - `/` becomes the chat: a calm bee with one box, a sidebar of past chats, and *Build* for the coding Hive.
   - Box: `+` (attach a text, CSV or image file, and the tool chips Slides / Document / Chart / Image / Web page), the AI picker (Auto by default), and the mic (the browser's own dictation).
   - Answers stream in, with nice formatting, copy, retry and "answered by…".
   - Auto picks your free sources first and moves on when one is out ("Groq is resting, Gemini answered"). With nothing connected, a free no-key model answers (Pollinations), marked as such.
   - Side panel: slides build one by one, then become a thumbnail strip and a big view, with present mode, PPTX and PDF. A document gets PDF and Word downloads. A chart is interactive, with CSV and PNG downloads. An image comes from the free image service; a web page shows a live sandboxed preview with an HTML download. Every artifact has versions (v1, v2…) and a full-screen view.
2. **(done)** **Library, search, folders, share links, memory** (the "Memory updated" note and a memory page), and web search with sources.
3. **(done)** **Unique tricks:** ask all the AIs at once (vote cards), automatic debate for facts, code and maths, swarm with the live hive animation, the free-limit radar (meter plus page), and "turn anything into anything".
4. **Canvas in the panel** (mind maps, planning, mood boards, comparisons), study mode, and custom bees with a gallery.
5. **Voice** (full-screen bee and in-chat bar), daily tasks set up from chat, and delivery to the inbox, email, push and Telegram.
6. **Team office:** invites, channels, the hive map, presence, @Scout in channels, shared keys first, co-editing, and calls through a free-tier media server.
7. **Landing page** (showcase plus a live chat box) and sign-up with Google, GitHub and magic links. The phone app is installable.
