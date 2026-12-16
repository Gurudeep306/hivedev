# Social "made with AI" recipes, remix mechanics, and post-to-workflow products

Research date: 2026-12-16. All claims carry a link. Items marked **(unverified)** come from vendor blogs, third-party aggregators or single anecdotal sources. Search coverage of late-2026 events was thin, so newer changes may be missing.

## 1. How big is the "made with AI" tutorial / recipe genre on social platforms?

### Takeaway
The genre is large and growing, but there are almost no audited public numbers. The available signals are subreddit member counts, hashtag snapshots from analytics vendors, and recurring "how I made this" write-ups. A typical recipe is a stack of 3-6 tools: image (Midjourney + sref) → video (Kling/Runway/Luma/Veo) → voice and SFX (ElevenLabs) → edit. That stack is exactly the shape of a multi-AI "crew".

### Cited Findings
- r/StableDiffusion has about 966k members and is gaining about 201k a year (GummySearch, figures approximate) — [GummySearch generative-AI subreddits](https://gummysearch.com/tools/subreddit-finder/generative-ai). The Hive Index cites yearly figures (339K 2023, 156K 2024, 274K 2025, 171K 2026) that look like yearly gains rather than totals, so they conflict with GummySearch and are unclear — [The Hive Index](https://thehiveindex.com/communities/r-stablediffusion/)
- r/aivideo has about 373k members and is gaining about 124k a year, which puts it among the faster-growing AI subs — [GummySearch](https://gummysearch.com/tools/subreddit-finder/generative-ai)
- r/vibecoding, r/ChatGPT: no reliable member figures found in this pass (see Gaps).
- TikTok/Instagram: Virlo's weekly snapshot for the 7 days to 17 Nov 2026 shows #aitools as the top AI-tools hashtag, with 1,097 videos and 18.4M views. Virlo tracks 33 AI-tools hashtags. Vendor data, **(unverified)** — [Virlo AI hashtags](https://virlo.ai/data/hashtags/ai)
- Virlo also reports that 27.7% of 358 measured tech/AI tutorials beat their account's usual views by 2× or more, and that tutorials rank #2 of 14 tech/AI formats by breakout score. Marketing data, small sample — [Virlo tech & AI tutorials](https://virlo.ai/tiktok-ideas/tech-and-ai/tutorials)
- A ShortsIntel sample of #aivideo found a median of 72.3K views and a 7.2% engagement rate, but only 29 videos were sampled — [ShortsIntel #aivideo](https://www.shortsintel.com/trending/hashtags/aivideo)
- Example of a viral recipe post: Aze Alter's "Age of Beyond" credits Luma (main motion), Kling, Runway, MiniMax, and ElevenLabs (voice and SFX), with a human composer. It was posted on YouTube on 1 Apr 2025 and went viral again about 18 months later. The stills are probably Midjourney, but that is an inference — [vanja.io "The Model Isn't the Bottleneck"](https://vanja.io/age-of-beyond/)
- A typical solo-creator breakdown (Medium, Feb 2025): "Kling AI powered 90% of my video", Runway about 5% (slow-motion), and Vidu was also tested — [Medium](https://medium.com/p/82ffc37367e7)
- Another posted pipeline uses "Midjourney + SREF prompts" for facial consistency, Veo 3 + Kling for image-to-video, and library music — [Fueler](https://fueler.io/pratish/ai-cinematic-short-film-for-her-for-me-entirely-made-by-ai)
- Vendors now publish canonical "one-person film" recipes (script → reference images → video model → ElevenLabs voice). Their advice includes "lock down visual consistency before generating any video" — [MindStudio](https://mindstudio.ai/blog/ai-one-person-short-film-production-workflow); [MindStudio Seedance + ElevenLabs](https://www.mindstudio.ai/blog/ai-one-person-short-film-production-seedance-elevenlabs)
- n8n tutorials form a large YouTube sub-genre. One aggregator lists 55 YouTube-automation tutorials, and creators sell workflow JSON on Gumroad — [n8n-academy](https://www.n8n-academy.cloud/tutorials/n8n-youtube-automation); [Gumroad example](https://jaypeters.gumroad.com)

### Inferences
- Recipes are usually given as a list of tool names plus rough steps, not as machine-readable data. The exact prompts are often held back (see section 4), so any "link → crew" feature will need to fill in missing prompts and settings.
- The film recipe (image model → video model → voice/SFX → edit) and the app recipe (LLM → UI generator → backend) are stable, repeatable templates. A small set of recipe archetypes would likely cover most posts.

### Gaps
- No audited view or post counts for #aifilm, #aitutorial, "made with AI" on YouTube, Pinterest or X.
- No r/vibecoding or r/ChatGPT member figures were retrieved; check the subreddit pages directly.
- Reddit member counts come from third-party trackers and disagree with each other.

## 2. Which platforms make AI creations remixable with the recipe attached?

### Takeaway
"Recipe attached" exists at three levels:
- **Full executable graph:** ComfyUI PNG/video metadata, n8n JSON, Lovable remix.
- **Parameters or prompt:** Civitai generation data, Midjourney prompt and sref codes, Sora remix.
- **Opaque one-tap preset:** CapCut templates, Higgsfield presets, Pikaffects.

Virality is strongest at the opaque one-tap level. Reuse fidelity is strongest at the full-graph level.

### Cited Findings
**ComfyUI / Civitai / OpenArt (full graph in the file)**
- ComfyUI's docs say that when it saves an output file it can store the workflow that produced it inside the file. Dragging the file onto the canvas restores that workflow. Any operation that rewrites the file may strip the metadata — [ComfyUI docs: workflow metadata](https://docs.comfy.org/development/api-development/workflow-metadata)
- On Civitai, downloads are sometimes WebP files with the embedded workflow missing. A PNG can load in ComfyUI but still not fill Civitai's generation info. Community saver nodes such as ComfyUI-Image-Saver write both the comfy workflow and A1111-style parameters — [Civitai article](https://civitai.com/articles/26592/the-workflow-in-a-png-trick-in-comfyui); [ComfyUI-Image-Saver](https://github.com/alexopus/ComfyUI-Image-Saver)
- A community Civitai article raises privacy concerns about the "invisible payload" in PNG metadata (local paths, prompts) and describes a "clean room" workflow — [civarchive mirror](https://civarchive.com/articles/38851/the-invisible-payload-hidden-png-metadata-and-our-clean-room-civitai-workflow)
- The CiviImport extension rebuilds a ComfyUI workflow from a Civitai image's generation data — [comfy.icu CiviImport](https://comfy.icu/extension/Kiriouchine__CiviImport)
- Civitai's official ComfyUI node pack has a sidebar that pulls a user's Civitai generations back onto the canvas — [Civitai developer docs](https://developer.civitai.com/llms-full.txt)
- OpenArt has "50,000+" shared workflows according to a third-party 2025 stats blog **(unverified)** — [Apatero](https://www.apatero.com/blog/comfyui-statistics-usage-data-2025). Comfy.org now runs its own workflow hub and a cloud "share/publish workflow" feature — [comfy.org hub](https://comfy.org/hub/workflows/?category=edit-images); [docs: share workflow](https://docs.comfy.org/cloud/share-workflow.md)
- The Comfy Registry lists custom nodes, not workflows — [ComfyUI Registry docs](https://docs.comfy.org/registry/overview)

**Midjourney (prompt and sref codes)**
- Style reference (sref) codes apply a look from Midjourney's internal style library. The Style Explorer shows popular codes. Old codes may not reproduce after the V6→V7 change unless `--sv 4` or V6 is used — [Midjourney docs: Style Reference](https://docs.midjourney.com/docs/style-reference)
- A third-party ecosystem of sref libraries has grown up around this: Sref-Midjourney has 5,500+ codes and a contributor leaderboard, SrefHunt takes community submissions, and Midlibrary sells paid "SREF Collections" — [G2 Sref-Midjourney](https://www.g2.com/products/sref-midjourney/reviews); [G2 SrefHunt](https://www.g2.com/products/srefhunt-midjourney-sref-codes-library/reviews); [Product Hunt sref library](https://www.producthunt.com/products/midjourney-sref-codes-library); [Midlibrary Patreon](https://www.patreon.com/Midlibrary/sitemap)
- Tom's Guide reported that David Holz is considering an official "style catalog". No launch was confirmed — [Tom's Guide](https://tomsguide.com/ai/ai-image-video/midjourney-needs-a-style-catalog-to-help-solve-its-biggest-problem-and-we-might-be-getting-one-soon)

**Sora app (remix and cameo)**
- Sora 2 launched in Oct 2025. It hit No. 1 on the US App Store and passed 1M downloads faster than ChatGPT while invite-only in the US and Canada — [TechCrunch](https://techcrunch.com/2025/10/09/sora-hit-1m-downloads-faster-than-chatgpt/); [TechCrunch No. 1](https://techcrunch.com/2025/10/03/openais-sora-soars-to-no-1-on-the-u-s-app-store/)
- Cameos let a user record a likeness that others can reuse. Remix lets others build on a clip. On 30 Oct 2025 OpenAI added "character cameos" (pets, objects, original personas) and video stitching — [MacRumors](https://www.macrumors.com/2025/10/30/openai-sora-app-character-cameos-video-stitching/); [Engadget](https://www.engadget.com/ai/openais-character-cameos-will-let-you-put-pets-and-original-personas-in-sora-videos-123043189.html)
- Decline (Appfigures via TechCrunch, 29 Jan 2026): installs fell 32% month over month in December and 45% in January, to 1.2M. Totals were 9.6M downloads and $1.4M in consumer spending. The app dropped out of the US Top 100 (No. 101). Gemini/Nano Banana and Meta Vibes are cited as competition — [TechCrunch](https://www.techcrunch.com/2026/01/29/openais-sora-app-is-struggling-after-its-stellar-launch/)

**CapCut (templates)**
- Creators publish templates that others apply to their own footage. Payouts are based on how often a template is used and exported, plus virality, challenges and tasks — [CapCut Template Creator Programme (UK)](https://www.capcut.com/partners/template-creator-gb); [US program](https://www.capcut.com/partners/template-creator-us)
- "Monetize template": users pay once to unlock a template's editable draft, and the creator's original media stays protected — [CapCut help](https://www.capcut.com/help/what-is-template-monetization)
- Third-party guide: many creators report tiny per-export payouts **(unverified)** — [Hollyland](https://store.hollyland.com/blogs/creator-hub/become-a-capcut-creator)

**Higgsfield / Pika (opaque presets)**
- Higgsfield "Viral Presets": pick a preset, upload a photo, and get a video with that preset's camera move or style, with no prompt needed. The library has 60+ effects and new ones are added to follow trends. New presets cost about 27.5-67.5 credits at 720p — [Higgsfield blog](https://higgsfield.ai/blog/how-to-make-viral-videos-viral-presets); [Higgsfield 20 experimental presets](https://higgsfield.ai/blog/Introducing-20-New-Experimental-Presets); [Miracamp list](https://www.miracamp.com/learn/video-editing/new-higgsfield-viral-presets)
- Higgsfield also sells one-click "Sora 2 trend" presets on top of other companies' models — [Higgsfield blog](https://higgsfield.ai/blog/How-to-Create-Viral-Videos-in-a-Single-Click-with-Sora-2)
- Pikaffects (squish, cakeify, melt, explode), released Oct 2024, "flooded" the internet. The Pika app logged 164k downloads in 48 hours, and Pika has "doubled down on templates" for meme videos. The free tier is criticised as laggy — [Fast Company](https://www.fastcompany.com/91396771/pika-demi-guo-social-ai-video-app); [App Store](https://apps.apple.com/app/id6680155400)

**Vibe-coding builders**
- Lovable "Remix" makes a new copy of a project with your own code. Remixing someone else's project requires the owner to turn on public remixing, which is off by default. Secrets, Supabase data and GitHub connections do not carry over — [Lovable FAQ: Remix & Clone](https://lovable.dev/faq/projects/cloning/reuse-code-features); [Lovable templates](https://lovable.dev/dashboard/templates)
- A claim that Lovable made public projects private by default after an April 2026 incident comes from a consultancy blog **(unverified)** — [RapidDevelopers](https://rapidevelopers.com/lovable-issues/lovable-templates-guide)
- Bolt: the main "remix" story is bolt.diy, an open-source GitHub fork that lets users choose the LLM for each prompt, rather than an in-app remix button — [bolt.diy fork](https://github.com/h7ml/bolt.diy). v0 and Vercel offer templates — [Vercel templates](https://vercel.com/templates)

### Inferences
- No platform attaches a cross-vendor recipe. Each recipe format (ComfyUI graph, sref code, CapCut draft, Lovable project) is tied to one tool. A neutral, multi-vendor recipe format that names steps, roles and swappable models is an open space, which fits Hive "crews".
- Metadata is fragile: re-encoding, WebP conversion and social upload all strip it. The recipe should therefore travel as a link or card, not inside the media file.
- One-tap presets drive virality. Full graphs drive power users. A "Use this recipe" button that hides the graph but lets you open it bridges the two.

### Gaps
- No primary sources were found in this pass for: Krea sharing and remix, Runway, Leonardo, Ideogram remix features, Pinterest AI features, Canva AI templates, Replit remix, or Civitai's own "Remix" button docs.
- No current OpenArt or Comfy hub workflow counts from primary sources.

## 3. Is there a product that reads a video, tutorial or post and produces a runnable workflow or agent team?

### Takeaway
No mainstream product takes a social link and produces a runnable multi-AI workflow. The closest options are:
- (a) a DIY pattern: Gemini watches the YouTube video, then Claude writes n8n JSON.
- (b) screen-recording-to-skill tools: Microsoft Skill Recorder, Trainer, AgentPaths, Zight Agent.
- (c) text-to-workflow builders: n8n AI Workflow Builder.

Reported fidelity is about 80-90%, with credentials, node versions and missing prompts needing fixes by hand.

### Cited Findings
- **DIY "YouTube tutorial → n8n workflow"**: paste the link into Google AI Studio, Gemini extracts every node and connection, then Claude generates importable n8n JSON — [OpenClaw.Direct guide](https://openclaw.direct/blog/clone-n8n-workflow-from-youtube); [YouTube demo](https://www.youtube.com/watch?v=Hy_3eH65ZrM)
- A transcript-based variant gets "80-90% of a complex workflow", and the rest is fixed by hand **(single source, unverified)** — [Simplifying AI](https://www.simplifyingai.co/how-to-build-ai-agents-from-youtube-tutorials-in-minutes); [Readray note](https://readray.ai/en/notes/n8n-ai-workflow-20251103/copy-n8n-workflow-quickly-no-coding)
- **Enabling tech**: the Gemini API accepts a public YouTube URL as a file-data part (private and unlisted videos are not supported, and the feature is labelled preview). Video is sampled at 1 FPS by default, and the docs mention an opt-in "agentic video understanding" mode on newer models. Google Cloud lists about 45 minutes of video with audio as the maximum — [Gemini API video understanding](https://ai.google.dev/gemini-api/docs/video-understanding); [Google Cloud docs](https://docs.cloud.google.com/gemini-enterprise-agent-platform/models/capabilities/video-understanding). A Google Skills lab covers structured outputs from video using controlled generation — [lab](https://www.skills.google/catalog_lab/31812)
- **Microsoft Skill Recorder** (open source, MIT, about 6.0k stars and 676 forks at fetch time) records a screen session or imports an MP4/WebM (≤15 min, ≤512 MiB, ≤4K). It reconstructs "intent + ordered steps" and outputs a `SKILL.md` or a scheduled Automation for Microsoft agents (Scout, Copilot Cowork, Copilot Studio). Supported providers are GitHub Copilot, Azure OpenAI, OpenAI, Anthropic and custom OpenAI-compatible endpoints, and the model needs vision and tool calling. The generated skills prefer the agent's native tools (gh CLI, web_fetch) over replaying clicks. Imports cannot recover clipboard contents or commands that were never visible or spoken — [GitHub microsoft/skill-recorder](https://github.com/microsoft/skill-recorder); [DEV write-up](https://dev.to/alexr/microsoft-skill-recorder-turn-a-screen-recording-into-a-reusable-agent-skill-hc2)
- **Others**:
  - Trainer: records clicks, keystrokes and intent and turns them into a reusable agent — [Product Hunt](https://www.producthunt.com/products/trainer-2)
  - AgentPaths: record, then fine-tune a task agent — [agentpaths.com](https://agentpaths.com/)
  - Zight Agent (Apr 2026): "every recording into a one-click AI workflow" — [Yahoo Finance PR](https://finance.yahoo.com/sectors/technology/articles/zight-agent-transforms-screen-recordings-140000780.html)
  - Minded: says recordings need parameters, review points and exception handling added before production — [Minded blog](https://www.minded.com/blog/train-ai-agent-recording-screen)
- **n8n AI Workflow Builder** (text → workflow): it creates, refines and debugs workflows from natural-language goals. It went into beta in Oct 2025 with a phased rollout. Each prompt costs one credit; a review reports 50 credits a month on Starter and 150 on Pro. The review found it works best for common business automations using native nodes (Gmail, Calendar, Airtable). Sources conflict on whether it is cloud-only or also self-hosted — [n8n docs](https://docs.n8n.io/advanced-ai/ai-workflow-builder); [growwstacks review](https://growwstacks.com/blog/n8n-ai-workflow-builder-review/); [DEV](https://dev.to/alifar/n8n-ai-workflow-builder-brings-natural-language-automation-to-cloud-workflows-2ah4); [Product Hunt](https://www.producthunt.com/p/n8n-io/n8n-ai-workflow-builder)

### Inferences
- Every existing tool targets one runtime (n8n, Microsoft agents) and process automation. None targets creative multi-vendor stacks (Midjourney → Kling → ElevenLabs), and none maps tools the user lacks to substitutes they have. That gap is the Hive differentiator.
- Realistic pipeline: fetch the link (transcript, captions, description, pinned comment) → video model pass for on-screen UI and tool names → produce a structured "recipe" (steps, tool per step, prompts if visible) → map it to the user's connected AIs → draft the crew with clearly marked "guessed" fields. Assume a 10-20% manual fix rate based on the n8n reports.
- TikTok, Instagram and X need separate ingestion (Gemini's native URL input is YouTube-only). Captions and descriptions often carry the recipe ("tools used: ..."), so text extraction alone will catch a lot.

### Gaps
- No independent benchmark of video→workflow accuracy was found. The 80-90% figure is anecdotal.
- No product was found that ingests TikTok, Instagram or Pinterest links into workflows.

## 4. What makes remix and template features go viral, and what are the complaints?

### Takeaway
Virality comes from zero-prompt, one-tap reuse of a trending format on your own photo or face (Pikaffects, Higgsfield presets, CapCut templates, Sora cameos), with creator payouts or credit attached. The complaints are prompt theft and lack of credit, copyright and likeness abuse, quick novelty decay, thin payouts, and lag or quality issues.

### Cited Findings
- Pikaffects "flooded" the internet in Oct 2024, with 164k Pika app downloads in 48 hours. Pika then refocused on templates — [Fast Company](https://www.fastcompany.com/91396771/pika-demi-guo-social-ai-video-app)
- Higgsfield frames its presets as "no prompt needed" and updates them to follow trends — [Miracamp](https://www.miracamp.com/learn/video-editing/new-higgsfield-viral-presets)
- CapCut ties payouts to use and export counts plus virality, which gives creators a reason to make remixable formats — [CapCut Creator Programme](https://www.capcut.com/partners/template-creator-gb)
- Sora's remix and cameo loop drove fast early growth: 1M downloads faster than ChatGPT — [TechCrunch](https://techcrunch.com/2025/10/09/sora-hit-1m-downloads-faster-than-chatgpt/). Its decline (installs -45% month over month by Jan 2026) shows novelty decay — [TechCrunch](https://www.techcrunch.com/2026/01/29/openais-sora-app-is-struggling-after-its-stellar-launch/)
- **Prompt theft and credit**: in Oct-Dec 2025, Threads and X users complained about "Prompt Thieves". An X user said a copy of their Grok Imagine "day to night" effect got more impressions than their original. Critics called the outrage ironic given training on artists' work. Quote: "It's not about gatekeeping, it's about giving credit where it's due." — [Daily Dot, 29 Dec 2025](https://www.dailydot.com/culture/ai-prompt-thieves-stealing/); [Futurism](https://futurism.com/artificial-intelligence/ai-prompt-plagiarism-art)
- Whether a prompt can be protected is legally murky — [Plagiarism Today, 13 Jan 2026](https://www.plagiarismtoday.com/2026/01/13/can-you-plagiarize-an-ai-prompt/). Prompt marketplaces cannot stop buyers from republishing prompts — [TechCrunch 2022 on PromptBase](https://techcrunch.com/2022/07/29/a-startup-is-charging-1-99-for-strings-of-text-to-feed-to-dall-e-2/). Research shows prompts can be recovered from sample images ("prompt stealing") — [Emergent Mind overview](https://api.emergentmind.com/topics/prompt-marketplaces)
- **Copyright and likeness (Sora)**: a wave of copyright complaints in the first days forced restrictions. OpenAI first expected rights holders to opt out character by character. Cameo (the company) sued over the trademark. Talent agents want control of likenesses — [Creative Bloq](https://www.creativebloq.com/ai/ai-art/did-openai-really-not-see-the-sora-2-copyright-controversy-coming); [Tom's Guide](https://www.tomsguide.com/ai/sora-2-is-facing-new-legal-issues-adding-to-the-list-of-problems-for-the-video-app); [TechRadar](https://www.techradar.com/ai-platforms-assistants/sora-2-just-ran-into-hollywoods-legal-wall-talent-agents-are-calling-for-control-over-ai-generated-stars)
- Reviewer verdict on Sora: "incredible breadth, but nearly zero depth" — [Android Authority](https://www.androidauthority.com/chatgpt-sora-app-hands-on-3613629)
- **Low payouts and quality**: CapCut per-export payouts are reported as tiny **(unverified)** — [Hollyland](https://store.hollyland.com/blogs/creator-hub/become-a-capcut-creator). The free Pikaffects tier is called laggy — [Fast Company](https://www.fastcompany.com/91396771/pika-demi-guo-social-ai-video-app)
- **Recipe rot**: Midjourney sref codes can stop reproducing after model version changes — [Midjourney docs](https://docs.midjourney.com/docs/style-reference). Metadata gets stripped on re-encode — [ComfyUI docs](https://docs.comfy.org/development/api-development/workflow-metadata)
- **Privacy**: embedded PNG metadata can leak prompts and paths — [civarchive article](https://civarchive.com/articles/38851/the-invisible-payload-hidden-png-metadata-and-our-clean-room-civitai-workflow)

### Inferences
- For Hive:
  - Always credit and link the source post on the drafted crew, and show "Inspired by @creator".
  - Never claim to reproduce exact proprietary prompts. Mark inferred prompts as "Hive's guess".
  - Pin model versions in the recipe and warn when a step's model has changed (sref and model drift).
  - Refuse or flag likeness and celebrity cameo recipes.
- The viral mechanic to borrow is a one-tap "Try this crew with my AIs" button on a shared crew card, plus fork lineage and credit (remix count shown to the original author). CapCut-style payouts are out of scope, but visible credit is cheap.

### Gaps
- No quantitative data on how often remixed or templated content out-performs original content.
- No 2026 data on CapCut template creator payouts from official sources.
- Outcome of the Cameo v. OpenAI lawsuit not found.
