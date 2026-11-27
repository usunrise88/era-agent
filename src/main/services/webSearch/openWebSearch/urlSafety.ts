/**
 * Derived from Aas-ee/open-webSearch `src/utils/urlSafety.ts` (Apache-2.0).
 * Adapted for pure-HTTP utility process execution with explicit fake-IP CIDR support.
 */
import * as dns from 'node:dns/promises'
import { isIP } from 'node:net'

import ipaddr from 'ipaddr.js'

function stripIpv6Brackets(host: string): string {
  const withoutRootDots = host.replace(/\.+$/, '')
  return withoutRootDots.startsWith('[') && withoutRootDots.endsWith(']')
    ? withoutRootDots.slice(1, -1)
    : withoutRootDots
}

export type DnsLookupResult = Array<{ address: string }>
export type DnsLookupFn = (hostname: string) => Promise<DnsLookupResult>

let dnsLookupForSafety: DnsLookupFn = async (hostname) => {
  return dns.lookup(hostname, { all: true, verbatim: true })
}

export function __setDnsLookupForTests(lookup?: DnsLookupFn): void {
  dnsLookupForSafety = lookup ?? (async (hostname) => dns.lookup(hostname, { all: true, verbatim: true }))
}

function isAllowedFakeIp(address: string, fakeIpCidrs: readonly string[] = []): boolean {
  if (isIP(address) === 0 || fakeIpCidrs.length === 0) {
    return false
  }
  try {
    const parsed = ipaddr.parse(address)
    return fakeIpCidrs.some((cidr) => parsed.match(ipaddr.parseCIDR(cidr)))
  } catch {
    return false
  }
}

export function isPrivateOrLocalHostname(hostname: string): boolean {
  const host = stripIpv6Brackets(hostname.trim().toLowerCase())
  if (!host || host === 'localhost' || host.endsWith('.localhost') || host === 'localhost.localdomain') {
    return true
  }
  if (isIP(host) === 0) {
    return false
  }
  try {
    const parsed = ipaddr.parse(host)
    if (parsed.kind() === 'ipv6' && (parsed as ipaddr.IPv6).isIPv4MappedAddress()) {
      return (parsed as ipaddr.IPv6).toIPv4Address().range() !== 'unicast'
    }
    return parsed.range() !== 'unicast'
  } catch {
    return true
  }
}

export function isPublicHttpUrl(url: string): boolean {
  try {
    const parsed = new URL(url)
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return false
    }
    return !isPrivateOrLocalHostname(parsed.hostname)
  } catch {
    return false
  }
}

export function assertPublicHttpUrl(url: string | URL, label: string = 'URL'): void {
  const parsed = typeof url === 'string' ? new URL(url) : url
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error(`${label} must use HTTP or HTTPS`)
  }
  if (isPrivateOrLocalHostname(parsed.hostname)) {
    throw new Error(`${label} points to a private or local network target (${parsed.hostname}), which is not allowed`)
  }
}

export async function assertPublicHttpUrlResolved(
  url: string | URL,
  label: string = 'URL',
  fakeIpCidrs: readonly string[] = []
): Promise<void> {
  const parsed = typeof url === 'string' ? new URL(url) : url
  assertPublicHttpUrl(parsed, label)

  const host = stripIpv6Brackets(parsed.hostname)
  if (isIP(host) !== 0) {
    return
  }

  let resolved: DnsLookupResult
  try {
    resolved = await dnsLookupForSafety(host)
  } catch {
    throw new Error(`${label} could not be resolved`)
  }

  const blockedIps = resolved
    .filter((entry) => isPrivateOrLocalHostname(entry.address) && !isAllowedFakeIp(entry.address, fakeIpCidrs))
    .map((entry) => entry.address)

  if (blockedIps.length > 0) {
    const ipList = blockedIps.join(', ')
    throw new Error(`${label} (${parsed.hostname}) resolves to private IP(s) (${ipList}), which is not allowed`)
  }
}
