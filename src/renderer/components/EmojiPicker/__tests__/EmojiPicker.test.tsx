import { fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { NeutralAvatarGlyph, NeutralEmojiIcon } from '@renderer/components/Avatar/AvatarGlyph'
import { isEmoji } from '@renderer/utils/naming'
import { AvatarEmojiSchema, NEUTRAL_ICON_CATALOG, NEUTRAL_SYMBOL_CATALOG } from '@shared/utils/avatarIcon'
import { toAvatarEmoji } from '@shared/utils/emoji'

import { EmojiPicker } from '..'

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, defaultValue?: string) => (typeof defaultValue === 'string' ? defaultValue : key),
    i18n: { language: 'en-US' }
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

  it('opens by default on the neutral monochrome Iconoir icon set with 8 categories', async () => {
    await renderPicker()

    const picker = screen.getByTestId('neutral-emoji-picker')
    expect(picker).toHaveAttribute('data-active-tab', 'icons')
    expect(screen.getByTestId('picker-tab-icons')).toHaveAttribute('aria-selected', 'true')
    expect(screen.getByTestId('picker-tab-symbols')).toHaveAttribute('aria-selected', 'false')

    for (const category of [
      'work',
      'analytics',
      'code',
      'documents',
      'communications',
      'security',
      'tools',
      'organization'
    ]) {
      expect(picker.querySelector(`[data-icon-category="${category}"]`)).not.toBeNull()
    }
    expect(NEUTRAL_ICON_CATALOG.length).toBe(72)
  })

  it('filters icons by English or Russian search query and category chips', async () => {
    await renderPicker()

    const searchInput = screen.getByRole('textbox', { name: 'Search' })
    fireEvent.change(searchInput, { target: { value: 'безопасность' } })
    expect(screen.getByTestId('neutral-icon-shield')).toBeInTheDocument()
    expect(screen.queryByTestId('neutral-icon-code')).not.toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'Clear' }))
    fireEvent.click(document.querySelector('[data-category-filter="code"]')!)
    expect(screen.getByTestId('neutral-icon-code')).toBeInTheDocument()
    expect(screen.queryByTestId('neutral-icon-shield')).not.toBeInTheDocument()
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
