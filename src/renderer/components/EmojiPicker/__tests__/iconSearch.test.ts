import { describe, expect, it } from 'vitest'

import { ICONOIR_ICONS } from '@renderer/components/Avatar/iconoirRegistry'

import { ICON_CATEGORIES } from '../iconCatalog'
import iconKeywords from '../iconKeywords.json'
import { buildIconSearchIndex, searchIcons } from '../iconSearch'

const catalog = ICON_CATEGORIES.flatMap((category) => category.slugs)
const index = buildIconSearchIndex(ICONOIR_ICONS.keys(), iconKeywords)
const search = (query: string) => searchIcons(index, query, new Set(catalog))

describe('icon search over the whole outline set', () => {
  it.each([
    ['телеграм', 'telegram'],
    ['airplane helix', 'airplane-helix'],
    ['AIRPLANE-HELIX', 'airplane-helix']
  ])('finds an icon that no category lists by %s', (query, slug) => {
    expect(catalog).not.toContain(slug)
    expect(search(query)).toContain(slug)
  })

  it.each([
    ['корзина', 'bin'],
    ['стрелки влево', 'arrow-left'],
    ['отчет', 'reports'],
    ['отчёты', 'reports'],
    ['база данных', 'database'],
    ['почта', 'mail'],
    ['договор', 'page'],
    ['briefcase', 'suitcase'],
    ['phone', 'smartphone-device']
  ])('finds %s → %s', (query, slug) => {
    expect(search(query)).toContain(slug)
  })

  it('ranks the icon named by the query first', () => {
    expect(search('telegram')[0]).toBe('telegram')
    expect(search('mail')[0]).toBe('mail')
  })

  it('requires every word of the query', () => {
    expect(search('пользователь плюс')).toContain('user-plus')
    expect(search('пользователь плюс')).not.toContain('user')
  })

  it('does not match a Russian query inside an unrelated word', () => {
    // «еда» sits inside «победа» and «медаль».
    expect(search('еда')).not.toContain('trophy')
    expect(search('еда')).not.toContain('medal')
  })

  it('returns nothing for a blank or unmatched query', () => {
    expect(search('   ')).toEqual([])
    expect(search('йцукенгшщз')).toEqual([])
  })
})

describe('icon data', () => {
  it('has Russian keywords for exactly the icons that exist', () => {
    const withoutRussian = [...ICONOIR_ICONS.keys()].filter(
      (slug) => !/[а-яё]/.test((iconKeywords as Record<string, string>)[slug] ?? '')
    )
    expect(withoutRussian).toEqual([])
    expect(Object.keys(iconKeywords).filter((slug) => !ICONOIR_ICONS.has(slug))).toEqual([])
  })

  it('browses several hundred existing icons, each once and none of them emoji faces', () => {
    expect(catalog.filter((slug) => !ICONOIR_ICONS.has(slug))).toEqual([])
    expect(catalog.filter((slug, position) => catalog.indexOf(slug) !== position)).toEqual([])
    expect(catalog.filter((slug) => slug === 'emoji' || slug.startsWith('emoji-'))).toEqual([])
    expect(catalog.length).toBeGreaterThan(400)
  })

  it('has a drawable icon for every category filter', () => {
    expect(ICON_CATEGORIES.filter((category) => !ICONOIR_ICONS.has(category.icon))).toEqual([])
  })
})
