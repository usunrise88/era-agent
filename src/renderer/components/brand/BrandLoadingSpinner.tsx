import type { FC } from 'react'
import { useCallback, useEffect, useRef } from 'react'
import { BeatLoader } from 'react-spinners'

import { useTheme } from '@renderer/hooks/useTheme'
import { cn } from '@renderer/utils/style'
import { ThemeMode } from '@shared/data/preference/preferenceTypes'
import { getActiveBrand } from '@shared/utils/brand'

import { getBrandAssets } from './brandAssets'

const SPINNER_PLAYBACK_RATE = 3

export interface BrandLoadingSpinnerProps {
  /** Compact visual size in pixels. */
  size?: number
  className?: string
  playbackRate?: number
}

/**
 * Frameless, backgroundless miniature loading spinner rendered from the active
 * brand's transparent 3D video accelerated to 3x playback speed. Falls back to
 * BeatLoader for non-video brands.
 */
export const BrandLoadingSpinner: FC<BrandLoadingSpinnerProps> = ({
  size = 28,
  className,
  playbackRate = SPINNER_PLAYBACK_RATE
}) => {
  const videoRef = useRef<HTMLVideoElement | null>(null)
  const { theme } = useTheme()
  const brand = getActiveBrand()
  const assets = getBrandAssets(brand.id)
  const isDark = theme === ThemeMode.dark

  const syncPlayback = useCallback(
    (video: HTMLVideoElement | null) => {
      if (!video) return
      video.muted = true
      video.defaultPlaybackRate = playbackRate
      if (video.playbackRate !== playbackRate) {
        video.playbackRate = playbackRate
      }
      if (video.paused && typeof video.play === 'function') {
        void Promise.resolve(video.play()).catch(() => undefined)
      }
    },
    [playbackRate]
  )

  useEffect(() => {
    syncPlayback(videoRef.current)
  }, [syncPlayback, assets.emptyChatVideo])

  if (!brand.hasVideoSpinner || !assets.emptyChatVideo) {
    return (
      <BeatLoader
        aria-hidden="true"
        className={cn('motion-reduce:[&>span]:animate-none!', className)}
        color="currentColor"
        size={4}
        speedMultiplier={0.8}
      />
    )
  }

  return (
    <span
      aria-hidden="true"
      data-testid="era-video-spinner"
      data-playback-rate={String(playbackRate)}
      data-theme-surface={isDark ? 'dark' : 'light'}
      style={{ width: size, height: size }}
      className={cn('relative inline-flex shrink-0 items-center justify-center bg-transparent', className)}>
      <video
        ref={videoRef}
        src={assets.emptyChatVideo}
        autoPlay
        loop
        muted
        playsInline
        preload="auto"
        onLoadedMetadata={(event) => syncPlayback(event.currentTarget)}
        onCanPlay={(event) => syncPlayback(event.currentTarget)}
        onPlay={(event) => syncPlayback(event.currentTarget)}
        style={{
          mixBlendMode: isDark ? 'screen' : 'multiply',
          filter: isDark
            ? 'brightness(1.24) contrast(1.12)'
            : 'brightness(0.28) contrast(1.5) sepia(0.24) hue-rotate(195deg) saturate(1.9)'
        }}
        className="pointer-events-none h-full w-full scale-[1.28] object-contain"
      />
    </span>
  )
}

export const EraVideoSpinner = BrandLoadingSpinner

export default BrandLoadingSpinner
