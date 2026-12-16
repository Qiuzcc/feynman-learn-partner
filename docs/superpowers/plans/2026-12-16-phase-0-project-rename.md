# Phase 0 项目重命名实现计划

> **面向代理式工作者：** 必需子技能：使用 superpowers:subagent-driven-development（推荐）或 superpowers:executing-plans，逐任务实现此计划。步骤使用复选框（`- [ ]`）语法进行跟踪。

**目标：** 统一项目、共享包、服务与桌面产品标识，不改变应用数据或接口。

**架构：** 先原子更新 workspace 依赖图，再更新服务和分发标识。当前分支干净时内联执行，不需要并行工作树。

**技术栈：** pnpm@11.28.5、TypeScript、Mastra、Electron Builder、Vitest。

**规格：** [总体架构设计：Phase 0 命名边界](../specs/2026-12-16-feynman-learn-partner-architecture-design.md)

## 全局约束

- 根包 `feynman-learn-partner`，共享包 `@feynman-learn-partner/contracts`，保留 `agent`、`web`、`desktop` 和官方 `@mastra/*`。
- Desktop 产品名 `Feynman Learn Partner`，观测服务名 `feynman-learn-partner-agent`。开发包沿用现有 `com.example` 前缀，正式签名发布前确认归属域名。
- 本阶段不修改本地工作区目录、远程仓库、历史设计、持久化键或数据库内容。
- 执行前检查 `git status --short --branch`，记录 `pnpm typecheck && pnpm test` 基线。只暂存本任务文件；每个 Task 的提交在获准执行并提交时进行，不覆盖已有改动。

## 审查重点

1. 新克隆安装：不依赖旧 node_modules 中的软链接。
2. 类型导入与运行时导入：两端均解析新包，过滤器不得空匹配。
3. 用户已有选中会话及主题：旧存储键仍可读取，不产生新身份。
4. 服务重命名：不改采样、导出器、过滤字段及官方包名。
5. 桌面端：产物名称及 Bundle ID 一致，旧应用数据目录保持原样。

---

### Task 1：统一 workspace 及共享契约包

**文件：** `package.json`（根名称和 typecheck）、`packages/contracts/package.json`（包名）、`apps/agent/package.json` 和 `apps/web/package.json`（workspace 依赖）、`pnpm-lock.yaml`（importers）。源码和测试的精确范围由步骤 1 列出。

**接口：** 所有原 `@mastra-demo/contracts` 导出符号保持签名不变，仅模块标识改为 `@feynman-learn-partner/contracts`。

- [ ] **1. 生成引用清单并验证旧状态。** 在仓库根目录用 Grep 搜索 `@mastra-demo/contracts`，范围为 apps、packages 下所有跟踪源码、测试、配置和根清单。核对包含 `apps/agent/src/mastra/chat-route.ts`。运行 `pnpm --filter @feynman-learn-partner/contracts --fail-if-no-match typecheck`，预期找不到新包。
- [ ] **2. 修改包图。** 将根名称 `mastra-assistant-ui-demo` 改为 `feynman-learn-partner`。在清单及步骤 1 的命中文件中精确替换完整模块标识，包括根 typecheck 脚本、类型导入、测试 mock 与动态导入。保留 `workspace:*`、原有 exports 和应用短包名。
- [ ] **3. 更新并核对锁文件。** 确认 `pnpm --version` 为 `11.28.5`。执行 `pnpm install --lockfile-only`，检查 `git diff -- pnpm-lock.yaml`，预期仅变更共享包引用，链接目标仍为本地 contracts，无无关依赖升级。
- [ ] **4. 验证。** 执行 `pnpm install --frozen-lockfile && pnpm --filter @feynman-learn-partner/contracts --fail-if-no-match typecheck && pnpm typecheck && pnpm test && pnpm build`，都应退出 0。重复旧模块名检索，活动代码、清单和锁文件零命中。检查 diff 中没有改动 Web 存储键、官方依赖或 API 签名。
- [ ] **5. 提交。** 仅暂存以上清单、锁文件与步骤 1 确认的引用文件。执行 `git diff --cached --check` 后提交 `refactor(workspace): 统一项目与共享契约包名称`。

### Task 2：统一观测服务及 Electron 产品标识

**文件：** `apps/agent/src/mastra/observability.ts`（服务名）、`apps/desktop/electron-builder.yml`（产品名及 appId）、`apps/desktop/package.json`（作者、描述）。回归范围：`apps/agent/src/mastra/observability.test.ts`、`apps/web/theme-init.test.ts`、`apps/web/src/lib/identity.ts`、Desktop 测试及实际 macOS 产物。

**接口：** 沿用 `createObservability(): Observability` 与 `pnpm package:desktop`；不改客户端和服务端通信方式。

- [ ] **1. 核对基线。** 用 Grep 在 apps 及活动构建配置中检查 `mastra-demo-agent`、`Mastra Demo`、`com.example.mastra-demo`；预期命中旧配置。记录现有 Electron userData 位置，不启动或覆盖旧安装。保留 `mastra-demo.*` Web 键和历史文档。
- [ ] **2. 更新元数据。** 仅将观测 `serviceName` 改为 `feynman-learn-partner-agent`。将 Electron `appId` 设为 `com.example.feynman-learn-partner`，`productName` 设为 `Feynman Learn Partner`，包作者改为 `feynman-learn-partner`，描述改为 `Electron client for Feynman Learn Partner`。保留应用包名 `desktop`、现有资源打包、签名和启动逻辑。若现有测试使用旧产品名定位产物，同步更新其输入，不新增锁定文案的测试。
- [ ] **3. 验证服务及客户端。** 运行 `pnpm typecheck && pnpm test && pnpm build`，预期全通过。检查观测配置 diff 只有服务名改变。用原浏览器配置刷新本地 Web，核对资源 ID、选中会话、主题、字号保持原值；不清除本地数据。
- [ ] **4. 验证产物。** macOS 上运行 `pnpm package:desktop`。在 `apps/desktop/release` 下找到新生成的 `Feynman Learn Partner.app`，用 `plutil -p` 检查其 `Contents/Info.plist` 的 `CFBundleIdentifier` 和显示名与步骤 2 一致；不安装、不启动、不移动旧数据。未完成实包检查则标记阻塞，不以类型检查代替。
- [ ] **5. 收尾并提交。** 复查旧标识命中并逐项说明保留原因，排除生成物、密钥、数据库及历史文档。仅暂存本任务变更，`git diff --cached --check` 通过后提交 `chore(branding): 更新观测服务与桌面应用标识`。核对 `git status --short`，汇报实测结果与未验证项。

## 回退与交接

两个任务分别可核验。执行失败停止推进，保留用户改动；如需撤销已提交变更，经授权按 Task 2、Task 1 逆序回退并重新冻结安装。Phase 1 再引入容器、数据库和迁移依赖，Phase 6 再替换本地身份及移除内置 Agent。
