---
description: 修改代码后更新项目版本号
---

# Gemini Exporter 版本号更新规范

> [!IMPORTANT]
> **强制触发条件**：每次修改以下任意文件或新增功能后，无论改动大小，**必须**在同一次回复中完成版本号更新与文档同步，不得遗漏：
> `content.js` / `popup.js` / `popup.html` / `manifest.json` / `README.md`
> 
> 版本号更新与**文档(README)同步**不是可选步骤，必须在调用 `notify_user` 或结束回复**之前**完成。

## 版本号规则

```
v [主版本] . [功能版本] . [修复版本]
```

| 变更类型 | 修改位置 | 示例 |
|---|---|---|
| Bug 修复（无新功能） | 第 3 位 +1 | `v1.1.0 → v1.1.1` |
| 新增功能 | 第 2 位 +1，第 3 位归零 | `v1.1.3 → v1.2.0` |
| 重大重构/破坏性变更 | 第 1 位 +1，后两位归零 | `v1.x.x → v2.0.0` |

> 升级高位版本时，低位归零。

## 必须同步更新的文件（共 3 处）

// turbo-all

1. 修改 `popup.html` 中的版本号：
   ```html
   <div class="footer">v1.x.x</div>
   ```

2. 修改 `manifest.json` 中的版本号：
   ```json
   "version": "1.x.x"
   ```

3. 在 `CHANGELOG.md` 的版本历史区域**顶部**追加新版本记录：
   ```markdown
   ```markdown
   ### v1.x.x — YYYY-MM-DD（变更类型说明）
   
   **修复 / 新功能**
   - 📌 描述变更内容
   ```

4. 审查并更新 `README.md`：
   > 检查当前所做的新增功能或逻辑修改，是否导致了原有的 `README.md` 说明过时。如果过时，**必须强制修改 README 文件**，保持文档与实际功能严格拉齐。

## AI 自检清单（每次代码修改后必须运行）

> [!CAUTION]
> 必须**先执行 `/pre-commit-check` 工作流**，全部通过后才能执行版本号更新。
> 顺序：修改代码 → `/pre-commit-check` → `/version-bump` → `notify_user`

在结束本次任务前，逐一确认：

- [ ] **已执行 `/pre-commit-check`**（语法检查 + 作用域验证 + 调用链追踪）
- [ ] 是否存在影响用户感知的新增功能？如果是，**是否已同步更新 `README.md` 内容？**
- [ ] 变更类型是 Bug 修复还是新功能？
- [ ] `popup.html` 底部版本号是否已更新？
- [ ] `manifest.json` version 字段是否已更新？
- [ ] `CHANGELOG.md` 是否已追加新记录？
