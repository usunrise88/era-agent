import { Search, Xmark } from 'iconoir-react'
import type { FC } from 'react'
import { useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'

import { Button, Input, ScrollArea, Tooltip } from '@cherrystudio/ui'
import { NeutralAvatarGlyph } from '@renderer/components/Avatar/AvatarGlyph'
import { cn } from '@renderer/utils/style'
import {
  isIconoirAvatarToken,
  NEUTRAL_ICON_CATALOG,
  NEUTRAL_ICON_CATEGORIES,
  NEUTRAL_SYMBOL_CATALOG,
  type NeutralIconCatalogItem,
  type NeutralIconCategoryId
} from '@shared/utils/avatarIcon'

import type { EmojiPickerProps } from './EmojiPicker'
import { useRecentEmojis } from './useRecentEmojis'

type PickerTab = 'icons' | 'symbols'
type CategoryFilter = 'all' | NeutralIconCategoryId

const ALL_CATEGORY = 'all' as const

function matchesIconQuery(item: NeutralIconCatalogItem, normalizedQuery: string): boolean {
  if (!normalizedQuery) return true
  return (
    item.label.toLowerCase().includes(normalizedQuery) ||
    item.slug.toLowerCase().includes(normalizedQuery) ||
    item.keywords.some((keyword) => keyword.toLowerCase().includes(normalizedQuery))
  )
}

const EmojiPickerContent: FC<EmojiPickerProps> = ({ onEmojiClick }) => {
  const { t } = useTranslation()
  const [activeTab, setActiveTab] = useState<PickerTab>('icons')
  const [activeCategory, setActiveCategory] = useState<CategoryFilter>(ALL_CATEGORY)
  const [search, setSearch] = useState('')
  const { recent, pushRecent } = useRecentEmojis()

  const normalizedQuery = search.trim().toLowerCase()

  const recentIcons = useMemo(() => {
    const byToken = new Map(NEUTRAL_ICON_CATALOG.map((item) => [item.token, item]))
    return recent
      .filter((entry) => isIconoirAvatarToken(entry))
      .map((token) => byToken.get(token))
      .filter((item): item is NeutralIconCatalogItem => Boolean(item))
      .slice(0, 12)
  }, [recent])

  const recentSymbols = useMemo(() => {
    const allowed = new Set(NEUTRAL_SYMBOL_CATALOG.map((item) => item.symbol))
    return recent.filter((entry) => !isIconoirAvatarToken(entry) && allowed.has(entry)).slice(0, 12)
  }, [recent])

  const filteredIcons = useMemo(() => {
    return NEUTRAL_ICON_CATALOG.filter((item) => {
      if (activeCategory !== ALL_CATEGORY && item.category !== activeCategory) return false
      return matchesIconQuery(item, normalizedQuery)
    })
  }, [activeCategory, normalizedQuery])

  const groupedIcons = useMemo(() => {
    if (activeCategory !== ALL_CATEGORY || normalizedQuery) {
      return null
    }
    return NEUTRAL_ICON_CATEGORIES.map((category) => ({
      category,
      items: NEUTRAL_ICON_CATALOG.filter((item) => item.category === category.id)
    })).filter((group) => group.items.length > 0)
  }, [activeCategory, normalizedQuery])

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
          <div className="flex items-center gap-1 overflow-x-auto pb-0.5 [&::-webkit-scrollbar]:hidden">
            <button
              type="button"
              data-category-filter="all"
              aria-pressed={activeCategory === ALL_CATEGORY}
              onClick={() => setActiveCategory(ALL_CATEGORY)}
              className={cn(
                'shrink-0 rounded-md px-2 py-1 text-[11px] font-medium transition-colors',
                activeCategory === ALL_CATEGORY
                  ? 'bg-accent text-foreground'
                  : 'text-muted-foreground hover:bg-accent/50 hover:text-foreground'
              )}>
              {t('common.all', 'All')}
            </button>
            {NEUTRAL_ICON_CATEGORIES.map((category) => (
              <button
                key={category.id}
                type="button"
                data-category-filter={category.id}
                aria-pressed={activeCategory === category.id}
                onClick={() => setActiveCategory(category.id)}
                className={cn(
                  'shrink-0 rounded-md px-2 py-1 text-[11px] font-medium transition-colors',
                  activeCategory === category.id
                    ? 'bg-accent text-foreground'
                    : 'text-muted-foreground hover:bg-accent/50 hover:text-foreground'
                )}>
                {t(category.labelKey, category.defaultLabel)}
              </button>
            ))}
          </div>
        ) : null}
      </div>

      {/* Scrollable grid */}
      <ScrollArea className="min-h-0 flex-1" contentProps={{ className: 'px-3 pb-3' }}>
        {activeTab === 'icons' ? (
          <div className="flex flex-col gap-3">
            {!normalizedQuery && activeCategory === ALL_CATEGORY && recentIcons.length > 0 ? (
              <div>
                <div className="mb-1.5 text-[11px] font-medium text-muted-foreground">
                  {t('emoji_picker.categories.recent', 'Frequently used')}
                </div>
                <div className="grid grid-cols-6 gap-1">
                  {recentIcons.map((item) => (
                    <Tooltip key={`recent-${item.token}`} content={item.label} delay={400}>
                      <button
                        type="button"
                        aria-label={item.label}
                        data-testid={`neutral-icon-${item.slug}`}
                        onClick={() => handleSelect(item.token)}
                        className="flex h-10 items-center justify-center rounded-lg border border-transparent text-foreground/85 transition-colors hover:border-border-subtle hover:bg-accent hover:text-foreground">
                        <NeutralAvatarGlyph value={item.token} size={18} />
                      </button>
                    </Tooltip>
                  ))}
                </div>
              </div>
            ) : null}

            {groupedIcons ? (
              groupedIcons.map(({ category, items }) => (
                <div key={category.id} data-icon-category={category.id}>
                  <div className="mb-1.5 text-[11px] font-medium text-muted-foreground">
                    {t(category.labelKey, category.defaultLabel)}
                  </div>
                  <div className="grid grid-cols-6 gap-1">
                    {items.map((item) => (
                      <Tooltip key={item.token} content={item.label} delay={400}>
                        <button
                          type="button"
                          aria-label={item.label}
                          data-testid={`neutral-icon-${item.slug}`}
                          onClick={() => handleSelect(item.token)}
                          className="flex h-10 items-center justify-center rounded-lg border border-transparent text-foreground/85 transition-colors hover:border-border-subtle hover:bg-accent hover:text-foreground">
                          <NeutralAvatarGlyph value={item.token} size={18} />
                        </button>
                      </Tooltip>
                    ))}
                  </div>
                </div>
              ))
            ) : filteredIcons.length > 0 ? (
              <div className="grid grid-cols-6 gap-1">
                {filteredIcons.map((item) => (
                  <Tooltip key={item.token} content={item.label} delay={400}>
                    <button
                      type="button"
                      aria-label={item.label}
                      data-testid={`neutral-icon-${item.slug}`}
                      onClick={() => handleSelect(item.token)}
                      className="flex h-10 items-center justify-center rounded-lg border border-transparent text-foreground/85 transition-colors hover:border-border-subtle hover:bg-accent hover:text-foreground">
                      <NeutralAvatarGlyph value={item.token} size={18} />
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
        ) : (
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
                      className="flex h-10 items-center justify-center rounded-lg border border-transparent text-lg grayscale-[0.65] transition-colors hover:border-border-subtle hover:bg-accent">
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
                      className="flex h-10 items-center justify-center rounded-lg border border-transparent text-lg grayscale-[0.65] transition-colors hover:border-border-subtle hover:bg-accent">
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
        )}
      </ScrollArea>
    </div>
  )
}

export default EmojiPickerContent
