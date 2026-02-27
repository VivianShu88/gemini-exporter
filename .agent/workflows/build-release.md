---
description: 自动读取版本号、校验并提取 CHANGELOG，最后将扩展打包发布
---

# 自动生成 Release 交付包与履历 (build-release)

> [!CAUTION]
> 此工作流包含强制的版本基线校验机制，绝对不可跳过前置的文档检查步骤直接打包。

## 1. 版本与日志全量校验 (Pre-flight Check)
- **读取基座**：读取 `manifest.json` 提取当前 `version`。
- **核对唯一事实源**：读取 `CHANGELOG.md`，检查第一条（最新一条）版本记录是否与 `manifest.json` 的版本号**完全一致**。
- **❌ 熔断条件**：如果版本号不一致，或者 `CHANGELOG.md` 中没有该版本的任何更新说明，必须向用户强烈报错并**终止执行所有后续打包命令**，退回请求补充日志。

## 2. 伴生提取 Release Notes (Extraction)
- 若校验通过，从 `CHANGELOG.md` 中，精准截取当前版本（对应刚校验的版本号）段落的所有文本内容（直到遇到上一个版本号的标题为止）。
- 这部分纯文本即为本次发版的官方 Release Notes。

## 3. 环境清理与安全打包 (Build)
- 检查项目下是否拥有 `Release` 目录，若无则自动创建。
- 使用提取到的版本号，进入无头构建。
- 排除开发期的废弃资产与内部记录，执行命令：
  `zip -r "Release/gemini-exporter-v{version}.zip" . -x "*.git*" "*Release*" "*node_modules*" "*.DS_Store*" "*.agent/*" "docs/*" "tasks/*" "lessons/*" "TEST_CASES.md" "Agent.md" "*.zip"`

## 4. 履历交付入库 (Delivery)
- 将步骤 2 中提取出来的 Release Notes 文本，使用纯文本格式写入到 `Release/ReleaseNotes_v{version}.txt` 中，与压缩包比邻而居。
- 在控制台向用户打印出截取的 Release Notes 内容供其复制审核。
- 汇报打包成功流转完毕。
