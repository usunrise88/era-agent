# Agent Note: 头像使用整套 Iconoir 线性图标，支持英语和俄语搜索

Status: implemented

[English](2026-11-30-avatar-icon-set-and-search.md) | 中文

## Problem

头像选择器只提供 72 个图标：风格合适，但数量太少。也只有这 72 个能被绘制；其他任何 `iconoir:` 令牌都退回到同一个图标，还有多处界面直接把令牌当文本显示。

## Decision

**按分类浏览六百多个，搜索覆盖全部 1383 个。** `iconCatalog.ts` 列出按分类展示的图标，不含表情面孔和品牌标志。搜索查询覆盖所有线性图标。填充图标会破坏风格，因此不收录。

**所有分类一目了然。** 筛选器是两行图标按钮，悬停显示名称，当前分类的名称显示在网格上方。可滚动的单行文字标签只能显示十八个中的五个。

**俄语关键词是一个数据文件。** `iconKeywords.json` 为每个图标保存关键词，手工维护。当某个图标没有俄语关键词，或某条记录对应不到图标时测试会失败，因此 Iconoir 升级不会被忽略。搜索会去掉俄语单词的词尾，并且只对拉丁字母查询做词内匹配。

**整套图标是一个按需加载的代码块。** 之前发布的 72 个图标仍在启动包中，现有头像的外观不变。其余图标都在 `iconoirRegistry.ts` 中，约 2.2 MB，在打开选择器或首次显示 72 个之外的头像时加载。未知的 slug 绘制为 `Sparks`。

**无法绘制的地方不打印令牌。** Markdown 导出和手机端的智能体列表改用通用表情符号。

## Alternatives considered

- 每个图标一个代码块（对包内文件使用 `import.meta.glob`）可让已保存的头像只加载约 2 KB。做过之后放弃：滚动选择器时图标要 50–200 毫秒后才出现，启动依赖图多拆出约 80 个文件，而且依赖该包的内部目录结构。
- 把所有可浏览图标打进启动包，会让每个用户多加载约 1 MB。
- 运行时用词典拼出关键词可让数据更小，但某个图标的错误结果无法就地修正。

## Consequences

- 头像在 72 个之外的用户，每个窗口多一次后台加载，在构建服务器上约 0.1 秒。
- Iconoir 升级带来的新图标需要先补关键词，测试才能通过。
- 划词助手的胶囊窗口现在会加载头像渲染器，约 130 KB。
- 手机客户端对图标头像显示通用表情符号。

## Verification

- Regression — `src/renderer/components/Avatar/__tests__/AvatarGlyph.test.tsx`：任意线性图标令牌绘制对应图标，未知令牌绘制替代图标，72 个图标在整套图标中外观一致。
- Regression — `src/renderer/components/EmojiPicker/__tests__/iconSearch.test.ts`：俄语和英语查询覆盖整套图标，关键词与分类目录的完整性。
- Regression — `src/renderer/components/EmojiPicker/__tests__/EmojiPicker.test.tsx`：分类、在分类内搜索、最近使用的图标。
- Regression — 全局搜索、胶囊列表、Markdown 导出和手机端智能体列表各有一个图标头像用例。
