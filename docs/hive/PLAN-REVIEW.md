# Hive plan review: errors found, fixes, and new features (draft 1)

> **Superseded as the plan by [MASTER-PLAN.md](MASTER-PLAN.md) (14 Dec 2026).** This file is kept as the research record; where they disagree, MASTER-PLAN wins.

This reviews `REDESIGN-PLAN.md` and `UI-SYSTEM-RESEARCH.md`. I checked every claim and looked for contradictions, risks and missing pieces, then researched what's needed to fix them. **Research and plan only; nothing is built.**

Severity:
- 🔴 **would hurt you** (data loss, security, Hive going offline)
- 🟠 **a real bug in the plan**
- 🟡 **a polish gap**

---

## Part A: errors and anomalies

### 🔴 A1. Hive could go offline in May 2027 (hosting)

- **The problem:** Under AWS's new Free plan, the plan ends at the earlier of:
  - 6 months after the account was opened, or
  - when the credits run out.
- When it ends, the account must be **upgraded to a paid plan or it closes**. Your console showed about 153 days left, ending around 14 May 2027. My plans treated the server as free until then and said nothing about what happens after.
- **Fix:**
  - Before May 2027, upgrade the account to the paid plan. Unused credits keep working after the upgrade until they expire.
  - Set an AWS **budget alarm** at $1, $5 and $10 so nothing surprises you.
  - Put a **countdown to the plan end date** in Hive's Control Room.
  - Back up Hive's database **off the server**, so even a closed account loses nothing (see A9).

### 🔴 A2. Your server is in Sweden, but you're in India (speed)

- **The problem:**
  - You rejected Render because its servers aren't in India, yet Hive runs in **Stockholm**. That's roughly 130–160 ms each way from India, so every click and every streamed word pays it.
  - AWS credits are **global**, so Mumbai (ap-south-1) costs the same from your credits.
  - The same small free-tier server sizes are eligible there too (t3.micro, t3.small, t4g.micro, t4g.small).
- **Fix:** move Hive to **Mumbai**, on a t4g.small (2 GB of memory, ARM) if it's covered, or a t3.small.
  - That's a one-time move: a new server, the same installer, then DNS pointed at the new address.
  - Expect Hive to feel noticeably faster.
- Model APIs are mostly in the US either way, so this mainly speeds up the interface, not the AI.

### 🔴 A3. The plan had no security model for an AI that can merge and deploy

- **The problem:** the Master reads untrusted text all the time: repository files, issues, pull-request comments, web pages, tool output.
  - **Prompt injection** is OWASP's #1 risk for AI apps: hidden instructions inside that text can steer the model.
  - **"Excessive agency"** has risen to #3: an AI with more tools, permissions or autonomy than it needs.
  - My plan gave the Master merge powers, secrets and the internet with no guard rails.
- **Fix:** a Hive **security model**, built into the design rather than added later:
  1. **Least power per role.**
     - Workers can't merge, read secrets or change settings.
     - The Master can open pull requests, but **merging and deploying always need your hold-to-confirm**, unless you create a written rule for one repository.
  2. **Untrusted text is labelled as untrusted** in every prompt, and in the interface: a small "external content" mark on anything an agent read from outside.
  3. **No secrets in agent context, ever.**
     - Keys are injected by the server at the moment of a call.
     - Agent output is scanned for keys before any commit; there's also a secret scanner in CI.
  4. **Network allow-list for workers on machines:** only package registries, GitHub and model APIs.
  5. **Budget hard-stops:** a run stops itself at its cap, so an injection can't burn your money.
  6. **Every privileged action goes to the audit log**, which only you can read.
  7. **Branch protection on `main`** (via rulesets): pull requests only, CI must pass. Even a hijacked agent can't push to `main`.

### 🔴 A4. No way back in if you lose your passkey or password

- **The problem:** the plan made passkeys the main sign-in but gave no recovery route. Hive is owner-only, so locking yourself out means locking yourself out for good.
- **Fix:**
  - Show **10 one-time recovery codes** at setup, to download or print.
  - Allow more than one passkey (Mac, phone).
  - Provide a server-side reset command, run over SSH, as the last resort.

### 🟠 A5. Holding Space for voice breaks the keyboard

- **The problem:** Space presses the focused button, ticks checkboxes, scrolls the page and types spaces. Using it for push-to-talk everywhere would misfire constantly.
- **Fix:**
  - Push-to-talk uses a **dedicated, changeable key**. The default is holding **⌥ Option + Space**, or a mouse click-and-hold on the mic button.
  - Plain Space works for push-to-talk **only** inside the focused voice dock.

### 🟠 A6. Some shortcuts clash with the browser or the old Hive's choices

- **The problem:**
  - The old Hive used **⌘J** (Chrome opens Downloads) and **⌘⇧I** (opens Developer Tools).
  - My plan used **⌘B** to hide the sidebar, which bolds text inside the composer.
  - Single-letter keys (**J/K/X** in tables) also fail WCAG 2.1.4 unless they can be switched off or remapped. They only work when the list itself has focus.
- **Fix:** a researched shortcut map:
  - ⌘K for commands, `?` for help, **G then letter** to go somewhere (G P = projects).
  - ⌘. to stop the current run; ⌘\ to toggle the sidebar.
  - Single letters only in focused lists.
  - All shortcuts can be changed in Settings, and single-key ones can be turned off.

### 🟠 A7. Amber means three different things

- **The problem:** amber was the **accent** (main action), the **"working"** status, and also the usual **warning** colour. One colour with three meanings breaks the "one colour = one meaning" rule from the same research.
- **Fix:**
  - **Honey amber** = action and focus only: the primary button, the focus ring, the current place.
  - **"Working"** = a moving element (a thin travelling arc or a filling cell) in neutral ink. Motion carries the meaning, not colour.
  - **Warning** = a separate, warmer **ochre-orange** with its own icon (a triangle).
  - Every status keeps an icon and a word, so colour is never the only signal.

### 🟠 A8. Hold-to-confirm was used too often, and had no accessible alternative

- **The problem:**
  - I used press-and-hold for signing the Work Order, merging, deploying and deleting. Baymard calls press-and-hold "a tax levied on all users". Signing a plan happens many times a day, so it shouldn't be taxed.
  - "Hold Enter" also fights the keyboard's auto-repeat.
  - Holding can be hard for people with tremor.
- **Fix:**
  - Use hold **only** for outward, hard-to-undo actions: merge, deploy, delete a project, revoke a key.
  - Signing a Work Order is a normal click, with a 5-second **Undo**.
  - Keyboard: Enter opens a small confirm step, and Enter again confirms.
  - Settings has "Use click-to-confirm instead of hold".

### 🟠 A9. No backup plan for Hive's own data

- **The problem:**
  - Everything (chats, runs, accounts, memory) is in one SQLite file on one small server.
  - The Control Room had a "backups" item, but no destination.
- **Fix:**
  - **Nightly encrypted backup** to an S3 bucket, nearly free at this size. The backup is encrypted with a key that isn't stored with it.
  - A weekly **test restore**, with its result shown in the Control Room.
  - Export everything as one file whenever you like.

### 🟠 A10. Hindi and Hinglish wouldn't render properly

- **The problem:**
  - Voice is planned in Hindi and Hinglish, but Geist and the serif fonts don't include **Devanagari**.
  - Transcripts and replies in Hindi would fall back to a random system font, with mismatched size and spacing.
- **Fix:** add **Noto Sans Devanagari**, tuned to sit at the same visual size as Geist, plus Noto fonts for other Indian scripts on demand. The fonts load only when such text appears.

### 🟠 A11. Visual-only features had no accessible version

- **The problem:**
  - **The Comb** (hex view) and **the Score** (timeline) are visual; a screen reader can't follow a honeycomb.
  - Dragging a task to another agent fails WCAG 2.5.7 (dragging needs a click alternative).
- **Fix:**
  - Every visual view has a **list view twin**, one toggle away, with the same live data.
  - Reassigning works by drag **or** by a "Move to… ▾" menu.
  - Keyboard arrows move between cells.

### 🟠 A12. "Labels on hover" for the left rail hurts finding things

- **The problem:** an icon-only rail with labels on hover hides navigation (NN/g's long-standing finding on icon-only menus).
- **Fix:**
  - The rail **shows labels by default** (about 200 px wide) and can be collapsed to icons with ⌘\.
  - It remembers your choice; tooltips appear only when it's collapsed.

### 🟠 A13. A Master with several workers can burn tokens fast

- **The problem:** Claude Code's own agent teams use about **7×** the tokens of one session (a third-party figure). My "estimated cost" on the Work Order would often be wrong.
- **Fix:**
  - The estimate shows a **range** ("₹40–₹120") based on *your* past runs, not a single number.
  - Every run has a **hard cap**: it pauses at 80% and asks you, and stops at 100%.
  - It starts with fewer workers (two by default), and the Master must justify more.
  - The "Fuel gauge" shows real spend live.

### 🟠 A14. GitHub's free Actions minutes may have changed

- **The problem:**
  - I said tests run in GitHub Actions "free within GitHub's minutes".
  - GitHub's docs still list 2,000 minutes a month (Free) and 3,000 (Pro) for private repositories. One report says that in October 2026 this became a dollar-based allowance ($12 a month on Free).
  - Copilot code review also started using Actions minutes on 1 June 2026.
  - Fix loops could spend the allowance quickly.
- **Fix:**
  - Verify on your GitHub billing page before relying on it.
  - Cap CI retries per run (default 2), and show **Actions minutes left** in the Control Room.
  - Cancel superseded runs automatically.

### 🟠 A15. Notifications on your phone weren't actually possible as written

- **The problem:**
  - "Approve from your phone" needs push notifications.
  - On iPhone, web push only works if Hive is **added to the Home Screen as a web app** (iOS 16.4+), and only after a tap to allow it.
- **Fix:**
  - Make Hive an **installable web app** (PWA): an icon, offline shell, and a splash screen in Hive's style.
  - A one-time "Add to Home Screen" guide.
  - **Web Push** for "a run needs you", "a run finished" and "CI failed", with quiet hours.

### 🟡 A16. Brand glyphs for model families

- **The problem:** agent marks with other companies' logos raise trademark questions and break the neutral look.
- **Fix:** neutral monograms in Hive's type (C, G, Q…), with the full model name in the tooltip.

### 🟡 A17. Texture could quietly break contrast

- **The problem:** contrast checks use flat colours, but text will sit on grain and engraving.
- **Fix:**
  - Test contrast against the **darkest and lightest pixel of the texture**, not the flat colour.
  - Keep engraving away from text blocks.
  - "Increase contrast" in Settings removes texture entirely.

### 🟡 A18. Composer "Enter sends" contradicts the guideline I cited

- **The problem:** Vercel's rule is ⌘+Enter to submit in a text area; I chose Enter.
- **Fix:** keep Enter for chat (everyone's habit in chat apps), as a **documented exception**, with a Settings option to use ⌘+Enter. Long-form fields (specs, Work Order edits) use ⌘+Enter.

### 🟡 A19. Instrument Serif has only one weight

- **The problem:** it can't do bold or light, which limits the type scale for headings.
- **Fix:**
  - Use it only for the very largest titles and big numbers.
  - Section headings use Geist at 600.
  - Or choose **Fraunces**, a variable font with an optical-size axis, if you want serif at more sizes. That's still your choice.

### 🟡 A20. A few numbers came from weak sources

- **The problem:** some numbers came from vendor blogs:
  - voice prices
  - sandbox prices
  - free-API limits
  - the "7×" agent-team figure
- **Fix:** they're marked as estimates. Before building each part, I'll check that provider's own pricing page and record the date.

---

## Part B: new features (researched, Hive-only, premium)

Ranked by value to you.

### Ship faster, with more confidence
1. **Live preview for every run.**
   - Each run's branch is deployed to a private preview link (through GitHub Actions; free options include Cloudflare Pages or GitHub Pages for static sites).
   - The pull request shows the link.
2. **Visual check:**
   - CI takes screenshots of key pages before and after the change, in Light and Dark.
   - The Review Deck shows them side by side with the differences highlighted.
   - The reviewer agent comments on visual problems.
3. **Merge-readiness score** for every pull request, from:
   - CI;
   - the reviewer's verdict;
   - test changes (did it add tests?);
   - the size of the change;
   - files touched outside the plan;
   - any secret-scan hits.
4. **One-tap rollback.** If the deploy watch sees errors after a merge, Hive prepares a **revert pull request**; you hold to confirm.
5. **Review comments loop.** Comments you leave on a pull request (on GitHub or in Hive) go to a worker, which fixes them and replies.
6. **Issue-triggered runs.** Label a GitHub issue `hive`; Hive drafts a Work Order and pings you.

### Run the swarm well
7. **Playbooks:** saved, reusable pipelines, such as "Dependency update", "Fix flaky test", "Add tests to module", "Security sweep" or "Docs refresh". Run them now or on a **schedule** (nightly, weekly).
8. **"Explain this"** on any change, file or agent step: a one-line why, with the source.
9. **Continue with another model:** hand a stuck task to a different agent with its full context (from the old Hive).
10. **Model scoreboard from your own data:** for each model and agent, merged-PR rate, cost per merged PR, average review score and speed. The router learns from it.
11. **Conflict forecast:** before a run starts, Hive predicts which tasks will touch the same files and suggests an order.
12. **Paste to task:** paste a screenshot of a bug, an error log or a GitHub link into the composer, and the Master turns it into a task.

### Feel premium every day
13. **Morning Brief by voice:** "Good morning" reads the overnight summary aloud in English or Hinglish.
14. **Auto theme by daylight:** Light by day and Dark after sunset in your city; or follow the system; or fixed.
15. **Focus sessions:** hide everything except one run; notifications are held until you come back, then summarised.
16. **Global search** across chats, runs, code, memory and pull requests, from the ⌘K bar, with filters typed in words ("runs last week that failed").
17. **Shortcut coaching:** after you click the same thing three times, a small, dismissible key hint shows its shortcut.
18. **Quiet hours** for notifications, plus a weekly digest of spend and shipped work.
19. **Crafted empty states:** each empty page has an engraved illustration of its own, and a first action.

### Trust and control
20. **Security centre** (in the Control Room):
    - signed-in devices;
    - passkeys and recovery codes;
    - audit log;
    - secret-scan findings;
    - which agents have which powers;
    - a "revoke all sessions" button.
21. **Spend controls:**
    - caps per run, project, model, day and month;
    - a forecast to month end;
    - "freeze all runs" in one tap.
22. **AWS and GitHub health:**
    - server memory and CPU;
    - days left on the AWS plan;
    - Actions minutes left;
    - certificate expiry;
    - the last backup and its test restore.

---

## Part C: what changes in the plan

- **Hosting:** move to Mumbai; upgrade the AWS plan before May 2027; nightly off-server backups.
- **Security model** (A3) becomes part of Phase 2 (the foundation), not an afterthought.
- **Phase 2 also gets:**
  - passkeys with recovery codes;
  - the PWA and Web Push;
  - the shortcut map;
  - the corrected colour roles;
  - the accessible twin views.
- **New Phase 5b, "Ship with confidence":** previews, visual check, merge-readiness score, rollback, the review-comments loop.
- **New Phase 6b, "Playbooks and schedules."**
- These updates feed the final combined plan once you've answered the open questions.

## Part D: new questions

1. Move Hive to **Mumbai** now (recommended), or later?
2. Shall I set a reminder to **upgrade the AWS plan** before May 2027?
3. Should **live previews** be included from the first version? It depends on what your projects are: static sites, Node apps, other.
4. Is **voice in Hinglish** a must for the first version, or later?

---

## Sources

- AWS Free plan and eligible instances: https://aws.amazon.com/free/faqs/ · https://docs.aws.amazon.com/AWSEC2/latest/UserGuide/ec2-free-tier-usage.html · https://builder.aws.com/content/3Iv9tJEEumjb9aFubl1zmd53SlP/the-aws-free-tier-changed-what-every-new-account-gets-in-2026-and-the-five-things-to-set-up-on-day-one
- OWASP LLM risks (prompt injection, excessive agency): https://cloudsecurityalliance.org/articles/the-owasp-top-10-for-llm-applications-2026-what-changed-and-why-it-matters · https://www.hackerone.com/ai/owasp-top-10-llms-2025
- Web Push on iOS (Home Screen web apps): https://webkit.org/blog/13878/web-push-for-web-apps-on-ios-and-ipados · https://developer.apple.com/documentation/usernotifications/sending-web-push-notifications-in-web-apps-and-browsers
- GitHub Actions pricing: https://docs.github.com/en/billing/managing-billing-for-github-actions/about-billing-for-github-actions · https://github.blog/changelog/2025-12-16-coming-soon-simpler-pricing-and-a-better-experience-for-github-actions/ · https://github.blog/changelog/2026-04-27-github-copilot-code-review-will-start-consuming-github-actions-minutes-on-june-1-2026/ · https://dev.to/kalemi/github-actions-pricing-changes-in-2026-4g0j
- Browser shortcut conflicts: https://lea.verou.me/2011/12/on-web-apps-and-their-keyboard-shortcuts/ · https://bugzilla.mozilla.org/show_bug.cgi?id=380637
- WCAG 2.2 dragging and character-key shortcuts: https://www.w3.org/WAI/WCAG22/Understanding/dragging-movements · https://design.education.gov.uk/accessibility/understanding-wcag/operable
- Press-and-hold as a tax: https://baymard.com/blog/handling-accidental-taps-on-touch-devices
- Claude Code agent teams' token use: https://code.claude.com/docs/en/agent-teams · https://blog.laozhang.ai/en/posts/claude-code-agent-teams
