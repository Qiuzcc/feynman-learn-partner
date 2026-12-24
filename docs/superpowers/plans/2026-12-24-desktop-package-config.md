# Desktop 按发布渠道管理配置实现计划

> **面向代理式工作者：** 使用 superpowers:executing-plans 在当前工作区逐任务执行。使用复选框（`- [x]`）跟踪进度。

**目标：** 本地只打自托管包，GitHub 只打官方云端包，生产初始化和发布清理不再读取本机生产文件。

**架构：** 两个构建入口各自选择来源，在 Desktop 脚本内共用校验与构建流程。ECS 保留独立的服务端配置。发布工具只读取自身需要的交互输入和环境变量。

**技术栈：** Node.js 24、pnpm、Vitest、esbuild、Vite、GitHub Actions、Python 3 unittest、Node test runner。

**规格：** [Desktop 按发布渠道管理配置](../specs/2026-12-24-desktop-package-config-design.md)

## 全局约束

- 保留 `pnpm package:desktop` 和现有发布命令。不提供本地 cloud 参数、不从域名推断模式、不跨来源补值。开发、烟测、IPC、签名、发布权限和数据库行为不变。
- 仅在现有脚本目录组合配置。沿用 Desktop 到 Web 的 `resolveServiceOrigin` 引用方向，不新增包、公共模块或反向引用。禁止把部署文件整体装入进程或上传至 GitHub。
- 测试使用临时目录和模拟凭据。不修改用户 env 文件，不触发真实发布、连接 ECS 或清理真实镜像。每个任务独立提交，只暂存该任务文件。
- 以下 Desktop 脚本路径相对于 `apps/desktop/scripts/`，生产脚本路径相对于 `docker/production/`。命令默认在仓库根目录执行。

## 文件职责

| 范围     | 文件与责任                                                                                                                                                                   |
| -------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 配置     | 新增 `package-config.mjs` 选择输入并校验，`package-origin.mjs` 确定地址，`rum-config.mjs` 校验监控                                                                           |
| 打包     | `package.mjs` 负责本地入口，新增 `package-ci.mjs` 负责官方入口，新增 `package-build.mjs` 编排两步构建，`package-resources.mjs` 和 `build-main.mjs` 分别生成 Web 和主进程产物 |
| CI       | `ci-package.mjs` 继续预检与命名，`.github/workflows/desktop.yml` 映射变量并调用官方入口                                                                                      |
| 部署     | `init.py` 管理交互输入，`retention.py` 管理保留策略，现有 `deploy.sh` 调用契约不变                                                                                           |
| 使用说明 | 自托管模板、README、环境隔离、监控和云端部署手册随对应行为更新                                                                                                               |

## 审查重点

1. 旧文件、终端或 CI 变量污染自托管结果，任务 1、2 验证来源隔离。
2. 回环地址被打入官方包，或自托管 HTTPS 配置错误后回退，任务 1 验证拒绝路径。
3. 监控静默关闭或泄露密钥，任务 1、2 检查预检、日志及产物。
4. 清理策略读取旧值或覆盖已有 ECS 文件，任务 3 验证。
5. 文档误导用户向 CI 上传密钥或把待实施行为当成当前行为，任务 4 核对。

---

### Task 1：建立两个渠道的配置契约

**文件** 新增 `package-config.mjs`、`package-config.test.mjs`，修改 `package-origin.mjs`、`rum-config.mjs` 及对应 `.test.mjs`。本步暂留原调用接口，下一步原子切换。

**接口** 导出 `readSelfhostConfig(root: string): PackageConfig`、`readCloudConfig(env: NodeJS.ProcessEnv): PackageConfig`、`cloudOrigin(value: string | undefined): string`。配置为 `{ mode, origin, source, addressField, rum }`，其中 `rum` 是 `{ enabled: false, reason }` 或 `{ enabled: true, endpoint, sessionPercent, tracePercent }`。非法配置抛出仅含字段名和修复建议的错误。

- [x] 用 Node 临时目录写入冲突文件，先写以下断言。设置自托管标记及冲突的终端地址，测试后还原环境。云端解析函数只验证数据，工作流身份由入口判断。

```js
expect(readSelfhostConfig(root)).toMatchObject({
  mode: 'selfhost',
  origin: 'http://127.0.0.1:8080',
  rum: { enabled: false },
})
expect(() => readCloudConfig({})).toThrow(/VITE_BACKEND_BASE_URL/)
expect(() => cloudOrigin('https://127.0.0.1')).toThrow()
expect(
  readCloudConfig({ VITE_BACKEND_BASE_URL: 'https://cloud.example' }),
).toMatchObject({ mode: 'cloud', rum: { enabled: false } })
```

- [x] 增加表驱动用例。文件缺失、符号链接、模式冲突、重复标记和项目名覆盖均失败。分别验证冒号和分号列表、仅填域名、HTTPS 缺域名、显式异机地址及非法路径。监控覆盖双开关四种组合、非法布尔、空值、缺端点、缺显式地址、采样 0、100、101 和科学计数法。断言错误不含模拟端点或凭据。
- [x] 运行 `pnpm --filter desktop exec vitest run scripts/package-config.test.mjs scripts/package-origin.test.mjs scripts/rum-config.test.mjs`，确认新增接口缺失或新场景失败。
- [x] 按规格实现文件检查、白名单和地址优先级。复用现有 origin 规范化并额外拒绝云端 localhost、IPv4 回环与 IPv6 回环。抽出监控字段校验，正式构建报告错误，开发端保留 `readDesktopConfig(env, origin, release)` 失败返回关闭的契约。
- [x] 复跑上述命令，预期全部通过，旧入口仍可运行。
- [x] 提交 `feat(desktop): 分离自托管和云端打包配置解析`。

### Task 2：切换本地入口和官方工作流

**文件** 修改 `package.mjs`、`package-origin.mjs`、`package-origin.test.mjs`、`package-resources.mjs`、`build-main.mjs`、`ci-package.mjs`、`ci-package.test.mjs`、`.github/workflows/desktop.yml`、`docker/selfhost/.env.example`。新增 `package-ci.mjs`、`package-build.mjs`、`package-build.test.mjs`。

**接口** 消费任务 1 的两个读取函数及 `cloudOrigin`。新增 `buildPackage(config: PackageConfig): Promise<void>`，依次调用 `buildResources(origin: string)` 和 `buildMain(config?: PackageConfig)`。保留直接执行 `build-main.mjs` 时的无参路径。CI 入口用 `process.env.GITHUB_ACTIONS === 'true'` 检查调用环境。

- [x] 在临时目录保留旧资源标记，使用 Vitest 模拟构建依赖，实际导入两个入口。覆盖未授权 CI、非法配置、成功调用顺序与参数。检查 Web 子进程的 env 及日志。示例断言如下。

```js
expect(buildResources).not.toHaveBeenCalled()
expect(readFileSync(marker, 'utf8')).toBe('keep')
expect(() =>
  installerName(
    { ...env, VITE_BACKEND_BASE_URL: 'http://localhost:8080' },
    '0.1.0',
    'darwin',
    'arm64',
  ),
).toThrow()
```

- [x] 运行 `pnpm --filter desktop exec vitest run scripts/package-build.test.mjs scripts/ci-package.test.mjs`，确认旧流程不能满足断言。
- [x] 本地入口固定读取根目录自托管文件，拒绝渠道切换参数。CI 入口只读取工作流环境。移除旧文件兜底函数及对应旧断言，保留忽略旧文件的回归覆盖。预检通过后才输出脱敏摘要并清理资源。
- [x] 将构建脚本的顶层副作用移到显式函数。Web 子进程只传地址与必要系统变量，如 PATH、HOME、临时目录、Windows SystemRoot 和用户路径。主进程保留 release 算法和 sourcemap 归档，注入同一 origin，监控关闭时仅写入 `{ enabled: false }`。核对 `telemetry.smoke.mjs` 直接执行路径。
- [x] 工作流保留现有命名预检并复用 `cloudOrigin`。将构建步骤改为 `node scripts/package-ci.mjs`，移除硬编码关闭值，显式映射规格中的六项 Variables。开关缺失默认 false。保留三平台矩阵、手动触发、标签发布和未签名设置。
- [x] 自托管模板替换原有“桌面单独发布”说明，新增注释示例。确保初始化不会启用监控或写入有效的 `VITE_BACKEND_BASE_URL`。
- [x] 运行 `pnpm --filter desktop test`、`pnpm --filter desktop typecheck` 和 `node --test scripts/env-init.test.mjs`，预期全部通过。
- [x] 在独立临时构建目录用测试配置分别运行本地和 CI 构建入口，避免覆盖工作区产物。检查主进程与 Web 中的测试地址一致，模拟后端密钥均不存在，关闭时端点不存在，开启时仅主进程持有配置。核对三个矩阵目标和发布条件，记录未实际运行的平台。
- [x] 提交 `feat(desktop): 本地构建自托管包并由 GitHub 构建官方包`。

### Task 3：移除生产工具对本机配置的依赖

**文件** 修改 `init.py`、`retention.py`、`test_init.py`、`test_retention.py`、`production.test.mjs`。核对 `deploy.sh` 和 `env_sync.py`。

**接口** `initialize(root, template)` 移除 defaults 参数及 SSH 传输中的对应 JSON。保留 `retention.py settings` 输出顺序，内部改为 `settings() -> list[int]`。

- [x] 在现有 mock SSH 测试中保留旧文件作为干扰项，改为 `self.assertNotIn('db.example.org', args[4])`。验证域名和 RDS 主机默认空、端口默认 5432。保留凭据保护、文件权限与拒绝覆盖测试。
- [x] 清空模拟环境，断言 `self.assertEqual(retention.settings(), [5, 3, 3])`。设置三个环境变量后断言结果为 `[2, 4, 1]`。保留非法值测试。Node 沙箱通过子进程 env 注入 0 和 1，在旧文件中写入冲突值，验证构建前拒绝、归档轮换和失败后不清理。
- [x] 运行 `python3 -B -m unittest discover -s docker/production -p 'test_*.py'` 和 `node --test --test-name-pattern='保留参数' docker/production/production.test.mjs`，确认旧实现仍传递旧主机或读取旧保留值。
- [x] 删除本机文件读取和 SSH 默认值传递，连同入口、调用处和测试夹具一并调整。保留 SSH 别名、交互式密码输入、RDS 检查与 0600 权限。
- [x] 保留数量仅从对应进程环境变量及默认值读取，保留原正整数校验，不修改清理算法。
- [x] 复跑两组命令，预期全部通过。检查生产模板及同步逻辑未引入桌面专用字段。
- [x] 提交 `refactor(deploy): 取消初始化和发布清理对本机生产文件的依赖`。

### Task 4：更新使用入口和迁移说明

**文件** 修改 `README.md`、`docs/tech/monitoring.md`、`docs/tech/cloud-deployment.md`、`docs/tech/environment-isolation.md`。

- [x] 对照两个打包入口和工作流，说明默认回环仅适合同机、自托管 HTTPS 和异机地址的差别，以及官方包手动构建与标签发布的区别。
- [x] 用两个渠道的配置示例替换旧的终端 cloud 打包命令，列出同源显式地址要求、监控开关与重新构建步骤。提醒不要上传环境文件。
- [x] 在云端手册记录交互输入、三项保留变量及默认值，提醒先迁移自定义值，再由维护者处理旧文件。
- [x] 移除环境隔离页的待实施提示，保留唯一关系图。检查实线与虚线语义、文件路径及链接。
- [x] 运行 `git grep -nF '.env.production.local' -- apps/desktop/scripts docker/production`，预期仅有测试干扰项。运行 `pnpm exec prettier --check README.md docs/tech/{monitoring,cloud-deployment,environment-isolation}.md` 和 `git diff --check`，预期均通过。
- [x] 提交 `docs: 说明桌面打包渠道与本机生产配置迁移`。
