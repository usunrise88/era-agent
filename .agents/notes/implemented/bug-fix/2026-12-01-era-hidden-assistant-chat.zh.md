# Agent Note: 堵住 Era 中并不存在的助手聊天的所有入口

Status: implemented

[English](2026-12-01-era-hidden-assistant-chat.md) | 中文

## 问题

Era 声明了 `features.chatWorkspace: false`，但只有侧边栏和启动台读取它。首个标签页仍是 `/app/chat`，因此新用户看到的第一个界面就是已移除的助手聊天，而已保存的标签页、全局搜索、通知、归档和链接也会把人带回去。

## 决策

**由功能开关决定，而不是品牌 id。**

**先设一道关卡，再处理各个入口。** `/app/chat` 路由重定向到 `/app/agents`，因此即使有遗漏的链接也无法打开该区域。首个标签页是智能体。已保存的未固定聊天标签页合并为一个智能体标签页，每个固定的聊天标签页变为智能体固定标签页；聊天的标题和头像一并丢弃。主进程收到聚焦助手会话的请求时打开智能体。

**移除只通向该区域的内容。** 全局搜索不再包含话题和助手；助手与话题的侧边栏快捷方式隐藏但仍保存；卡片不再提供进入聊天的方式；恢复话题后不再提供跳转；写入该区域的 ChatGPT 和 Claude 导入被隐藏。

**保留升级后的配置已经在用的内容。** 归档分类仅在其中确有归档项时出现。快捷助手、划词动作和提示词绑定仅在已经选用了某个助手时显示它。

**不改动任何聊天数据。**

## 考虑过的替代方案

- 只移除入口而不加路由关卡：任何遗漏的链接、深层链接或已存地址都会重新打开该区域。
- 把助手聊天转换为智能体会话：没有人要求的数据转换，且难以撤销。
- 删除或不再预置助手数据：不可撤销，而且看不见的数据没有代价。

## 影响

早期版本的助手会话保留在数据库及其备份中，但 Era 不提供查看它们的页面。默认助手仍会预置。创建助手的智能体工具仍然提供，其卡片没有打开结果的方式。Cherry 构建的行为不变。

## 验证

- Regression — `src/renderer/components/layout/__tests__/TabsProvider.persist.test.tsx`：仅在没有该区域的构建中，已保存的聊天标签页变为智能体标签页。
- Regression — `src/renderer/routes/app/__tests__/conversation-entry.test.ts`：任何形式的聊天入口都重定向到智能体。
- Regression — `src/main/services/__tests__/ConversationNavigationService.test.ts`：助手会话目标打开智能体。
- Regression — `src/renderer/windows/main/__tests__/MainApp.test.tsx`：起始标签页取决于开关，而不是侧边栏顺序。
- Regression — `src/renderer/utils/__tests__/sidebarShortcuts.test.ts` 与 `src/renderer/components/GlobalSearch/__tests__/globalSearchGroups.test.ts`：快捷方式和搜索排除该区域，且不丢弃已存项。
