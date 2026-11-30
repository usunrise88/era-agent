import { fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { NeutralAvatarGlyph, NeutralEmojiIcon } from '@renderer/components/Avatar/AvatarGlyph'
import { isEmoji } from '@renderer/utils/naming'
import { AvatarEmojiSchema, NEUTRAL_SYMBOL_CATALOG } from '@shared/utils/avatarIcon'
import { toAvatarEmoji } from '@shared/utils/emoji'

import { EmojiPicker } from '..'

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, defaultValue?: string) => (typeof defaultValue === 'string' ? defaultValue : key),
    i18n: { language: 'en-US' }
  })
}))

// jsdom has no layout, so the virtualizer would see an empty viewport: render every row instead.
vi.mock('@tanstack/react-virtual', () => ({
  defaultRangeExtractor: () => [],
  useVirtualizer: ({ count }: { count: number }) => ({
    getVirtualItems: () => Array.from({ length: count }, (_, index) => ({ index, key: index, start: 0, size: 44 })),
    getTotalSize: () => count * 44,
    measureElement: () => {},
    measure: () => {}
  })
}))

afterEach(async () => {
  const { MockUseCacheUtils } = await import('../../../../../tests/__mocks__/renderer/useCache')
  MockUseCacheUtils.resetMocks()
  vi.restoreAllMocks()
})

describe('Neutral EmojiPicker & backward compatibility', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  const renderPicker = async (onEmojiClick = vi.fn()) => {
    const view = render(<EmojiPicker onEmojiClick={onEmojiClick} />)
    await screen.findByTestId('neutral-emoji-picker', undefined, { timeout: 10_000 })
    return { view, onEmojiClick }
  }

  const searchFor = (value: string) =>
    fireEvent.change(screen.getByRole('textbox', { name: 'Search' }), { target: { value } })

  it('opens on the icon tab with the old and the new categories', async () => {
    await renderPicker()

    const picker = screen.getByTestId('neutral-emoji-picker')
    expect(picker).toHaveAttribute('data-active-tab', 'icons')
    expect(screen.getByTestId('picker-tab-icons')).toHaveAttribute('aria-selected', 'true')
    expect(screen.getByTestId('picker-tab-symbols')).toHaveAttribute('aria-selected', 'false')

    for (const category of ['work', 'security', 'organization', 'design', 'finance', 'travel', 'home']) {
      expect(picker.querySelector(`[data-icon-category="${category}"]`)).not.toBeNull()
    }
  })

  it('shows one category from its chip', async () => {
    await renderPicker()

    fireEvent.click(document.querySelector('[data-category-filter="code"]')!)

    expect(screen.getByTestId('neutral-icon-code')).toBeInTheDocument()
    expect(screen.queryByTestId('neutral-icon-shield')).not.toBeInTheDocument()
  })

  it('searches the whole set from inside a category, and a chip ends the search', async () => {
    const handleClick = vi.fn()
    await renderPicker(handleClick)
    fireEvent.click(document.querySelector('[data-category-filter="code"]')!)

    searchFor('телеграм')
    fireEvent.click(await screen.findByTestId('neutral-icon-telegram'))
    expect(handleClick).toHaveBeenCalledWith('iconoir:telegram')

    searchFor('йцукенгшщз')
    expect(await screen.findByText('emoji_picker.empty')).toBeInTheDocument()

    fireEvent.click(document.querySelector('[data-category-filter="code"]')!)
    expect(screen.getByRole('textbox', { name: 'Search' })).toHaveValue('')
    expect(await screen.findByTestId('neutral-icon-code')).toBeInTheDocument()
  })

  it('offers a recently picked icon again, even one no category lists', async () => {
    const { MockUseCacheUtils } = await import('../../../../../tests/__mocks__/renderer/useCache')
    MockUseCacheUtils.setPersistCacheValue('ui.emoji.recently_used', ['iconoir:telegram', 'iconoir:gone-icon', '🦊'])

    await renderPicker()

    expect(screen.getByTestId('neutral-icon-telegram')).toBeInTheDocument()
    expect(screen.queryByTestId('neutral-icon-gone-icon')).not.toBeInTheDocument()
  })

  it('emits an iconoir token and updates recent icons when an Iconoir icon is clicked', async () => {
    const { MockUseCacheUtils } = await import('../../../../../tests/__mocks__/renderer/useCache')
    MockUseCacheUtils.setPersistCacheValue('ui.emoji.recently_used', ['iconoir:code'])

    const handleClick = vi.fn()
    await renderPicker(handleClick)

    const allShieldButtons = screen.getAllByTestId('neutral-icon-shield-check')
    fireEvent.click(allShieldButtons[0])

    expect(handleClick).toHaveBeenCalledWith('iconoir:shield-check')
    expect(MockUseCacheUtils.getPersistCacheValue('ui.emoji.recently_used')).toEqual([
      'iconoir:shield-check',
      'iconoir:code'
    ])
  })

  it('offers a restrained monochrome symbols tab without expressive cartoon smileys', async () => {
    const handleClick = vi.fn()
    await renderPicker(handleClick)

    fireEvent.click(screen.getByTestId('picker-tab-symbols'))
    expect(screen.getByTestId('neutral-emoji-picker')).toHaveAttribute('data-active-tab', 'symbols')
    const grid = screen.getByTestId('neutral-symbols-grid')
    expect(grid.textContent).not.toMatch(/[😀😃😄😁😆😅🤣😂🙂🙃😉😊🥳🤪🤡💩]/u)
    expect(NEUTRAL_SYMBOL_CATALOG.length).toBeGreaterThanOrEqual(24)

    fireEvent.click(screen.getByRole('button', { name: 'Settings' }))
    expect(handleClick).toHaveBeenCalledWith('⚙️')
  })

  it('preserves full backward compatibility with saved legacy emoji strings and iconoir tokens', () => {
    expect(isEmoji('iconoir:code')).toBe(true)
    expect(isEmoji('🦊')).toBe(true)
    expect(isEmoji('👩🏽‍💻')).toBe(true)
    expect(isEmoji('file:123')).toBe(false)

    expect(toAvatarEmoji('iconoir:shield-check')).toBe('iconoir:shield-check')
    expect(toAvatarEmoji('🌟')).toBe('🌟')
    expect(toAvatarEmoji('🇺🇸')).toBeUndefined()

    expect(AvatarEmojiSchema.safeParse('iconoir:sparks').success).toBe(true)
    expect(AvatarEmojiSchema.safeParse('👩🏽‍💻').success).toBe(true)
    expect(AvatarEmojiSchema.safeParse('file:abc').success).toBe(false)

    const { container } = render(
      <div>
        <NeutralAvatarGlyph value="iconoir:code" size={18} />
        <NeutralAvatarGlyph value="🦊" size={18} />
        <NeutralEmojiIcon emoji="iconoir:shield-check" size={24} />
        <NeutralEmojiIcon emoji="🌟" size={24} />
      </div>
    )
    expect(container.querySelector('[data-iconoir-token="iconoir:code"]')).not.toBeNull()
    expect(container.querySelector('[data-iconoir-token="iconoir:shield-check"]')).not.toBeNull()
    expect(screen.getByText('🦊')).toBeInTheDocument()
    expect(screen.getAllByText('🌟').length).toBeGreaterThan(0)
  })
})
