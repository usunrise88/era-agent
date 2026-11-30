import { expect, it } from 'vitest'

import { readCherryMeta, withCherryMeta } from '@shared/data/types/uiParts'

import { readFollowupText, replaceFollowupText } from '../agentSessionFollowups'

const url = 'https://example.com/docs'
const original = withCherryMeta(
  { type: 'text' as const, text: `Read ${url} please` },
  {
    composer: {
      version: 1,
      tokens: [{ id: 'link', kind: 'link', label: 'Documentation', index: 0, textOffset: 5, promptText: url }]
    }
  }
)

it.each(['Now 😀 please', 'Summarize the doc'])('keeps %s intact when editing a follow-up with a link', (text) => {
  const edited = replaceFollowupText(original, text)
  expect(edited.text).toBe(`${text}\n${url}`)
  expect(readFollowupText([edited])).toBe(text)

  const again = replaceFollowupText(edited, 'Read this next\n')
  expect(again.text).toBe(`Read this next\n\n${url}`)
  expect(readFollowupText([again])).toBe('Read this next\n')
})

const short = { id: 'dialogist:robot:r1', label: '@robot:Тест' }
const long = { id: 'dialogist:robot:r2', label: '@robot:Тест (ночной)' }
const mentioning = withCherryMeta(
  { type: 'text' as const, text: `Сравни ${short.label} и ${long.label}` },
  {
    composer: {
      version: 1,
      tokens: [short, long].map((mention, index) => ({
        ...mention,
        kind: 'reference' as const,
        index,
        textOffset: index === 0 ? 7 : 7 + short.label.length + 3,
        promptText: mention.label
      }))
    }
  }
)
const offsets = (part: typeof mentioning) =>
  readCherryMeta(part)?.composer?.tokens.map((token) => [token.id, token.textOffset])

it('keeps mentions in the editable text and follows them where the person moves them', () => {
  expect(readFollowupText([mentioning])).toBe(mentioning.text)

  const text = `${long.label} против ${short.label}`
  const edited = replaceFollowupText(mentioning, text)

  expect(edited.text).toBe(text)
  expect(offsets(edited)).toEqual([
    [short.id, text.lastIndexOf(short.label)],
    [long.id, 0]
  ])
})

it('drops a mention the person deleted from a follow-up', () => {
  const edited = replaceFollowupText(mentioning, `Только ${long.label}`)

  expect(offsets(edited)).toEqual([[long.id, 7]])
})
