// Records real screens for the step-by-step guides: Chrome's own screencast (sharp, 2×), a visible pointer that
// follows the real mouse, then ffmpeg makes a small MP4. Used by record-guides.mjs (Hive's own screens) and
// record-outside.mjs (other companies' sites, on the owner's computer).
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const OUT = join(dirname(fileURLToPath(import.meta.url)), '..', 'public', 'guides');

/** A pointer drawn into the page, so viewers see where each click lands. Add with context.addInitScript. */
export function pointerScript() {
  const add = () => {
    if (document.getElementById('__guide_ptr')) return;
    const p = document.createElement('div');
    p.id = '__guide_ptr';
    p.innerHTML = '<svg width="22" height="22" viewBox="0 0 24 24"><path d="M5 3l14 8-6.2 1.6L10 19z" fill="#fff" stroke="#111" stroke-width="1.6" stroke-linejoin="round"/></svg><i></i>';
    p.style.cssText = 'position:fixed;left:0;top:0;z-index:2147483647;pointer-events:none;transform:translate(-100px,-100px);transition:none;filter:drop-shadow(0 1px 2px rgba(0,0,0,.45))';
    const ring = p.querySelector('i');
    ring.style.cssText = 'position:absolute;left:-9px;top:-9px;width:22px;height:22px;border-radius:50%;box-shadow:0 0 0 3px #f5b82e;opacity:0;transform:scale(.4)';
    document.documentElement.appendChild(p);
    addEventListener('mousemove', (e) => { p.style.transform = `translate(${e.clientX - 5}px,${e.clientY - 3}px)`; }, true);
    addEventListener('mousedown', () => {
      ring.animate([{ opacity: 1, transform: 'scale(.4)' }, { opacity: 0, transform: 'scale(2.2)' }], { duration: 550, easing: 'ease-out' });
      p.firstChild.animate([{ transform: 'scale(1)' }, { transform: 'scale(.82)' }, { transform: 'scale(1)' }], { duration: 260 });
    }, true);
  };
  // The guides' own boxes aren't part of what a clip shows.
  const hide = () => { const st = document.createElement('style'); st.textContent = '.wt{display:none!important}'; document.documentElement.appendChild(st); };
  if (document.readyState === 'loading') addEventListener('DOMContentLoaded', () => { add(); hide(); }); else { add(); hide(); }
}

/** Mouse helpers that move like a person: a glide to the target, a short pause, then the click. */
export function hands(page) {
  let at = { x: 200, y: 200 };
  const center = async (loc) => {
    await loc.scrollIntoViewIfNeeded();
    const b = await loc.boundingBox();
    if (!b) throw new Error('Not on screen');
    return { x: b.x + Math.min(b.width / 2, 60), y: b.y + b.height / 2 };
  };
  const glide = async (to) => {
    const steps = Math.max(12, Math.round(Math.hypot(to.x - at.x, to.y - at.y) / 14));
    await page.mouse.move(to.x, to.y, { steps });
    at = to;
  };
  return {
    async point(loc) { await glide(await center(loc)); await page.waitForTimeout(350); },
    async click(loc) { await this.point(loc); await page.mouse.down(); await page.waitForTimeout(90); await page.mouse.up(); await page.waitForTimeout(450); },
    async type(loc, text, delay = 55) { await this.click(loc); await loc.pressSequentially(text, { delay }); await page.waitForTimeout(350); },
    async rest(ms = 900) { await page.waitForTimeout(ms); },
    async park() { await page.mouse.move(at.x, at.y); },
  };
}

/**
 * Starts recording one page. `stop(name, { crop })` writes OUT/<name>.mp4 (crop is in CSS pixels).
 * Frames come from Chrome's screencast; each is held until the next one, so timing matches what happened.
 */
export async function record(page, { scale = 2 } = {}) {
  const cdp = await page.context().newCDPSession(page);
  const dir = mkdtempSync(join(tmpdir(), 'guide-'));
  const frames = [];
  cdp.on('Page.screencastFrame', async ({ data, metadata, sessionId }) => {
    const f = join(dir, `${String(frames.length).padStart(5, '0')}.jpg`);
    writeFileSync(f, Buffer.from(data, 'base64'));
    frames.push({ f, t: metadata.timestamp });
    await cdp.send('Page.screencastFrameAck', { sessionId }).catch(() => undefined);
  });
  const vp = page.viewportSize();
  await cdp.send('Page.startScreencast', { format: 'jpeg', quality: 88, maxWidth: vp.width * scale, maxHeight: vp.height * scale, everyNthFrame: 1 });
  // Nudge one paint so the first frame arrives at once.
  await page.mouse.move(200, 200);
  return {
    async stop(name, { crop, hold = 1.2 } = {}) {
      await page.waitForTimeout(250);
      await cdp.send('Page.stopScreencast').catch(() => undefined);
      await cdp.detach().catch(() => undefined);
      if (!frames.length) throw new Error(`No frames for ${name}`);
      const end = frames.at(-1).t + hold;
      const list = frames.map((x, i) => `file '${x.f}'\nduration ${Math.max(0.034, (frames[i + 1]?.t ?? end) - x.t).toFixed(3)}`).join('\n') + `\nfile '${frames.at(-1).f}'\n`;
      writeFileSync(join(dir, 'list.txt'), `ffconcat version 1.0\n${list}`);
      mkdirSync(OUT, { recursive: true });
      const k = scale * (readFrameWidth(frames[0].f) / (vp.width * scale));
      const cropF = crop ? `crop=${ev(crop.width * k)}:${ev(crop.height * k)}:${ev(crop.x * k)}:${ev(crop.y * k)},` : '';
      const out = join(OUT, `${name}.mp4`);
      execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'concat', '-safe', '0', '-i', join(dir, 'list.txt'),
        '-vf', `${cropF}scale='min(1600,iw)':-2:flags=lanczos,fps=30,format=yuv420p`, '-c:v', 'libx264', '-preset', 'slow', '-crf', '27', '-tune', 'stillimage', '-movflags', '+faststart', '-an', out]);
      rmSync(dir, { recursive: true, force: true });
      return out;
    },
  };
}
const ev = (n) => Math.max(2, Math.round(n / 2) * 2);
/** Width of a JPEG, from its SOF marker. */
function readFrameWidth(f) {
  const b = readFileSync(f);
  for (let i = 2; i < b.length - 9;) {
    if (b[i] !== 0xff) { i++; continue; }
    const m = b[i + 1], len = b.readUInt16BE(i + 2);
    if (m >= 0xc0 && m <= 0xc3) return b.readUInt16BE(i + 7);
    i += 2 + len;
  }
  return 0;
}

/** Writes OUT/index.json: every recording in OUT, so the web app knows which clips exist. */
export function listClips() {
  const clips = readdirSync(OUT).filter((f) => f.endsWith('.mp4')).map((f) => f.slice(0, -4)).sort();
  writeFileSync(join(OUT, 'index.json'), `${JSON.stringify({ note: 'Real recordings for the step-by-step guides. Made by scripts/record-guides.mjs and scripts/record-outside.mjs.', clips }, null, 2)}\n`);
  return clips;
}
