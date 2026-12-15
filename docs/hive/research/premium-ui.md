# What makes an interface feel top quality (research, 15 Dec 2026)

Read in full: Vercel's Web Interface Guidelines, Linear's two redesign write-ups (2024, 2026), Emil Kowalski's animation
guide and review standards, and three AI chat composer teardowns. Below are the rules we adopt, then where Hive falls short.
Numbers are as the sources give them; where a source gives none, none is given here.

## Rules we adopt

**Calm hierarchy (Linear 2026).** What helps you find your way (sidebar, top bar, tabs) recedes; the work area leads.
"Structure should be felt, not seen": fewer separators, softer borders, rounded edges. Fewer and smaller icons.
Warm greys, not blue greys, but not so warm they look muddy. Most of what makes software feel good is not noticed.

**Surfaces and light (Vercel).** Shadows have at least two layers (ambient + direct). Borders are semi-transparent and
combined with shadows. Nested radii are concentric (child radius ≤ parent). On a tinted surface, tint borders, shadows
and text toward the same hue. Hover, active and focus always have *more* contrast than rest. Dark mode: nearer surfaces
are lighter. `color-scheme` and `theme-color` follow the theme.

**Motion (Emil Kowalski, Vercel).**
- Easing: enter/exit `cubic-bezier(0.23, 1, 0.32, 1)`; moving on screen `cubic-bezier(0.77, 0, 0.175, 1)`; drawers
  `cubic-bezier(0.32, 0.72, 0, 1)`; hover/colour `ease`; never `ease-in` for UI.
- Durations: press 100–160 ms; tooltips 125–200 ms; menus 150–250 ms; dialogs/drawers 200–500 ms; UI under 300 ms.
- Press: `scale(0.97)`. Enter from `scale(0.9–0.97)` + opacity 0, never from 0. Popovers grow from their trigger.
- Don't animate what people do 100+ times a day (palette, shortcuts). Prefer transitions (interruptible) over keyframes
  for anything triggered often. Stagger 30–80 ms. Blur only to hide a crossfade, under 20 px.
- Automatic motion that runs longer than 5 s beside other content needs a way to stop it: decorative loops are short.

**The chat composer (ChatGPT, Claude, v0 teardowns).**
- Docked at the bottom, never over the last message; grows to a cap, then scrolls. Message column about 768 px.
- Calm by default: no chips until chosen. + on the left (files, tools), mic and send on the right.
- Attachments are removable cards: thumbnail for pictures, type + name + size for files; errors shown on the card;
  drag, paste and the button all feed the same row; Backspace in an empty box removes the last one.
- The model picker sits by the input and says what each choice costs or how fast it is.
- Send becomes Stop while answering; Stop is big enough to hit; after a stop the partial answer stays, marked.
- Streaming: honest labels ("Thinking", "Searching the web"), a caret at the end of the text, no fake progress bars.
- Errors: what happened, one short reason, one way out ("Try again", "Switch to …"). Never "Something went wrong".
- Auto-scroll only within 100 px of the bottom; otherwise show "Jump to latest".
- Copy, retry and edit on each message (hover on desktop, always on phones).

**Details (Vercel).** Placeholders end with "…". Loading labels end with "…". Tabular numbers for figures. Curly quotes.
Non-breaking spaces in "10 MB", "⌘ K". Hit targets ≥ 24 px (44 px on phones). Inputs ≥ 16 px on phones. Loading
states appear after 150–300 ms and stay at least 300–500 ms. Every state designed: empty, sparse, dense, error.

## Where Hive falls short today (to fix, screen by screen)

1. Motion tokens: one generic ease; buttons press to 0.985 (too subtle to feel). → Add the three curves; press 0.97.
2. Composer: the focus light loops for as long as the box is focused (breaks the 5 s rule). → One sweep on focus.
   No "Jump to latest". No Backspace-removes-last-file. Placeholder lacks "…".
3. Sidebar competes with the chat (same text brightness). → Dim the sidebar a few notches; brighten on hover.
4. Shadows are one layer and neutral grey in places. → Two layers, warm-tinted.
5. Your AIs: monospace tags and long paragraphs. → Plain-language status, one line each; limits as meters.
6. Errors in chat sometimes generic. → What, why, one way out (with "Switch to …" for a used-up plan).

## Sources

- Vercel, Web Interface Guidelines: https://vercel.com/design/guidelines
- Linear, How we redesigned the Linear UI (2024): https://linear.app/now/how-we-redesigned-the-linear-ui
- Linear, A calmer interface for a product in motion (2026): https://linear.app/now/behind-the-latest-design-refresh
- Emil Kowalski, Great animations: https://emilkowal.ski/ui/great-animations
- Emil Kowalski, animation review standards: https://raw.githubusercontent.com/emilkowalski/skills/main/skills/review-animations/STANDARDS.md
- Rauno Freiberg, Invisible details of interaction design: https://rauno.me/craft/interaction-design
- ChatGPT composer teardown: https://aiuxplayground.com/teardowns/chatgpt/composer
- AI prompt input patterns 2026: https://www.aydesign.ai/blog/ai-prompt-input-ui-design-patterns-2026
- AI chat interface states: https://www.setproduct.com/blog/ai-chat-interface-ui-design
