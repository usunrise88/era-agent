# Agent Note: The whole outline Iconoir set for avatars, with search in English and Russian

Status: implemented

English | [中文](2026-11-30-avatar-icon-set-and-search.zh.md)

## Problem

The avatar picker offered 72 icons: a matching style, but too few. Only those 72 could be drawn; any other `iconoir:` token fell back to one icon, and several surfaces printed the token itself as text.

## Decision

**Browse some six hundred, search all 1383.** `iconCatalog.ts` lists the icons shown by category, without emoji faces or brand logos. A query searches every outline icon. Filled icons are left out because they break the style.

**Every category is in sight.** The filter is two rows of icon buttons with names on hover, and the open category is named above the grid. A scrolling row of text chips showed five of eighteen.

**Russian keywords are a data file.** `iconKeywords.json` holds keywords for every icon and is edited by hand. A test fails when an icon has no Russian keyword or an entry names no icon, so an Iconoir upgrade cannot pass unnoticed. Search drops the ending of a Russian word, and matches inside a word only for Latin queries.

**The full set is one lazy chunk.** The 72 icons shipped before stay in the startup bundle, so existing avatars draw as they did. Everything else is in `iconoirRegistry.ts`, about 2.2 MB, loaded when the picker opens or when an avatar outside the 72 is first shown. An unknown slug draws `Sparks`.

**Where nothing can be drawn, no token is printed.** Markdown export and the phone's agent list use a generic emoji instead.

## Alternatives considered

- One chunk per icon (`import.meta.glob` over the package's files) makes a saved avatar load about 2 KB. It was built and dropped: icons appeared 50–200 ms after scrolling the picker, the startup graph split into some 80 more files, and it depends on the package's internal layout.
- Bundling all browsable icons at startup would add about 1 MB for everyone.
- Composing keywords at runtime from a word dictionary keeps the data smaller, but a wrong result for one icon could not be corrected where it is.

## Consequences

- A user whose avatar is outside the 72 pays one background load per window, around 0.1 s on the build server.
- New icons in an Iconoir upgrade need keywords before tests pass.
- The selection capsule window now loads the avatar renderer, some 130 KB.
- Phone clients show a generic emoji for icon avatars.

## Verification

- Regression — `src/renderer/components/Avatar/__tests__/AvatarGlyph.test.tsx`: any outline token draws its own icon, unknown tokens draw the replacement, the 72 look the same in the full set.
- Regression — `src/renderer/components/EmojiPicker/__tests__/iconSearch.test.ts`: Russian and English queries over the whole set, keyword and catalogue integrity.
- Regression — `src/renderer/components/EmojiPicker/__tests__/EmojiPicker.test.tsx`: categories, search from inside a category, recent icons.
- Regression — global search, the capsule stack, Markdown export and the phone's agent list each have a case for an icon avatar.
