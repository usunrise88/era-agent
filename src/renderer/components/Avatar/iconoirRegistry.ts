/**
 * Every outline Iconoir icon by token slug. Over a thousand components: reach it only through
 * `import()` or from an already lazy chunk, so it stays out of window startup.
 */
import * as regular from 'iconoir-react/regular'
import type { ComponentType, SVGProps } from 'react'

export type IconoirIconComponent = ComponentType<SVGProps<SVGSVGElement>>

/** `SendDiagonal` → `send-diagonal`, `Face3dDraft` → `face-3d-draft`, `Cell2x2` → `cell-2x2`. */
function toSlug(componentName: string): string {
  return componentName
    .replace(/([a-z])([A-Z])/g, '$1-$2')
    .replace(/([A-Z])([A-Z][a-z])/g, '$1-$2')
    .replace(/(\d)([A-Z])/g, '$1-$2')
    .replace(/([a-z])(\d)/g, '$1-$2')
    .toLowerCase()
    .replace(/(\d)x-(\d)/g, '$1x$2')
    .replace(/^(css|html)-(\d)$/, '$1$2')
}

const NOT_ICONS = new Set(['IconoirContext', 'IconoirProvider'])

export const ICONOIR_ICONS: ReadonlyMap<string, IconoirIconComponent> = new Map(
  Object.entries(regular)
    .filter(([name]) => !NOT_ICONS.has(name))
    .map(([name, component]) => [toSlug(name), component as IconoirIconComponent])
)
