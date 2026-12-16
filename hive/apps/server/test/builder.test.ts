import { afterEach, describe, expect, it } from 'vitest';
import { makeApp, setupOwner } from './helpers.js';
import { fakeProviders, GOOD } from './fake-provider.js';
import { FakeGitHub, GH_API } from './fake-github.js';
import { bundle, cleanPath, readEdits } from '../src/build/builder.js';

let t: Awaited<ReturnType<typeof makeApp>>;
let gh: FakeGitHub | undefined;
afterEach(async () => { await t?.cleanup(); gh = undefined; });
const sys = (b: any) => String(b?.messages?.[0]?.content ?? '');
const last = (b: any) => String(b?.messages?.at(-1)?.content ?? '');
let reply = (_b: any) => 'Made the button orange.\n\n=== FILE: styles.css ===\nbutton { background: orange; }\n=== END ===\n=== DELETE: script.js ===';
const start = async () => {
  const fake = fakeProviders({ respond: (b) => (sys(b).startsWith('You are the builder') ? reply(b) : undefined) });
  gh = new FakeGitHub();
  const fetch = ((u: any, i: any) => (String(u instanceof Request ? u.url : u).startsWith(GH_API) ? gh!.fetch(u, i) : fake.fetch(u, i))) as typeof globalThis.fetch;
  t = await makeApp({ githubApi: GH_API, gitBase: gh.gitBase }, { fetch });
  const { c } = await setupOwner(t);
  const e = (await c.post('/api/keyring', { provider: 'groq', secret: GOOD })).json.entry;
  await c.patch(`/api/keyring/${e.id}`, { model: 'g-coder' });
  return { c, fake };
};
const settle = async (c: any, id: string) => {
  for (let i = 0; i < 300; i++) {
    const b = (await c.get(`/api/builds/${id}`)).json;
    if (!b.live) return b;
    await new Promise((r) => setTimeout(r, 10));
  }
  throw new Error('The builder never finished');
};

describe('Builder', () => {
  it('reads whole files and deletes from an answer, and refuses unsafe paths', () => {
    const r = readEdits('I added a page.\n=== FILE: about.html ===\n```html\n<h1>Hi</h1>\n```\n=== END ===\n=== FILE: ../etc/passwd ===\nx\n=== END ===\n=== DELETE: old.js ===');
    expect(r.say).toBe('I added a page.');
    expect(r.files).toEqual({ 'about.html': '<h1>Hi</h1>\n' });
    expect(r.removed).toEqual(['old.js']);
    expect([cleanPath('a/b.js'), cleanPath('/x.js'), cleanPath('a/../b'), cleanPath('')]).toEqual(['a/b.js', 'x.js', null, null]);
  });

  it('bundles a page with its CSS, scripts and pictures for the sandboxed preview', () => {
    const html = bundle({ 'index.html': '<head><link rel="stylesheet" href="css/a.css"></head><img src="logo.svg"><script src="app.js"></script>', 'css/a.css': 'b{}', 'app.js': 'x("</script>")', 'logo.svg': '<svg/>' }, 'index.html')!;
    expect(html).toContain('<style data-file="css/a.css">');
    expect(html).toContain('x("<\\/script>")');
    expect(html).toContain('src="data:image/svg+xml;base64,');
    expect(html.indexOf('hive:1')).toBeLessThan(html.indexOf('<style'));
  });

  it('starts from a template, asks the AI on a task branch, keeps a checkpoint per change, and goes back', async () => {
    const { c, fake } = await start();
    const templates = (await c.get('/api/builds/templates')).json.templates;
    expect(templates.map((x: any) => x.kind)).toEqual(['site', 'app', 'pwa', 'python']);
    const { id } = (await c.post('/api/builds', { from: 'template', kind: 'site' })).json;
    let b = (await c.get(`/api/builds/${id}`)).json;
    expect(b.build.name).toBe('Website or landing page');
    expect(b.files.map((f: any) => f.path)).toEqual(['README.md', 'index.html', 'script.js', 'styles.css']);
    expect(b.checkpoints).toHaveLength(1);
    expect(b.task).toBeNull();

    const ask = await c.post(`/api/builds/${id}/ask`, { text: 'Make the button orange', refs: [{ kind: 'element', path: 'index.html', text: 'button.cta' }, { kind: 'file', path: 'styles.css', text: '' }] });
    expect(ask.status).toBe(200);
    expect(ask.json.task.branch).toBe('hive/1-make-the-button-orange');
    b = await settle(c, id);
    const sent = fake.calls.find((x) => sys(x.body).startsWith('You are the builder'))!.body;
    expect(last(sent)).toContain('picked this element');
    expect(sent.messages[1].content).toContain('=== FILE: index.html ===');
    expect(b.files.find((f: any) => f.path === 'styles.css')).toMatchObject({ content: 'button { background: orange; }\n', by: 'g-coder', byKey: 'groq' });
    expect(b.files.some((f: any) => f.path === 'script.js')).toBe(false);
    expect(b.marks).toEqual({ added: [], changed: ['styles.css'], removed: ['script.js'] });
    expect(b.messages.at(-1)).toMatchObject({ role: 'assistant', text: 'Made the button orange.', meta: { changed: ['styles.css', 'script.js'], byKey: 'groq' } });
    expect(b.checkpoints[0]).toMatchObject({ message: 'Made the button orange.', stat: { changed: ['styles.css'], removed: ['script.js'] } });

    // What changed in that checkpoint, file by file.
    const diff = (await c.get(`/api/builds/${id}/checkpoints/${b.checkpoints[0].id}`)).json;
    expect(diff.files.find((f: any) => f.path === 'script.js').after).toBeNull();

    // Your own edit joins the same task; going back restores the template.
    await c.put(`/api/builds/${id}/files`, { files: { 'notes.md': 'hi\n' } });
    b = (await c.get(`/api/builds/${id}`)).json;
    expect(b.checkpoints[0]).toMatchObject({ message: 'You edited notes.md', by: 'you', taskId: b.task.id });
    await c.post(`/api/builds/${id}/restore`, { checkpointId: b.checkpoints.at(-1).id });
    b = (await c.get(`/api/builds/${id}`)).json;
    expect(b.files.map((f: any) => f.path)).toContain('script.js');
    expect(b.checkpoints[0].message).toBe('Went back to: Started from the template');

    // Unsafe paths are refused; the preview is one page with everything inlined.
    expect((await c.put(`/api/builds/${id}/files`, { files: { '../x': 'y' } })).status).toBe(400);
    const pv = (await c.post(`/api/builds/${id}/preview`, {})).json;
    expect(pv.page).toBe('index.html');
    const page = (await c.get(pv.url)).res;
    expect(pv.url).toMatch(/^\/preview\/b\//);
    expect(page.headers['content-security-policy']).toContain('sandbox allow-scripts allow-modals allow-forms;');
    expect(page.headers['content-security-policy']).toContain("form-action 'none'");
    expect(page.body).toContain('data-file="styles.css"');
  });

  it('drops a task back to where it started, and keeps one to merge it', async () => {
    const { c } = await start();
    const { id } = (await c.post('/api/builds', { from: 'upload', files: { 'index.html': '<p>hi</p>', 'script.js': 'go()' } })).json;
    await c.post(`/api/builds/${id}/ask`, { text: 'Orange' });
    let b = await settle(c, id);
    expect(b.files.map((f: any) => f.path)).toEqual(['index.html', 'styles.css']);
    await c.post(`/api/builds/${id}/drop`);
    b = (await c.get(`/api/builds/${id}`)).json;
    expect(b.files.map((f: any) => f.path)).toEqual(['index.html', 'script.js']);
    expect(b.tasks[0].state).toBe('dropped');
    expect(b.task).toBeNull();
    await c.post(`/api/builds/${id}/ask`, { text: 'Orange again' });
    await settle(c, id);
    await c.post(`/api/builds/${id}/keep`);
    b = (await c.get(`/api/builds/${id}`)).json;
    expect(b.tasks.map((x: any) => x.state)).toEqual(['kept', 'dropped']);
    expect(b.tasks[0].branch).toBe('hive/2-orange-again');
    expect(b.checkpoints[0].message).toContain('merged hive/2-orange-again into main');
  });

  it('a question back changes nothing; another person can’t see your project', async () => {
    const { c } = await start();
    reply = () => 'Which colour do you want?';
    const { id } = (await c.post('/api/builds', { from: 'template', kind: 'python' })).json;
    await c.post(`/api/builds/${id}/ask`, { text: 'Change the colour' });
    const b = await settle(c, id);
    expect(b.messages.at(-1).text).toBe('Which colour do you want?');
    expect(b.checkpoints).toHaveLength(1);
    expect((await c.post(`/api/builds/${id}/preview`, {})).json).toEqual({ url: null, pages: [] });
    const other = await t.app.inject({ method: 'GET', url: `/api/builds/${id}` });
    expect(other.statusCode).toBe(401);
  });

  it('imports a GitHub repository and opens one pull request per task', async () => {
    const { c } = await start();
    reply = () => 'Added a discount.\n=== FILE: src/cart.js ===\nexport const total = (items) => items.reduce((s, i) => s + i.price, 0) * 0.9;\n=== END ===';
    gh!.connect(t.app);
    const { id } = (await c.post('/api/builds', { from: 'github', repo: 'acme/shop', installationId: 77 })).json;
    let b = (await c.get(`/api/builds/${id}`)).json;
    expect(b.build).toMatchObject({ name: 'shop', repo: 'acme/shop', source: 'github' });
    expect(b.files.map((f: any) => f.path)).toEqual(['package.json', 'src/cart.js', 'test/cart.test.js']);
    await c.post(`/api/builds/${id}/ask`, { text: 'Add a 10% discount' });
    b = await settle(c, id);
    const pr = await c.post(`/api/builds/${id}/pr`);
    expect(pr.json.url).toBe('https://github.test/acme/shop/pull/1');
    const pull = gh!.pulls.get('acme/shop')![0]!;
    expect(pull).toMatchObject({ head: 'hive/1-add-a-10-discount', base: 'main', title: 'Add a 10% discount' });
    expect(gh!.pullFiles('acme/shop', pull).map((f) => [f.filename, f.status])).toEqual([['src/cart.js', 'modified']]);
    // Pushing again updates the same pull request.
    await c.put(`/api/builds/${id}/files`, { files: { 'README.md': '# Shop\n' } });
    expect((await c.post(`/api/builds/${id}/pr`)).json.url).toBe('https://github.test/acme/shop/pull/1');
    expect(gh!.pulls.get('acme/shop')).toHaveLength(1);
    expect(gh!.pullFiles('acme/shop', pull).map((f) => f.filename)).toEqual(['README.md', 'src/cart.js']);
  });
});
