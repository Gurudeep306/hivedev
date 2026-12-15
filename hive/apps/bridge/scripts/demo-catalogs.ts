// Small samples of the public catalogs Hive reads (models.dev, OpenRouter, the MCP Registry, Agent Skills),
// so the demo shows Admin → Catalogs and “New” marks without reaching the internet. Day 2 adds a few entries.
let day = 1;
export const nextDay = () => { day = 2; };

const json = (b: unknown) => new Response(JSON.stringify(b), { status: 200, headers: { 'content-type': 'application/json' } });
const m = (id: string, name: string, ctx: number, input: number, output: number, release: string) => ({ id, name, limit: { context: ctx }, cost: { input, output }, release_date: release, tool_call: true, modalities: { input: ['text'], output: ['text'] } });

function modelsDev() {
  const out: Record<string, unknown> = {
    groq: { id: 'groq', name: 'Groq', env: ['GROQ_API_KEY'], doc: 'https://console.groq.com/docs/models', models: { 'demo-fast': m('demo-fast', 'Demo Fast', 131072, 0.05, 0.08, '2026-09-01'), 'demo-large': m('demo-large', 'Demo Large', 131072, 0.59, 0.79, '2026-10-02') } },
    google: { id: 'google', name: 'Google', env: ['GEMINI_API_KEY'], models: { 'gemini-flash': m('gemini-flash', 'Gemini Flash', 1048576, 0.3, 2.5, '2026-06-17') } },
    moonshotai: { id: 'moonshotai', name: 'Moonshot AI', env: ['MOONSHOT_API_KEY'], models: { 'kimi-k2': m('kimi-k2', 'Kimi K2', 262144, 0.6, 2.5, '2026-09-05') } },
  };
  if (day === 2) {
    (out.groq as { models: Record<string, unknown> }).models['demo-reasoner'] = m('demo-reasoner', 'Demo Reasoner', 131072, 0.15, 0.6, '2026-12-10');
    out.lumen = { id: 'lumen', name: 'Lumen AI', env: ['LUMEN_API_KEY'], api: 'https://api.lumen.example/v1', doc: 'https://lumen.example/keys', models: { 'lumen-1': m('lumen-1', 'Lumen 1', 65536, 0, 0, '2026-12-08'), 'lumen-1-mini': m('lumen-1-mini', 'Lumen 1 Mini', 32768, 0, 0, '2026-12-08') } };
  }
  return out;
}
function openRouter() {
  const free = (id: string, name: string, ctx: number) => ({ id, name, context_length: ctx, pricing: { prompt: '0', completion: '0' } });
  return { data: [
    free('openrouter/free', 'Free router', 131072), free('meta-llama/llama-3.3-70b-instruct:free', 'Llama 3.3 70B (free)', 131072),
    free('mistralai/mistral-small-3.2:free', 'Mistral Small 3.2 (free)', 131072), free('google/gemma-3-27b-it:free', 'Gemma 3 27B (free)', 96000),
    ...(day === 2 ? [free('qwen/qwen3-coder:free', 'Qwen3 Coder (free)', 262144), free('deepseek/deepseek-chat-v3.1:free', 'DeepSeek V3.1 (free)', 163840), free('moonshotai/kimi-k2:free', 'Kimi K2 (free)', 32768)] : []),
    { id: 'openai/gpt-5', name: 'GPT-5', context_length: 400000, pricing: { prompt: '0.00000125', completion: '0.00001' } },
  ] };
}
function mcp() {
  const s = (name: string, title: string, description: string, remote?: string, pkg?: string) => ({
    server: { name, title, description, version: '1.0.0', repository: { url: `https://github.com/${name.split('/')[0]!.replace(/^io\.github\./, '')}/${name.split('/')[1]}` },
      ...(remote ? { remotes: [{ type: 'streamable-http', url: remote }] } : {}), ...(pkg ? { packages: [{ registryType: 'npm', identifier: pkg, version: '1.0.0', transport: { type: 'stdio' } }] } : {}) },
    _meta: { 'io.modelcontextprotocol.registry/official': { status: 'active', updatedAt: '2026-12-01T00:00:00Z' } },
  });
  return { servers: [
    s('io.github.demo/docs-search', 'Docs search', 'Search up-to-date library docs from your agent.', 'https://docs-search.example/mcp'),
    s('io.github.demo/browser', 'Browser', 'Open pages, click and read them in a headless browser.', undefined, '@demo/browser-mcp'),
    s('io.github.demo/sqlite', 'SQLite', 'Query a local SQLite file, read-only by default.', undefined, '@demo/sqlite-mcp'),
    s('io.github.demo/issues', 'Issue tracker', 'An MCP server for creating, searching and closing issues across your repositories.', undefined, '@demo/issues-mcp'),
    s('io.github.demo/weather', 'Weather', 'Forecasts, rain alerts and air quality for any place.', 'https://weather.example/mcp'),
    s('io.github.demo/figma-bridge', 'Design files', 'Reads frames, components and colour styles from your design files.', 'https://design.example/mcp'),
    ...(day === 2 ? [s('io.github.demo/calendar', 'Calendar', 'Read and draft events in your calendar.', 'https://calendar.example/mcp')] : []),
  ], metadata: { count: day === 2 ? 4 : 3 } };
}
const SKILLS: [string, string][] = [
  ['pdf', 'Read, fill, merge and create PDF files.'], ['pptx', 'Create and edit PowerPoint decks.'], ['docx', 'Create and edit Word documents with tracked changes.'],
  ['xlsx', 'Work with spreadsheets: formulas, formatting and charts.'], ['skill-creator', 'Write a new skill and test it.'], ['mcp-builder', 'Build a good MCP server.'],
  ['frontend-design', 'Design distinctive, production-grade web pages.'], ['canvas-design', 'Make posters and visual art as PNG or PDF.'],
];
const SKILLS_2: [string, string][] = [['webapp-testing', 'Test a local web app with Playwright.'], ['theme-factory', 'Apply a ready-made theme to slides, docs and pages.']];
const PLUGINS = [
  { name: 'code-review', description: 'Automated code review for pull requests using several focused reviewers, with scores that filter out false alarms.', category: 'productivity', source: './plugins/code-review' },
  { name: 'commit-commands', description: 'Commands for git commit workflows including commit, push and pull request creation.', category: 'productivity', source: './plugins/commit-commands' },
  { name: 'issue-tracker', description: 'Connects your AI to an issue tracker to create and update tasks, then writes stand-ups from them.', category: 'productivity', source: './plugins/issue-tracker' },
  { name: 'security-guidance', description: 'Warns about risky patterns while code is written: injection, unsafe eval, secrets in files.', category: 'security', source: './plugins/security-guidance' },
  { name: 'frontend-design', description: 'Create distinctive, production-grade interfaces that avoid generic looks.', category: 'design', source: './plugins/frontend-design' },
  { name: 'pg-explorer', description: 'Explore a Postgres database: schemas, slow queries and safe read-only questions.', category: 'database', source: { source: 'url', url: 'https://github.com/demo/pg-explorer.git' } },
  { name: 'learning-mode', description: 'Teaches while it codes: explains each choice and leaves small exercises for you.', category: 'learning', source: './plugins/learning-mode' },
];
const PLUGIN_FILES: Record<string, string> = {
  'plugins/issue-tracker/.mcp.json': JSON.stringify({ mcpServers: { issues: { command: 'npx', args: ['-y', '@demo/issues-mcp@1.0.0'], env: { ISSUES_TOKEN: '${ISSUES_TOKEN}' } } } }),
  'plugins/issue-tracker/commands/standup.md': '---\ndescription: Write a short stand-up from yesterday’s issues.\n---\nList what moved yesterday, what is blocked, and what is next.',
  'plugins/code-review/commands/code-review.md': '---\ndescription: Review the current change and list only what matters.\n---\nReview the diff. Report only real problems, most severe first.',
  'plugins/frontend-design/skills/frontend-design/SKILL.md': '---\nname: frontend-design\ndescription: Use when building web pages that must look distinctive.\n---\nPick a clear visual direction before writing code.',
};
const skills = () => (day === 2 ? [...SKILLS, ...SKILLS_2] : SKILLS);

/** Answers a catalog URL, or null when it isn't one. */
export function demoCatalog(url: string): Response | null {
  if (url === 'https://models.dev/api.json') return json(modelsDev());
  if (url === 'https://openrouter.ai/api/v1/models') return json(openRouter());
  if (url.startsWith('https://registry.modelcontextprotocol.io/')) return json(mcp());
  if (url.endsWith('/hive/catalog/hive.json')) return json({ providers: [], notes: {} });
  if (url === 'https://api.github.com/repos/anthropics/skills/git/trees/HEAD?recursive=1') return json({ tree: skills().map(([n]) => ({ path: `skills/${n}/SKILL.md`, type: 'blob' })) });
  if (url === 'https://raw.githubusercontent.com/anthropics/claude-plugins-official/HEAD/.claude-plugin/marketplace.json') return json({ plugins: PLUGINS });
  if (url.startsWith('https://api.github.com/repos/anthropics/claude-plugins-official/git/trees/')) return json({ tree: Object.keys(PLUGIN_FILES).map((path) => ({ path, type: 'blob' })) });
  const pf = /^https:\/\/raw\.githubusercontent\.com\/anthropics\/claude-plugins-official\/HEAD\/(.+)$/.exec(url);
  if (pf) return PLUGIN_FILES[decodeURIComponent(pf[1]!)] ? new Response(PLUGIN_FILES[decodeURIComponent(pf[1]!)]) : new Response('not found', { status: 404 });
  const sk = /^https:\/\/raw\.githubusercontent\.com\/anthropics\/skills\/HEAD\/skills\/([a-z-]+)\/SKILL\.md$/.exec(url);
  if (sk) {
    const hit = skills().find(([n]) => n === sk[1]);
    return hit ? new Response(`---\nname: ${hit[0]}\ndescription: ${hit[1]} Use when the task calls for it.\nlicense: ${['pdf', 'pptx', 'docx', 'xlsx'].includes(hit[0]) ? 'Complete terms in LICENSE.txt' : 'Apache-2.0'}\n---\n# ${hit[0]}\n`) : new Response('not found', { status: 404 });
  }
  return null;
}
