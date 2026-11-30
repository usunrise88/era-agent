# Agent Note: 像浏览器一样访问 Open WebSearch 的搜索引擎

Status: implemented

[English](2026-11-30-open-websearch-engine-requests.md) | 中文

## Problem

内置的 `open-websearch` 提供方只能回答很少的搜索，甚至完全无法回答，随后由备用提供方悄悄接手。各搜索引擎是在 utility 进程里用 axios 经 Node 的 HTTP 栈抓取的。在真实网络上实测，每个默认引擎都把这个客户端当作机器人：Bing 返回 200，但结果页内容无关或为空；Brave 返回 429；DuckDuckGo 返回人机验证页。Bing 要给出相关结果需要同时满足三个条件：Chromium 的网络栈、`Referer`、以及它自己的 Cookie。缺少任何一个，无关页面就会重新出现，而无关页面在代码看来是成功。

这之后还藏着两个问题。只要备用提供方挽回了某个输入，原提供方失败的原因就从不写入日志。站点本身返回 404 的 URL 被报告为提供方故障，而 Jina Reader 把站点的错误页当作页面内容返回。

## Decision

发往受信任固定主机（各搜索引擎和 GitHub README 主机）的请求，改为以 axios 的 fetch 适配器使用 Electron 的 `net.fetch`。Chromium 会自行为这些请求应用应用代理，因此搜索不再解析和传递代理 URL。Bing 请求携带 `Referer`，原生跟随重定向，并且每个 utility 进程在首次搜索前访问一次 Bing 首页，以填充内存中的 Cookie。Bing 的图片和视频查看器链接不算作结果。

任意 URL 的页面抓取仍使用 Node 网络栈和请求过滤代理。

`WebSearchService` 记录每个提供方的失败原因，其中的 URL 会被抹去。站点返回的 404 或 410 是 `WebPageNotFoundError`：备用链路照常执行；如果没有任何抓取方拿到页面，模型会被告知该页面不存在；在部分成功的批次中，缺失的 URL 以 "Page not found" 条目出现。Jina Reader 自己报告的 404 或 410 视为失败，且不会在它的第二个主机上重试。

## Alternatives considered

- 任意页面也改用 `net.fetch`，能多通过少数站点的机器人检查，但 Electron 没有按请求的 DNS lookup 钩子，`net.fetch` 也无法把重定向交还给调用方，因此无法在连接层面强制执行私有地址检查。
- 用隐藏的 `BrowserWindow` 渲染结果页可以执行引擎的脚本。代价是每次搜索都要管理一个窗口的生命周期，而且在实测环境中 DuckDuckGo 仍然要求验证。
- 解码 Brave 加密的 `/go/v1/` 结果链接，意味着逆向一项专门用于阻止抓取的措施。Brave 保留在引擎列表中，现在会说明为何没有结果。
- 在第一个 404 处终止备用链路，会改变哪些 URL 被发给外部阅读服务。这是另一个产品决策。
- 通过文本判断结果是否无关的方案被否决：任何跨多种语言的相关性启发式都会同时丢掉有效结果。

## Consequences

搜索依赖三个第三方目前对该客户端的处理方式，任何一方都可能不经通知地改变。实际上默认引擎列表主要靠 Bing 支撑：Brave 加密链接，DuckDuckGo 在部分网络上要求验证。新增的警告日志行用于在下一次故障时指出原因。utility 进程启动后的首次搜索会多发一个请求。引擎请求现在遵循原代理实现会忽略的代理协议和 PAC 规则。

## Verification

- Regression — `src/main/services/webSearch/openWebSearch/__tests__/openWebSearch.test.ts`：Bing 经 `net.fetch` 携带 `Referer` 访问且先获取 Cookie，跳过查看器链接，指明 Brave 加密链接与站点 404，反机器人错误中不含查询词，无法解析的 CSS 不会打印到 stderr。
- Regression — `src/main/services/webSearch/__tests__/WebSearchService.test.ts`：被挽回的失败会记录日志且不含其 URL；缺失页面对模型可区分，而导入流程不会得到虚构内容。
- Regression — `src/main/services/webSearch/providers/__tests__/ApiProviders.test.ts` 与 `packages/web-search/src/__tests__/protocols.test.ts`：Jina Reader 的 404 视为失败，且只发往一个主机。
