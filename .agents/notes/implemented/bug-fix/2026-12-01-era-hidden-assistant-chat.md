# Agent Note: Close every way into the assistant chat that Era does not have

Status: implemented

English | [中文](2026-12-01-era-hidden-assistant-chat.zh.md)

## Problem

Era declares `features.chatWorkspace: false`, but only the sidebar and the launchpad read it. The first tab was still `/app/chat`, so a new user's first screen was the removed assistant chat, and saved tabs, global search, notifications, the archive and links led back to it.

## Decision

**The feature flag decides, never the brand id.**

**One guard, then the entries.** The `/app/chat` route redirects to `/app/agents`, so a link nobody removed still cannot open the section. The first tab is Agents. Saved unpinned chat tabs become one Agents tab and each saved chat pin becomes an Agents pin; the chat's title and avatar are dropped. Main answers a request to focus an assistant conversation by opening Agents.

**Remove what only leads there.** Global search drops topics and assistants; assistant and topic sidebar shortcuts are hidden but stay stored; cards lose their way into a chat; a restored topic offers no jump; ChatGPT and Claude import, which write into the section, are hidden.

**Keep what an upgraded profile already uses.** Archive categories appear only while something of theirs is archived. The quick assistant, a selection action and a prompt binding show an Assistant only where one is already chosen.

**No chat data is touched.**

## Alternatives considered

- Removing the entries without a route guard: any missed link, deep link or stored URL opens the section again.
- Converting assistant chats into agent sessions: a data conversion nobody asked for, hard to reverse.
- Deleting or not seeding assistant data: irreversible, and the data costs nothing while unseen.

## Consequences

Assistant conversations from earlier releases stay in the database and its backups, but Era offers no page to read them. The default Assistant is still seeded. The agent tool that creates an Assistant is still offered, and its card has no way to open the result. A Cherry build behaves as before.

## Verification

- Regression — `src/renderer/components/layout/__tests__/TabsProvider.persist.test.tsx`: saved chat tabs become Agents tabs only in a build without the section.
- Regression — `src/renderer/routes/app/__tests__/conversation-entry.test.ts`: every form of a chat entry redirects to Agents.
- Regression — `src/main/services/__tests__/ConversationNavigationService.test.ts`: an assistant conversation target opens Agents.
- Regression — `src/renderer/windows/main/__tests__/MainApp.test.tsx`: the start tab follows the flag, not the sidebar order.
- Regression — `src/renderer/utils/__tests__/sidebarShortcuts.test.ts` and `src/renderer/components/GlobalSearch/__tests__/globalSearchGroups.test.ts`: shortcuts and search leave the section out without dropping stored items.
