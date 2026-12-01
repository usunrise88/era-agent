# Agent Note：在 Era 内以已登录状态打开 Dialogist 产品

Status: implemented

[English](2026-11-30-dialogist-products-in-app.md) | 中文

## 问题

组织的产品磁贴以及 Dialogist 结果卡片中的链接此前都在系统浏览器中打开。用户虽然已让 Era 登录 Dialogist ID，使用产品时仍要离开应用，并依赖该浏览器恰好持有的会话。Dialogist ID 可以把登录状态交给客户端自己的窗口：客户端用访问令牌申请一次性票据，窗口提交票据和 PKCE verifier，换得普通的门户 cookie。旧版安装没有这个端点。

随应用提供的第三方小程序还占据了小程序页面，排在组织和用户自己添加的内容之前。

## 决策

**产品是临时小程序。** `useOpenDialogistProduct` 通过现有的小程序标签页机制打开它，id 为 `dialogist-product-<product>`。磁贴、卡片链接、知识库页面的“在 Atlas 中打开”按钮以及智能体回复中的链接共用它；地址属于已下发产品的链接会在该产品的标签页中打开此地址，其他链接行为不变。产品的页面地址取自 `products` 中的对应条目：`atlas.base_url` 是 API 地址。所有产品都通过 Dialogist ID 登录，因此打开前不再探测 `/dialogist.json`。

**一个分区，由主进程管理。** 所有产品共享 `persist:dialogist`，与其他网站小程序分开。`DialogistWebSessionService` 把关每次挂载：guest 从 `about:blank` 开始，没有 Node 访问权限，保留共享的 webview preload。主框架的导航和重定向只能停留在下发的产品、ID 和门户来源上；其余内容（包括弹窗）交给系统浏览器。权限只授予这些来源。该标签页没有地址栏。

**由主进程导航 guest。** 渲染进程只能为自己拥有的 guest 请求 `dialogist.product.open`。当服务器在 issuer 来源上声明 `web_session`，且分区中没有针对当前登录和组织的交接会话时，主进程申请票据，并以 POST 请求体携带票据和 verifier 加载交接端点。它们不会进入渲染进程、地址、历史记录或日志。交接串行执行，后续 guest 复用 `dlg_sid` cookie。

**任何失败都停在产品上。** 没有 `web_session`、申请票据被拒、或交接请求未以重定向应答时，直接加载地址，由产品显示自己的普通登录页。`web_session_ticket_invalid` 和 `web_session_ended` 各换一次新票据（后者先刷新令牌）；收到 `web_session_not_allowed` 后，本次登录内不再请求。

**登录状态变化会清空分区。** 登录、退出、刷新被拒、更换 issuer 和切换组织都会清空分区，并让已打开的产品标签页回到起始页；新登录会等 provisioning 到达后再重新加载。数据重置也会清空它。

**随应用提供的小程序收起。** 所有带 `presetMiniAppId` 的应用和尚未安装的内置应用都收在“标准应用”开关之后，开关状态会被记住；搜索会显示其中的匹配项。用户自己添加的网站和安装包保持可见。

## 考虑过的替代方案

- 用 `session.fetch` 提交票据而不导航 guest，可以省去空白起始页，但服务器契约描述的是窗口导航。
- 让 `<webview src>` 指向产品、再在 `will-attach-webview` 中替换，会把交接藏在挂载过程里，且无法为之后的地址重复执行。
- 让渲染进程用带 `postData` 的 `webview.loadURL`，会把票据和 verifier 交给渲染进程。
- 复用 `persist:webview` 会导致退出时要么留下产品会话，要么清掉所有其他网站小程序的登录。
- 每打开一个标签页就交接一次，会每次都新建服务器会话，而一个 cookie 就足以服务所有标签页。

## 影响

产品标签页是临时的：重启后不恢复，也不能固定。若产品页面把用户带到下发来源之外的身份提供方，流程会在系统浏览器中继续，因此这种联合登录无法在标签页内完成。如果服务器端会话已结束而 cookie 仍在，产品会显示登录页，直到下次启动应用或登录状态变化。

`loadURL` 会在最先完成的加载上结束，因此主进程导航前先停止正在进行的加载；否则在空白页 `dom-ready` 时发起的调用没有导航就已完成，重试还会消耗两张票据。Electron 发送该 POST 时带 `Origin: null` 和 `Sec-Fetch-Site: none`，并把 `X-Dialogist-Handoff: 1` 沿重定向带到产品。

## 验证

- Regression — `src/main/enterprise/dialogist/__tests__/DialogistWebSessionService.test.ts`：票据只在 POST 请求体中传输；回退、重试和单次交接；导航、权限和挂载限制；切换组织和退出时清空分区。
- Regression — `src/renderer/components/MiniApp/__tests__/WebviewContainer.test.tsx`：产品 guest 以空白页挂载到独立分区，并由主进程导航。
- Regression — `src/renderer/pages/miniApps/__tests__/MiniAppsPage.test.tsx`：产品以标签页打开；随应用提供的应用收起且状态保留。
- Regression — `src/renderer/components/chat/messages/tools/mcp/dialogist/__tests__/DialogistCards.test.tsx` 与 `src/shared/data/presets/__tests__/dialogist.test.ts`：产品地址打开小程序，其他链接不会。
- Regression — `src/renderer/enterprise/atlas/__tests__/AtlasKnowledgePage.test.tsx`、`src/renderer/components/chat/messages/hooks/__tests__/useMessageLeafCapabilities.test.tsx` 与 `src/renderer/pages/agents/messages/__tests__/agentMessageListAdapter.test.tsx`：知识库页面按钮以及回复中的链接（无论是否调用过工具）都打开产品的网页。
