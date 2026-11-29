import { describe, expect, it } from 'vitest'

import { isDialogistToolName, parseDialogistCard } from '../DialogistResultCard'

describe('isDialogistToolName', () => {
  it('recognizes the product tool prefixes', () => {
    expect(isDialogistToolName('atlas_kb_list')).toBe(true)
    expect(isDialogistToolName('forge_tool_get')).toBe(true)
    expect(isDialogistToolName('polygon_run')).toBe(true)
    expect(isDialogistToolName('mcp__dialogist__atlas_search')).toBe(false)
    expect(isDialogistToolName('read')).toBe(false)
    expect(isDialogistToolName(undefined)).toBe(false)
  })
})

describe('parseDialogistCard', () => {
  it('renders a RAG answer with its citations', () => {
    const card = parseDialogistCard({
      answer: 'Цена — 12 000 ₽.',
      citations: [{ title: 'Прайс', url: 'https://example.com/price' }, { name: 'FAQ' }]
    })

    expect(card?.kind).toBe('answer')
    expect(card?.answer).toBe('Цена — 12 000 ₽.')
    expect(card?.citations).toEqual([
      { label: 'Прайс', url: 'https://example.com/price' },
      { label: 'FAQ', url: undefined }
    ])
  })

  it('turns a wrapped list into rows with state and meta', () => {
    const card = parseDialogistCard({
      items: [
        { id: 'kb-1', name: 'Прайс', state: 'ready', chunks: 120 },
        { id: 'kb-2', name: 'FAQ', status: 'indexing', type: 'text' }
      ]
    })

    expect(card?.kind).toBe('collection')
    expect(card?.rows?.map((row) => row.title)).toEqual(['Прайс', 'FAQ'])
    expect(card?.rows?.[0]).toMatchObject({ id: 'kb-1', state: 'ready', meta: '120' })
    expect(card?.rows?.[1]).toMatchObject({ id: 'kb-2', state: 'indexing', meta: 'text' })
  })

  it('accepts a bare array of entries', () => {
    const card = parseDialogistCard([{ name: 'Atlas' }, { name: 'Forge' }])
    expect(card?.kind).toBe('collection')
    expect(card?.rows).toHaveLength(2)
  })

  it('falls back to a key/value record for flat objects', () => {
    const card = parseDialogistCard({ id: 'kb-1', name: 'Прайс', ocr_mode: 'digital', active: true })
    expect(card?.kind).toBe('record')
    expect(card?.fields).toContainEqual({ key: 'ocr_mode', value: 'digital' })
  })

  it('returns null for payloads with nothing to show, so the raw JSON stays', () => {
    expect(parseDialogistCard({ nested: { deep: true } })).toBeNull()
    expect(parseDialogistCard('text')).toBeNull()
    expect(parseDialogistCard(null)).toBeNull()
    expect(parseDialogistCard([])).toBeNull()
  })
})
