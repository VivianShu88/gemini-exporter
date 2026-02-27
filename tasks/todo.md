# 待办事项列表

## 当前冲刺：修复 UI 和 NotebookLM 集成

- [x] **分析根本原因**：Gemini UI 因过度清理而丢失；NotebookLM 因 RPC 版本/结构变更而失败。
- [x] **恢复 Gemini UI**：在 `content.js` 中注入悬浮的“导出”按钮。
- [x] **修复 NotebookLM RPC**：使用新的正则和回退版本更新 `getNLM_BL`。
- [x] **增强 NotebookLM 解析**：实现 `deepFindUUIDs` 以从易变的 RPC 响应中稳健地提取 ID。
- [x] **调试日志**：为 `listNotebooks` 和 `createNotebook` 添加详细日志以供未来故障排除。
- [x] **修复 Notebook 切换 Bug**：移除 `retryInNewTab` 逻辑，允许跨 Notebook RPC 查找和创建。
- [ ] **验证修复**：用户在浏览器中验证（需要手动测试，因为我无法运行浏览器）。

## 增强功能：NotebookLM 内部流转 (Studio Panel)

- [x] **UI 注入 (Studio Panel)**：监听并识别右侧 Studio 面板中的卡片（Note 卡片、Saved Response 卡片、InfoGraphic 卡片）。
- [ ] **内容提取与转换策略**：
    - [ ] **文本类 (Note/Report/Chat)**：直接提取正文 Markdown。
    - [ ] **数据表格 (Table)**：解析 DOM 表格结构，转换为 Markdown Table。
    - [ ] **演示文稿 (PPT)**：遍历 Slide 容器，提取每页标题与要点，拼接为大纲文本。
    - [ ] **信息图 (Chart)**：仅提取图表标题与分析结论文本，并添加 `[图表未能导出]` 占位符。
    - [ ] **多媒体 (Audio/Video)**：识别类型并禁用流转按钮（或显示不支持提示）。
- [x] **操作按钮**：在卡片右上角注入“添加到 Notebook”按钮，并根据类型自动添加标题前缀。
- [x] **提速优化**：实现笔记本列表的前端缓存及加载骨架屏机制。
- [ ] **重磅特性：导出前二次确认与重命名 (Review & Rename) Popover**：
    - [ ] **UI 改造**：升级现有的 `showPopover` 结构。若为“导出 Markdown”，显示“文件名”输入框；若为“添加到 Notebook”，提供上下排列的双行输入结构（Notebook 检索器 + 来源名称编辑器）。
    - [ ] **数据透传流转**：拦截原有的即时下载与保存行为，将用户在 Popover 中最终确认的名称作为最终的 `sourceTitle` 或 `filename`。
- [x] **复用逻辑**：梳理并复用现有的 Popover 选择器机制。
- [x] **Studio 详情页内嵌支持 (New Feature)**：
    - [x] 增强 `MutationObserver` 逻辑，识别并捕获 `.panel-header`（即点击卡片后展开的沉浸阅读视图顶部）。
    - [x] 注入“导出 Markdown”和“添加到 Notebook”双实体按钮。
    - [x] 挂载点击事件并直连现存的核心分发引擎（自动继承重命名与导出功能）。
