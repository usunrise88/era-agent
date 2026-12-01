# Agent Note: Era Agent sends nothing to Cherry Studio and saves error reports as files

Status: implemented

English | [中文](2026-12-01-era-agent-privacy-and-error-report.zh.md)

## Problem

Era inherited Cherry Studio's online services: usage analytics to `analytics.cherry-ai.com` and PostHog, Sentry crash reports, diagnostic upload to `api.cherry-ai.com`, announcement polling, and a data collection consent that was on by default. The updater cache folder was shared with Cherry Studio. Era has nowhere to receive reports, and the diagnostic archive copied logs, traces and chat records without removing secrets.

## Decision

**One brand feature switches Cherry's services off at each sender.** `features.cherryServices` is false for Era. Data collection consent is never given, so analytics stays inactive; Sentry is not initialized in main or renderer; the announcement service is conditional; the report upload client refuses to run; the doctor does not probe Cherry hosts; the support agent loses the `issue-reporter` skill. Saved preferences are not rewritten or consulted. Consent, the statistics switch and the client ID row are not shown. AI error diagnosis no longer depends on the consent preference, because it only calls the user's own model on a click.

**Reports are files.** Every report entry point opens one window that lists the archive's contents and saves it where the user chooses. Nothing is sent. Chat records and traces, which hold message texts, are off by default; without them, request and answer bodies are also dropped from log metadata. The archive adds settings without secrets, the build type and the update channel.

**Redaction runs on everything that enters the archive.** Configured secrets are removed as literals, secret-named keys and header maps by structure, and known token shapes by pattern. It applies to both brands.

**A source inventory guards merges.** `scripts/__tests__/era-vendor-hosts.test.ts` fails when a new file names a Cherry or analytics host; the `eraVendorServices` tests fail when a gate is dropped.

## Alternatives considered

- Removing the services' code would make every upstream merge conflict; the brand profile already carries such differences.
- Turning the default preference off would not stop installs that saved it on.
- Blocking Cherry hosts at the network layer would miss Node `fetch`, used by PostHog, and would silently break the user-initiated skill catalog.
- Renaming the package to move the updater cache would also change names derived from it; overriding the one getter does not.
- Pattern redaction alone cannot recognize a provider key with no known shape.

## Consequences

- Upstream tests of these services run under the Cherry brand.
- Redaction is best effort: a secret that is not configured in the app, has no known shape and sits beside no telling name stays. Logs keep paths, server addresses and parts of error messages.
- Requests a function needs are unchanged: the model catalog from Cherry Studio's repository on GitHub or GitCode, the egress country lookup at ipinfo.io with the token upstream ships, the skill catalog at `skills.cherryin.ai`, and model or runtime downloads from `CherryHQ` repositories.
- Notifications that Cherry announced to an earlier version are hidden until they expire.

## Verification

- Guard — `src/main/services/__tests__/eraVendorServices.test.ts` and `src/renderer/services/__tests__/eraVendorServices.test.ts`: with consent saved, no analytics client, no Sentry, no announcements, no upload; the analytics case has a Cherry-brand control.
- Guard — `scripts/__tests__/era-vendor-hosts.test.ts`: the reviewed list of files naming such hosts.
- Regression — `src/main/services/diagnostics/__tests__/reportSecrets.test.ts`: invented secrets in logs, traces, chat records, settings and the description.
- Regression — `src/renderer/components/feedback/__tests__/ErrorReport.test.tsx`: defaults, the chat warning, saving and showing the file.
- Regression — `scripts/__tests__/era-release.test.ts`: the updater cache folder name.
- The Windows installer, the portable build and the 0.4.1 update path have not been exercised on Windows.
