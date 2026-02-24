---
description: 自动读取当前版本号并将扩展打包发布到 Release 文件夹中
---

# 自动生成 Release 交付包 (build-release)

1. 读取 `manifest.json` 文件以提取当前 `version` 字段的值。
2. 检查项目下是否拥有 `Release` 目录，若无则自动创建 `mkdir -p Release`。
3. // turbo
   执行以下 Unix 命令以去除 `.git`, `Release`, `node_modules` 以及各种无关日志后，安全地进行版本压缩。
   请确保执行目录在当前项目根路径下：
   `zip -r "Release/gemini-exporter-v{解析出的版本号}.zip" . -x "*.git*" "*Release*" "*node_modules*" "*.DS_Store*" "*.agent/*" "docs/*" "*.zip"`
4. 在控制台验证压缩包生成成功，并给予操作提示。
