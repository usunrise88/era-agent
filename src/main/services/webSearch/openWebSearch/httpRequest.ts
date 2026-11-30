/**
 * Derived from Aas-ee/open-webSearch `src/utils/httpRequest.ts` (Apache-2.0).
 * Adapted to accept per-request proxy URL, AbortSignal, and fake-IP CIDRs without global env state.
 * Trusted static hosts go through Electron's Chromium network stack instead of Node's.
 */
import axios, {
  AxiosError,
  type AxiosRequestConfig,
  type AxiosResponse,
  type RawAxiosRequestHeaders,
  type ResponseType
} from 'axios'
import { net } from 'electron'
import { HttpsProxyAgent } from 'https-proxy-agent'
import { RequestFilteringHttpAgent, RequestFilteringHttpsAgent } from 'request-filtering-agent'

import { assertPublicHttpUrlResolved, isPrivateOrLocalHostname } from './urlSafety'

export type BuildAxiosRequestOptions = {
  allowInsecureTls?: boolean
  decompress?: boolean
  fakeIpCidrs?: readonly string[]
  followRedirects?: boolean
  headers?: RawAxiosRequestHeaders
  maxBodyLength?: number
  maxContentLength?: number
  maxRedirects?: number
  params?: unknown
  proxyUrl?: string
  responseType?: ResponseType
  signal?: AbortSignal
  timeout?: number
  trustedStaticHost?: boolean
  validateStatus?: AxiosRequestConfig['validateStatus']
}

const filteringHttpAgents = new Map<string, RequestFilteringHttpAgent>()
const secureFilteringHttpsAgents = new Map<string, RequestFilteringHttpsAgent>()
const insecureFilteringHttpsAgents = new Map<string, RequestFilteringHttpsAgent>()
const proxyAgents = new Map<string, HttpsProxyAgent<string>>()

function buildFakeIpAgentCacheKey(fakeIpCidrs?: readonly string[]): string {
  return fakeIpCidrs?.join(',') ?? ''
}

function buildFakeIpAllowlistOptions(fakeIpCidrs?: readonly string[]) {
  return fakeIpCidrs && fakeIpCidrs.length > 0 ? { allowIPAddressList: [...fakeIpCidrs] } : {}
}

function getFilteringHttpAgent(fakeIpCidrs?: readonly string[]): RequestFilteringHttpAgent {
  const cacheKey = buildFakeIpAgentCacheKey(fakeIpCidrs)
  const cached = filteringHttpAgents.get(cacheKey)
  if (cached) {
    return cached
  }
  const agent = new RequestFilteringHttpAgent(buildFakeIpAllowlistOptions(fakeIpCidrs))
  filteringHttpAgents.set(cacheKey, agent)
  return agent
}

function getFilteringHttpsAgent(
  allowInsecureTls: boolean,
  fakeIpCidrs?: readonly string[]
): RequestFilteringHttpsAgent {
  const cacheKey = `${allowInsecureTls ? 'insecure' : 'secure'}::${buildFakeIpAgentCacheKey(fakeIpCidrs)}`
  const cache = allowInsecureTls ? insecureFilteringHttpsAgents : secureFilteringHttpsAgents
  const cached = cache.get(cacheKey)
  if (cached) {
    return cached
  }
  const agent = new RequestFilteringHttpsAgent({
    ...buildFakeIpAllowlistOptions(fakeIpCidrs),
    rejectUnauthorized: !allowInsecureTls
  })
  cache.set(cacheKey, agent)
  return agent
}

function getProxyAgent(proxyUrl: string, allowInsecureTls: boolean): HttpsProxyAgent<string> {
  const cacheKey = `${proxyUrl}::${allowInsecureTls ? 'insecure' : 'secure'}`
  const cachedAgent = proxyAgents.get(cacheKey)
  if (cachedAgent) {
    return cachedAgent
  }

  const agent = new HttpsProxyAgent(proxyUrl, {
    rejectUnauthorized: !allowInsecureTls
  })
  proxyAgents.set(cacheKey, agent)
  return agent
}

export function buildAxiosRequestOptions(options: BuildAxiosRequestOptions = {}): AxiosRequestConfig {
  const {
    allowInsecureTls = false,
    decompress,
    fakeIpCidrs,
    followRedirects = false,
    headers,
    maxBodyLength,
    maxContentLength,
    maxRedirects,
    params,
    proxyUrl,
    responseType,
    signal,
    timeout,
    trustedStaticHost = false,
    validateStatus
  } = options

  const requestOptions: AxiosRequestConfig = {
    proxy: false
  }

  if (headers) requestOptions.headers = headers
  if (timeout !== undefined) requestOptions.timeout = timeout
  const effectiveMaxRedirects = trustedStaticHost && !followRedirects ? 0 : maxRedirects
  if (effectiveMaxRedirects !== undefined) requestOptions.maxRedirects = effectiveMaxRedirects
  if (responseType !== undefined) requestOptions.responseType = responseType
  if (maxContentLength !== undefined) requestOptions.maxContentLength = maxContentLength
  if (maxBodyLength !== undefined) requestOptions.maxBodyLength = maxBodyLength
  if (decompress !== undefined) requestOptions.decompress = decompress
  if (validateStatus !== undefined) requestOptions.validateStatus = validateStatus
  if (params !== undefined) requestOptions.params = params
  if (signal !== undefined) requestOptions.signal = signal

  requestOptions.beforeRedirect = (opts) => {
    const target = (opts.hostname ?? opts.host) as string | undefined
    if (target && isPrivateOrLocalHostname(target)) {
      throw new Error('Redirect target points to a private or local network address')
    }
  }

  const normalizedProxy = proxyUrl?.trim()
  if (trustedStaticHost) {
    // Search engines treat Node's HTTP stack as a bot; Chromium's also applies the app proxy on its own.
    requestOptions.adapter = 'fetch'
    requestOptions.env = { fetch: net.fetch as typeof fetch }
  } else if (normalizedProxy) {
    const proxyAgent = getProxyAgent(normalizedProxy, allowInsecureTls)
    requestOptions.httpAgent = proxyAgent
    requestOptions.httpsAgent = proxyAgent
  } else {
    requestOptions.httpAgent = getFilteringHttpAgent(fakeIpCidrs)
    requestOptions.httpsAgent = getFilteringHttpsAgent(allowInsecureTls, fakeIpCidrs)
  }

  return requestOptions
}

export type AxiosRequestFn = (config: AxiosRequestConfig) => Promise<AxiosResponse>

let axiosRequestImpl: AxiosRequestFn = (config) => axios.request(config)

export function __setAxiosRequestForTests(impl?: AxiosRequestFn): void {
  axiosRequestImpl = impl ?? ((config) => axios.request(config))
}

export async function requestWithSafeRedirects(
  method: 'GET' | 'HEAD',
  initialUrl: string,
  options: AxiosRequestConfig = {},
  urlLabel: string = 'Request URL',
  fakeIpCidrs: readonly string[] = []
): Promise<AxiosResponse> {
  const maxRedirects = options.maxRedirects ?? 5
  const validateStatus = options.validateStatus ?? ((s: number) => s >= 200 && s < 300)
  let currentUrl = initialUrl

  for (let hops = 0; hops <= maxRedirects; hops++) {
    await assertPublicHttpUrlResolved(currentUrl, hops === 0 ? urlLabel : 'Redirect target', fakeIpCidrs)

    const response = await axiosRequestImpl({
      ...options,
      method,
      url: currentUrl,
      maxRedirects: 0,
      validateStatus: (s) => s >= 200 && s < 400
    })

    const location = response.status >= 300 && response.status < 400 ? response.headers?.location : undefined

    if (location) {
      currentUrl = new URL(String(location), currentUrl).toString()
      continue
    }

    if (response.request?.res && !response.request.res.responseUrl) {
      response.request.res.responseUrl = currentUrl
    }
    if (!validateStatus(response.status)) {
      throw new AxiosError(
        `Request failed with status code ${response.status}`,
        AxiosError.ERR_BAD_RESPONSE,
        response.config,
        response.request,
        response
      )
    }
    return response
  }

  throw new Error(`Too many redirects (max ${maxRedirects})`)
}
