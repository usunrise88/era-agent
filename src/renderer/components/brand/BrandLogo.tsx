import type { FC } from 'react'

import { useTheme } from '@renderer/hooks/useTheme'
import { cn } from '@renderer/utils/style'
import { ThemeMode } from '@shared/data/preference/preferenceTypes'
import { getActiveBrand } from '@shared/utils/brand'

import { getBrandAssets } from './brandAssets'

export interface BrandWordmarkProps {
  className?: string
  markHeight?: number
  showSubtitle?: boolean
  subtitle?: string
  /** Force light-on-dark rendering (e.g. over a dark video surface). */
  tone?: 'auto' | 'light' | 'dark'
}

/**
 * Horizontal brand lockup: official Era Platform ribbon mark + "Era Agent" wordmark.
 * Automatically picks light/dark mark contrast unless `tone` is forced.
 */
export const BrandWordmark: FC<BrandWordmarkProps> = ({
  className,
  markHeight = 26,
  showSubtitle = false,
  subtitle,
  tone = 'auto'
}) => {
  const { theme } = useTheme()
  const brand = getActiveBrand()
  const assets = getBrandAssets(brand.id)
  const useLightInk = tone === 'light' || (tone === 'auto' && theme === ThemeMode.dark)
  const markSrc = useLightInk ? assets.markDarkSurface : assets.markLightSurface

  return (
    <div className={cn('inline-flex items-center gap-3 select-none', className)} data-testid="brand-wordmark">
      <img
        src={markSrc}
        alt=""
        aria-hidden="true"
        style={{ height: markHeight }}
        className="w-auto shrink-0 object-contain"
      />
      <div className="flex flex-col items-start text-left">
        <span
          className={cn(
            'text-xl font-bold tracking-tight leading-none',
            useLightInk ? 'text-white' : 'text-[#0E212C]'
          )}>
          {brand.id === 'era' ? (
            <>
              <span>Era</span>
              <span className="ml-1.5 text-[#E6372D]">Agent</span>
            </>
          ) : (
            brand.productName
          )}
        </span>
        {showSubtitle && subtitle && (
          <span
            className={cn('mt-1 text-xs font-medium tracking-wide', useLightInk ? 'text-[#A4ABC9]' : 'text-[#5C6E7A]')}>
            {subtitle}
          </span>
        )}
      </div>
    </div>
  )
}

export default BrandWordmark
