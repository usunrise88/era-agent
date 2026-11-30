import { render, waitFor } from '@testing-library/react'
import { Sparks, Telegram } from 'iconoir-react'
import type { ReactElement } from 'react'
import { describe, expect, it } from 'vitest'

import { ICONOIR_AVATAR_TOKEN_REGEX, RANDOM_NEUTRAL_AVATAR_TOKENS } from '@shared/utils/avatarIcon'

import { drawIconoirTokens, NEUTRAL_ICONOIR_COMPONENTS, NeutralAvatarGlyph, NeutralEmojiIcon } from '../AvatarGlyph'
import { ICONOIR_ICONS } from '../iconoirRegistry'

const paths = (container: Element) => Array.from(container.querySelectorAll('path'), (path) => path.getAttribute('d'))
const drawingOf = (icon: ReactElement) => paths(render(icon).container)

async function drawn(element: ReactElement) {
  const { container } = render(element)
  await waitFor(() => expect(paths(container).length).toBeGreaterThan(0), { timeout: 10_000 })
  return container
}

describe('icon avatar rendering', () => {
  it('draws an outline icon from outside the bundled ones, in both glyph and badge form', async () => {
    expect(NEUTRAL_ICONOIR_COMPONENTS).not.toHaveProperty('telegram')

    const glyph = await drawn(<NeutralAvatarGlyph value="iconoir:telegram" />)
    const badge = await drawn(<NeutralEmojiIcon emoji="iconoir:telegram" />)

    expect(paths(glyph)).toEqual(drawingOf(<Telegram />))
    expect(paths(badge)).toEqual(drawingOf(<Telegram />))
    expect(glyph).toHaveTextContent('')
    expect(badge).toHaveTextContent('')
  })

  it.each(['iconoir:no-such-icon', 'iconoir:constructor'])(
    'draws the neutral replacement, never text, for the unknown token %s',
    async (token) => {
      const container = await drawn(<NeutralAvatarGlyph value={token} />)

      expect(paths(container)).toEqual(drawingOf(<Sparks />))
      expect(container).toHaveTextContent('')
    }
  )

  it('draws the tokens inside an approval line and keeps the words around them', async () => {
    const container = await drawn(<p>{drawIconoirTokens('Avatar: iconoir:telegram → 🎉')}</p>)

    expect(paths(container)).toEqual(drawingOf(<Telegram />))
    expect(container).toHaveTextContent('Avatar: → 🎉')
  })

  it('keeps every bundled icon in the full set, so an avatar saved earlier looks the same there', () => {
    for (const [slug, Bundled] of Object.entries(NEUTRAL_ICONOIR_COMPONENTS)) {
      const Listed = ICONOIR_ICONS.get(slug)!
      expect(drawingOf(<Listed />), slug).toEqual(drawingOf(<Bundled />))
    }
  })

  it('names every outline icon with a slug that can be saved as a token', () => {
    const rejected = [...ICONOIR_ICONS.keys()].filter((slug) => !ICONOIR_AVATAR_TOKEN_REGEX.test(`iconoir:${slug}`))
    expect(rejected).toEqual([])
    expect(RANDOM_NEUTRAL_AVATAR_TOKENS.filter((token) => !ICONOIR_ICONS.has(token.slice('iconoir:'.length)))).toEqual(
      []
    )
  })
})
