import { afterAll, describe, expect, it } from 'vitest'

import i18n from '@renderer/i18n/resolver'

import { getToolGroupSemanticTitle } from '../ToolBlockGroup'

const mcp = (name: string) => ({ type: 'mcp', name, id: `mcp__kb__${name}`, serverName: 'kb' })
const own = (name: string) => ({ type: 'provider', name, id: name })

/** The live line is an action followed by its object, both from the real catalog. */
function phrase(tool: object, args: Record<string, unknown>, status: 'invoking' | 'done') {
  return getToolGroupSemanticTitle({ tool, arguments: args } as never, status, i18n.t)
}

const view = mcp('kb_get')
const search = mcp('search_items')

// Catches an action reworded so that the object after it is in the wrong case, as in «просмотр связанный контент».
describe('tool activity phrases in languages with cases', () => {
  afterAll(async () => {
    await i18n.changeLanguage('en-US')
  })

  it.each([
    ['ru-RU', view, {}, 'invoking', 'Просматриваю связанный контент'],
    ['ru-RU', view, {}, 'done', 'Просмотреть связанный контент'],
    ['ru-RU', search, {}, 'invoking', 'Ищу связанный контент'],
    ['ru-RU', search, {}, 'done', 'Найти связанный контент'],
    ['ru-RU', own('WebFetch'), {}, 'invoking', 'Просматриваю веб-ресурс'],
    ['ru-RU', own('Bash'), { command: 'mkdir reports' }, 'invoking', 'Создаю каталог'],
    ['pl-PL', view, {}, 'invoking', 'Przeglądam powiązane materiały'],
    ['pl-PL', search, {}, 'done', 'Znajdź powiązane materiały'],
    ['cs-CZ', view, {}, 'invoking', 'Pečlivě si prohlížím související obsah'],
    ['el-GR', view, {}, 'invoking', 'Προβάλλω σχετικό περιεχόμενο'],
    ['el-GR', search, {}, 'done', 'Αναζητήστε σχετικό περιεχόμενο']
  ] as const)('reads as a sentence in %s: %#', async (language, tool, args, status, expected) => {
    await i18n.changeLanguage(language)
    expect(phrase(tool, args, status)).toBe(expected)
  })
})
