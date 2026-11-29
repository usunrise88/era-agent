import type { FC } from 'react'
import { useEffect, useRef } from 'react'

import { useTheme } from '@renderer/hooks/useTheme'
import { cn } from '@renderer/utils/style'
import { ThemeMode } from '@shared/data/preference/preferenceTypes'
import { getActiveBrand } from '@shared/utils/brand'

import { getBrandAssets } from './brandAssets'

export interface BrandEmptyChatBackdropProps {
  className?: string
}

/**
 * Full-bleed looping brand video backdrop for empty conversations.
 * Applies tailored dark/light scrims so greeting copy and composer stay high-contrast.
 */
export const BrandEmptyChatBackdrop: FC<BrandEmptyChatBackdropProps> = ({ className }) => {
  const { theme } = useTheme()
  const videoRef = useRef<HTMLVideoElement | null>(null)
  const brand = getActiveBrand()
  const assets = getBrandAssets(brand.id)

  useEffect(() => {
    const video = videoRef.current
    if (!video) return
    video.muted = true
    if (typeof video.play === 'function') {
      void Promise.resolve(video.play()).catch(() => undefined)
    }
  }, [assets.emptyChatVideo])

  if (!brand.hasVideoBackdrop || !assets.emptyChatVideo) {
    return null
  }

  const isDark = theme === ThemeMode.dark

  return (
    <div
      aria-hidden="true"
      data-testid="brand-empty-chat-backdrop"
      className={cn('pointer-events-none absolute inset-0 overflow-hidden select-none', className)}>
      <div
        className="absolute inset-0"
        style={{
          background: isDark
            ? 'radial-gradient(ellipse 68% 58% at 50% 44%, rgba(230, 55, 45, 0.08) 0%, rgba(255, 255, 255, 0.03) 42%, rgba(7, 8, 11, 0) 80%)'
            : 'radial-gradient(ellipse 68% 58% at 50% 44%, rgba(14, 33, 44, 0.04) 0%, rgba(248, 249, 252, 0.24) 56%, rgba(248, 249, 252, 0) 85%)'
        }}
      />
      <video
        ref={videoRef}
        data-testid="brand-empty-chat-video"
        src={assets.emptyChatVideo}
        autoPlay
        loop
        muted
        playsInline
        preload="auto"
        onLoadedMetadata={(event) => {
          event.currentTarget.muted = true
          if (typeof event.currentTarget.play === 'function') {
            void Promise.resolve(event.currentTarget.play()).catch(() => undefined)
          }
        }}
        style={{
          mixBlendMode: isDark ? 'screen' : 'multiply',
          // The logo reads as a backdrop, not a hero: keep the crop, shrink the mark, and
          // lift it slightly so the visible mass sits in the optical centre — the bottom
          // scrim (h-44) otherwise pulls it visually low.
          transform: 'translateY(-5%) scale(0.72)',
          filter: isDark
            ? 'brightness(0.95) contrast(1.16)'
            : 'brightness(0.54) contrast(1.36) sepia(0.26) hue-rotate(195deg) saturate(1.7)'
        }}
        className={cn(
          'relative h-full w-full object-cover transition-opacity duration-300',
          isDark ? 'opacity-[0.28]' : 'opacity-[0.20]'
        )}
      />
      <div
        className="absolute inset-x-0 bottom-0 h-44"
        style={{
          background: isDark
            ? 'linear-gradient(to top, rgba(8, 9, 13, 0.96) 0%, rgba(8, 9, 13, 0.52) 52%, transparent 100%)'
            : 'linear-gradient(to top, rgba(248, 249, 252, 0.95) 0%, rgba(248, 249, 252, 0.45) 52%, transparent 100%)'
        }}
      />
    </div>
  )
}

export default BrandEmptyChatBackdrop
