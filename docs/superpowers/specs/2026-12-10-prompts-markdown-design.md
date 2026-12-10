# 静态系统提示词 Markdown 化 — 设计文档

日期：2026-12-10
分支：`feat/prompts-markdown`（从 `main` 切出，worktree 模式）

## 意图与背景

Agent / Workflow 的静态系统提示词目前以模板字符串硬编码在 TS 源码中，不便于阅读、审阅和迭代。将它们集中到统一目录，用独立 markdown 文件维护，markdown 是唯一事实源。

## 现状

全仓库共 2 处静态系统提示词：

- `apps/agent/src/mastra/agents/personal-assistant.ts` 的 `INSTRUCTIONS`（英文）
- `apps/agent/src/mastra/workflows/knowledge-doc-generator.ts` 的 `INSTRUCTIONS`（main 上为英文版；主工作区有一份未提交的中文版改动）

`generateOutline` / `generateDocument` 中带变量插值的用户消息模板**不属于**静态系统提示词，不在本次范围内。

## 目标

- 提示词集中到 `apps/agent/src/mastra/prompts/`，每个提示词一个 `.md` 文件。
- TS 代码不再内联提示词文本，改为加载 markdown 内容。
- `mastra dev`、`mastra build` 产物、vitest 三种运行形态均能正确加载。

## 非目标 / 反目标

- 不改动动态用户消息模板（插值 prompt）。
- 不引入提示词模板引擎、变量插值或热更新机制。
- 不改变提示词内容本身（除 knowledge-doc-generator 采用中文版，见下）。
- 反目标：仓库中出现需要同步维护的生成物副本。

## 已确认的决策（用户拍板）

1. 新分支从 `main` 切出，使用 worktree 模式（`.worktrees/` 下）。
2. `knowledge-doc-generator.md` 的内容采用主工作区未提交的**中文版**提示词；主工作区那份未提交改动保持原样，由用户自行处理。
3. 提示词目录：`apps/agent/src/mastra/prompts/`。
4. 加载方案选 **A：运行时读文件 + build 时拷贝**。

## 方案对比

- **A（选定）运行时读文件 + build 拷贝**：md 为唯一事实源；`loadPrompt` 按 `import.meta.url` 相对路径读取，回退 `process.cwd()/src/mastra/prompts/`；`build` 脚本追加拷贝 prompts 目录到 `.mastra/output/prompts`。无生成代码，改 md 重启即生效。
- **B 构建时内联（codegen）**：脚本把 md 生成 `prompts.generated.ts`，dev/build/test 前置生成。零运行时 fs 依赖，但多一份提交进仓库的生成物，有漂移风险，流程更重。弃用。
- **C 放 `src/mastra/public/prompts/` 借 mastra 自动拷贝**：与用户指定的目录不一致，且同样需要路径回退逻辑，无额外收益。弃用。

关键约束（已验证 mastra@1.41 / @mastra/deployer@1.87 源码）：打包器不支持 `?raw` / markdown 导入，仅自动拷贝 `src/mastra/public/`，故必须自带拷贝步骤或路径回退。

## 设计要点

- 文件：`prompts/personal-assistant.md`（现有英文内容原样迁移）、`prompts/knowledge-doc-generator.md`（中文版内容）。
- 新增 `apps/agent/src/mastra/prompts/load-prompt.ts`：`loadPrompt(name: string): string`，同步 `readFileSync`；先试 `new URL('./<name>.md', import.meta.url)`，ENOENT 时回退 `resolve(process.cwd(), 'src/mastra/prompts/<name>.md')`；两处都失败则抛出带明确路径信息的错误。读取结果 trim 尾部空白。
- 两个调用点删除 `INSTRUCTIONS` 常量，改为 `instructions: loadPrompt('personal-assistant')` / `loadPrompt('knowledge-doc-generator')`。
- `apps/agent/package.json` 的 `build` 脚本追加拷贝：`mastra build && cp -r src/mastra/prompts .mastra/output/prompts`（拷贝目录含 load-prompt.ts 无妨，或仅拷贝 `*.md`）。
- 现有测试（`personal-assistant.test.ts`、`knowledge-doc-generator.test.ts` 等）应保持通过；为 `loadPrompt` 补充单测（正常加载、缺失文件报错）。

## 留给实现者的空间

- 拷贝命令的具体写法（整目录或仅 `*.md`）。
- `loadPrompt` 的错误信息措辞与测试组织方式。
- task 拆分粒度（每个 task 一次 commit）。