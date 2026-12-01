# Agent Note: Open Dialogist products inside Era, signed in

Status: implemented

English | [中文](2026-11-30-dialogist-products-in-app.zh.md)

## Problem

Organization product tiles and the links in Dialogist result cards opened in the system browser. A person who had signed Era in to Dialogist ID left the app to use a product, and relied on whatever session that browser happened to hold. Dialogist ID can hand the sign-in over to a client's own window: the client orders a one-time ticket with its access token and its window posts the ticket and a PKCE verifier, receiving an ordinary portal cookie. Older installations do not have the endpoint.

The shipped third-party mini apps also filled the Mini Apps page ahead of anything the organization or the user added.

## Decision

**A product is a transient mini app.** `useOpenDialogistProduct` opens it through the existing mini app tab mechanism under the id `dialogist-product-<product>`. Tiles, card links, the knowledge page's "Open in Atlas" buttons and links in agent replies share it; a link whose address belongs to a provisioned product goes to that address in the product's tab, and every other link behaves as before. A product's pages come from its entry in `products`: `atlas.base_url` is the API. All products sign in through Dialogist ID, so no `/dialogist.json` probe runs before opening.

**One partition, owned by Main.** All products share `persist:dialogist`, separate from other website mini apps. `DialogistWebSessionService` gates each attachment: the guest starts at `about:blank`, has no Node access, and keeps the shared webview preload. Main-frame navigations and redirects stay on the product, ID and portal origins from provisioning; everything else, popups included, goes to the system browser. Permissions are granted to those origins only. The tab has no address bar.

**Main navigates the guest.** The renderer only asks `dialogist.product.open` for a guest it owns. When the server advertises `web_session` on the issuer origin and the partition holds no handed-over session for this sign-in and organization, Main orders a ticket and loads the hand-over endpoint with the ticket and verifier in a POST body. They never reach the renderer, an address, history or a log. Hand-overs run one at a time, and later guests reuse the `dlg_sid` cookie.

**Every failure ends on the product.** No `web_session`, a refused ticket order or a hand-over answered without a redirect loads the address plainly, so the product shows its ordinary sign-in. `web_session_ticket_invalid` and `web_session_ended` get one new ticket (the latter after a token refresh); `web_session_not_allowed` is not asked again for that sign-in.

**Sign-in changes empty the partition.** Sign-in, sign-out, a refused refresh, an issuer change and an organization switch clear the partition and reload open product tabs at their start page, after provisioning for a new sign-in has arrived. Data reset clears it too.

**Shipped mini apps fold away.** Every app with a `presetMiniAppId`, and every builtin not yet installed, sits behind a "Standard apps" toggle that remembers its state; a search shows matches inside it. The user's own sites and packages stay in view.

## Alternatives considered

- Posting the ticket with `session.fetch` instead of a guest navigation would avoid the blank start page, but the server contract describes a window navigation.
- Pointing `<webview src>` at the product and replacing it from `will-attach-webview` hides the hand-over inside the attachment and cannot be repeated for a later address.
- Letting the renderer call `webview.loadURL` with `postData` would give the renderer the ticket and verifier.
- Reusing `persist:webview` would make sign-out either leave product sessions behind or erase every other website mini app's sign-in.
- A hand-over on every opened tab would open a new server session each time, while one cookie serves them all.

## Consequences

Product tabs are transient: they are not restored after a restart and cannot be pinned. A product page that sends the person to an identity provider outside the provisioned origins continues in the system browser, so such a federated login cannot be completed inside a tab. A session ended on the server while its cookie remains shows the product sign-in until the next app start or sign-in change.

`loadURL` settles on whatever load finishes first, so Main stops a running load before navigating; without that, a call made on the blank page's `dom-ready` resolved without navigating and a repeat spent two tickets. Electron sends the POST with `Origin: null` and `Sec-Fetch-Site: none`, and carries `X-Dialogist-Handoff: 1` along the redirects to the product.

## Verification

- Regression — `src/main/enterprise/dialogist/__tests__/DialogistWebSessionService.test.ts`: the ticket travels only in a POST body; fallbacks, retries and the single hand-over; navigation, permission and attachment limits; clearing on organization switch and sign-out.
- Regression — `src/renderer/components/MiniApp/__tests__/WebviewContainer.test.tsx`: a product guest attaches blank in its own partition and is navigated by Main.
- Regression — `src/renderer/pages/miniApps/__tests__/MiniAppsPage.test.tsx`: a product opens as a tab; shipped apps fold away and the state persists.
- Regression — `src/renderer/components/chat/messages/tools/mcp/dialogist/__tests__/DialogistCards.test.tsx` and `src/shared/data/presets/__tests__/dialogist.test.ts`: product addresses open the mini app, other links do not.
- Regression — `src/renderer/enterprise/atlas/__tests__/AtlasKnowledgePage.test.tsx`, `src/renderer/components/chat/messages/hooks/__tests__/useMessageLeafCapabilities.test.tsx` and `src/renderer/pages/agents/messages/__tests__/agentMessageListAdapter.test.tsx`: knowledge page buttons and links in replies, with or without tool calls, open the product's web pages.
