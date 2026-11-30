import { describe, expect, it } from 'vitest'

import { DIALOGIST_STARTERS, pickDialogistStarters } from '../starters'

const everyTool = DIALOGIST_STARTERS.map((starter) => starter.tool)
const productsOf = (ids: readonly string[]) =>
  ids.map((id) => DIALOGIST_STARTERS.find((starter) => starter.id === id)!.product)

describe('pickDialogistStarters', () => {
  it('gives six questions that cover every product of a full connection', () => {
    const picked = pickDialogistStarters(everyTool)

    expect(picked).toHaveLength(6)
    expect(new Set(productsOf(picked))).toEqual(new Set(['prism', 'secondchain', 'forge', 'atlas', 'polygon']))
  })

  it.each(['prism', 'secondchain', 'forge', 'atlas', 'polygon'] as const)(
    'gives a connection with only %s four questions about it',
    (product) => {
      const tools = DIALOGIST_STARTERS.filter((starter) => starter.product === product).map((starter) => starter.tool)

      expect(productsOf(pickDialogistStarters(tools))).toEqual([product, product, product, product])
    }
  )

  it('splits the six evenly between two products', () => {
    const tools = everyTool.filter((tool) => tool.startsWith('forge_') || tool.startsWith('atlas_'))

    expect(productsOf(pickDialogistStarters(tools)).sort()).toEqual([
      'atlas',
      'atlas',
      'atlas',
      'forge',
      'forge',
      'forge'
    ])
  })

  it('asks nothing a missing tool would be needed for', () => {
    expect(pickDialogistStarters(['whoami', 'prism_live'])).toEqual(['prism_live'])
    expect(pickDialogistStarters(['whoami'])).toEqual([])
  })
})
