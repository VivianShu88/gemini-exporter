# 经验教训

## 2026-02-24: 过度清理与脆弱的 RPC

### 问题
1. **UI 消失**：在移除 PDF 导出功能时，因为误认为 UI 注入逻辑是 PDF 特有的，导致从 `content.js` 中移除了整个 UI 注入逻辑。
2. **NotebookLM 失败**：`notebooklm-content.js` 依赖于硬编码的 Google 内部版本号（`BL`）和脆弱的 JSON 遍历逻辑。当 Google 更新其前端时，版本检查和结构解析均失败，导致“找不到笔记本”错误。

### 修复
1. **防御性编程**：恢复了用于 Markdown 导出的最小化 UI。未来的重构应将 UI 组件与功能逻辑隔离，以避免意外删除。
2. **稳健解析**：不再遍历特定的数组索引（这些索引经常变化），而是使用递归的 `deepFindUUIDs` 函数扫描整个 RPC 响应以查找类似 UUID 的字符串。这对结构变化具有更强的适应性。
3. **动态版本控制**：更新了正则表达式以捕获新的版本格式，并添加了更新的回退版本。

### 预防
- **关注点分离**：保持 UI 注入逻辑与功能实现分离。
- **通用解析器**：在处理未文档化的内部 API（如 Google 的 batchexecute）时，优先使用模式匹配（例如查找 UUID）而不是严格的结构导航。

## 2026-02-24: 移除功能导致 UI 崩溃的深度复盘 (U-Thinking)

### 1. 📉 现象 (What)
- **操作**: 试图移除 PDF 导出功能。
- **结果**: Gemini 页面 Panel 及其子组件（Notebook 名称输入框、NotebookLM 导出按钮）全部丢失，只剩下一个简陋的按钮。
- **影响**: 用户核心工作流（导出到 NotebookLM）被阻断，不得不回滚代码。

### 2. 🕳️ 根因 (Why)
- **过度简化 (Over-simplification)**: 误判 UI 结构，认为“没有 PDF 就不需要 Panel”，直接删除了构建复杂 UI 的 `buildPanel` 逻辑，改为简单按钮，忽略了该 Panel 还承载着 `subfolder` 输入框的重要功能。
- **隧道视野 (Tunnel Vision)**: 仅聚焦于“删除 PDF 代码”，未检查被删除代码块中是否夹带了其他关键逻辑（如 Input 输入框）。
- **验证缺失 (No Verification)**: 修改后仅检查了“没有 PDF 按钮”，未检查“NotebookLM 导出功能是否正常”，导致回归错误。

### 3. 📈 改进 (How)
- **最小侵入原则**: 移除功能时，只删除特定的 HTML 元素或事件监听器，绝不重写整个父级 UI 函数。保留原有 DOM 结构，即使它显得冗余。
- **防御性编程**: 修改 UI 前，必须通读完整构建逻辑，确认每个组件（Input, Button, Label）的用途。
- **回归测试**: 修改后必须进行“全功能遍历”：
    1. 界面元素是否完整？(Input, Buttons)
    2. 未修改的功能是否正常？(Markdown 导出, NotebookLM 导出)
    3. 控制台是否有新报错？

## 2026-02-25: 逻辑漏洞与性能回退的 5WHY 深度复盘

### 1. 📉 现象 (What)
- **Bug A (逻辑)**: Studio 面板中，只有第一个不支持的文件类型（如源文件）之前的 Item 显示了按钮，之后的 Item 按钮全部丢失。
- **Bug B (性能)**: 打开 Notebook 页面时，UI 响应明显变慢，滚动卡顿。

### 2. 🔍 5WHY 深度分析

#### 针对 Bug A (图标丢失)
1.  **为什么图标消失了？** 注入函数在处理完前几个 Item 后意外终止了。
2.  **为什么会终止？** 遍历循环中执行了 `return` 语句。
3.  **为什么会有 `return`？** 我添加了“过滤不支持类型”的逻辑，当检测到不支持的类型时，我写了 `return`。
4.  **为什么写 `return` 而不是 `continue`？** 我习惯性地使用了“函数卫语句 (Guard Clause)”的写法（通常用于函数开头拦截错误），却忽略了当前代码处于 `for` 循环的上下文中。
5.  **🔴 根本原因 (Root Cause)**: **上下文盲区 (Context Blindness)**。在将逻辑从“函数级”迁移到“循环级”时，未能转换控制流思维，导致“退出本次迭代”变成了“退出整个程序”。

#### 针对 Bug B (性能卡顿)
1.  **为什么页面变慢？** 浏览器主线程被大量 JS 计算阻塞，发生了“强制重排 (Forced Reflow)”。
2.  **为什么发生强制重排？** 代码频繁调用了 `getBoundingClientRect()`。
3.  **为什么调用频率这么高？** `MutationObserver` 监听页面变动，每次变动都触发全量扫描。
4.  **为什么全量扫描如此昂贵？** 我将昂贵的几何计算（位置检测）放在了廉价的状态检查（是否已注入）**之前**。即使是已经处理过的元素，每次也会被重新计算位置。
5.  **🔴 根本原因 (Root Cause)**: **成本意识缺失 (Cost Ignorance)**。违反了 DOM 操作的“金字塔原则”——未遵循“先廉价检查，后昂贵计算”的顺序。

### 3. 🛡️ 预防与改进 (Actionable Lessons)

#### ✅ 经验一：循环体内的防御性思维
- **原则**：在 `for/while` 循环中写条件判断时，永远先问自己：**“我是要跳过这一条，还是要结束这一切？”**
- **动作**：代码审查时，高亮所有循环内的 `return`，确认是否应为 `continue` 或 `break`。

#### ✅ 经验二：DOM 性能金字塔 (The DOM Cost Pyramid)
在处理高频事件（Scroll, Resize, MutationObserver）时，必须严格遵守检查顺序：
1.  **Level 1 (几乎免费)**: 属性检查 (`dataset.injected`, `id`, `classList`) ➡️ **最先执行**
2.  **Level 2 (低成本)**: 内容检查 (`innerText`, `textContent`)
3.  **Level 3 (昂贵)**: 几何计算 (`getBoundingClientRect`, `offsetWidth`, `computedStyle`) ➡️ **最后执行**

**错误示范**:
```javascript
// ❌ 昂贵计算在前
if (rect.top < 100) return; 
if (el.dataset.done) return;
```

**正确示范**:
```javascript
// ✅ 廉价检查在前 (Fail Fast, Fail Cheap)
if (el.dataset.done) return;
if (rect.top < 100) return;
```

#### ✅ 经验三：MutationObserver 的“懒惰”原则
- **原则**：永远假设 `MutationObserver` 会在一秒内触发 100 次。
- **动作**：
    1.  **Debounce**: 必须加防抖（已做）。
    2.  **Early Exit**: 进入回调的第一行代码必须是检查“我是否真的需要工作？”（如检查新增节点数量）。
    3.  **Marker**: 处理过的元素必须打上标记（`dataset`），下次遇到直接跳过。

## 2026-02-25: Studio 内容提取的“懒加载”陷阱

### 1. 📉 现象 (What)
- **操作**: 用户在 Studio 面板点击“添加到 Notebook”，期望将笔记或保存的回答流转到其他笔记本。
- **结果**: 流转后的笔记只有标题和“Item Reference”来源说明，**正文内容完全丢失**。
- **分析**: Studio 面板的列表项仅渲染了摘要（Summary），完整的正文数据并未加载到当前 DOM 中。

### 2. 🕳️ 根因 (Why)
- **UI 虚拟化 (UI Virtualization)**: NotebookLM 采用懒加载策略，仅在用户点击卡片进入详情页时才请求和渲染全文。
- **浅层提取 (Shallow Extraction)**: 插件当前的实现仅依赖 `innerText`，只能获取到列表卡片上已显示的摘要文本。

### 3. 📈 改进 (How)
- **模拟交互策略 (Simulation Strategy)**:
    1.  **自动展开**: 脚本需模拟点击卡片，触发详情页加载。
    2.  **等待渲染**: 监听 DOM 变化，直到详情容器出现。
    3.  **深层提取**: 从详情容器中提取完整的 Markdown/HTML 内容。
    4.  **自动还原**: 提取完成后自动关闭详情页，恢复用户界面。
- **类型差异化**: 针对“表格”、“PPT”等特殊类型，需寻找特定的 DOM 结构（如 `<table>` 或 Slide 容器），不能一概而论。
