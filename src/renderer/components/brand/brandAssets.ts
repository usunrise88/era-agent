import eraHeaderLogo from '@renderer/assets/brand/era/era-header-logo.png'
import eraIcon512 from '@renderer/assets/brand/era/era-icon-512.png'
import eraMarkDark from '@renderer/assets/brand/era/era-mark-dark.png'
import eraMarkLight from '@renderer/assets/brand/era/era-mark-light.png'
import eraRRedTransparent from '@renderer/assets/brand/era/era-r-red-transparent.png'
import eraUserAvatar from '@renderer/assets/brand/era/era-user-avatar.svg'
import eraMainVideo from '@renderer/assets/brand/era/main_video.webm'
import cherryUserAvatar from '@renderer/assets/images/avatar.svg'
import cherryLogo from '@renderer/assets/images/logo.png'
import { type BrandId, getActiveBrandId } from '@shared/utils/brand'

export interface BrandAssetBundle {
  readonly appIcon: string
  readonly appIconTransparent: string
  readonly markLightSurface: string
  readonly markDarkSurface: string
  readonly headerLogo: string
  readonly defaultUserAvatar: string
  readonly emptyChatVideo: string | null
}

const BRAND_ASSETS: Readonly<Record<BrandId, BrandAssetBundle>> = {
  era: {
    appIcon: eraIcon512,
    appIconTransparent: eraRRedTransparent,
    markLightSurface: eraMarkDark,
    markDarkSurface: eraMarkLight,
    headerLogo: eraHeaderLogo,
    defaultUserAvatar: eraUserAvatar,
    emptyChatVideo: eraMainVideo
  },
  cherry: {
    appIcon: cherryLogo,
    appIconTransparent: cherryLogo,
    markLightSurface: cherryLogo,
    markDarkSurface: cherryLogo,
    headerLogo: cherryLogo,
    defaultUserAvatar: cherryUserAvatar,
    emptyChatVideo: null
  }
}

export function getBrandAssets(brandId: BrandId = getActiveBrandId()): BrandAssetBundle {
  return BRAND_ASSETS[brandId]
}
