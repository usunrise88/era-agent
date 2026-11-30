import type { DialogistRow } from './card'
import { compact, fact, labeled, record, records, row, text } from './read'
import type { ViewBuilder } from './views'

const PRODUCT_NAMES: Record<string, string> = {
  atlas: 'Atlas',
  forge: 'Forge',
  polygon: 'Polygon',
  prism: 'Prism',
  secondchain: 'SecondChain'
}

/** `whoami`: who the connection is and what it may do. Scopes read `<product>:<level>`, plus `content`. */
const account: ViewBuilder = (payload) => {
  const body = record(payload)
  const user = record(body?.user)
  const org = record(body?.org)
  if (!body || (!user && !org)) return undefined
  const scopes = Array.isArray(body.scopes) ? body.scopes.filter((scope) => typeof scope === 'string') : []
  const levels = new Map<string, string>()
  for (const scope of scopes) {
    const [product, level] = scope.split(':')
    if (level && (level === 'write' || !levels.has(product))) levels.set(product, level)
  }
  const access: Array<DialogistRow | undefined> = [...levels].map(([product, level]) =>
    row(fact(PRODUCT_NAMES[product] ?? product), { facts: [{ kind: 'term', group: 'access', value: level }] })
  )
  if (scopes.includes('content'))
    access.push(
      row(
        { kind: 'term', group: 'access', value: 'content' },
        { facts: [{ kind: 'term', group: 'access', value: 'allowed' }] }
      )
    )
  // A connection without scopes in the answer still lists the products it reaches, by name.
  if (!access.length) access.push(...(records(body.products) ?? []).map((product) => row(fact(product.name))))
  const rows = compact(access)
  const subject = text(org?.name)
  return {
    ...(subject && { subject }),
    blocks: compact([
      {
        type: 'fields' as const,
        items: compact([
          labeled('user', fact(user?.name)),
          labeled('email', fact(user?.email)),
          labeled('organization', fact(org?.name))
        ])
      },
      rows.length ? { type: 'rows' as const, rows } : undefined
    ])
  }
}

export const platformViews = { account }
