# Hive plan review 5 — zero-cost audit and new errors

> **History only.** The plan is now [FINAL-PLAN.md](FINAL-PLAN.md) + [UI-PREMIUM-V2.md](UI-PREMIUM-V2.md) (14 Dec 2026). Where this file disagrees, those win.

Status: research only; nothing is built.
Date: 14 Dec 2026.
This amends `MASTER-PLAN.md` (v3). Together with `UI-PREMIUM-V2.md`, it makes the plan **v4**. Where this file disagrees with MASTER-PLAN, this file wins.

**Your new rule:** *nothing may cost money to build or run, except the AI subscriptions you already pay for.*

---

## Part Z. Zero-cost audit: every cost in the plan, and its free replacement

| # | Cost found in the plan | Why it costs money | Free replacement |
|---|---|---|---|
| Z1 | **AWS EC2 server** | The new AWS Free plan ends about 14 May 2027; after that the account must be upgraded (paid) or it closes. | **Before April 2027, move off AWS.** Options in §Z-host. |
| Z2 | **AWS public IPv4 / Elastic IP** | AWS charges $0.005/hour per public IPv4 (about $3.65/month), which **uses up your credits faster**. The old 750-hour free allowance belonged to the old 12-month free tier. Check whether your plan covers it in AWS Billing **(verify)**. | Check the bill now; the move off AWS removes it. |
| Z3 | **S3 backups** (A9) | Storage and requests cost money after the free allowance. | Encrypted nightly backup **pulled by the Bridge to your laptop**, plus an optional copy in a **private GitHub repo** (small encrypted file). Cloudflare R2 has 10 GB free but needs a card and has no hard cap, so it is not the default. |
| Z4 | **Sarvam voice** (₹ per minute) | Paid API. | **Free voice:** the browser's built-in speech recognition (instant, but Chrome sends audio to Google, so it gets a privacy label), or **Whisper running in the browser** (Transformers.js + WebGPU, private, one-time model download, opt-in). Speech output: **Kokoro** (English) and **SvΔra** (19 Indian languages), both in the browser and Apache-licensed. Sarvam stays an *optional* paid add-on for people who want it. |
| Z5 | **Gemini Live / OpenAI Realtime / ElevenLabs** | Paid. | Tier 3 optional only; the free voice above is the default. |
| Z6 | **Sandbox services** (E2B, Daytona) | Paid per hour. | Not used. Code runs in **GitHub Actions** and on your own machine through the Bridge. |
| Z7 | **GitHub Actions minutes** | Private repos on the Free plan get a monthly minute allowance. | Hive's own repo is **public**, so its CI is **free and unlimited** on standard runners. For your private projects, the **Actions minutes become a Fuel source** (the meter shows minutes left). |
| Z8 | **Apple code signing ($99/yr), Windows signing** | For a desktop Bridge app. | Bridge as an **npm command-line tool** (`npx hivedev-bridge`), which needs no signing. A desktop app only if a free route exists. |
| Z9 | **Domain renewal** (hivedev.in) | It renews every year; you already paid for this year. | You can keep paying (a small yearly cost you already chose), **or** go fully free: docs on `hivedev.github.io`, and your instance on a free `*.ts.net` address (Tailscale) **(D-Z1)**. |
| Z10 | **Trademark registration** | Filing fees. | Do only a free search (IP India public search, WIPO Global Brand Database); don't register. |
| Z11 | **Paid API Master for unattended work** (v3 §5) | Pay per token. | **Zero-cost Master order:** your subscriptions via the Bridge → **Copilot cloud agent** (subscription, runs without your laptop) → free-tier models (Groq, Cerebras, OpenRouter `:free`, Gemini free) for small tasks only. Paid API keys only if *you* add them. See J1. |
| Z12 | **Uptime monitoring** | Many monitors are paid. | If the server is your laptop, monitoring outside doesn't help; the Bridge watches itself. On a free VM, use a **scheduled GitHub Actions job in a public repo** (free) that checks the health URL and opens an issue if it's down. |
| Z13 | **Email for invites and alerts** | SMTP services cost money past a free tier. | **Web Push** (free, VAPID keys) for alerts; invite **links** you copy and send yourself; optional SMTP only if a team has one. |
| Z14 | **Design tools** (Figma) | Paid seats. | Stills made in code + Playwright screenshots; Penpot (free, open source) optional. |
| Z15 | **Demo site** with a server | Hosting costs. | A **static demo** on GitHub Pages with a fake backend in the browser (Mock Service Worker). It costs nothing and can't spend anyone's money. |
| Z16 | **Docs site** | Hosting. | **GitHub Pages** + Astro Starlight (free, open source). |
| Z17 | **Error tracking** (Sentry etc.) | Paid tiers. | Errors stored in Hive's own database and shown in the Control Room. Optional self-hosted GlitchTip later. |
| Z18 | **Fonts, icons, illustrations, sounds** | Licences. | OFL fonts, MIT icons, procedural art, Web Audio sounds (`UI-PREMIUM-V2.md`). |
| Z19 | **Building Hive itself** | Developer time and AI usage. | Built with your subscriptions (Claude Code, Codex, Copilot), which is allowed. Tests use **fake providers**, so CI never spends API money. |

### Z-host: where your own Hive runs for free after AWS

| Option | Cost | Pros | Cons |
|---|---|---|---|
| **A. Your laptop** (server + Bridge together) + **Tailscale Funnel** for a public HTTPS address `*.ts.net` | free (Tailscale Personal plan is free for non-commercial use, up to 6 users) | Zero cost; fastest; your subscriptions are on the same machine | Hive is offline when the laptop sleeps; phone approvals wait |
| **B. Oracle Cloud Always Free** VM (`E2.1.Micro`, AMD, 1 GB, 1/8 CPU) in Mumbai or Hyderabad | free | Always on; in India | Weak CPU; needs a Visa or Mastercard for sign-up (RuPay is reported to be rejected); capacity can run out; Oracle reclaims idle VMs on free accounts |
| **C. An old phone, PC or Raspberry Pi you already own** + Tailscale Funnel | free (electricity) | Always on; private | You need a spare device |
| **D. Stay on AWS** | paid after the credits end | Familiar | Breaks the zero-cost rule |

**Recommendation:** **A now** (laptop + Tailscale), plus **B** as the always-on home for the server if Oracle sign-up works. Then the Bridge on your laptop connects to it. Decide the address **once**, because passkeys are tied to the domain (J7).

---

## Part J. New errors found in this pass

### 🔴 Critical

**J1. "API Master for unattended work" contradicts the zero-cost rule.**
v3 said unattended work uses an API Master, which costs money.
*Fix:* the zero-cost Master order (Z11). Free-tier models are not trusted as Master; they must pass the Master exam, and most won't. So the honest result is:
- **unattended runs use the Copilot cloud agent** (your subscription), or wait for your Bridge;
- Hive shows "Waiting for your Bridge — or start on Copilot cloud?";
- free-tier models do only small, safe jobs: summaries, labels, commit messages.

**J2. Free tiers use your prompts for training.**
Gemini's terms (Mar 2026): on unpaid use, Google uses prompts and responses to improve its products, and **human reviewers may read them**. Other free tiers vary.
*Fix:*
- every free source gets a privacy label ("Training: yes; human review: yes");
- projects marked **Private** block free-tier sources automatically;
- Hive warns the first time free-tier code leaves your machine.

**J3. The AWS account closes in May 2027.**
If it closes before you move, the server and its data are lost.
*Fix:*
- a migration checklist in phase 1 (backup → new host → DNS → verify → shut down AWS);
- a countdown banner in the Control Room starting 60 days before;
- a plan to leave AWS by **April 2027**.

**J4. Credits may be draining faster than expected** (Z2). *Fix:* check AWS Billing for public IPv4 and EBS charges now; set an AWS Budget alarm at $1 (alarms are free).

### 🟠 Real bugs

**J5. Tailscale Personal is non-commercial only, with up to 6 users.**
*Fix:* the docs say this clearly. Teams that are businesses use their own domain with Caddy (free) on their own server.

**J6. Laptop-hosted Hive is offline when the laptop sleeps.**
*Fix:*
- the PWA shows "Your hive is asleep — last seen 23:40";
- approvals queue on the phone and are sent when the hive wakes;
- runs pause safely at a checkpoint before sleep (the Bridge listens for the OS sleep signal) **(verify per OS)**.

**J7. Passkeys are tied to the domain.**
Moving from `hivedev.in` to `*.ts.net` (or back) makes existing passkeys useless.
*Fix:*
- choose the final address before Tier 0 sign-in is built;
- recovery codes and password fallback allow re-enrolling;
- the setup wizard warns before you change the domain.

**J8. In-browser Whisper download is 40–150 MB**, which is heavy on mobile data.
*Fix:*
- opt-in download, cached, with a size shown first;
- built-in browser speech as the instant default (with its privacy label);
- the Hindi quality of each option is tested before it is recommended.

**J9. Oracle free VMs can be reclaimed when idle** and are slow (1/8 CPU).
*Fix:*
- Hive's server work stays light (agents run on the Bridge or in Actions);
- a tiny heartbeat keeps the VM "active" within Oracle's rules **(verify the rules)**;
- the backup is pulled to your laptop nightly, so a reclaimed VM loses nothing.

**J10. Free-tier rate limits make runs stall.**
*Fix:* free sources are marked "best effort" in routing. A run never *depends* on a free source unless you allow it, and the Fuel Station shows the free quota left for the day.

**J11. GitHub Pages and the demo must never contain real keys.**
*Fix:* the demo build uses the fake provider only. CI fails the build if any key-shaped string is found (secret scanning plus a custom check).

**J12. The `npx` Bridge needs Node on the user's machine.**
*Fix:*
- the docs list Node 22+ as a requirement;
- the Bridge checks the version and explains how to install it;
- later, a single-file binary (Node SEA or Bun compile) on GitHub Releases, which is free and needs no signing for Linux. macOS and Windows will show a warning **(document it)**.

**J13. Tailscale Funnel allows only ports 443, 8443 and 10000.**
*Fix:* Hive serves on one port behind Funnel on 443; the docs include the exact command.

### 🟡 Polish

**J14.** A "Cost: ₹0" panel in the Control Room lists what you pay for (subscriptions only) and warns if any setting would start costing money (for example, adding a paid API key or enabling R2).
**J15.** The setup wizard offers a **"Zero-cost" preset** that turns on free voice, Bridge-first Masters, private-project protection and local backups.
**J16.** Every terms card gets a **cost label**: free / subscription / pay-per-use. The router can be limited to "free + subscription only".

---

## Part K. Changes to MASTER-PLAN v3

| v3 section | Change in v4 |
|---|---|
| §3 Deployment modes | Your own instance: **laptop + Tailscale Funnel** now; optional Oracle Always Free; leave AWS by April 2027 |
| §5 Masters | Zero-cost order (Z11, J1) replaces "API Master for unattended work" |
| §6 Fuel | Adds GitHub Actions minutes and free-tier daily quotas as Fuel sources; cost labels (J16) |
| §9 Privacy | Training and human-review labels; Private projects block free tiers (J2) |
| §10 Design | Replaced by `UI-PREMIUM-V2.md` |
| §12 Infra (backups) | Bridge-pulled local backups + an optional encrypted private GitHub repo (Z3) |
| §13 Open source | Docs and demo on GitHub Pages; static demo with a fake backend; Bridge as an npm CLI |
| Voice (Tier 2) | Free in-browser voice by default; Sarvam optional |

---

## Part Q. New decisions

| # | Decision | Recommendation |
|---|---|---|
| D-Z1 | Keep renewing hivedev.in, or go fully free (`github.io` + `ts.net`) | Keep it if the small yearly fee is OK; otherwise go fully free. **Decide before Tier 0** (passkeys, J7). |
| D-Z2 | Try Oracle Always Free for an always-on server? | Yes, if you have a Visa or Mastercard; otherwise laptop only |
| D-Z3 | Private projects block free-tier AI by default? | Yes |
| D-Z4 | Default voice: browser built-in or in-browser Whisper | Built-in for speed; Whisper as an opt-in "private voice" |

---

## Sources

- Hosting:
  - [Oracle Always Free resources](https://docs.oracle.com/en-us/iaas/Content/FreeTier/resourceref.htm)
  - [Oracle free VPS from India (RuPay issue)](https://dev.to/ashish-codejourney/getting-a-free-oracle-cloud-vps-from-india-the-full-guide-and-the-rupay-wall-nobody-warns-you-4p5o)
  - [InfoQ: Oracle free tier limits (Jul 2026)](https://infoq.com/news/2026/07/oracle-cloud-free-tier-limits/)
- Tailscale:
  - [Pricing](https://tailscale.com/pricing?plan=personal)
  - [Free plans](https://tailscale.com/docs/account/manage-plans/free-plans-discounts.md)
  - [SSD Nodes summary](https://www.ssdnodes.com/learn/is-tailscale-free-plan-limits)
- Cloudflare:
  - [Tunnel in 2026](https://dev.to/recca0120/cloudflare-tunnel-in-2026-expose-localhost-without-opening-ports-or-buying-an-ip-32l5)
  - [R2 pricing](https://developers.cloudflare.com/r2/pricing)
- AWS public IPv4:
  - [AWS blog](https://aws.amazon.com/blogs/aws/new-aws-public-ipv4-address-charge-public-ip-insights/)
  - [750 free hours (old free tier)](https://aws.amazon.com/about-aws/whats-new/2024/02/aws-free-tier-750-hours-free-public-ipv4-addresses/)
  - [re:Post](https://repost.aws/questions/QUGjraaPYUQLmVOvUph0NWgQ/charged-on-free-tier-for-vpc)
- GitHub Actions pricing:
  - [GitHub resources](https://resources.github.com/actions/2026-pricing-changes-for-github-actions/)
  - [Changelog: reduced prices](https://github.blog/changelog/2026-01-01-reduced-pricing-for-github-hosted-runners-usage/)
  - [The Register](https://www.theregister.com/2025/12/17/github_charge_dev_own_hardware/)
- Gemini API terms (unpaid use): [ai.google.dev/gemini-api/terms](https://ai.google.dev/gemini-api/terms)
- Free in-browser voice:
  - [Whisper Web](https://github.com/xenova/whisper-web)
  - [Kokoro in the browser](https://dev.to/emojiiii/running-kokoro-82m-onnx-tts-model-in-the-browser-eeh)
  - [SvΔra TTS WebGPU](https://awesome.ecosyste.ms/projects/github.com%2Fshreyaskarnik%2Fsvara-tts-webgpu)
  - [LogRocket: voice agent in the browser](https://blog.logrocket.com/how-to-build-a-real-time-voice-ai-agent-in-the-browser)
