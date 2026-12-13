/*
  Box materials (owner's spec, 2026-12: docs/ui/surface-materials.md, from the
  owner's "Dual-theme website surface & box texture research").

  Eight paired materials, each with a dark and a light variant tuned to its
  own optics: dark surfaces take texture with soft-light or screen, light
  surfaces about 0.45x that with multiply, so dark never looks flat and light
  never looks dusty. Every texture is made in code with SVG filters (fractal
  turbulence, and diffuse or specular lighting for relief); no photographs, no
  hand-drawn marks.

  `strength` scales every layer at once (Appearance → Box material → Texture
  strength, and Admin → Appearance Control for the site default). 1 is the
  research's opacities drawn at BASE times (inside boxes the research's 1-5%
  reads as plain); 0 turns the texture off.

  Used twice: scripts/ui/box-textures.mjs writes the first-paint CSS at the
  default strength, and theme/material.ts redraws the chosen material at any
  other strength in the browser. Plain TypeScript with no imports, so Node can
  run it directly.
*/

export const MATERIAL_IDS = ['frost', 'glass', 'sand', 'marble', 'metal', 'linen', 'blueprint', 'ceramic'] as const
export type MaterialId = (typeof MATERIAL_IDS)[number]

/** Strength range for the slider; DEFAULT_STRENGTH is what everyone gets until they or the admin choose. */
export const MIN_STRENGTH = 0
export const MAX_STRENGTH = 3
export const DEFAULT_STRENGTH = 1.5

/** [image, position, size, repeat, blend] */
export type Layer = [string, string, string, string, string]

const BASE = 3
const cap = (n: number) => Math.max(0, Math.min(1, +n.toFixed(4)))

const uri = (svg: string) => `url("data:image/svg+xml,${encodeURIComponent(svg.replace(/\s+/g, ' ').trim()).replace(/'/g, '%27')}")`
const svg = (w: number, h: number, body: string) => uri(`<svg xmlns='http://www.w3.org/2000/svg' width='${w}' height='${h}'>${body}</svg>`)

/** Builds every layer of one material at one strength. */
export function materialLayers(id: string, dark: boolean, strength: number = DEFAULT_STRENGTH): Layer[] {
  const s = Math.max(MIN_STRENGTH, Math.min(MAX_STRENGTH, strength))
  if (s <= 0) return []
  const V = BASE * s
  const A = (a: number) => cap(a * V) // a research opacity, drawn at this strength
  const L = (a: number) => cap(a * s) // a light or wash alpha, drawn at this strength

  // Grey noise whose alpha is the texture's opacity.
  const grain = (freq: number, octaves: number, a: number, seed = 3) =>
    svg(200, 200, `<filter id='n'><feTurbulence type='fractalNoise' baseFrequency='${freq}' numOctaves='${octaves}' seed='${seed}' stitchTiles='stitch'/><feColorMatrix type='saturate' values='0'/><feComponentTransfer><feFuncA type='linear' slope='0' intercept='${A(a)}'/></feComponentTransfer></filter><rect width='100%' height='100%' filter='url(#n)'/>`)
  // Mineral micro-relief: turbulence lit from the top left (feDiffuseLighting).
  const relief = (freq: number, octaves: number, scale: number, a: number, seed = 7) =>
    svg(240, 240, `<filter id='r' x='0' y='0' width='100%' height='100%'><feTurbulence type='fractalNoise' baseFrequency='${freq}' numOctaves='${octaves}' seed='${seed}' stitchTiles='stitch' result='t'/><feDiffuseLighting in='t' surfaceScale='${scale}' lighting-color='#ffffff' diffuseConstant='1.1'><feDistantLight azimuth='225' elevation='52'/></feDiffuseLighting><feColorMatrix type='saturate' values='0'/><feComponentTransfer><feFuncA type='linear' slope='0' intercept='${A(a)}'/></feComponentTransfer></filter><rect width='100%' height='100%' filter='url(#r)'/>`)
  // Honed stone: low-frequency turbulence cut into thin contour bands (veins), lightly blurred.
  const marble = (a: number, ink: string, seed = 11) =>
    svg(720, 720, `<filter id='m' x='0' y='0' width='100%' height='100%'><feTurbulence type='turbulence' baseFrequency='0.0035 0.007' numOctaves='5' seed='${seed}' stitchTiles='stitch' result='t'/><feColorMatrix in='t' type='luminanceToAlpha' result='l'/><feComponentTransfer in='l'><feFuncA type='table' tableValues='0 0.9 0 0 0 0.6 0 0 0 0.8 0 0 0 0.5 0 0 0 0.9 0 0 0 0.6 0 0 0 0.8 0'/></feComponentTransfer><feGaussianBlur stdDeviation='0.7' result='v'/><feFlood flood-color='${ink}'/><feComposite in2='v' operator='in'/><feComponentTransfer><feFuncA type='linear' slope='${A(a)}'/></feComponentTransfer></filter><rect width='100%' height='100%' filter='url(#m)'/>`)
  // Anodized brush: anisotropic turbulence (long along x) with a specular pass.
  const brushed = (a: number, seed = 5) =>
    svg(480, 240, `<filter id='b' x='0' y='0' width='100%' height='100%'><feTurbulence type='fractalNoise' baseFrequency='0.0018 0.9' numOctaves='2' seed='${seed}' stitchTiles='stitch' result='t'/><feSpecularLighting in='t' surfaceScale='1.6' specularConstant='0.9' specularExponent='22' lighting-color='#ffffff'><feDistantLight azimuth='270' elevation='60'/></feSpecularLighting><feColorMatrix type='saturate' values='0'/><feComponentTransfer><feFuncA type='linear' slope='0' intercept='${A(a)}'/></feComponentTransfer></filter><rect width='100%' height='100%' filter='url(#b)'/>`)
  // Shared overhead light: a soft skylight down from the top edge.
  const sky = (a: number) => `linear-gradient(180deg, rgb(255 255 255 / ${L(a)}), transparent 42%)`

  const k = dark ? 1 : 0.45
  const blend = dark ? 'soft-light' : 'multiply'
  const fine: Layer = [grain(0.95, 3, dark ? 0.04 : 0.018), '0 0', '200px 200px', 'repeat', blend]
  switch (id) {
    case 'glass':
      return [
        [sky(dark ? 0.08 : 0.7), '0 0', 'auto', 'no-repeat', 'normal'],
        [`linear-gradient(118deg, transparent 30%, rgb(255 255 255 / ${L(dark ? 0.07 : 0.55)}) 46%, transparent 58%)`, '0 0', 'auto', 'no-repeat', 'normal'],
        [grain(0.9, 3, dark ? 0.025 : 0.012), '0 0', '200px 200px', 'repeat', blend],
      ]
    case 'sand':
      return [
        [relief(1.45, 2, 2.6, dark ? 0.08 : 0.055), '0 0', '240px 240px', 'repeat', dark ? 'overlay' : 'multiply'],
        [sky(dark ? 0.03 : 0.4), '0 0', 'auto', 'no-repeat', 'normal'],
      ]
    case 'marble':
      return [
        [marble(dark ? 0.06 : 0.05, dark ? '#c9d2ea' : '#5b6478'), '0 0', '720px 720px', 'repeat', 'normal'],
        [relief(0.9, 3, 1.2, dark ? 0.02 : 0.01, 9), '0 0', '240px 240px', 'repeat', blend],
        [sky(dark ? 0.04 : 0.5), '0 0', 'auto', 'no-repeat', 'normal'],
      ]
    case 'metal':
      return [
        [brushed(0.04 * k), '0 0', '480px 240px', 'repeat', 'soft-light'],
        [sky(dark ? 0.07 : 0.65), '0 0', 'auto', 'no-repeat', 'normal'],
      ]
    case 'linen': {
      const t = dark ? `rgb(255 255 255 / ${A(0.03)})` : `rgb(15 23 42 / ${A(0.014)})`
      return [
        [`repeating-linear-gradient(0deg, ${t} 0 1px, transparent 1px 4px), repeating-linear-gradient(90deg, ${t} 0 1px, transparent 1px 4px)`, '0 0', 'auto', 'repeat', 'normal'],
        fine,
      ]
    }
    case 'blueprint': {
      const d = dark ? `rgb(255 255 255 / ${A(0.05)})` : `rgb(51 65 85 / ${A(0.028)})`
      return [
        // The dots fade out down the box (a wash of the box's own colour over them).
        [`linear-gradient(180deg, transparent 0%, var(--color-bg-surface) 88%)`, '0 0', 'auto', 'no-repeat', 'normal'],
        [`radial-gradient(circle at 1px 1px, ${d} 1px, transparent 1.4px)`, '0 0', '16px 16px', 'repeat', 'normal'],
        fine,
      ]
    }
    case 'ceramic':
      return [
        [sky(dark ? 0.045 : 0.6), '0 0', 'auto', 'no-repeat', 'normal'],
        [grain(0.95, 3, dark ? 0.015 : 0.008), '0 0', '200px 200px', 'repeat', blend],
      ]
    default: // frost
      return [
        [sky(dark ? 0.06 : 0.55), '0 0', 'auto', 'no-repeat', 'normal'],
        [grain(0.82, 4, 0.035 * (dark ? 1 : 0.43)), '0 0', '200px 200px', 'repeat', dark ? 'screen' : blend],
        fine,
      ]
  }
}

/** The five custom properties every solid box paints from. */
export function materialDecls(layers: Layer[]): Record<string, string> {
  if (!layers.length)
    return { '--ui-grain': 'none', '--ui-grain-pos': '0 0', '--ui-grain-size': 'auto', '--ui-grain-repeat': 'no-repeat', '--ui-grain-blend': 'normal' }
  return {
    '--ui-grain': layers.map((l) => l[0]).join(', '),
    '--ui-grain-pos': layers.map((l) => l[1]).join(', '),
    '--ui-grain-size': layers.map((l) => l[2]).join(', '),
    '--ui-grain-repeat': layers.map((l) => l[3]).join(', '),
    '--ui-grain-blend': layers.map((l) => l[4]).join(', '),
  }
}

export function declsCss(layers: Layer[], indent = '  '): string {
  return Object.entries(materialDecls(layers))
    .map(([k, v]) => `${indent}${k}: ${v};`)
    .join('\n')
}
