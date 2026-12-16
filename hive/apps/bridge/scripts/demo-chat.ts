// The demo's chat answers: written ahead of time and streamed like a real AI, so the demo never reaches the internet.
const SLIDES = `Here are your slides.

\`\`\`slides
# How honeybees talk
A short tour of the waggle dance, scent and sound
---
## A hive is a conversation
- 20,000–60,000 bees share one goal: enough food for winter
- No bee is in charge; information flows bee to bee
- Three channels: movement, smell and vibration
Note: Open with the idea that the hive thinks together.
---
## The waggle dance
- A forager runs a figure-eight on the comb
- The straight “waggle” run points to the food, relative to the sun
- Longer waggle = farther away (~1 s ≈ ~1 km)
---
## Round dance vs waggle dance
- Food close to the hive (under ~50–100 m)
- Says "search nearby", no direction
|||
- Food farther away
- Points the way, relative to the sun
---
## Smell carries the details
- Flower scent on the dancer's body tells what to look for
- The queen's pheromone keeps the colony together
- Alarm pheromone smells like bananas and calls defenders
---
## Sound and vibration
- "Stop signals": a short buzz with a head-butt to warn of danger at a flower
- Queens "pipe" before swarming
- Bees feel vibrations through the comb with their legs
---
# Deciding together
How a swarm picks a new home
---
## How many scouts must agree
**~15**
Scouts at one site before the swarm flies (a quorum)
---
## In their words
> The bees' dance is a language with grammar of its own.
— Karl von Frisch
---
## What we can learn
- Simple signals plus many voices make good decisions
- Honest signals: dances get weaker for worse options
- Hive uses the same idea: many AIs, one shared answer
Note: Close by linking back to teamwork.
\`\`\`

Want me to add speaker notes to every slide, or turn this into a one-page handout?`;

const CHART = `Here is India's population every 10 years (World Bank figures, rounded).

\`\`\`chart
{"type":"line","title":"India’s population, 1960–2020 (billions, ~World Bank)","labels":["1960","1970","1980","1990","2000","2010","2020"],"series":[{"name":"Population","data":[0.44,0.56,0.70,0.87,1.06,1.24,1.40]}],"unit":"bn"}
\`\`\`

It roughly tripled in 60 years. Growth has been slowing since about 1990, from ~2.2 % a year to under ~1 %.`;

const HTML = `Here's a calm pomodoro timer. It runs right in the panel.

\`\`\`html
<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Honey Pomodoro</title>
<style>
:root{--bg:#15120d;--fg:#f3ebdd;--honey:#f2b33d;--dim:#a89a82}
*{box-sizing:border-box}body{margin:0;min-height:100vh;display:grid;place-items:center;background:radial-gradient(80% 60% at 50% 0%,#2a2114,var(--bg));color:var(--fg);font:16px/1.5 system-ui,sans-serif}
.card{text-align:center;padding:40px 48px;border-radius:24px;background:rgba(255,255,255,.03);box-shadow:0 0 0 1px rgba(255,255,255,.08),0 30px 80px rgba(0,0,0,.4)}
.modes{display:flex;gap:6px;justify-content:center;margin-bottom:24px}.modes button{border:0;border-radius:999px;padding:8px 14px;background:transparent;color:var(--dim);cursor:pointer;font:inherit;font-size:14px}.modes button.on{background:rgba(242,179,61,.14);color:var(--honey)}
.time{font:600 88px/1 ui-monospace,monospace;letter-spacing:-.04em;font-variant-numeric:tabular-nums}
.ring{height:6px;border-radius:6px;background:rgba(255,255,255,.08);margin:22px 0 28px;overflow:hidden}.ring i{display:block;height:100%;width:0;background:var(--honey);transition:width .5s}
.go{border:0;border-radius:14px;padding:14px 36px;background:var(--honey);color:#1b1408;font:600 16px system-ui;cursor:pointer}.go:active{transform:scale(.98)}
p{color:var(--dim);font-size:13px;margin:18px 0 0}
</style></head><body>
<div class="card"><div class="modes"><button class="on" data-m="25">Focus</button><button data-m="5">Short break</button><button data-m="15">Long break</button></div>
<div class="time" id="t">25:00</div><div class="ring"><i id="bar"></i></div><button class="go" id="go">Start</button><p id="n">Session 1 · stay with one task</p></div>
<script>
let total=1500,left=total,run=null,n=1;const t=document.getElementById('t'),bar=document.getElementById('bar'),go=document.getElementById('go');
const show=()=>{t.textContent=String(Math.floor(left/60)).padStart(2,'0')+':'+String(left%60).padStart(2,'0');bar.style.width=(100-left/total*100)+'%';document.title=t.textContent+' · Honey Pomodoro'};
go.onclick=()=>{if(run){clearInterval(run);run=null;go.textContent='Start';return}go.textContent='Pause';run=setInterval(()=>{left--;show();if(left<=0){clearInterval(run);run=null;go.textContent='Start';n++;document.getElementById('n').textContent='Session '+n+' · nice work';left=total;show()}},1000)};
document.querySelectorAll('.modes button').forEach(b=>b.onclick=()=>{document.querySelectorAll('.modes button').forEach(x=>x.classList.remove('on'));b.classList.add('on');clearInterval(run);run=null;go.textContent='Start';total=left=b.dataset.m*60;show()});show();
</script></body></html>
\`\`\`

Press Start to try it. Want sounds when a session ends?`;

const DOC = `Here's a first draft. Change the bits in [brackets].

\`\`\`doc
# Cover letter: Junior Data Analyst

[Your name] · [City] · [email] · [phone]

Dear Hiring Team at [Company],

I'm writing to apply for the Junior Data Analyst role. I recently finished my degree in [subject], where I spent most of my final year turning messy data into clear answers, and I'd love to do the same for your team.

## What I'd bring

- **SQL and Python** for cleaning and joining data (pandas, window functions, tidy pipelines)
- **Dashboards people actually read**, built in [Power BI / Tableau / Looker Studio]
- **Plain-English findings**: one chart, one sentence, one recommendation

In my final-year project I analysed [dataset] and found [result], which [impact]. Along the way I learned that the best analysis starts with the right question, not the fanciest model.

## Why [Company]

[One or two sentences on what you admire: a product, a mission or a recent piece of work.]

I'd welcome the chance to talk about how I can help. Thank you for your time.

Kind regards,
[Your name]
\`\`\`

Tell me the company and your project, and I'll fill in the brackets.`;

/** A revision of DOC, as an AI answers "Change the document …" from the panel (the demo's Changes view compares them). */
const DOC_V2 = DOC.replace("Here's a first draft. Change the bits in [brackets].", "Done: it's shorter and warmer, and the project paragraph now leads with the result.")
  .replace("I'm writing to apply for the Junior Data Analyst role. I recently finished my degree in [subject], where I spent most of my final year turning messy data into clear answers, and I'd love to do the same for your team.", "I'd love to join [Company] as a Junior Data Analyst. I've just finished my degree in [subject], and my favourite part of it was turning messy data into answers people could act on.")
  .replace("In my final-year project I analysed [dataset] and found [result], which [impact]. Along the way I learned that the best analysis starts with the right question, not the fanciest model.", "My final-year project found [result] in [dataset], which [impact]. It taught me that the best analysis starts with the right question.")
  .replace("Tell me the company and your project, and I'll fill in the brackets.", 'Open "Changes" in the panel to see exactly what moved.');

const CODE = `Here's a small, well-tested way to do it in TypeScript.

\`\`\`ts
// Debounce: run fn only after the caller has been quiet for \`ms\` milliseconds.
export function debounce<T extends unknown[]>(fn: (...args: T) => void, ms = 250) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  return (...args: T) => {
    clearTimeout(timer);
    timer = setTimeout(() => fn(...args), ms);
  };
}

const save = debounce((text: string) => console.log("Saved", text.length, "chars"), 400);
\`\`\`

**How it works**

1. Each call clears the waiting timer, so only the *last* call in a burst survives.
2. After \`ms\` of quiet, \`fn\` runs once with the latest arguments.

> Use it for search boxes and autosave. For scroll handlers, a *throttle* is usually the better fit.

\`\`\`bash
node --test debounce.test.ts
\`\`\``;

const MATHS = `Compound interest grows on what it has already earned. After $n$ years at a yearly rate $r$, a starting amount $P$ becomes

$$A = P\\left(1 + \\frac{r}{k}\\right)^{k n}$$

where $k$ is how many times a year interest is added. As $k \\to \\infty$ this becomes $A = P e^{r n}$. So $1,000 at 5% for 10 years, added monthly, ends near $1,647, and prices like $5 and $10 stay plain text.

Here's how a saving plan flows:

\`\`\`mermaid
flowchart LR
  A[Monthly deposit] --> B{Rate above inflation?}
  B -- Yes --> C[Index fund]
  B -- No --> D[High-yield savings]
  C --> E((Goal reached))
  D --> E
\`\`\`

And the order things happen in each month:

\`\`\`mermaid
sequenceDiagram
  participant You
  participant Bank
  You->>Bank: Deposit on payday
  Bank-->>You: Interest added
  You->>You: Check the plan
\`\`\``;

const HELLO = `Hi! I'm **Scout**. I can chat about anything, and I can also *make* things for you:

- **Slides**: a full deck you can present here or download as PowerPoint
- **Documents**: letters, reports and essays, as PDF or Word
- **Charts** from your numbers, which you can switch between bar, line and pie
- **Pictures** from a description
- **Web pages and small apps** that run right in the side panel

Try *"Make 6 slides about solar energy"* or attach a CSV and ask for a chart.`;

const WEB = `Here's what the sources say.

**Honeybees share food spots by dancing.** A forager that found good flowers does a *waggle dance* on the comb: the angle of the straight run shows the direction relative to the sun, and how long it waggles shows the distance [1]. For food close to the hive, bees do a simpler *round dance* that just says "search nearby" [2].

Scent matters too: the dancer carries the smell of the flowers, so others know what to look for [3].

| Signal | What it tells | Range |
|---|---|---|
| Waggle dance | Direction and distance | ~100 m to several km |
| Round dance | "Food is close" | under ~100 m |
| Scent | Which flower | any |`;

const ME = `Nice to meet you, Asha! Final-year computer science at IIT is a busy year. I'll keep answers short and practical, with examples, like you asked.

What are you working on right now: a project, interviews, or exams?
<remember>Asha is a final-year computer science student at IIT and prefers short, practical answers with examples.</remember>`;

const REVISE_A = `**One week, three passes:**

1. **Days 1–3: learn.** One unit a day: ER models and normalisation, SQL and transactions, indexing and recovery. Make one page of notes per unit.
2. **Days 4–5: practise.** Write 20 SQL queries a day on a sample schema; solve two past papers on normal forms.
3. **Days 6–7: recall.** Close the book and explain each unit out loud; redo only what you got wrong.

Tip: normalisation and SQL usually carry the most marks, so give them extra time.`;
const REVISE_B = `Here's a plan that leans on past papers:

- **Day 1:** Collect the last 5 years of papers and mark which topics repeat.
- **Days 2–4:** Study the repeating topics first (usually normal forms, SQL joins, transactions and ACID, B+ trees).
- **Days 5–6:** Timed papers, 3 hours each, then check against the answer key.
- **Day 7:** Light revision and sleep early.

Short on time? Skip the rare topics and master the frequent ones.`;
const FRISCH = `**Karl von Frisch**, an Austrian biologist, worked out the meaning of the waggle dance in the 1940s, after studying bees for decades. He shared the **1973 Nobel Prize** in Physiology or Medicine with Konrad Lorenz and Nikolaas Tinbergen for discoveries about animal behaviour.`;
const PLAN_PARTS = '{"parts":["DBMS: units, priorities and practice","Operating systems: units, priorities and practice","Computer networks: units, priorities and practice","Weekly timetable and mock tests"]}';
const BEE = (part: string) => `**${part.split(':')[0]}** — focus on the topics that repeat in past papers, one unit every two days, with 30 minutes of practice questions after each study block.`;
const STUDY = `Here's your plan.

\`\`\`doc
# Final-year study plan: DBMS, OS and networks
Four weeks, about 3 hours a day, built around past papers.

## DBMS
- **Week 1:** ER models, relational algebra, normal forms (1NF to BCNF)
- **Week 2:** SQL joins and subqueries, transactions and ACID, concurrency control
- Practice: 20 SQL queries every other day; two past papers on normalisation

## Operating systems
- **Week 1:** Processes, threads, CPU scheduling (draw the Gantt charts)
- **Week 2:** Deadlocks (banker's algorithm), memory management, paging
- Practice: one scheduling and one paging problem a day

## Computer networks
- **Week 3:** OSI and TCP/IP layers, IP addressing and subnetting
- **Week 3:** TCP vs UDP, congestion control, routing algorithms
- Practice: ten subnetting problems a day until they take under two minutes

## Timetable and mock tests
| Day | Morning (1.5 h) | Evening (1.5 h) |
|---|---|---|
| Mon–Fri | New topic | Practice questions |
| Sat | Timed past paper | Fix mistakes |
| Sun | Light review | Rest |

**Week 4:** one full mock exam per subject, then revise only what you got wrong.
\`\`\`

Want it as slides for your study group, or a printable one-page version?`;

const MINDMAP = `Here's a map to start from.

\`\`\`canvas
{"type":"mindmap","title":"Machine learning basics","root":{"text":"Machine learning","children":[
 {"text":"Supervised","children":[{"text":"Regression"},{"text":"Classification"},{"text":"Labelled data"}]},
 {"text":"Unsupervised","children":[{"text":"Clustering"},{"text":"Dimensionality reduction"}]},
 {"text":"Reinforcement","children":[{"text":"Agents and rewards"},{"text":"Games and robots"}]},
 {"text":"Workflow","children":[{"text":"Collect and clean data"},{"text":"Train and validate"},{"text":"Deploy and monitor"}]},
 {"text":"Pitfalls","children":[{"text":"Overfitting"},{"text":"Biased data"},{"text":"Leaking test data"}]}]}}
\`\`\`

Double-click any idea to rename it, or press Tab to add a branch.`;
const PLAN = `Here's your project as a board.

\`\`\`canvas
{"type":"plan","title":"Final-year project: campus food app","columns":[
 {"name":"To do","cards":[{"text":"Write the project report outline"},{"text":"User testing with 10 students","note":"Week 6"},{"text":"Prepare the viva slides"}]},
 {"name":"Doing","cards":[{"text":"Build the order screen"},{"text":"Payments with a test gateway","note":"Sandbox only"}]},
 {"name":"Done","cards":[{"text":"Pick the topic and guide"},{"text":"Database design"},{"text":"Login and sign-up"}]}]}
\`\`\`

Drag cards between columns as you go.`;
const COMPARE = `Here's how they compare for a first language.

\`\`\`canvas
{"type":"compare","title":"Python vs JavaScript as a first language","options":["Python","JavaScript"],"rows":[
 {"label":"Reading the code","values":["Very clean, close to English","More symbols and quirks"],"best":0},
 {"label":"Where it runs","values":["Your computer, servers, notebooks","Every web browser, plus servers"],"best":1},
 {"label":"First visible result","values":["Scripts and charts","A web page you can click"],"best":1},
 {"label":"Data and AI work","values":["The standard choice","Possible, less common"],"best":0},
 {"label":"Jobs in India","values":["Many, in data and backend","Many, in web and full-stack"]}],
 "verdict":"Start with Python if you lean towards data or AI; start with JavaScript if you want to build websites quickly. Both are free to learn."}
\`\`\``;
const BOARD = `A calm, warm board to start from.

\`\`\`canvas
{"type":"board","title":"Honey café mood board","items":[
 {"image":"a sunlit café counter with honey jars and pale oak wood, soft morning light, photography"},
 {"color":"#E8B04B","name":"Honey"},{"word":"Slow mornings"},
 {"image":"close-up of a ceramic cup of latte with honey drizzle on a linen napkin, warm tones"},
 {"color":"#2B2118","name":"Roast"},{"note":"Hand-written menu boards, a hexagon tile wall behind the counter, plants by the window."},
 {"color":"#F4EBDD","name":"Oat milk"},
 {"image":"hexagonal ceramic wall tiles in warm cream and amber, interior design photography"},
 {"word":"Golden"}]}
\`\`\``;

// Study mode: the tutor teaches one step, asks one question and marks where the topic stands.
const STEPS: Record<string, { of: number; steps: string[] }> = {
  'sql joins': { of: 4, steps: [
    'We’ll go in 4 steps: **what a join is → inner join → left join → choosing the right one**.\n\n### Step 1: what a join is\nA join puts rows from two tables side by side when a column matches. Think of a class list and a marks sheet that both have the **roll number**: a join lines up each student with their marks.\n\n```sql\nSELECT s.name, m.score\nFROM students s\nJOIN marks m ON m.roll_no = s.roll_no;\n```\n\n**Quick check:** in this example, which column decides which rows go together?',
    'Yes, exactly: **roll_no** is what ties a student to their marks. 🎯\n\n### Step 2: inner join\nAn **inner join** keeps only the rows that match on both sides. A student with no marks yet simply doesn’t appear.\n\n| students | marks | inner join shows |\n|---|---|---|\n| Asha (1) | 1 → 82 | Asha, 82 |\n| Ravi (2) | none | (left out) |\n\n**Quick check:** if Ravi has no marks, will an inner join list him?',
  ] },
  photosynthesis: { of: 5, steps: ['We’ll go in 5 steps: **inputs → light reactions → Calvin cycle → outputs → why it matters**.\n\n### Step 1: inputs\nA plant takes in **sunlight, water (through its roots) and carbon dioxide (through tiny pores called stomata)**. Chlorophyll in the leaves catches the light.\n\n**Quick check:** name the three things a plant needs for photosynthesis.'] },
  'big-o notation': { of: 3, steps: ['Here is your summary: **O(1)** stays the same size, **O(n)** grows with the input, **O(n²)** grows with its square. You finished all three steps. 🎉'] },
};
function studyAnswer(topicAsk: string, last: string): string | null {
  const key = Object.keys(STEPS).find((k) => topicAsk.toLowerCase().includes(k));
  if (!key) return null;
  const s = STEPS[key]!;
  const done = /quiz me on the whole|summary/i.test(last) || key === 'big-o notation';
  const step = done ? s.of : /teach me/i.test(last) ? 1 : Math.min(s.steps.length, 2);
  const body = done && key !== 'big-o notation' ? 'You’ve got it all. 🎉' : s.steps[step - 1] ?? s.steps.at(-1)!;
  const topic = key === 'sql joins' ? 'SQL joins' : key === 'big-o notation' ? 'Big-O notation' : 'Photosynthesis';
  return `${body}\n<progress topic="${topic}" step="${step}" of="${s.of}"/>`;
}

// The Builder: a site turned into a home bakery's page, then an order total with a test.
const BAKERY_HTML = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Crumb & Co.</title>
  <link rel="stylesheet" href="styles.css">
  <link rel="stylesheet" href="menu.css">
</head>
<body>
  <header class="top">
    <a class="brand" href="#">Crumb & Co.</a>
    <nav><a href="#menu">Menu</a><a href="#hours">Hours</a><a class="cta" href="#order">Order</a></nav>
  </header>
  <main>
    <section class="hero">
      <p class="eyebrow">Home bakery · Baner, Pune</p>
      <h1>Bread and cakes, baked this morning.</h1>
      <p class="lede">Sourdough, croissants and celebration cakes from a small kitchen. Order by 8 pm for the next day.</p>
      <div class="row"><a class="cta big" href="#order">Order for tomorrow</a><a class="ghost" href="#menu">See the menu</a></div>
    </section>
    <section id="menu" class="menu">
      <h2>Menu</h2>
      <ul class="items">
        <li><span>Sourdough loaf</span><b>₹220</b></li>
        <li><span>Butter croissant</span><b>₹90</b></li>
        <li><span>Cinnamon roll</span><b>₹110</b></li>
        <li><span>Chocolate cake, 500 g</span><b>₹650</b></li>
      </ul>
    </section>
    <section id="hours" class="price">
      <h2>Hours</h2>
      <p class="faint">Tuesday to Sunday, 8 am to 1 pm. Pick up from Baner, or delivery within 5 km for ₹40.</p>
    </section>
    <section id="order" class="contact">
      <h2>Order</h2>
      <form id="contact-form">
        <label>Your name <input name="name" required></label>
        <label>Phone <input name="phone" type="tel" required></label>
        <label>What would you like? <textarea name="msg" rows="3"></textarea></label>
        <button type="submit">Send order</button>
        <p id="thanks" class="thanks" hidden>Thanks. We’ll confirm on WhatsApp tonight.</p>
      </form>
    </section>
  </main>
  <footer>© Crumb & Co.</footer>
  <script src="script.js"></script>
</body>
</html>`;
const MENU_CSS = `.menu { padding: 6vh 6vw; border-top: 1px solid var(--line); }
.items { list-style: none; padding: 0; margin: 0; display: grid; gap: 10px; max-width: 560px; }
.items li { display: flex; justify-content: space-between; padding: 12px 16px; border: 1px solid var(--line); border-radius: 10px; }
.items b { color: var(--accent); }
.total { margin-top: 14px; font-weight: 600; }`;
const ORDER_JS = `// Adds up an order: prices in rupees, delivery ₹40 under ₹500.
function orderTotal(items) {
  const sum = items.reduce((s, i) => s + i.price * i.qty, 0);
  return sum > 0 && sum < 500 ? sum + 40 : sum;
}
if (typeof module !== 'undefined') module.exports = { orderTotal };`;
const ORDER_TEST = `// Run with: node --test
const test = require('node:test');
const assert = require('node:assert');
const { orderTotal } = require('./order.js');

test('adds delivery under ₹500', () => {
  assert.equal(orderTotal([{ price: 90, qty: 2 }]), 220);
});
test('free delivery from ₹500', () => {
  assert.equal(orderTotal([{ price: 650, qty: 1 }]), 650);
});`;
const SCRIPT_JS = `// The order form: shows a thank-you note and the total.
document.getElementById('contact-form').addEventListener('submit', (e) => {
  e.preventDefault();
  document.getElementById('thanks').hidden = false;
  e.target.reset();
});`;
/** For a project that started blank: the page's own styles and form script, which the site template would have had. */
const BASE_CSS = `:root { --bg: #fbf7f0; --ink: #2b2118; --soft: #7a6a5a; --line: #e8dccb; --accent: #b5651d; }
* { box-sizing: border-box; }
body { margin: 0; font: 17px/1.6 Georgia, 'Times New Roman', serif; background: var(--bg); color: var(--ink); }
a { color: inherit; }
.top { display: flex; justify-content: space-between; align-items: center; padding: 18px 6vw; border-bottom: 1px solid var(--line); }
.top nav { display: flex; gap: 22px; } .top nav a { text-decoration: none; color: var(--soft); }
.brand { font-weight: 700; text-decoration: none; font-size: 20px; }
.hero { padding: 12vh 6vw 10vh; max-width: 900px; }
.eyebrow { color: var(--accent); letter-spacing: .08em; text-transform: uppercase; font-size: 13px; }
h1 { font-size: clamp(40px, 6vw, 68px); line-height: 1.05; margin: 8px 0 18px; }
.lede { font-size: 20px; color: var(--soft); max-width: 40ch; }
.cta { display: inline-block; margin: 18px 12px 0 0; padding: 12px 22px; border-radius: 999px; background: var(--ink); color: var(--bg); text-decoration: none; }
.cta.ghost { background: none; color: var(--ink); border: 1px solid var(--ink); }
section { padding: 6vh 6vw; border-top: 1px solid var(--line); }
form { display: grid; gap: 12px; max-width: 460px; }
input, textarea { font: inherit; padding: 10px 12px; border: 1px solid var(--line); border-radius: 8px; background: #fff; }
button { font: inherit; padding: 12px 22px; border-radius: 999px; border: 0; background: var(--accent); color: #fff; cursor: pointer; }
.thanks { color: var(--accent); }
footer { padding: 4vh 6vw; color: var(--soft); border-top: 1px solid var(--line); }`;
export function builderAnswer(last: string) {
  if (/test|total/i.test(last)) return `Added an order total that charges ₹40 delivery under ₹500, and two tests for it. The page loads it before the form script.\n\n=== FILE: order.js ===\n${ORDER_JS}\n=== END ===\n=== FILE: order.test.js ===\n${ORDER_TEST}\n=== END ===\n=== FILE: index.html ===\n${BAKERY_HTML.replace('<script src="script.js"></script>', '<script src="order.js"></script>\n  <script src="script.js"></script>')}\n=== END ===\n=== FILE: script.js ===\n${SCRIPT_JS}\n=== END ===`;
  const extra = last.includes('=== FILE: styles.css ===') ? '' : `\n=== FILE: styles.css ===\n${BASE_CSS}\n=== END ===\n=== FILE: script.js ===\n${SCRIPT_JS}\n=== END ===`;
  return `Turned the page into Crumb & Co.'s: a bakery hero, a menu with prices, opening hours and an order form. The menu styles are in their own file.\n\n=== FILE: index.html ===\n${BAKERY_HTML}\n=== END ===\n=== FILE: menu.css ===\n${MENU_CSS}\n=== END ===${extra}`;
}

const REPORT = `Honeybees talk about food mostly by dancing on the comb, and the dance carries both direction and distance. Scent and sound add to it, so recruits know what to look for once they get there.

## The waggle dance
A forager that found good flowers runs a figure-eight on the comb. The angle of the straight run, compared with straight up, matches the angle between the sun and the food [1]. The longer the waggle run lasts, the farther away the food is [1].

## Near food: the round dance
For flowers close to the hive, bees use a simpler round dance that only says the food is nearby, without a direction [2].

## Scent and sound
Foragers carry the floral scent on their bodies, and recruits use it to find the same flowers [3].

| Signal | What it tells | Range |
|---|---|---|
| Waggle dance | Direction and distance | far from the hive |
| Round dance | Food is near | close to the hive |
| Floral scent | Which flowers | any |

## Key takeaways
- Direction comes from the angle of the waggle run, relative to the sun [1]
- Distance comes from how long the run lasts [1]
- Scent tells recruits which flowers to look for [3]`;

const QUIZ = '```quiz\n' + JSON.stringify({"title": "How honeybees communicate", "questions": [{"q": "What does the angle of the waggle run tell other bees?", "choices": ["How sweet the nectar is", "The direction of the food relative to the sun", "How many bees should come", "The time of day"], "answer": 1, "why": "The run's angle from straight up matches the angle between the sun and the food."}, {"q": "How do bees show that food is farther away?", "choices": ["They dance faster", "They buzz louder", "The waggle run lasts longer", "They fly in circles"], "answer": 2, "why": "A longer waggle run means a longer flight to the food."}, {"q": "Which dance says food is close, without a direction?", "choices": ["Round dance", "Waggle dance", "Tremble dance", "Figure-of-two dance"], "answer": 0, "why": "The round dance only says 'search nearby'."}, {"q": "Besides dancing, what helps recruits find the same flowers?", "choices": ["The colour of the dancer", "Floral scent on the dancer's body", "The queen's signal", "Wax markings"], "answer": 1, "why": "Foragers carry the flowers' scent, which recruits follow."}, {"q": "Who worked out what the waggle dance means?", "choices": ["Charles Darwin", "Karl von Frisch", "Jane Goodall", "Gregor Mendel"], "answer": 1, "why": "Karl von Frisch decoded it and shared the 1973 Nobel Prize."}]}, null, 1) + '\n```\n\nTake your time. Your score shows at the end.';
const CARDS = '```cards\n' + JSON.stringify({"title": "Bee communication", "cards": [{"front": "Waggle dance", "back": "A figure-eight dance that shows the direction and distance of food."}, {"front": "Angle of the waggle run", "back": "Matches the angle between the sun and the food."}, {"front": "Length of the waggle run", "back": "Longer run = food farther away."}, {"front": "Round dance", "back": "Says food is near the hive, with no direction."}, {"front": "Floral scent", "back": "Carried by the dancer so recruits find the same flowers."}, {"front": "Karl von Frisch", "back": "Decoded the waggle dance; Nobel Prize 1973."}, {"front": "Recruit", "back": "A bee that follows a dance and flies out to the food."}, {"front": "Forager", "back": "A worker bee that collects nectar and pollen."}]}, null, 1) + '\n```\n\nFlip each card, then say whether you knew it.';

export function demoAnswer(last: string, system = '', model = '', first = ''): string {
  if (system.includes('Study mode is on')) { const a = studyAnswer(first || last, last); if (a) return a; }
  if (/You can't see pictures|^What is in this picture/.test(last) || last.startsWith('\u0000pic')) return 'It’s a digital illustration of honeycomb: a diagonal band of glossy golden cells across a dark hexagon grid, with a few honeybees working along it. Some cells are full and some are only half filled, which gives it depth.\n\nWant me to describe the colours for a design brief, or turn it into a mood board?';
  const t = last.replace(/\n\n\(Make (this|a picture)[\s\S]*$/, '').toLowerCase();
  if (/make a quiz on this|\bquiz me\b/i.test(last) && !system.includes('Study mode is on')) return QUIZ;
  if (/make flashcards|\bflashcards\b/i.test(last)) return CARDS;
  if (system.startsWith('You are the builder')) return builderAnswer(last);
  if (system.startsWith('You check')) return 'AGREE';
  if (system.startsWith('Split')) return PLAN_PARTS;
  if (system.startsWith('You are one bee')) return BEE(last.split('Your part: ')[1] ?? 'This part');
  if (last.includes('Your bees already wrote') || last.includes('Your team already wrote')) return STUDY;
  if (system.startsWith('You judge')) return `{"pick":${1 + (last.length % 2)},"why":"It gives a day-by-day schedule with practice after each block."}`;
  if (/^change the document/.test(t)) return DOC_V2;
  if (/debounce|typescript|\bcode\b|function/.test(t)) return CODE;
  if (/formula|equation|diagram|flowchart|interest/.test(t)) return MATHS;
  if (/mind ?map/.test(t)) return MINDMAP;
  if (/on a board|kanban/.test(t)) return PLAN;
  if (/mood board/.test(t)) return BOARD;
  if (/^compare|vs\.? /.test(t)) return COMPARE;
  if (/revise|revision/.test(t)) return model === 'openai' ? REVISE_B : REVISE_A;
  if (/waggle dance means|von frisch/.test(t)) return FRISCH;
  if (system.startsWith('You plan web research')) return 'honeybee waggle dance meaning\nround dance vs waggle dance\nhow bees use flower scent to recruit';
  if (system.startsWith('You review web research')) return 'NONE';
  if (system.includes('Web research (done just now')) return REPORT;
  if (system.includes('Web results (searched')) return WEB;
  if (/i['’]m |i am |my name/.test(t)) return ME;
  if (/slide|deck|present/.test(t)) return SLIDES;
  if (/chart|graph|plot|population/.test(t)) return CHART;
  if (/web page|website|app|timer|pomodoro|html/.test(t)) return HTML;
  if (/letter|document|doc\b|report|essay|resume/.test(t)) return DOC;
  if (/picture|image|photo|draw|logo/.test(t)) return 'Here you go.\n\n```image\nA realistic honeybee resting on a lavender flower at golden hour, soft bokeh, warm honey tones, macro photography\n```\n\nWant another version or a different style?';
  return HELLO;
}

/** Streams a canned answer like an OpenAI-compatible server would. */
export function demoStream(body: { model?: string; messages?: { role: string; content: unknown }[] }): Response {
  // A message with pictures comes as parts: the text part is what matters here.
  const flat = (c: unknown) => (Array.isArray(c) ? `${c.some((x) => x?.type === 'image_url') ? '\u0000pic ' : ''}${c.find((x) => x?.type === 'text')?.text ?? ''}` : String(c ?? ''));
  const users = (body.messages ?? []).filter((m) => m.role === 'user').map((m) => flat(m.content));
  const last = users.at(-1) ?? '';
  const text = demoAnswer(last, body.messages?.find((m) => m.role === 'system')?.content ?? '', body.model ?? '', users[0] ?? '');
  const parts = text.match(/[\s\S]{1,24}/g) ?? [];
  // The demo AI "thinks" first for real chat questions, as reasoning models stream it (the demo never calls any AI).
  const sys = String(body.messages?.find((m) => m.role === 'system')?.content ?? '');
  const ask = last.replace(/^\u0000pic /, '').replace(/\n\n<file[\s\S]*$/, '').replace(/\s+/g, ' ').trim();
  const thought = sys.startsWith('You are Scout') && ask && !/^\/\w/.test(ask)
    ? `The question is: “${ask.slice(0, 140)}”.\n\nFirst, what does the person actually need? A clear answer they can use right away, not a lecture.\n\nI'll lead with the direct answer, then add the one or two details that matter, and keep it short.${/web results/i.test(sys) ? '\n\nThere are web results with it. I should use them for the facts and cite each one I use.' : ''}`
    : '';
  const thinks = thought.match(/[\s\S]{1,9}/g) ?? [];
  // Swarm bees write slowly enough to watch the comb fill.
  const pause = (body.messages?.[0]?.content ?? '').startsWith('You are one bee') ? 450 + Math.random() * 300 : last.includes('Your team already wrote') ? 70 : 12;
  const enc = new TextEncoder();
  const stream = new ReadableStream({
    async start(c) {
      for (const r of thinks) {
        c.enqueue(enc.encode(`data: ${JSON.stringify({ model: body.model || 'demo', choices: [{ delta: { reasoning: r } }] })}\n\n`));
        await new Promise((res) => setTimeout(res, 28));
      }
      for (const p of parts) {
        c.enqueue(enc.encode(`data: ${JSON.stringify({ model: body.model || 'demo', choices: [{ delta: { content: p } }] })}\n\n`));
        await new Promise((r) => setTimeout(r, pause));
      }
      c.enqueue(enc.encode('data: [DONE]\n\n'));
      c.close();
    },
  });
  return new Response(stream, { status: 200, headers: { 'content-type': 'text/event-stream' } });
}

/** DuckDuckGo's lite page, as the demo answers it. */
/** The pages behind the demo search results, so research can read them (the demo never reaches the internet). */
export const DEMO_PAGES: Record<string, string> = {
  'https://en.wikipedia.org/wiki/Waggle_dance': '<html><title>Waggle dance - Wikipedia</title><body><p>The waggle dance is a figure-eight dance of the honey bee. The angle of the straight run, relative to vertical, matches the angle between the sun and the food source. The duration of the waggle run tells the distance to the food, so a longer waggle means food farther away.</p></body></html>',
  'https://www.britannica.com/animal/honeybee': '<html><title>Honeybee | Britannica</title><body><p>Honeybees communicate food sources by dances. Round dances signal food near the hive without giving a direction; waggle dances signal food farther away.</p></body></html>',
  'https://www.nature.com/scitable/honeybee-communication': '<html><title>How honeybees communicate</title><body><p>Foragers carry floral scent on their bodies, and recruits use that scent to find the same flowers after following a dance.</p></body></html>',
};

export function demoSearch(): Response {
  const r = (url: string, title: string, snip: string) => `<tr><td><a rel="nofollow" href="${url}" class='result-link'>${title}</a></td></tr><tr><td class='result-snippet'>${snip}</td></tr>`;
  const html = `<table>${r('https://en.wikipedia.org/wiki/Waggle_dance', 'Waggle dance - Wikipedia', 'The waggle dance is a figure-eight dance of the honey bee that shares the direction and distance of flowers.')}${r('https://www.britannica.com/animal/honeybee', 'Honeybee | Britannica', 'Round dances signal food near the hive; waggle dances signal food farther away.')}${r('https://www.nature.com/scitable/honeybee-communication', 'How honeybees communicate | Nature Education', 'Foragers carry floral scent that recruits use to find the same flowers.')}</table>`;
  return new Response(html, { status: 200, headers: { 'content-type': 'text/html' } });
}
