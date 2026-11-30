import { Search, Xmark } from 'iconoir-react'
import type { FC } from 'react'
import { useDeferredValue, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'

import { Button, Input, ScrollArea, Tooltip } from '@cherrystudio/ui'
import { ICONOIR_ICONS } from '@renderer/components/Avatar/iconoirRegistry'
import { DynamicVirtualList } from '@renderer/components/VirtualList'
import { cn } from '@renderer/utils/style'
import {
  ICONOIR_AVATAR_PREFIX,
  isIconoirAvatarToken,
  NEUTRAL_SYMBOL_CATALOG,
  parseIconoirAvatarSlug
} from '@shared/utils/avatarIcon'

import type { EmojiPickerProps } from './EmojiPicker'
import { ICON_CATEGORIES, type IconCategory, type IconCategoryId } from './iconCatalog'
import iconKeywords from './iconKeywords.json'
import { buildIconSearchIndex, searchIcons } from './iconSearch'
import { useRecentEmojis } from './useRecentEmojis'

type PickerTab = 'icons' | 'symbols'
type CategoryFilter = 'all' | IconCategoryId

type IconRow =
  | { readonly kind: 'title'; readonly title: string; readonly category?: IconCategoryId }
  | { readonly kind: 'icons'; readonly slugs: readonly string[] }

const ALL_CATEGORY = 'all' as const
// With «All», two rows of nine: every category in sight without scrolling.
const CATEGORY_FILTERS = [{ id: ALL_CATEGORY, labelKey: 'common.all', icon: 'view-grid' }, ...ICON_CATEGORIES]
const COLUMNS = 6
const TITLE_ROW_HEIGHT = 24
const ICON_ROW_HEIGHT = 44

const CATALOG_SLUGS: ReadonlySet<string> = new Set(ICON_CATEGORIES.flatMap((category) => category.slugs))
const SEARCH_INDEX = buildIconSearchIndex(ICONOIR_ICONS.keys(), iconKeywords)

function iconRows(slugs: readonly string[]): IconRow[] {
  return Array.from({ length: Math.ceil(slugs.length / COLUMNS) }, (_, row) => ({
    kind: 'icons',
    slugs: slugs.slice(row * COLUMNS, (row + 1) * COLUMNS)
  }))
}

/** `chat-bubble` → `Chat bubble`. */
function iconLabel(slug: string): string {
  const words = slug.replace(/-/g, ' ')
  return words.charAt(0).toUpperCase() + words.slice(1)
}

function IconButton({ slug, onSelect }: { slug: string; onSelect: (token: string) => void }) {
  const Icon = ICONOIR_ICONS.get(slug)
  if (!Icon) return null
  const token = `${ICONOIR_AVATAR_PREFIX}${slug}`
  const label = iconLabel(slug)

  return (
    <Tooltip content={label} delay={400}>
      <button
        type="button"
        aria-label={label}
        data-testid={`neutral-icon-${slug}`}
        onClick={() => onSelect(token)}
        className="flex h-10 w-full items-center justify-center rounded-lg border border-transparent text-foreground/85 transition-colors hover:border-border-subtle hover:bg-accent hover:text-foreground">
        <Icon aria-hidden="true" data-iconoir-token={token} width={18} height={18} strokeWidth={1.7} />
      </button>
    </Tooltip>
  )
}

const EmojiPickerContent: FC<EmojiPickerProps> = ({ onEmojiClick }) => {
  const { t } = useTranslation()
  const [activeTab, setActiveTab] = useState<PickerTab>('icons')
  const [activeCategory, setActiveCategory] = useState<CategoryFilter>(ALL_CATEGORY)
  const [search, setSearch] = useState('')
  const { recent, pushRecent } = useRecentEmojis()

  const normalizedQuery = search.trim().toLowerCase()
  const iconQuery = useDeferredValue(normalizedQuery)

  const recentSymbols = useMemo(() => {
    const allowed = new Set(NEUTRAL_SYMBOL_CATALOG.map((item) => item.symbol))
    return recent.filter((entry) => !isIconoirAvatarToken(entry) && allowed.has(entry)).slice(0, 12)
  }, [recent])

  const rows = useMemo<IconRow[]>(() => {
    // A query searches the whole outline set, whatever category was open.
    if (iconQuery) return iconRows(searchIcons(SEARCH_INDEX, iconQuery, CATALOG_SLUGS))
    const sectionRows = (category: IconCategory): IconRow[] => [
      { kind: 'title', title: t(category.labelKey), category: category.id },
      ...iconRows(category.slugs)
    ]
    if (activeCategory !== ALL_CATEGORY) {
      // The filter shows icons only, so the heading is what names the open category.
      return ICON_CATEGORIES.filter((category) => category.id === activeCategory).flatMap(sectionRows)
    }
    const recentSlugs = recent
      .map((entry) => parseIconoirAvatarSlug(entry))
      .filter((slug): slug is string => slug !== null && ICONOIR_ICONS.has(slug))
      .slice(0, 12)
    const recentRows: IconRow[] = recentSlugs.length
      ? [{ kind: 'title', title: t('emoji_picker.categories.recent') }, ...iconRows(recentSlugs)]
      : []
    return recentRows.concat(ICON_CATEGORIES.flatMap(sectionRows))
  }, [activeCategory, iconQuery, recent, t])

  const filteredSymbols = useMemo(() => {
    if (!normalizedQuery) return NEUTRAL_SYMBOL_CATALOG
    return NEUTRAL_SYMBOL_CATALOG.filter(
      (item) =>
        item.label.toLowerCase().includes(normalizedQuery) ||
        item.symbol.includes(normalizedQuery) ||
        item.keywords.some((keyword) => keyword.toLowerCase().includes(normalizedQuery))
    )
  }, [normalizedQuery])

  const handleSelect = (value: string) => {
    pushRecent(value)
    onEmojiClick(value)
  }

  return (
    <div
      data-testid="neutral-emoji-picker"
      data-active-tab={activeTab}
      className="flex h-88 max-h-[min(22rem,calc(100vh-6rem))] w-80 max-w-[calc(100vw-2rem)] flex-col rounded-lg bg-popover text-popover-foreground">
      {/* Header: segmented tab switch + search */}
      <div className="flex flex-col gap-2 px-3 pt-2.5 pb-2">
        <div
          role="tablist"
          aria-label={t('emoji_picker.tabs.icons', 'Icons')}
          className="grid grid-cols-2 gap-1 rounded-lg bg-muted p-0.5">
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'icons'}
            data-testid="picker-tab-icons"
            onClick={() => setActiveTab('icons')}
            className={cn(
              'h-7 rounded-md text-xs font-medium transition-colors',
              activeTab === 'icons'
                ? 'bg-background text-foreground shadow-xs'
                : 'text-muted-foreground hover:text-foreground'
            )}>
            {t('emoji_picker.tabs.icons', 'Icons')}
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'symbols'}
            data-testid="picker-tab-symbols"
            onClick={() => setActiveTab('symbols')}
            className={cn(
              'h-7 rounded-md text-xs font-medium transition-colors',
              activeTab === 'symbols'
                ? 'bg-background text-foreground shadow-xs'
                : 'text-muted-foreground hover:text-foreground'
            )}>
            {t('emoji_picker.tabs.symbols', 'Symbols')}
          </button>
        </div>

        <div className="relative flex items-center">
          <Search
            aria-hidden="true"
            width={14}
            height={14}
            strokeWidth={1.7}
            className="pointer-events-none absolute left-2.5 text-muted-foreground"
          />
          <Input
            autoFocus
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder={t('emoji_picker.search', 'Search')}
            aria-label={t('emoji_picker.search', 'Search')}
            className="h-8 border-border-subtle bg-muted/60 pr-7 pl-8 text-xs shadow-none"
          />
          {search ? (
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              aria-label={t('common.clear', 'Clear')}
              onClick={() => setSearch('')}
              className="absolute right-1 size-6 rounded-md text-muted-foreground hover:text-foreground">
              <Xmark width={13} height={13} strokeWidth={1.8} />
            </Button>
          ) : null}
        </div>

        {activeTab === 'icons' ? (
          <div className="grid grid-cols-9 gap-0.5">
            {CATEGORY_FILTERS.map(({ id, labelKey, icon }) => {
              const pressed = !normalizedQuery && activeCategory === id
              const label = t(labelKey)
              const Icon = ICONOIR_ICONS.get(icon)
              return (
                <Tooltip key={id} content={label} delay={400}>
                  <button
                    type="button"
                    aria-label={label}
                    data-category-filter={id}
                    aria-pressed={pressed}
                    onClick={() => {
                      setSearch('')
                      setActiveCategory(id)
                    }}
                    className={cn(
                      'flex h-7 w-full items-center justify-center rounded-md transition-colors',
                      pressed
                        ? 'bg-accent text-foreground'
                        : 'text-muted-foreground hover:bg-accent/50 hover:text-foreground'
                    )}>
                    {Icon ? <Icon aria-hidden="true" width={16} height={16} strokeWidth={1.7} /> : null}
                  </button>
                </Tooltip>
              )
            })}
          </div>
        ) : null}
      </div>

      {activeTab === 'icons' ? (
        <div className="min-h-0 flex-1">
          {rows.length > 0 ? (
            <DynamicVirtualList
              // A new query or category starts from the top.
              key={`${activeCategory}:${iconQuery}`}
              list={rows}
              estimateSize={(index) => (rows[index].kind === 'title' ? TITLE_ROW_HEIGHT : ICON_ROW_HEIGHT)}
              overscan={4}
              contentProps={{ className: 'px-3 pb-3' }}>
              {(row) =>
                row.kind === 'title' ? (
                  <div
                    data-icon-category={row.category}
                    className="h-6 pt-1 text-[11px] font-medium text-muted-foreground">
                    {row.title}
                  </div>
                ) : (
                  <div className="grid h-11 grid-cols-6 items-start gap-1">
                    {row.slugs.map((slug) => (
                      <IconButton key={slug} slug={slug} onSelect={handleSelect} />
                    ))}
                  </div>
                )
              }
            </DynamicVirtualList>
          ) : (
            <div className="py-10 text-center text-xs text-muted-foreground">{t('emoji_picker.empty')}</div>
          )}
        </div>
      ) : (
        <ScrollArea className="min-h-0 flex-1" contentProps={{ className: 'px-3 pb-3' }}>
          <div className="flex flex-col gap-3">
            {!normalizedQuery && recentSymbols.length > 0 ? (
              <div>
                <div className="mb-1.5 text-[11px] font-medium text-muted-foreground">
                  {t('emoji_picker.categories.recent', 'Frequently used')}
                </div>
                <div className="grid grid-cols-6 gap-1">
                  {recentSymbols.map((symbol) => (
                    <button
                      key={`recent-sym-${symbol}`}
                      type="button"
                      aria-label={symbol}
                      onClick={() => handleSelect(symbol)}
                      className="flex h-10 w-full items-center justify-center rounded-lg border border-transparent text-lg grayscale-[0.65] transition-colors hover:border-border-subtle hover:bg-accent">
                      {symbol}
                    </button>
                  ))}
                </div>
              </div>
            ) : null}

            {filteredSymbols.length > 0 ? (
              <div className="grid grid-cols-6 gap-1" data-testid="neutral-symbols-grid">
                {filteredSymbols.map((item) => (
                  <Tooltip key={item.symbol} content={item.label} delay={400}>
                    <button
                      type="button"
                      aria-label={item.label}
                      data-symbol-value={item.symbol}
                      onClick={() => handleSelect(item.symbol)}
                      className="flex h-10 w-full items-center justify-center rounded-lg border border-transparent text-lg grayscale-[0.65] transition-colors hover:border-border-subtle hover:bg-accent">
                      {item.symbol}
                    </button>
                  </Tooltip>
                ))}
              </div>
            ) : (
              <div className="py-10 text-center text-xs text-muted-foreground">
                {t('emoji_picker.empty', 'No icons found')}
              </div>
            )}
          </div>
        </ScrollArea>
      )}
    </div>
  )
}

export default EmojiPickerContent
