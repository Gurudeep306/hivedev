/*
  Design styles — consolidated into one master Nexora design system with two
  definitive modes: Light and Dark. Zero scenic clutter, zero scroll lag.
*/

export interface StyleBundle {
  theme: string
  font: string
  codeFont: string
  radius: string
  cardStyle: string
  pattern: string
  iconSet: string
  iconStyle: string
  iconContainer: string
  iconShape: string
}

export interface DesignStyle {
  id: string
  name: string
  tagline: string
  about: string
  forWho?: string
  bundle: StyleBundle
  displayFont?: string
  readFont?: string
  kit?: 'journal'
  hidden?: boolean
}

export const STYLES: DesignStyle[] = [
  {
    id: 'nexora',
    name: 'Nexora',
    tagline: 'Unified Light & Dark studio UI',
    about: 'Crisp pearl-white Light mode and deep obsidian Dark mode with 1px hairline borders, specular elevation, and tabular typography across every page.',
    forWho: 'Everyone: the unified NexoraGuru interface',
    bundle: {
      theme: 'nexora',
      font: 'geist',
      codeFont: 'jetbrains',
      radius: 'rounded',
      cardStyle: 'tactile',
      pattern: 'none',
      iconSet: 'lucide',
      iconStyle: 'stroke',
      iconContainer: 'quiet',
      iconShape: 'squircle',
    },
    displayFont: 'inter-tight',
    readFont: 'plex',
    kit: 'journal',
  },
  {
    id: 'studio',
    name: 'Studio',
    tagline: 'Legacy internal look',
    about: 'Hairline edges, neutral ink and nothing in the way.',
    bundle: { theme: 'midnight', font: 'geist', codeFont: 'jetbrains', radius: 'rounded', cardStyle: 'soft', pattern: 'none', iconSet: 'phosphor', iconStyle: 'regular', iconContainer: 'quiet', iconShape: 'squircle' },
    hidden: true,
  },
]

export const THEMES = STYLES.filter((s) => !s.hidden)
export const DEFAULT_STYLE = 'nexora'
export const STYLE_BY_ID = new Map(STYLES.map((s) => [s.id, s]))

export function isJournalKit(styleId: string | undefined): boolean {
  return !!styleId && STYLE_BY_ID.get(styleId)?.kit === 'journal'
}

export const PATTERNS = [
  { id: 'none', label: 'None', hint: 'Clean, zero-lag surface.' },
] as const

export const DISPLAY_FACES: Record<string, string> = {
  'inter-tight': "'Inter Tight Variable', ui-sans-serif, system-ui, sans-serif",
  geist: "'Geist Variable', ui-sans-serif, system-ui, sans-serif",
  newsreader: "'Newsreader Variable', ui-serif, Georgia, serif",
  literata: "'Literata Variable', ui-serif, Georgia, serif",
  fraunces: "'Fraunces Variable', ui-serif, Georgia, serif",
  cormorant: "'Cormorant Garamond Variable', ui-serif, Georgia, serif",
  bricolage: "'Bricolage Grotesque Variable', ui-sans-serif, system-ui, sans-serif",
  'space-grotesk': "'Space Grotesk Variable', ui-sans-serif, system-ui, sans-serif",
  sora: "'Sora Variable', ui-sans-serif, system-ui, sans-serif",
}

export type PatternId = (typeof PATTERNS)[number]['id']
export const DEFAULT_PATTERN: PatternId = 'none'
