import type { FC } from 'react'
import { useCallback, useEffect, useRef } from 'react'
import { BeatLoader } from 'react-spinners'

import { cn } from '@renderer/utils/style'
import { getActiveBrand } from '@shared/utils/brand'

import { getBrandAssets } from './brandAssets'

const SPINNER_PLAYBACK_RATE = 3

export interface BrandLoadingSpinnerProps {
  /** Diameter of the circular spinner in pixels. */
  size?: number
  className?: string
  playbackRate?: number
}

/**
 * Compact circular loading spinner rendered from the active brand's video
 * accelerated to 3x playback speed. Falls back to BeatLoader for non-video brands.
 */
export const BrandLoadingSpinner: FC<BrandLoadingSpinnerProps> = ({
  size = 26,
  className,
  playbackRate = SPINNER_PLAYBACK_RATE
}) => {
  const videoRef = useRef<HTMLVideoElement | null>(null)
  const brand = getActiveBrand()
  const assets = getBrandAssets(brand.id)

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
      style={{
        width: size,
        height: size,
        background: 'radial-gradient(circle at 35% 30%, #283C78 0%, #231450 58%, #1D1444 100%)'
      }}
      className={cn(
        'relative inline-flex shrink-0 items-center justify-center overflow-hidden rounded-full ring-[1.5px] ring-primary/75 shadow-xs',
        className
      )}>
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
        style={{ mixBlendMode: 'screen' }}
        className="pointer-events-none h-full w-full scale-[1.22] object-cover brightness-[1.22] contrast-[1.15]"
      />
    </span>
  )
}

export const EraVideoSpinner = BrandLoadingSpinner

export default BrandLoadingSpinner
