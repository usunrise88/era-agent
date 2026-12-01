/** A card keeps a page relative to its product, whose address belongs to the organization signed in now. */

/** The page the segments name, each one encoded; none when a segment is missing or would climb the path. */
export function productPath(...segments: unknown[]): string | undefined {
  const encoded: string[] = []
  for (const segment of segments) {
    const value = typeof segment === 'number' ? String(segment) : segment
    if (typeof value !== 'string' || !value || value === '.' || value === '..') return undefined
    encoded.push(encodeURIComponent(value))
  }
  return `/${encoded.join('/')}`
}

/** The page's address under the product's own; none when it would leave it. */
export function resolveDialogistPath(productUrl: string, path: string | undefined): string | undefined {
  const base = URL.parse(productUrl)
  if (!base || !/^https?:$/.test(base.protocol) || !path?.startsWith('/') || path.startsWith('//')) return undefined
  const pathname = `${base.pathname.replace(/\/+$/, '')}${path}`
  const target = URL.parse(pathname, base)
  // Any normalization (dot segments, another host, a query) means the path is not the page it claims.
  return target?.origin === base.origin && target.pathname === pathname ? target.href : undefined
}
