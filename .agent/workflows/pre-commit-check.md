---
description: 代码修改后、通知用户测试前的强制自检流程
---

# 强制自检流程（Pre-Commit Check）

> [!CAUTION]
> **触发条件**：每次修改 `content.js` / `popup.js` / `background.js` / `notebooklm-content.js` 后。
> **必须在 `notify_user` 之前完成全部检查**，不得跳过。

## 1. 语法检查

```bash
node -c content.js && node -c popup.js && node -c background.js && node -c notebooklm-content.js
```

## 2. 作用域链验证

逐一检查每个**被修改或新增的函数**：

- [ ] 该函数定义在哪个作用域？（文件级 / `buildPanel` 内 / `onMessage` 回调内）
- [ ] 所有**调用方**是否在同一作用域或父作用域中？
- [ ] 跨上下文调用（popup → content → background）是否通过 `sendMessage` 进行？

**Chrome 扩展上下文隔离规则**：
| 上下文 | 能直接调用 | 不能直接调用 |
|---|---|---|
| popup.js | popup 自身函数 | content.js / background.js 的函数 |
| content.js | content 自身函数 | popup.js / background.js 的函数 |
| background.js | background 自身函数 | content.js / popup.js 的函数 |

**跨上下文通信必须通过**：
- popup → content：`chrome.tabs.sendMessage`
- content → background：`chrome.runtime.sendMessage`
- background → content：`chrome.tabs.sendMessage`

## 3. 端到端调用链追踪

对每一个**用户可见的功能按钮**，从 UI 点击开始，追踪到最终结果：

```
[按钮点击] → [事件处理函数] → [核心函数] → [sendMessage] → [onMessage 匹配] → [处理逻辑] → [sendResponse] → [回调] → [UI 更新]
```

必须逐行确认：
- [ ] `sendMessage` 的 `action` 字符串与 `onMessage` 的 `if (req.action === '...')` 完全一致
- [ ] `sendMessage` 传递的参数名与接收方读取的参数名一致
- [ ] 异步路径中 `return true` 正确放置（保持消息端口开放）
- [ ] `sendResponse` 在所有代码路径中都会被调用（包括错误路径）
- [ ] 回调函数检查 `chrome.runtime.lastError` 后的处理逻辑正确

## 4. 回归检查

修改一个功能时，列出所有**共享同一函数**的入口：

- [ ] Popup "导出 Markdown" 按钮
- [ ] Panel "导出 Markdown" 按钮
- [ ] Popup "导出到 NotebookLM" 按钮
- [ ] Panel "导出到 NotebookLM" 按钮

确认修改不会影响其他入口的功能。

## 5. 常见陷阱清单

在提交前逐一排除：

- [ ] **作用域泄漏**：函数是否定义在正确位置？（不在嵌套函数内部而外部要调用）
- [ ] **Blob 文件名**：`a.download` 只设文件名，不含路径分隔符
- [ ] **子目录下载**：必须通过 background `chrome.downloads.download` 实现
- [ ] **Service Worker 生命周期**：`chrome.downloads.download` 必须用 callback+Promise 包装，不能直接 `await`
- [ ] **DOM 时序**：NotebookLM 页面 DOM 元素可能延迟渲染，需重试机制
- [ ] **重复注入保护**：`__GE_CONTENT_LOADED` / `__GE_NLM_LOADED` 标志位完整
