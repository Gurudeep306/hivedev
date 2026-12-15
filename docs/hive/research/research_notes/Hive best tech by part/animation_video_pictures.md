# Animation, video and picture generation/showcase for Hive (as of 15 Dec 2026)

Scope: Hive is a chat-first AI web app (React 19 + Vite, Fastify on a 1 GB VM, ₹0 budget beyond users' own keys, AGPL-3.0). These notes cover (1) onboarding walkthroughs, (2) AI-generated animations and explainer videos as artifacts, and (3) free image generation and in-browser image editing. Research was done on 15 Dec 2026. Most pages fetched carry no visible date; dates are given where found. Third-party blogs are marked as such.

## Animation libraries: which is best for walkthroughs, and which can an LLM author reliably?

### Takeaway
Motion (MIT, irrevocable, about 3 kB minimum, runs on the compositor through WAAPI) is the safest default for in-app walkthrough animation in React. GSAP is now free but closed-source under a revocable licence that bans use in tools that compete with Webflow, which is a poor fit for an AGPL app whose AI writes animations for users. For AI-made animation artifacts, plain SVG/CSS (with Motion as an option) is the most reliable format for an LLM to write. Lottie and Rive need a design tool to author, so they suit hand-made brand assets only.

### Cited Findings
- **GSAP is free for everyone**, Webflow customers or not, and that includes the former Club plugins. — [Webflow blog: GSAP becomes free](https://webflow.com/blog/gsap-becomes-free); [Webflow updates](https://webflow.com/updates/gsap-becomes-free)
- **The GSAP "Standard No Charge" licence has a competitor clause.** It forbids use in any product, tool or service that lets users create visual animations without code in a way that competes with Webflow. Webflow can end the licence at its discretion and change the terms, and continued use counts as accepting the change. — [GSAP standard licence](https://gsap.com/community/standard-license/); [ScanCode LicenseDB entry](https://scancode-licensedb.aboutcode.org/gsap-standard-no-charge-2025.html); clause quoted in a [Pinegrow forum thread](https://forum.pinegrow.com/t/gsap-has-been-acquired-by-webflow/9906)
- **Motion's comparison page** (written by Motion, so biased) says Motion is MIT and irrevocable, while GSAP is "closed source", "owned and funded by Webflow", and its licence can be ended "at its discretion". Minimum bundles: GSAP 27.29 kB, Motion 3.12 kB (esbuild, then Terser, then gzip 9). Add-ons: GSAP ScrollTrigger +16.88 kB, GSAP FLIP +8.53 kB, Motion drag +8.31 kB. Motion "runs eligible animations via the Web Animations API" off the main thread, while "GSAP runs every animation on the main thread". — [motion.dev: GSAP vs Motion](https://motion.dev/docs/gsap-vs-motion)
- **Rive runtimes are MIT**, with "no royalties, no revenue share, no runtime fees". The editor is free to use (Free plan: 3 collaborative files), but exporting needs a paid plan. Cadet costs $9/month billed annually. — [Rive runtimes](https://rive.app/runtimes); [Rive's new $9/mo plan blog](https://rive.app/blog/rive-s-new-9-mo-plan); [Rive pricing](https://rive.app/pricing)
- **The official dotLottie web player** (`@lottiefiles/dotlottie-web`) has a Rust/WASM core and plays both `.json` Lottie and `.lottie` archives. The WASM engine is about 500 KB compressed and is fetched from a CDN when the first player is created; you can self-host it for CSP. `.lottie` is a ZIP of the JSON. — [dotlottie-web GitHub README](https://github.com/LottieFiles/dotlottie-web); [npm](https://npmjs.com/package/%40lottiefiles%2Fdotlottie-web). "Up to 10x smaller" is a vendor claim. — [LottieFiles dotLottie](https://lottiefiles.com/dotlottie)

### Inferences
- **GSAP and Hive.** Hive lets an AI write animation artifacts for users. That could arguably make Hive "a tool that enables users to create visual animations without code". Since the licence is revocable and vaguely worded, and Hive is AGPL, avoid GSAP and use Motion (MIT) to be safe.
- **What an LLM can write well.** Plain SVG plus CSS keyframes, or a self-contained HTML page with Motion or WAAPI, is short readable text. Models write it far more reliably than Lottie JSON, which is verbose, keyframe-heavy and made for tools. Rive's `.riv` is binary and cannot be written by an LLM at all.
- **Walkthroughs.** Animated mock screens built from Hive's own React components, animated with Motion or CSS View Transitions, can't drift out of date the way screenshots do.

### Gaps
- No primary source found on how well LLMs write Lottie JSON or GSAP code compared with each other; no benchmark exists.
- Browser support for CSS View Transitions (cross-document and same-document) and the status of SVG SMIL were not checked this session. From prior knowledge, same-document View Transitions are in all major engines as of 2025–26 and SMIL is still supported; this is unverified here.
- The full Motion React (`motion/react`) bundle size was not on the comparison page.

## Walkthrough / onboarding tools, and keeping walkthroughs accurate

### Takeaway
Use Driver.js (MIT, about 5 kB, framework-agnostic) for in-app spotlight tours. Shepherd.js and Intro.js are AGPL with paid commercial licences. That is legally fine for Hive, which is itself AGPL, but it adds licence noise. For off-site steps (getting a Groq key, Codex device-code sign-in), live animated mocks built from data plus a dated "last checked" stamp beat recorded GIFs.

### Cited Findings
- **Licences.** Driver.js, Reactour and Onborda are MIT. Shepherd.js is AGPL-3.0 with a commercial licence (secondary sources quote $50 for 5 projects and $300 for enterprise). Intro.js is AGPL with paid tiers ($9.99–$49.99 quoted). Driver.js is described as framework-agnostic and about 5 KB. Onborda targets Next.js and may need extra work outside it. — [InlineManual comparison, 2 Mar 2026](https://inlinemanual.com/blog/driverjs-vs-introjs-vs-shepherdjs-vs-reactour); [LogRocket: best product tour libraries](https://blog.logrocket.com/best-product-tour-js-libraries-frontend-apps/); [Usertour: open-source onboarding tools 2026](https://www.usertour.io/blog/open-source-onboarding-tools-2026). These are secondary sources; the LICENSE files were not opened.

### Inferences
- **Steps inside Hive.** Driver.js gives the smallest footprint and works with React 19 because it doesn't depend on React. Reactour is the React-native alternative.
- **Steps on other sites** (Groq console, Codex device code). Screenshots and GIFs go stale whenever the third party changes its UI. A cheaper, ₹0 approach:
  1. Render the steps as stylised mock screens: React components fed from a JSON/YAML step file with URL, button labels and a `verified_on` date.
  2. Animate them with Motion or CSS.
  3. Link to the provider's official page.
  4. Optionally run a scheduled Playwright check that visits the public pages and confirms that key labels and URLs still exist, flagging drift. This fits Hive's existing "living catalogs" daily sync idea.
- If real recordings are needed, prefer WebM/MP4 or animated AVIF over GIF for size. This is general knowledge, not sourced this session.

### Gaps
- Latest release dates and maintenance status of Driver.js, Reactour and Onborda were not checked on GitHub.
- No source found that compares how accurate mock-based and screenshot-based walkthroughs stay over time.

## Video: programmatic video, in-browser rendering, text-to-video APIs, players, YouTube transcripts

### Takeaway
Remotion is the most capable option, but it is source-available, not open source. Its web renderer (`renderMediaOnWeb`) is a paid "Automators" use ($0.01 per render, $100/month minimum) for companies over 3 people, and its client telemetry can't be turned off. That clashes with a ₹0, AGPL product. Note that a team of 3 people or fewer is free.

The ₹0-safe route for AI explainer videos is:
1. The AI writes an HTML/SVG/Motion "scene" artifact that plays live in the browser.
2. Optionally, export it to WebM/MP4 in the browser with WebCodecs, using an MIT-licensed muxer such as Mediabunny (licence not verified here).

Motion Canvas (MIT) and its fork Revideo are code-first alternatives, but their maintenance in 2026 is unconfirmed. No reliable free text-to-video API exists: the free tiers are consumer apps with small daily credits.

### Cited Findings
- **Remotion licence.** Free for individuals and companies of up to 3 people. Non-profits are eligible if they run "primarily for charitable, educational, scientific…" purposes. Remotion "is source-available software, but it is not open source software". — [Remotion License FAQ](https://www.remotion.dev/docs/license/faq); [Remotion pricing](https://www.remotion.dev/docs/license/pricing)
- **Remotion web rendering is billed.** `renderMediaOnWeb()` and `renderStillOnWeb()` count as automation APIs. Remotion for Automators "costs $0.01 per render, with a minimum spend of $100/month". Stills and Player previews don't count. Client-side rendering telemetry is "enabled by default which cannot be disabled". — [Remotion License FAQ](https://www.remotion.dev/docs/license/faq)
- **Remotion and AI.** LLM services that generate and render Remotion code are allowed, but users may not "bring or upload their own Remotion code". Prompt-to-video tools and users of the Remotion Player "fall under Remotion for Automators". The Enterprise licence starts at $500/month. — [Remotion License FAQ](https://www.remotion.dev/docs/license/faq); [Remotion pricing](https://www.remotion.dev/docs/pricing)
- **Remotion client-side rendering, technically.** It encodes with WebCodecs via Mediabunny (no FFmpeg) and needs Chrome 94, Firefox 130 or Safari 26 at minimum. It cannot capture the viewport: it rebuilds elements on a canvas, and only some elements (canvas, img, video, svg) are captured natively. CORS applies. Docs conflict on status: "experimental alpha" on one page, "stable from 4.0.491" on the overview. — [Remotion client-side rendering](https://www.remotion.dev/docs/client-side-rendering/); [Limitations](https://www.remotion.dev/docs/client-side-rendering/limitations); [Web renderer](https://www.remotion.dev/docs/web-renderer/)
- **Revideo** is a fork of Motion Canvas that adds audio export and headless Node rendering (per Revideo's own announcement, as summarised in search). Some 2026 blogs wrongly call it a Remotion fork. Motion Canvas is said to be MIT. Weekly downloads are quoted as about 8K (Motion Canvas) and 3K (Revideo), which is unverified. — [PkgPulse 2026 comparison](https://www.pkgpulse.com/guides/remotion-vs-motion-canvas-vs-revideo-programmatic-video-2026); [AutoAE: Motion Canvas vs Remotion 2026](https://autoae.online/blog/motion-canvas-vs-remotion)
- **Free text-to-video (secondary blogs, conflicting numbers).**
  - Google Veo 3.1 via Flow: about 50 daily credits, 720p, 8-second clips. Veo 3.1 Quality costs 100 credits.
  - Kling: free daily credits quoted as 66 or 166, older models only.
  - Hailuo: about 2–3 a day; reports disagree on watermarks.
  - Wan 2.2: open weights, no hosted free tier; hosted price about $0.05/s.
  - Sora: the consumer app shut down 26 Apr 2026 and the API stayed live until 24 Sep 2026, so it is now gone.
  - Aggregators (WaveSpeedAI, Apiframe) give one-off signup credits.
  - Sources: [Krea: best free AI video generators 2026](https://www.krea.ai/blog/best-free-ai-video-generators-in-2026); [fast.io 2026](https://fast.io/resources/best-free-ai-video-generators-2026/); [WaveSpeed 2026](https://www.wavespeed.ai/blog/posts/best-free-ai-video-generators-2026/); [Apiframe](https://apiframe.ai/blog/free-ai-video-generation-api-2026); [DEV: after Sora went paid](https://dev.to/aukedh/the-free-ai-video-tools-i-actually-use-in-2026-after-sora-went-paid-dc2)
- **Gemini API video models aren't free.** The official rate-limits page marks "Gemini Omni Flash" (`gemini-omni-1.2-flash`) as "Not supported" on the Free tier. — [AI Studio rate limits doc](https://aistudio.google.com/docs/rate-limits.md.txt)
- **YouTube transcripts without keys are unreliable in 2026.**
  - The timedtext endpoint now needs a BotGuard proof-of-origin (PO) token bound to the video; without it you get an empty 200.
  - An `exp=xpeis` parameter in the base URL signals refusal. The suggested workaround is the InnerTube transcript panel.
  - Cloud and datacenter IPs are blocked, and residential proxies are the usual fix.
  - Sources: [DEV: why your transcript scraper returns empty strings (2026)](https://dev.to/jamhimself/why-your-youtube-transcript-scraper-started-returning-empty-strings-and-how-to-fix-it-in-2026-20ed); [youtube-transcript-api issue #592](https://github.com/jdepoix/youtube-transcript-api/issues/592); [issue #593](https://github.com/jdepoix/youtube-transcript-api/issues/593); [youtube-transcript-api README](https://github.com/jdepoix/youtube-transcript-api)

### Inferences
- **Remotion for Hive.** Hive is an organisation running a prompt-to-video feature, so beyond the 3-person free tier it would fall under Automators ($100/month minimum). The forced telemetry also clashes with Hive's privacy stance. Avoid it unless Hive stays within the free eligibility, and confirm that with Remotion in writing.
- **Recommended video artifact path, all ₹0:**
  1. The AI writes a timeline-based HTML scene (SVG + CSS/Motion, optionally narrated with the browser's built-in `speechSynthesis`).
  2. It plays live inside the sandboxed artifact iframe.
  3. "Download as video" uses `canvas.captureStream()` with MediaRecorder (WebM), or WebCodecs with an MIT muxer, entirely on the user's device. That keeps the 1 GB VM free of render work.
- **Real generated footage.** Let users bring their own key or plan (Veo through a paid Gemini key, fal/Replicate and so on). Don't promise a free text-to-video path.
- **YouTube on a cloud VM.** Hive should not scrape transcripts server-side. Better options are: running it on the user's Bridge or browser (residential IP); using a user-supplied YouTube Data API key (official captions download needs OAuth for non-owned videos, which is unverified here); or transcribing audio with the user's own speech-to-text key.

### Gaps
- Players Vidstack and Media Chrome: licences (believed MIT), maintenance and bundle sizes were not checked this session.
- Mediabunny's licence and its standalone use (outside Remotion) were not verified.
- 2026 commit activity for Motion Canvas and Revideo was not found.
- Official provider pricing pages for Kling, Hailuo and Veo free tiers were not fetched; all figures above are from secondary blogs and conflict.

## Pictures: free image generation and in-browser image editing (Dec 2026)

### Takeaway
Pollinations' free no-key "Classic" API is officially throttled to one image at least 45 s apart per IP. Past that it returns 402, and images are watermarked JPEGs capped at 768×768. Cloudflare Workers AI is the best ₹0 server-side replacement. Its free 10,000 neurons/day (official page, modified 2026-12-14) covers a few hundred FLUX.1 schnell images a day. It needs the operator's or user's own Cloudflare account and token.

The Gemini API offers no free image generation (Nano Banana models show "Not supported" on Free). Hugging Face gives only $0.10/month. For editing, run background removal in the browser with Transformers.js and WebGPU, using a permissively licensed model (ORMBG, Apache-2.0), not BRIA RMBG-2.0 (CC-BY-NC).

### Cited Findings
- **Pollinations Classic API** (official APIDOCS.md on GitHub; no date visible).
  - Endpoints: `image.pollinations.ai/prompt/{prompt}` and `text.pollinations.ai`.
  - Limits: free and anonymous, per IP, "one at a time, at least 45 seconds apart" for images and text. Text is also capped at 100 replies/day, reset at 00:00 UTC.
  - Over the limit you get 402 Payment Required with Retry-After (429 for HEAD).
  - There is one unnamed image model; images are capped at 768×768 area and are JPEGs with a Pollinations logo.
  - Pay-per-request via x402 costs $0.01/request (USDC on Base).
  - Personal keys come from enter.pollinations.ai, with "free credits from quests" (amounts not given). The full reference is at gen.pollinations.ai/docs.
  - Source: [Pollinations APIDOCS.md](https://github.com/pollinations/pollinations/blob/master/APIDOCS.md)
- **Pollinations tiers (secondary, unverified, may be outdated).** Older third-party listings describe anonymous use at 1 per 15 s, a free registered "Seed" tier at 5 s intervals without watermark, "Flower" at 3 s, and "Nectar" unlimited. One 2026 article says generation now needs a key from enter.pollinations.ai on a new base address. A skills listing says `sk_` secret keys have no rate limits. — [switchtools listing](https://www.switchtools.io/tool/pollinations); [Apiframe free image API 2026](https://apiframe.ai/blog/free-ai-image-generation-api-2026); [skills.sh Pollinations](https://skills.sh/thinkfleetai/thinkfleet-engine/pollinations). These conflict with the official 45 s Classic limit; the official doc wins for anonymous use.
- **Cloudflare Workers AI (official, page modified 2026-12-14).**
  - Free allocation: "10,000 Neurons per day at no charge", reset at 00:00 UTC. Usage above that costs $0.011 per 1,000 neurons on Workers Paid.
  - Image model prices:
    - FLUX.1 schnell: 4.80 neurons per 512×512 tile plus 9.60 per step.
    - FLUX.2 dev: 18.75/37.50 per tile and per step (input/output).
    - FLUX.2 klein 4B: 5.37 in / 26.05 out per tile.
    - FLUX.2 klein 9B: 1363.64 neurons for the first MP.
    - Leonardo Lucid Origin: 636 per tile plus 12 per step.
    - Leonardo Phoenix 1.0: 530 per tile plus 10 per step.
  - Source: [Cloudflare Workers AI pricing](https://developers.cloudflare.com/workers-ai/platform/pricing/)
- **Gemini API (official rate-limits doc, no date).**
  - `gemini-nano-banana-3` shows RPM/TPM/RPD "Not supported" on Free.
  - Gemini image models (2.5 Flash Image, 3 Pro Image, 3.1 Flash Image and others) appear only in paid Tier 1–3 tables.
  - Forum staff confirm that gemini-2.5-flash-image "is not available for use on the Free Tier".
  - Blogs claiming "500 free images/day" conflict with this and should be disregarded.
  - In the consumer Gemini app, free Nano Banana Pro use was cut to 2 prompts/day.
  - Sources: [AI Studio rate limits](https://aistudio.google.com/docs/rate-limits.md.txt); [Google AI forum](https://discuss.ai.google.dev/t/free-tier-api-image-generation/177423); [Engadget](https://www.engadget.com/ai/google-limits-free-nano-banana-pro-image-generation-usage-due-to-high-demand-223442929.html); [AOL](https://www.aol.com/articles/google-cuts-free-nano-banana-150520578.html)
- **Hugging Face Inference Providers.** Free users get $0.10/month "subject to change", with no pay-as-you-go. PRO gets $2.00. Credits reset on the 1st and apply only to HF-routed requests. Forum users report "no remaining credits" errors and a thread discusses removing the $0.10, which is unconfirmed. — [HF pricing docs](https://huggingface.co/docs/inference-providers/pricing); [HF forum thread](https://discuss.huggingface.co/t/do-you-think-removing-the-0-10-monthly-free-inference-credits-is-the-right-decision/190220)
- **In-browser background removal.**
  - Transformers.js with WebGPU (WASM fallback) runs briaai/RMBG-1.4 (BRIA's own licence) and RMBG-2.0 (CC-BY-NC-4.0, non-commercial).
  - ORMBG ONNX is Apache-2.0 and Transformers.js-compatible.
  - Sources: [Xenova remove-background-webgpu Space](https://huggingface.co/spaces/Xenova/remove-background-webgpu/discussions/1); [RMBG-2.0 WebGPU export](https://huggingface.co/yamura4/RMBG-2.0-WebGPU); [ORMBG ortweb](https://huggingface.co/d30social/ormbg-ortweb); [ducan-ne/remove-bg](https://github.com/ducan-ne/remove-bg)

### Inferences
- **Neuron budget.** At 1024×1024 (4 tiles) and 4 steps, FLUX.1 schnell costs about 4×4.80 + 4×9.60 ≈ 58 neurons, so roughly 170 images/day on the free allowance. That is my own arithmetic, assuming per-step billing isn't multiplied by tiles. If it is multiplied, expect about 40/day. Verify with a test call.
- **Recommended provider chain** (each user's own key first, the Hive-operator account last):
  1. User's Cloudflare account (Workers AI token), FLUX.1 schnell or FLUX.2 klein 4B.
  2. User's own paid Gemini, OpenAI or fal keys.
  3. Pollinations with a user-registered key (enter.pollinations.ai).
  4. Pollinations anonymous as the last resort, with a visible 45 s queue and handling for 402 and Retry-After.
- **Avoid sharing one key.** Don't put a Hive-wide Cloudflare token behind all users: 10k neurons/day shared across a whole instance runs out quickly, and abuse lands on the operator's account.
- **Background removal stays in the browser**, so the 1 GB VM never touches it. Load the model lazily on first use, because it is tens of MB.

### Gaps
- Pollinations' current authenticated tiers, pollen amounts and "seed" token rules weren't confirmed from gen.pollinations.ai/docs or enter.pollinations.ai; only the Classic doc was fetched.
- Together AI and fal.ai free credits in Dec 2026 weren't checked.
- The exact RMBG-1.4 licence text wasn't read.
- Whether Workers AI FLUX step billing multiplies by tile count isn't stated clearly on the pricing page.

## How ChatGPT, Gemini, Claude and Canva do it (and what Hive can copy)

### Takeaway
I found little primary-source detail. The large assistants generate images natively and route video to a dedicated model: Gemini uses Veo or "Omni", and OpenAI shut down Sora in 2026. Claude has no image or video model of its own and relies on code artifacts (HTML/SVG/React) for animation, which is the pattern a ₹0 app like Hive can copy.

### Cited Findings
- **Claude and ChatGPT** "have no video model of their own today"; both can make clips through connectors to outside video models (secondary). — [agensi.io: which AI can make videos](https://www.agensi.io/learn/which-ai-can-make-videos)
- **Sora** consumer app was discontinued 26 Apr 2026 and its API on 24 Sep 2026. One source gives a conflicting 24 Mar 2026 date. — [DEV: AI video generation in 2026](https://dev.to/max_quimby/ai-video-generation-in-2026-sora-veo-runway-and-the-tools-reshaping-content-50p); [PixVerse guide](https://pixverse.ai/en/blog/sora-vs-veo-vs-pixverse-ai-video-comparison); [Sacra](https://sacra.com/chat/h/b771f627-fc1c-433a-a4f6-350176de27c5/)
- **Gemini.** Google's help page "Generate videos with Gemini Apps" reportedly names "Gemini Omni" as the in-app video model, while Veo 3.1 spans Gemini, the API, Vertex, Flow and Google Vids. — [Media-AI tracker, updated 24 Jun 2026](https://github.com/jayeshmepani/Media-AI); [DEV comparison](https://dev.to/tekmag/veo-31-vs-runway-gen-45-vs-kling-30-best-ai-video-generator-compared-2026-14bl)
- **Gemini app** free Nano Banana Pro is limited to 2 images/day. — [AOL](https://www.aol.com/articles/google-cuts-free-nano-banana-150520578.html)
- **Canva** acquired Cavalry (motion graphics) (secondary). — [Envato Elements](https://elements.envato.com/learn/?p=75295)

### Inferences
- **Hive's version of the pattern:**
  - Images: a provider router across user keys.
  - Animations and explainers: LLM-written HTML/SVG/Motion artifacts in a sandboxed iframe (Claude-artifact style).
  - Real video: bring your own key (Veo or fal), with a clear "not free" label.

### Gaps
- No primary source found on how ChatGPT renders animations (Canvas or code interpreter), or on Canva's current AI video and animation stack (Magic Media / Dream Lab models). Official product pages weren't fetched this session.
- No primary Anthropic page was fetched on Claude artifact animation capabilities.
