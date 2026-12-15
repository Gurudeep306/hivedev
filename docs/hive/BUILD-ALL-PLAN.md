# Plan: finish every remaining part (15 Dec 2026)

The owner asked to finish all remaining parts, step by step, each working properly, before deciding what to add or drop.
Google, GitHub and the other owner-only set-ups are left for the owner to do later.
This file sets the order. The details of each part come from `CLOUD-PLAN.md` and `CHAT-PLAN.md`.

## Rules for every part
- Server first, with tests that use only stand-ins. Then the web screens, following the design system.
- Add new pages to the UI audit and the demo; the audit must show 0 blocking and 0 warnings.
- `ci-local.sh` must pass before each push, and GitHub's checks must be green after it.
- Update CHANGELOG, What's new and HANDOFF.
- Take screenshots in dark, light and phone.
- Commit and push one part at a time.

## Order

| # | Part | What "done" means |
|---|---|---|
| 1 | **Chat: files, pictures, links, study** | Attach PDFs (read in the browser), pictures (sent to AIs that can see; otherwise said plainly), and Word/text files. Links read are shown as cards. Study switch in the box, a progress strip, quick replies (hint, another way, next step) and a `/study` page with topics and progress. |
| 2 | **Your AIs: several keys, team pool, reminders** | Each provider can hold several labelled keys, and a chat can pick a key. A key can be shared with a team: members see "Shared by …", and Auto falls back across the pool. The sharer's ₹0 guard and caps still apply. Reminders go to the Inbox before a key or allowance runs out. A "Start free" card is added. |
| 3 | **Catalogs** | Skills (`SKILL.md` packs) are synced from open sources. "New" badges appear. Admin → Catalogs shows freshness, a "Check now" button and what's new. |
| 4 | **Extensions** | An `/extensions` page lists MCP tools and skills, open source first. Each person installs for themselves; the keys an extension needs go into the vault. Admins can block an extension or install it for everyone. Safe updates install themselves. Installed tools are handed to the user's agents (ACP `mcpServers`). |
| 5 | **Admin: people and usage** | Each person shows last seen, connected AIs, requests and errors (never content). There are 30-day charts per day, per AI and per person, and Overview gets a "needs attention" list. |
| 6 | **Sign-up and safety** | Sign-up can be open, by invite or with approval. Admins can approve or ban. There is a free bot check (Turnstile) once the owner adds keys. New accounts get small daily limits on the free no-key AI. GitHub sign-in works once the owner registers the app. |
| 7 | **Artifact upgrades** | Better slides (themes, layouts, real PPTX), documents (Word export and editing), charts, and web pages (a safer preview and a code view), following `research/reports`. |
| 8 | **Final check** | Every test, the full UI audit, a crawl of every page and screenshots of everything, and the live site checked. |

After these are done, the remaining CHAT-PLAN slices (custom bees, voice, daily tasks, team office) are offered to the owner.
