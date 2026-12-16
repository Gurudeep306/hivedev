import { useState } from 'react';
import { BeeShape } from './Bees';
import { Mark } from './icons';

/*
 * The real logo of whoever makes or serves a model, in a small dark tile (files in /public/logos, from the MIT
 * LobeHub icon set, so nothing is fetched from other sites). One-colour logos take the text colour. With no known
 * logo: a neat monogram. `badge` adds a small second logo (where it runs); `working` sends a bee circling the tile.
 */
const MONO = new Set(['openai', 'anthropic', 'groq', 'moonshot', 'xai', 'grok', 'zai', 'ollama', 'github', 'githubcopilot', 'ibm', 'ai21', 'liquid', 'inflection', 'reka', 'nousresearch', 'lmstudio', 'chutes', 'mcp', 'vercel', 'replicate', 'opencode', 'cursor', 'windsurf', 'cline']);
const RULES: [RegExp, string][] = [
  [/^house$|hive free/i, 'hive'], [/claude ?code|plan:claude/i, 'claudecode'], [/codex|plan:codex/i, 'codex'], [/antigravity|plan:antigravity/i, 'antigravity'], [/gemini ?cli/i, 'geminicli'],
  [/copilot/i, 'githubcopilot'], [/openrouter/i, 'openrouter'], [/gemma/i, 'gemma'], [/gemini/i, 'gemini'], [/google/i, 'google'],
  [/\bgpt|openai|chatgpt|\bo[1-9]\b/i, 'openai'], [/llama|\bmeta\b|muse/i, 'meta'], [/mistral|mixtral|codestral|devstral|magistral|pixtral|ministral/i, 'mistral'],
  [/deepseek/i, 'deepseek'], [/qwen|qwq/i, 'qwen'], [/alibaba/i, 'alibaba'], [/groq\b/i, 'groq'], [/kimi/i, 'kimi'], [/moonshot/i, 'moonshot'],
  [/grok/i, 'grok'], [/\bx-?ai\b/i, 'xai'], [/nemotron|nvidia/i, 'nvidia'], [/cerebras/i, 'cerebras'], [/glm|zhipu/i, 'zhipu'], [/\bz\.?ai\b/i, 'zai'],
  [/minimax/i, 'minimax'], [/command|cohere/i, 'cohere'], [/\bphi-?\d|microsoft/i, 'microsoft'], [/together/i, 'together'], [/hugging ?face/i, 'huggingface'],
  [/ollama/i, 'ollama'], [/github/i, 'github'], [/perplexity|sonar/i, 'perplexity'], [/fireworks/i, 'fireworks'], [/deepinfra/i, 'deepinfra'], [/sambanova/i, 'sambanova'],
  [/cloudflare|workers ai/i, 'cloudflare'], [/azure/i, 'azure'], [/bedrock/i, 'bedrock'], [/amazon|\bnova\b/i, 'nova'], [/\baws\b/i, 'aws'], [/granite|\bibm\b/i, 'ibm'],
  [/jamba|ai21/i, 'ai21'], [/ernie|baidu/i, 'baidu'], [/doubao|seed-/i, 'doubao'], [/bytedance/i, 'bytedance'], [/hunyuan|tencent/i, 'hunyuan'], [/stepfun|\bstep-\d/i, 'stepfun'],
  [/\byi-|01\.ai|01-ai/i, 'yi'], [/liquid|\blfm/i, 'liquid'], [/inflection/i, 'inflection'], [/reka/i, 'reka'], [/solar|upstage/i, 'upstage'], [/hermes|nous/i, 'nousresearch'],
  [/olmo|allen ?ai|\bai2\b/i, 'ai2'], [/internlm/i, 'internlm'], [/baichuan/i, 'baichuan'], [/lm ?studio/i, 'lmstudio'], [/novita/i, 'novita'], [/silicon/i, 'siliconcloud'],
  [/hyperbolic/i, 'hyperbolic'], [/chutes/i, 'chutes'], [/featherless/i, 'featherless'], [/llava/i, 'llava'], [/vercel/i, 'vercel'], [/replicate/i, 'replicate'],
  [/modelscope/i, 'modelscope'], [/opencode/i, 'opencode'], [/cursor/i, 'cursor'], [/windsurf/i, 'windsurf'], [/cline/i, 'cline'], [/\bmcp\b|model context/i, 'mcp'],
  [/claude/i, 'claude'], [/anthropic/i, 'anthropic'],
];

/** The logo file for a maker, provider or model name/id, or null. */
export function logoId(...names: (string | null | undefined)[]): string | null {
  for (const n of names) {
    if (!n) continue;
    const hit = RULES.find(([re]) => re.test(n));
    if (hit) return hit[1];
  }
  return null;
}
const base = () => (import.meta.env.BASE_URL ?? '/').replace(/\/?$/, '/');
const initials = (s: string) => { const w = s.replace(/[^\p{L}\p{N} ]/gu, ' ').trim().split(/\s+/); return ((w[0]?.[0] ?? '?') + (w[1]?.[0] ?? '')).toUpperCase(); };

function Face({ id, name, size }: { id: string | null; name: string; size: number }) {
  if (id === 'hive') return <Mark size={Math.round(size * 0.72)} />;
  if (!id) return <b className="lg-mono" style={{ fontSize: Math.max(9, Math.round(size * 0.4)) }}>{initials(name)}</b>;
  const url = `${base()}logos/${id}.svg`;
  return MONO.has(id) ? <i className="lg-m" style={{ maskImage: `url(${url})`, WebkitMaskImage: `url(${url})` }} /> : <img src={url} alt="" loading="lazy" decoding="async" draggable={false} />;
}

/**
 * `of`: names to try in order (model, maker, provider…). `src`: a picture to use instead (an extension's icon).
 * Decorative by default; give `label` when the logo is the only thing that names it.
 */
export function Logo({ of, size = 20, badge, working, label, src }: { of: string | (string | null | undefined)[]; size?: number; badge?: string | null; working?: boolean; label?: string; src?: string | null }) {
  const names = Array.isArray(of) ? of : [of];
  const id = logoId(...names);
  const bid = badge ? logoId(badge) : null;
  const name = names.find(Boolean) ?? '?';
  const [bad, setBad] = useState<string | null>(null);
  const pic = src && bad !== src ? src : null;
  return (
    <span className={`lgo${working ? ' working' : ''}`} style={{ '--s': `${size}px` } as React.CSSProperties} {...(label ? { role: 'img', 'aria-label': label } : { 'aria-hidden': true })}>
      <span className="lg-tile">{pic ? <img src={pic} alt="" loading="lazy" decoding="async" draggable={false} className="lg-pic" onError={() => setBad(pic)} /> : <Face id={id} name={name} size={size} />}</span>
      {bid && bid !== id && <span className="lg-badge"><Face id={bid} name={badge!} size={Math.round(size * 0.5)} /></span>}
      {working && (
        <svg className="lg-bee" viewBox="-20 -20 40 40" aria-hidden="true">
          <circle className="lg-glow" r="13" />
          <g className="lg-orbit"><g transform="translate(15.5 0) rotate(90)"><BeeShape s={0.85} /></g></g>
        </svg>
      )}
    </span>
  );
}
