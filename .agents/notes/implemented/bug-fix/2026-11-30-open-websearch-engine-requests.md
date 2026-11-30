# Agent Note: Reach Open WebSearch engines the way a browser does

Status: implemented

English | [中文](2026-11-30-open-websearch-engine-requests.zh.md)

## Problem

The built-in `open-websearch` provider answered few searches or none, and the fallback provider quietly took over. The engines were scraped with axios over Node's HTTP stack inside the utility process. Measured on a live network, each default engine treated that client as a bot: Bing returned 200 with unrelated or empty result pages, Brave returned 429, and DuckDuckGo served a challenge. Bing needed three things at once for relevant results: Chromium's network stack, a `Referer`, and its own cookies. Removing any one brought the unrelated pages back, and unrelated pages look like success to the code.

Two further faults hid behind this. The reason a provider failed was never logged once a fallback recovered the input. A URL that the site answers with 404 was reported as a provider failure, and Jina Reader returned the site's error page as page content.

## Decision

Requests to trusted static hosts (the search engines and the GitHub README host) go through Electron's `net.fetch` as the axios fetch adapter. Chromium applies the app proxy to those requests itself, so search no longer resolves or passes a proxy URL. Bing requests carry a `Referer`, follow redirects natively, and are preceded by one visit to the Bing home page per utility process so the in-memory cookie jar is filled. Bing's image and video viewer links are not results.

Page fetches of arbitrary URLs stay on the Node stack with the request-filtering agents.

`WebSearchService` logs each provider's failure with URLs redacted. A 404 or 410 from the site is a `WebPageNotFoundError`: the fallback chain runs as before, but if no fetcher produces the page the model is told it does not exist, and in a partly successful batch the missing URL appears as a "Page not found" entry. Jina Reader's own report of 404 or 410 is a failure and does not trigger a retry on its second host.

## Alternatives considered

- Fetching arbitrary pages with `net.fetch` too would pass a few more sites' bot checks, but Electron offers no per-request DNS lookup hook and `net.fetch` cannot return a redirect to the caller, so the private-address checks could not be enforced on the connection.
- Rendering result pages in a hidden `BrowserWindow` runs the engines' scripts. It costs a window lifecycle per search, and DuckDuckGo still challenged it where it was measured.
- Decoding Brave's encrypted `/go/v1/` result links would mean reverse engineering a measure whose purpose is to stop scraping. Brave stays in the engine list and now says why it yields nothing.
- Stopping the fallback chain at the first 404 would change which URLs reach the external readers. That is a separate product decision.
- Detecting unrelated results from their text was rejected: any relevance heuristic over several languages would drop good results too.

## Consequences

Search depends on how three third parties treat this client today, and any of them can change without notice. In practice Bing carries the default engine list: Brave encrypts its links and DuckDuckGo challenges some networks. The new warning lines are how the next breakage gets its cause named. The first search after the utility process starts makes one extra request. Engine requests now honour proxy schemes and PAC rules that the previous proxy agent skipped.

## Verification

- Regression — `src/main/services/webSearch/openWebSearch/__tests__/openWebSearch.test.ts`: Bing is reached through `net.fetch` with a `Referer` and after picking up cookies, viewer links are skipped, encrypted Brave links and a site 404 are named, the query stays out of the anti-bot error, and unparsable CSS is not printed to stderr.
- Regression — `src/main/services/webSearch/__tests__/WebSearchService.test.ts`: a recovered failure is logged without its URL, and a missing page is distinguished for the model while ingestion gets no invented content.
- Regression — `src/main/services/webSearch/providers/__tests__/ApiProviders.test.ts` and `packages/web-search/src/__tests__/protocols.test.ts`: Jina Reader's 404 is a failure and is sent to one host only.
