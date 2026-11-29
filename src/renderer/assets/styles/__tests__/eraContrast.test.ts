// @vitest-environment jsdom
import { readFileSync } from 'node:fs'

import postcss from 'postcss'
import { describe, expect, it } from 'vitest'

/** A selector that belongs to one theme: the light rules, or the `.dark` ones. */
const LIGHT_SCOPE = /^:root\[data-brand='era'\](?!\.dark)(?!\s\.dark)(\s|\[|\[data-window|$)/
const DARK_SCOPE = /^:root\[data-brand='era'\](\.dark\s|\.dark$|\s\.dark\s)/

const css = readFileSync('src/renderer/assets/styles/brand/era.css', 'utf8')

function declarationsOf(scope: RegExp): Map<string, string> {
  const values = new Map<string, string>()
  postcss.parse(css).walkRules((rule) => {
    if (!rule.selectors.some((selector) => scope.test(selector))) return
    rule.walkDecls((declaration) => {
      // Rules appear in source order, so a later block overrides an earlier one.
      values.set(declaration.prop, declaration.value)
    })
  })
  return values
}

/** Declarations from the rules that target `[data-slot='tooltip-content']` within a scope. */
function tooltipDeclarations(scope: RegExp): Map<string, string> {
  const values = new Map<string, string>()
  postcss.parse(css).walkRules((rule) => {
    const inScope = rule.selectors.some((selector) => scope.test(selector))
    const targetsTooltip = rule.selectors.some((selector) => selector.includes("[data-slot='tooltip-content']"))
    if (!inScope || !targetsTooltip) return
    rule.walkDecls((declaration) => {
      values.set(declaration.prop, declaration.value)
    })
  })
  return values
}

type Rgb = [number, number, number]

function parseColor(value: string): Rgb | null {
  const normalized = value.trim().toLowerCase()
  const hex = /^#([0-9a-f]{6})$/.exec(normalized)
  if (hex) {
    const [r, g, b] = hex[1].match(/../g)!.map((pair) => Number.parseInt(pair, 16))
    return [r, g, b]
  }
  const rgba = /^rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)(?:[,\s/]+([\d.]+))?\s*\)$/.exec(normalized)
  if (rgba) return [Number(rgba[1]), Number(rgba[2]), Number(rgba[3])]
  return null
}

/** Composite a possibly translucent colour over an opaque backdrop. */
function over(top: string, backdrop: Rgb): Rgb | null {
  const parsed = parseColor(top)
  if (!parsed) return null
  const alpha = /^rgba?\(/.test(top.trim().toLowerCase()) ? Number(/[,/]\s*([\d.]+)\s*\)$/.exec(top)?.[1] ?? 1) : 1
  return parsed.map((channel, index) => channel * alpha + backdrop[index] * (1 - alpha)) as Rgb
}

function luminance([r, g, b]: Rgb): number {
  const channel = (value: number) => {
    const scaled = value / 255
    return scaled <= 0.03928 ? scaled / 12.92 : ((scaled + 0.055) / 1.055) ** 2.4
  }
  return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b)
}

function contrast(a: Rgb, b: Rgb): number {
  const [lighter, darker] = [luminance(a), luminance(b)].sort((x, y) => y - x)
  return (lighter + 0.05) / (darker + 0.05)
}

function resolveToken(name: string, scope: Map<string, string>): string {
  const value = scope.get(name) ?? ''
  const reference = /^var\((--[\w-]+)\)$/.exec(value.trim())
  return reference ? resolveToken(reference[1], scope) : value
}

const AA = 4.5

// Surfaces the era light theme actually paints behind text, including a solid card/popover.
const LIGHT_SURFACES: Rgb[] = [
  [245, 247, 251], // --background
  [255, 255, 255], // --aero-background-solid (dialogs, popovers, tooltips)
  [242, 244, 249], // --sidebar
  [248, 249, 252] // --chat-message-well
]

// Near-black dark surfaces, ending at the lightest (popper/dialog fill).
const DARK_SURFACES: Rgb[] = [
  [7, 8, 11], // --background
  [10, 11, 15], // --background-subtle
  [5, 6, 8], // --sidebar
  [8, 9, 13], // --chat-message-well
  [16, 18, 24] // dialog / popper fill
]

describe.each([
  ['light', LIGHT_SCOPE, LIGHT_SURFACES],
  ['dark', DARK_SCOPE, DARK_SURFACES]
])('era %s hint contrast', (_theme, scope, surfaces) => {
  const declarations = declarationsOf(scope)

  it.each(['--muted-foreground', '--foreground-tertiary', '--foreground-disabled'])(
    'keeps %s at WCAG AA on every surface the theme paints',
    (token) => {
      expect(declarations.has(token), `${token} must be declared for this theme`).toBe(true)
      for (const surface of surfaces) {
        const opaque = over(resolveToken(token, declarations), surface)!
        expect(
          contrast(opaque, surface),
          `${token} (${resolveToken(token, declarations)}) on rgb(${surface.join(',')})`
        ).toBeGreaterThanOrEqual(AA)
      }
    }
  )
})

describe.each([
  ['light', LIGHT_SCOPE, [255, 255, 255] as Rgb],
  ['dark', DARK_SCOPE, [17, 19, 26] as Rgb]
])('era %s tooltip', (_theme, scope, backdrop) => {
  const declarations = tooltipDeclarations(scope)

  it('keeps tooltip text at WCAG AA instead of the shared component pair', () => {
    const surface = over(resolveToken('--tooltip-surface', declarations), backdrop)!
    const foreground = over(resolveToken('--tooltip-foreground', declarations), surface)!
    expect(contrast(foreground, surface)).toBeGreaterThanOrEqual(AA)
  })

  it('paints the tooltip foreground, not only its background', () => {
    // Setting the background alone is the bug: the shared `text-neutral-50` survives and
    // disappears on a light surface. The base rule (no `.dark`) paints `color` for both
    // themes; the dark rule only swaps the pair.
    expect(tooltipDeclarations(LIGHT_SCOPE).get('color')).toBe('var(--tooltip-foreground)')
    expect(declarations.has('--tooltip-foreground')).toBe(true)
    expect(declarations.has('--tooltip-surface')).toBe(true)
  })
})
