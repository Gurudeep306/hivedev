/*
  Box material (owner's surface research, 2026-12): eight paired materials,
  each tuned separately for dark and light, chosen per mode in Appearance →
  Box material, each with its own texture strength. The admin sets the site
  default (Admin → Appearance Control), which everyone gets until they choose,
  or for everyone when it is enforced.

  First-paint CSS comes from scripts/ui/box-textures.mjs at DEFAULT_STRENGTH;
  any other strength is redrawn here (materialLayers.ts) into one <style>.
  The choice stays on this device; <html data-mat-dark data-mat-light>.
*/
import { DEFAULT_STRENGTH, MATERIAL_IDS, MAX_STRENGTH, MIN_STRENGTH, declsCss, materialLayers, type Layer } from './materialLayers'

export { DEFAULT_STRENGTH, MAX_STRENGTH, MIN_STRENGTH }

export const MATERIALS = [
  { id: 'frost', label: 'Snowy frost', hint: 'Powdery frost grain under a soft skylight' },
  { id: 'glass', label: 'Frosted glass', hint: 'Smoked or milky glass with a bright bevel' },
  { id: 'sand', label: 'Fine sand', hint: 'Lit mineral micro-grain' },
  { id: 'marble', label: 'Whisper marble', hint: 'Honed stone, barely-there veins' },
  { id: 'metal', label: 'Brushed metal', hint: 'Anodized hairline brush and sheen' },
  { id: 'linen', label: 'Micro-linen', hint: 'A delicate 4px weave' },
  { id: 'blueprint', label: 'Blueprint dots', hint: 'Fading 16px engineering dots' },
  { id: 'ceramic', label: 'Honed ceramic', hint: 'Smooth glaze, the calmest' },
] as const

export type MaterialChoice = { dark: string; light: string; darkStrength: number; lightStrength: number }
export const DEFAULT_MATERIAL: MaterialChoice = { dark: 'frost', light: 'frost', darkStrength: DEFAULT_STRENGTH, lightStrength: DEFAULT_STRENGTH }

const KEY = 'nx:material'
const SITE_KEY = 'nx:material-site'
const ids = new Set<string>(MATERIAL_IDS)

const strength = (v: unknown, d: number) => (typeof v === 'number' && Number.isFinite(v) ? Math.max(MIN_STRENGTH, Math.min(MAX_STRENGTH, Math.round(v * 20) / 20)) : d)

export function sanitizeMaterial(raw: unknown, base: MaterialChoice = DEFAULT_MATERIAL): MaterialChoice {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Partial<MaterialChoice>
  return {
    dark: typeof r.dark === 'string' && ids.has(r.dark) ? r.dark : base.dark,
    light: typeof r.light === 'string' && ids.has(r.light) ? r.light : base.light,
    darkStrength: strength(r.darkStrength, base.darkStrength),
    lightStrength: strength(r.lightStrength, base.lightStrength),
  }
}

function readJson(key: string): unknown {
  try {
    return JSON.parse(localStorage.getItem(key) || 'null')
  } catch {
    return null
  }
}

type SiteMaterial = MaterialChoice & { enforce: boolean }

/** The admin's default (cached from the last site status, so first paint matches). */
export function readSiteMaterial(): SiteMaterial {
  const raw = readJson(SITE_KEY) as Partial<SiteMaterial> | null
  return { ...sanitizeMaterial(raw), enforce: !!raw?.enforce }
}

/** What this person chose, or null when they never chose. */
export function readOwnMaterial(): MaterialChoice | null {
  const raw = readJson(KEY)
  return raw && typeof raw === 'object' ? sanitizeMaterial(raw, readSiteMaterial()) : null
}

/** The material in effect: theirs, unless the admin enforces the site default. */
export function readMaterial(): MaterialChoice {
  const site = readSiteMaterial()
  if (site.enforce) return site
  return readOwnMaterial() ?? site
}

const listeners = new Set<() => void>()
export function onMaterialChange(cb: () => void) {
  listeners.add(cb)
  return () => void listeners.delete(cb)
}

export function applyMaterial(c: MaterialChoice = readMaterial()) {
  const el = document.documentElement
  el.setAttribute('data-mat-dark', c.dark)
  el.setAttribute('data-mat-light', c.light)
  writeStrengthCss(c)
  listeners.forEach((cb) => cb())
}

/*
  Speed (2026-12): the textures are SVG noise and lighting filters, and a
  browser re-renders an SVG filter for every tile it paints, which made long
  pages with many boxes stutter while scrolling (a measured 14x more raster
  work). So each texture is drawn once into a bitmap at the screen's pixel
  density, and the boxes use that: it looks the same and costs almost nothing.
  The SVG stays as the first paint until the bitmaps are ready (a moment).
*/
const SVG_URL = /^url\("(data:image\/svg\+xml,[^"]+)"\)$/
const bitmaps = new Map<string, Promise<string | null>>()

function toBitmap(dataUri: string): Promise<string | null> {
  let p = bitmaps.get(dataUri)
  if (!p) {
    p = (async () => {
      try {
        const svg = decodeURIComponent(dataUri.slice('data:image/svg+xml,'.length))
        const w = Number(svg.match(/width='(\d+)'/)?.[1])
        const h = Number(svg.match(/height='(\d+)'/)?.[1])
        if (!w || !h) return null
        const img = new Image()
        img.src = dataUri
        await img.decode()
        const dpr = Math.min(Math.max(window.devicePixelRatio || 1, 1), 2)
        const canvas = document.createElement('canvas')
        canvas.width = Math.round(w * dpr)
        canvas.height = Math.round(h * dpr)
        const ctx = canvas.getContext('2d')
        if (!ctx) return null
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height)
        const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, 'image/png'))
        return blob ? URL.createObjectURL(blob) : null
      } catch {
        return null
      }
    })()
    bitmaps.set(dataUri, p)
  }
  return p
}

/** The same layers with every SVG texture swapped for its bitmap (layers that can't be drawn stay SVG). */
async function bitmapLayers(layers: Layer[]): Promise<Layer[]> {
  return Promise.all(
    layers.map(async (l) => {
      const m = l[0].match(SVG_URL)
      if (!m) return l
      const url = await toBitmap(m[1])
      return url ? ([`url("${url}")`, l[1], l[2], l[3], l[4]] as Layer) : l
    }),
  )
}

let writeSeq = 0
function writeTag(css: string) {
  const id = 'nx-material-strength'
  let tag = document.getElementById(id)
  if (!tag) {
    tag = document.createElement('style')
    tag.id = id
    document.head.appendChild(tag)
  }
  if (tag.textContent !== css) tag.textContent = css
}

/** Writes the chosen materials for both modes: SVG at once when the strength differs from first paint, then bitmaps. */
function writeStrengthCss(c: MaterialChoice) {
  const seq = ++writeSeq
  const dark = materialLayers(c.dark, true, c.darkStrength)
  const light = materialLayers(c.light, false, c.lightStrength)
  const rule = (d: Layer[], l: Layer[]) =>
    `:root:root:root[data-mode='dark'] {\n${declsCss(d)}\n}\n:root:root:root:not([data-mode='dark']) {\n${declsCss(l)}\n}\n`
  // Until the bitmaps are ready, a changed strength shows as SVG straight away.
  if (c.darkStrength !== DEFAULT_STRENGTH || c.lightStrength !== DEFAULT_STRENGTH) writeTag(rule(dark, light))
  void Promise.all([bitmapLayers(dark), bitmapLayers(light)]).then(([d, l]) => {
    if (seq === writeSeq) writeTag(rule(d, l))
  })
}

export function saveMaterial(c: MaterialChoice) {
  try {
    localStorage.setItem(KEY, JSON.stringify(c))
  } catch {
    /* private mode: still applies for this visit */
  }
  applyMaterial(readMaterial())
}

/** Forget this person's choice and follow the site default again. */
export function resetMaterial() {
  try {
    localStorage.removeItem(KEY)
  } catch {
    /* private mode */
  }
  applyMaterial(readMaterial())
}

/** Called with the admin's site default whenever the site status arrives. */
export function setSiteMaterial(raw: unknown, enforce: boolean) {
  const next: SiteMaterial = { ...sanitizeMaterial(raw), enforce }
  try {
    localStorage.setItem(SITE_KEY, JSON.stringify(next))
  } catch {
    /* private mode */
  }
  applyMaterial(readMaterial())
}
