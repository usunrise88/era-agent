/** Search by English name or Russian keyword over a set of icon slugs. */

export interface IconSearchEntry {
  readonly slug: string
  /** Words of the English name. */
  readonly name: readonly string[]
  readonly keywords: readonly string[]
}

const CYRILLIC_ENDING = /(?<=[а-я]{3})[аеиоуыэюяйь]{1,2}$/

function words(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/ё/g, 'е')
    .split(/[\s\-_:]+/)
    .filter(Boolean)
}

export function buildIconSearchIndex(
  slugs: Iterable<string>,
  keywords: Readonly<Record<string, string>>
): IconSearchEntry[] {
  return Array.from(slugs, (slug) => ({ slug, name: words(slug), keywords: words(keywords[slug] ?? '') }))
}

const stemOf = (word: string) => word.replace(CYRILLIC_ENDING, '')

/** 0 for the word itself (in any ending), 1 for a word start, 2 for a match inside a word. */
function matchWords(candidates: readonly string[], term: string, stem: string): number | undefined {
  if (candidates.some((word) => word === term || stemOf(word) === stem)) return 0
  if (candidates.some((word) => word.startsWith(stem))) return 1
  // Latin only: «еда» sits inside «победа», while «phone» inside «smartphone» is wanted.
  if (/^[a-z0-9]{3,}$/.test(term) && candidates.some((word) => word.includes(term))) return 2
  return undefined
}

/**
 * @returns slugs matching every word of `query`, best first: name matches before keyword matches,
 * then slugs in `preferred`, then shorter names.
 */
export function searchIcons(
  index: readonly IconSearchEntry[],
  query: string,
  preferred: ReadonlySet<string> = new Set()
): string[] {
  // Dropping the ending lets «стрелки» find «стрелка».
  const terms = words(query).map((term) => ({ term, stem: stemOf(term) }))
  if (terms.length === 0) return []

  const matches: { slug: string; score: number }[] = []
  for (const entry of index) {
    let score = 0
    const every = terms.every(({ term, stem }) => {
      const inName = matchWords(entry.name, term, stem)
      const inKeywords = matchWords(entry.keywords, term, stem)
      if (inName === undefined && inKeywords === undefined) return false
      score += Math.min(inName === undefined ? Infinity : inName * 2, (inKeywords ?? Infinity) * 2 + 1)
      return true
    })
    if (every) matches.push({ slug: entry.slug, score })
  }

  return matches
    .sort(
      (a, b) =>
        a.score - b.score ||
        Number(preferred.has(b.slug)) - Number(preferred.has(a.slug)) ||
        a.slug.length - b.slug.length ||
        a.slug.localeCompare(b.slug)
    )
    .map((match) => match.slug)
}
