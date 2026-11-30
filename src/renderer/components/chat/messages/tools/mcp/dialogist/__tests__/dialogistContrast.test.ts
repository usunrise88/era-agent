// @vitest-environment jsdom
import { readFileSync } from 'node:fs'

import Color, { type ColorInstance } from 'color'
import postcss from 'postcss'
import { describe, expect, it } from 'vitest'

import { TONE_CLASSES } from '../DialogistResultCard'

const SHEETS = [
  'packages/ui/src/styles/tokens/colors/primitive.css',
  'packages/ui/src/styles/tokens/colors/status-legacy.css',
  'packages/ui/src/styles/tokens/colors/providers.css',
  'packages/ui/src/styles/product.css',
  'src/renderer/assets/styles/brand/era.css'
]

const ROOTS = {
  light: [':root', ":root[data-brand='era']"],
  dark: [':root', '.dark', ":root[data-brand='era']", ":root[data-brand='era'].dark"]
}

/** The custom properties a theme ends up with at the document root. */
function tokensOf(theme: keyof typeof ROOTS): Map<string, string> {
  const rules = SHEETS.flatMap((sheet) => {
    const found: Array<{ selectors: string[]; declarations: Array<[string, string]> }> = []
    postcss.parse(readFileSync(sheet, 'utf8')).walkRules((rule) => {
      const declarations: Array<[string, string]> = []
      rule.each((node) => {
        if (node.type === 'decl') declarations.push([node.prop, node.value])
      })
      found.push({ selectors: rule.selectors, declarations })
    })
    return found
  })
  const values = new Map<string, string>()
  // Selector order is specificity here: each later selector overrides the earlier ones.
  for (const selector of ROOTS[theme]) {
    for (const rule of rules) {
      if (rule.selectors.includes(selector)) rule.declarations.forEach(([prop, value]) => values.set(prop, value))
    }
  }
  return values
}

// The library converts OKLCH, but its published types predate it.
const OKLCH = 'oklch' as Parameters<typeof Color>[1]

function colorOf(token: string, tokens: Map<string, string>): ColorInstance {
  const value = tokens.get(token)?.trim()
  if (!value) throw new Error(`${token} is not declared`)
  const reference = /^var\((--[\w-]+)(?:,\s*([^)]+))?\)$/.exec(value)
  if (reference) return tokens.has(reference[1]) ? colorOf(reference[1], tokens) : Color(reference[2])
  const oklch = /^oklch\(([\d.]+) ([\d.]+) ([\d.]+)\)$/.exec(value)
  if (oklch) return Color([Number(oklch[1]) * 100, Number(oklch[2]) * 100, Number(oklch[3])], OKLCH)
  return Color(value)
}

/** Lays a possibly translucent colour over an opaque one. */
function over(top: ColorInstance, backdrop: ColorInstance): ColorInstance {
  const [a, b] = [top.rgb().array(), backdrop.rgb().array()]
  const alpha = top.alpha()
  return Color.rgb([0, 1, 2].map((index) => a[index] * alpha + b[index] * (1 - alpha)))
}

// What a chat message can sit on: the page and the message well.
const PAGES = {
  light: ['rgb(245, 247, 251)', 'rgb(248, 249, 252)'],
  dark: ['rgb(7, 8, 11)', 'rgb(8, 9, 13)']
}

const AA = 4.5

describe.each(['light', 'dark'] as const)('Dialogist card contrast in the %s era theme', (theme) => {
  const tokens = tokensOf(theme)
  const cards = PAGES[theme].map((page) => over(colorOf('--card', tokens), Color(page)))
  const readable = (foreground: string, surface: ColorInstance) =>
    expect(
      over(colorOf(foreground, tokens), surface).contrast(surface),
      `${foreground} on ${surface.rgb().string(0)}`
    ).toBeGreaterThanOrEqual(AA)

  it.each(['--card-foreground', '--muted-foreground', '--link'])('keeps %s text readable on the card', (token) => {
    for (const card of cards) readable(token, card)
  })

  it('keeps figures, labels and the icon tile readable on the muted fill', () => {
    for (const card of cards) {
      const fill = over(colorOf('--muted', tokens), card)
      readable('--foreground', fill)
      readable('--muted-foreground', fill)
    }
  })

  it.each(Object.entries(TONE_CLASSES))('keeps the %s status badge readable', (_tone, classes) => {
    const [fill, text] = ['bg', 'text'].map((kind) => `--${new RegExp(`(?:^| )${kind}-([\\w-]+)`).exec(classes)![1]}`)
    for (const card of cards) readable(text, over(colorOf(fill, tokens), card))
  })
})
