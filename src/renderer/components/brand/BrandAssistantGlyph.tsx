import { Sparks } from 'iconoir-react'
import type { FC } from 'react'

import { cn } from '@renderer/utils/style'

export interface BrandAssistantGlyphProps {
  size?: number
  className?: string
}

/**
 * Restrained monochrome enterprise assistant glyph used in place of colorful
 * emojis for Era Agent's default assistant and agent identities.
 */
export const BrandAssistantGlyph: FC<BrandAssistantGlyphProps> = ({ size = 20, className }) => {
  const iconSize = Math.max(11, Math.round(size * 0.58))

  return (
    <span
      aria-hidden="true"
      data-testid="era-assistant-glyph"
      style={{ width: size, height: size }}
      className={cn(
        'inline-flex shrink-0 items-center justify-center rounded-md border border-border bg-muted/60 text-foreground/85',
        className
      )}>
      <Sparks width={iconSize} height={iconSize} strokeWidth={1.7} />
    </span>
  )
}

export default BrandAssistantGlyph
