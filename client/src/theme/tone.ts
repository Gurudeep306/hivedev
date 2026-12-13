/*
  Theme tones (owner's choice, 2026-12): two looks per mode, chosen
  separately. Dark: Indigo night (default) or Graphite. Light: Frost
  (default) or Paper. Kept on this device and written to
  <html data-tone-dark data-tone-light>; colours in palettes.ts (TONES),
  CSS from themeCss.ts.
*/
import { PALETTE_BY_ID, TONES } from './palettes.ts'

export type ToneChoice = { dark: string; light: string }
export const DEFAULT_TONE: ToneChoice = { dark: 'indigo', light: 'frost' }
const KEY = 'nx:tone'

/** Every choice per mode, the default first, with its own colours for swatches. */
export function toneOptions(mode: 'dark' | 'light') {
  const base = PALETTE_BY_ID.get('nexora')![mode]!
  const first =
    mode === 'dark'
      ? { id: 'indigo', label: 'Indigo night', hint: 'Deep blue-slate, Radix slate and indigo', bg: base.bg, fg: base.fg }
      : { id: 'frost', label: 'Frost', hint: 'Cool blue-white, Radix slate and indigo', bg: base.bg, fg: base.fg }
  return [first, ...TONES.filter((t) => t.mode === mode).map((t) => ({ id: t.id, label: t.label, hint: t.hint, bg: t.bg, fg: t.fg }))]
}

export function readTone(): ToneChoice {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) || '{}') as Partial<ToneChoice>
    const ok = (m: 'dark' | 'light', v?: string) => (v && toneOptions(m).some((o) => o.id === v) ? v : DEFAULT_TONE[m])
    return { dark: ok('dark', raw.dark), light: ok('light', raw.light) }
  } catch {
    return DEFAULT_TONE
  }
}

export function applyTone(c: ToneChoice = readTone()) {
  const el = document.documentElement
  for (const m of ['dark', 'light'] as const) {
    if (c[m] === DEFAULT_TONE[m]) el.removeAttribute(`data-tone-${m}`)
    else el.setAttribute(`data-tone-${m}`, c[m])
  }
}

export function saveTone(c: ToneChoice) {
  try {
    localStorage.setItem(KEY, JSON.stringify(c))
  } catch {
    /* private mode: still applies for this visit */
  }
  applyTone(c)
}
