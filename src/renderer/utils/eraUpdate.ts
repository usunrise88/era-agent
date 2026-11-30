import type { CacheAppUpdateState } from '@shared/data/cache/cacheValueTypes'

/** Update state with no offer and no download. */
export const CLEARED_UPDATE_STATE = {
  available: false,
  info: null,
  downloaded: false,
  downloading: false,
  downloadProgress: 0
} satisfies Partial<CacheAppUpdateState>

// Aero's card and popover layers are translucent, so update surfaces take the solid one.
export const ERA_SOLID_SURFACE_CLASS = 'bg-(--aero-background-solid)'

export const ERA_PRIMARY_BUTTON_CLASS =
  'bg-primary text-primary-foreground hover:bg-primary/90 focus-visible:bg-primary/90 dark:bg-primary dark:text-primary-foreground dark:hover:bg-primary/90 dark:focus-visible:bg-primary/90'

export function formatMegabytes(bytes: number, language: string): string {
  return new Intl.NumberFormat(language, { style: 'unit', unit: 'megabyte', maximumFractionDigits: 0 }).format(
    bytes / 1024 / 1024
  )
}

/** "today", "yesterday" or a day and month; the year appears only when it differs. */
export function formatReleaseDate(publishedAt: string, language: string, now = new Date()): string {
  const date = new Date(publishedAt)
  if (Number.isNaN(date.getTime())) return ''
  const startOfDay = (value: Date) => new Date(value.getFullYear(), value.getMonth(), value.getDate()).getTime()
  const days = Math.round((startOfDay(date) - startOfDay(now)) / 86_400_000)
  if (days === 0 || days === -1) return new Intl.RelativeTimeFormat(language, { numeric: 'auto' }).format(days, 'day')
  return date.toLocaleDateString(language, {
    day: 'numeric',
    month: 'long',
    ...(date.getFullYear() !== now.getFullYear() && { year: 'numeric' })
  })
}
