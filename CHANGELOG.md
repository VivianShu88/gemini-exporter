# Changelog

所有版本变更记录遵循以下规则：

## 版本号规则（Semantic Versioning 简化版）

```
v [主版本] . [功能版本] . [修复版本]
    1     .     1      .     0
```

| 位置 | 触发条件 | 示例 |
|---|---|---|
| 第 3 位（Patch） | **Bug 修复**：修复已有功能的问题，无新增功能 | `v1.1.0 → v1.1.1` |
| 第 2 位（Minor） | **新功能**：增加新功能或显著改善体验 | `v1.1.x → v1.2.0` |
| 第 1 位（Major） | **重大重构**：破坏性变更或架构级重写 | `v1.x.x → v2.0.0` |

> **规则**：升级高位版本时，低位归零。如新功能 `v1.1.3 → v1.2.0`（不是 v1.2.3）

---

## 需要同步修改的文件

每次改版本号，必须同步更新以下两个文件：

1. `popup.html` → `<div class="footer">v1.x.x</div>`
2. `manifest.json` → `"version": "1.x.x"`

---

## 版本历史

### v2.2.17 — 2026-02-27（体验边界管理）
**优化与妥协**
- 🛡️ **(Studio 导出)**：鉴于深层 DOM 探测对系统渲染性能和稳定性的破坏，在 Studio 面板列表页**彻底隐藏**了“演示文稿”与“数据表格”类型的悬浮飞机图标。用户仍可在点开详情页后安全地使用头部按钮进行导出。

### v2.2.16 — 2026-02-27（时序死锁核心修复）
**修复**
- 🚀 **(核心 Bug 重构)**：彻底查明并修复了列表导出一再出现“空内容”的 Bug。根因分析为弹出层提早渲染导致底层 Angular 框架取消了对卡片的生命周期挂载。通过“时序倒置”（先触发模拟点击渲染->提取正文->等待齐备后再显示弹出选择器）完美解决了前端异步焦点截断问题。

### v2.0.1 — NotebookLM 深度整合体验升级
**功能与 UI 进化**
- ✨ **方案 A 极致沉浸重构**：完全摒弃突兀的右上角全局悬浮面板。通过强大的跨 DOM 层级嗅探与 `MutationObserver`，现已成功将【导出 Markdown】和【添加到 Notebook】双魔法按钮，直接无感注入于 NotebookLM 每一条极其隐秘的“保存到笔记”原生动作条右侧。
- 🎨 **Google Material Design 拟态视觉**：剥离粗暴的背景色块，全案采用原生级别的高阶 SVG 矢量图标绘制，配合极简纯色文字与悬浮灰色遮罩，与 Google 扁平极简基因浑然一体。

### v1.6.0 — 全场景流转协议 (NotebookLM 支持)
**新增功能**
- ✨ **方案 C：局部精准选段流转**：新增全局右键菜单支持。划选 Gemini 或 NotebookLM 页面内的高光发言，可一键 [下载为 Markdown] 或直接 [发送至远端 Notebook]。
- ✨ **方案 A：NotebookLM 全量防弹面板**：突破 Google 原生 DOM 的“高侵入性陷阱”，在 NotebookLM 右上角成功挂载防弹级悬浮面板。一键实现全页问答的长文解析导出与跨库流转。
- 🔧 底层新增 `notebooklm-inject.js` 前端拦截器与统一右键调度中心。

### v1.5.4 — 2026-02-23（架构解耦与极简 UI）

**UI 与防错改进**
- 🔧 **剥离 Panel 的错误暗示**：明确废除网页内悬浮 Panel 面板的“子目录保留属性”。原因是：注入页面的 DOM 没有完整扩展权限，既无法跨越权限下载，又因 `The message port closed` 的底层缺陷无法交由 Background 代理。
- 🔧 **文案变更**：将 Panel 上的输入框文案彻底简化并更名为 `Notebook 名称`，明示“用于作为新建 NotebookLM 的默认名称”，不再提示可用于下载路径。
- 🛡️ **固化 MD 绝对兜底路线**：在网页内的 Panel 点击“导出 Markdown”，将执行不依赖任何跨上下文进程的**纯本地前端极速 Blob 下载**，绝对不触发死机（代价为强制下载到用户设定的浏览器根目录中）。

### v1.5.3 — 2026-02-23（架构解耦与防呆）

**终极修复**
- 🚀 **推翻强制统一，解耦双核架构**：发现 `The message port closed` 的最终元凶是对 Background 长文本通信的底层卡死，且回退到 `Blob` 的 `a.download` 机制由于 HTML 规范导致物理上无法保存路径。
- ✅ **恢复 Popup 特权通道**：取消 Popup 的 Background 委派制，重新让 Popup 内部拥有本地 `Blob URL` 生成权并直连 `chrome.downloads`。这实现了绝对稳定且支持子目录的零副作用导出，与 Panel 的运行通道完美隔离。

### v1.5.2 — 2026-02-23（极强健固下载逻辑）

**高级修复**
- 🛡️ 彻底重写 background 下载：舍弃 async/await，使用同步 try-catch 和回调模式，根治「The message port closed」超时/被拦截错误
- 🛡️ 增强文件名非法字符清洗（过滤了可能导致 Chrome Download API 拒绝下载的全宽/半宽冒号等特殊字符，但完美保留子目录 `/` 功能）

### v1.5.1 — 2026-02-23（Bug 修复）

**修复**
- 📌 修复核心导出函数作用域错误（`coreExportMarkdown`/`coreExportNLM` 移到文件级作用域）
- 📌 修复 Popup 按钮导出提示"请刷新页面"的问题
- 📌 修复 Blob 兜底下载文件名错误包含子目录名
- 📌 修复 Background `chrome.downloads.download` 回调丢失（改为 callback + Promise 包装）

### v1.5.0 — 2026-02-23（架构优化）

**新功能 / 重构**
- ✨ 统一 Popup 和 Panel 的导出逻辑，消除重复代码
- ✨ 提取 `coreExportMarkdown` / `coreExportNLM` 核心函数
- ✨ Popup 改为纯委托模式，所有导出操作由 content script 统一执行
- 📌 一处修改，两处（Popup + Panel）同时生效

### v1.4.2 — 2026-02-23（Bug 修复）

**修复**
- 📌 修复首页（无对话）时不应显示 GeminiExport 按钮的问题
- 📌 修复 Markdown 导出未下载到设定子目录的问题（Background Service Worker 生命周期导致回调丢失）
- 📌 修复 NotebookLM 去重失败的问题（RPC 响应结构变化导致标题解析为 UUID）
- 📌 修复面板导出 handler 无 try-catch 保护导致崩溃卡死的问题
- 📌 添加 onInstalled 自动注入机制，插件更新后无需手动刷新页面

### v1.4.0 — 2026-02-23（新功能）

**新功能**
- ✨ 在 Gemini 对话顶栏注入「🎵 NotebookLM」按钮和下拉菜单
- ✨ 下拉菜单三选项：Create New Notebook / Use Existing Notebook / Download as Text
- ✨ 新增 `background.js`：服务工作者，协调 Gemini 与 NotebookLM 标签页通信
- ✨ 新增 `notebooklm-content.js`：在 notebooklm.google.com 域名内执行 RPC，创建 Notebook 并导入文本 Source
- ✨ 弹窗改为纯设置面板（移除导出按钮）
- 📌 新增权限：`tabs`、`background` 服务工作者、`notebooklm.google.com` host permission

---

### v1.3.1 — 2026-02-22（Bug 修复）

**修复**
- 📌 下载子目录输入框默认值改为 `GeminiChats`（原来首次打开为空）

---

### v1.3.0 — 2026-02-22（新功能）

**新功能**
- ✨ 支持配置下载子目录：弹窗新增"下载子目录"设置，输入相对路径（如 `GeminiChats`），文件将保存到 `[Chrome下载目录]/GeminiChats/文件名.md`
- ✨ Markdown 导出底层改用 `chrome.downloads` API，替代原来的 `<a>` 标签点击方式
- ✨ `manifest.json` 新增 `downloads` 和 `storage` 权限

---

### v1.2.0 — 2026-02-22（新功能）

**新功能**
- ✨ 弹窗新增当前对话标题展示（popup 打开时动态查询 content script）
- ✨ 移除"包含思考过程"复选框（精简 UI）
- ✨ Markdown 导出格式优化：角色标签改为 `## 👤 User` / `## 🤖 Gemini` H2 标题，彻底解决与 AI 内容中 `---` 分割线混淆的问题

---

### v1.1.0 — 2026-02-22（Bug 修复批次）

**修复**
- 📌 PDF 导出：改用 `extractChat()` 重建 HTML 打印覆盖层，彻底解决 Shadow DOM 无法克隆导致的空白 PDF 问题
- 📌 Markdown 导出：用户消息按 `parentElement`（`div.query-text`）分组，修复多行消息被拆成多条的问题
- 📌 Markdown 导出：AI 回复选择器只匹配 `<message-content>` 标签，移除导致双重命中的 `model-response-text` 类匹配
- 📌 文件名：改用 `a[aria-current="true"] .conversation-title` DOM 选择器获取对话标题，解决 `document.title = "Google Gemini"` 时文件名错误的问题

---

### v1.0.0 — 2026-02-22（初始版本）

**功能**
- ✅ 导出 Markdown：提取对话内容，使用 Turndown 库转换 HTML → Markdown
- ✅ 导出 PDF：CSS 打印覆盖层策略，隐藏侧边栏和输入框
- ✅ 包含/排除思考过程（Thinking Process）开关
- ✅ 自动以对话名称命名导出文件
