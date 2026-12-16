# Phase 3 身份认证实现计划

> **面向代理式工作者：** 必需子技能：使用 superpowers:subagent-driven-development（推荐）或 superpowers:executing-plans，逐任务实现此计划。步骤使用复选框（`- [ ]`）语法进行跟踪。

**目标：** 在隔离环境证明 Web 与 Desktop 可以独立登录、恢复和结束会话，服务端按会话确定 HTTP 与 SSE 的身份。

**架构：** 先验证真实客户端到 Mastra 的传输，再接入 Better Auth Drizzle Adapter 与业务 PostgreSQL。普通与流式示例共用请求级身份解析，不装载旧业务。

**技术栈：** pnpm、TypeScript、Mastra、Hono、Better Auth 1.7.30、Drizzle Kit、pg、node:test、Chromium、Electron。

**规格：** [Phase 3 身份认证设计](../specs/2026-12-16-phase-3-identity-design.md) · [总设计](../specs/2026-12-16-feynman-learn-partner-architecture-design.md) · [进度](../progress/feynman-learn-partner.md)

## 全局约束

- 按 D05 在 `feat/phase-3-identity` 原地内联执行。先核对账本、`git status -sb`、`git log -3 --oneline` 和对应 PR，保留现有探针草稿。每个 Task 开始更新当前位置，完成后仅记录结果、证据、遗漏与下一步，随任务提交；下次更新补哈希。
- 从仓库根目录运行命令。仅用 `127.0.0.1:5433` 的 `feynman-learn-partner-test`；数据库任务串行，禁止读取开发 `.env` 或调用根目录 `db:migrate`。每次集成测试自行确认测试容器、准备夹具、关闭连接并清理本次数据。
- 只在独立 Mastra 实例中验证账户、会话和受保护的身份示例路由。不连接旧 LibSQL，不改变正式启动路径。未验证邮箱只作登录名。
- Cookie 必须 HttpOnly；跨站时要求 `SameSite=None; Secure`。不输出密码、Cookie、会话令牌或密钥。不以关闭浏览器安全功能、模拟 Origin 或复用客户端存储作为通过条件。
- 下文 `I/` 表示 `apps/agent/src/identity-validation/`。集成命令 `pnpm --filter agent test:identity` 对应 `node --import tsx --test --test-concurrency=1 src/identity-validation/*.integration.ts`。测试使用 `node:assert/strict`；断言片段中的局部变量由相应场景产生。
- 每次提交只暂存该任务列出的文件、对应测试、计划勾选和账本摘要。先检查 `git diff --cached --check` 和暂存差异，再按步骤中的消息执行 `git commit -m`。不自动合并。

## 审查重点

1. Web 能登录但 Desktop 未保存 Cookie：两端分别读取会话并验证流事件，缺一端即失败（3.1）。
2. 重启后用户还在但会话丢失：同一测试库与认证配置下恢复原用户（3.3）。
3. 改密失败导致另一设备掉线：密码错误不改变两端状态（3.4）。
4. 两个维护进程同时初始化：只创建一个普通账户，另一调用明确失败（3.5）。
5. 数据库不可用时流已返回成功：先查会话，再发送响应头和首个事件（3.6）。

---

## 文件分工

| 路径 | 职责 |
| --- | --- |
| `I/smoke.mjs`、`apps/desktop/scripts/identity.smoke.cjs` | 延续现有草稿，分别编排浏览器和 Desktop 验证 |
| `apps/agent/src/db/schema.ts`、`apps/agent/drizzle/` | 认证表和生成的迁移 |
| `apps/agent/src/db/test-postgres.ts`、`I/fixture.ts` | 测试容器核验、隔离服务生命周期 |
| `I/auth.ts`、`I/server.ts` | 认证工厂、可信来源及路由挂载 |
| `I/bootstrap.ts`、`I/identity.ts` | 本机初始化、请求级身份解析 |
| `I/*.integration.ts` | 各任务的真实 PostgreSQL 验收 |

### Task 3.1：验证两端 Cookie 与流式传输

**文件：** 修改 `I/smoke.mjs`、`apps/desktop/scripts/identity.smoke.cjs`、`apps/agent/package.json`、`pnpm-lock.yaml`。测试即两个探针。

**接口：** 保留临时 HTTP 服务和 `/auth/*`、`GET /identity-stream`。两端各返回 `{ anonymous: number, signup: number, restored: boolean, stream: number, event: boolean }`；只报告状态和布尔值。

- [x] **1. 写测试。** 在现有 Electron 探针之外要求独立 Chromium 结果。逐端验证预检允许精确来源、凭据响应、Cookie 属性及事件顺序，非可信来源写入被拒绝。

```js
// 独立浏览器和应用窗口均完成注册、恢复和流读取
assert.deepEqual(clients.sort(), ['desktop', 'web'])
assert.deepEqual(result, { anonymous: 401, signup: 200, restored: true, stream: 200, event: true })
assert.equal(cookie.httpOnly && cookie.secure && cookie.sameSite === 'None', true)
assert.equal(events.join(','), `${user.id},done`)
```

- [x] **2. 确认红灯。** 运行 `pnpm --filter agent exec node src/identity-validation/smoke.mjs`，确认现有两个 Electron 窗口不能提供独立浏览器证据；环境缺失不算行为失败。
- [x] **3. 实现。** 用 Playwright 启动独立 Chromium，Electron 只加载 `app://mastra-shell`。统一两端 Cookie 元数据格式。用真实 Mastra 路由核对最终路径及 `basePath`，保留原始请求与多个 `Set-Cookie`。临时目录、窗口和监听器在退出时释放。补齐直接开发依赖及锁文件。
- [x] **4. 复验。** 重跑上条命令，记录两端版本、协议、来源、路径和断言结果。若跨站策略阻止直接模式，记录 R03 并暂停，不自行改用桥接。临时存储不算数据库验收。本机复验使用 `IDENTITY_BROWSER_CHANNEL=chrome`。
- [x] **5. 提交。** `test(agent): 验证 Web 与 Electron 认证传输边界（3.1）`。

### Task 3.2：建立可重复迁移的认证表

**文件：** 修改 `apps/agent/src/db/schema.ts`、`apps/agent/src/db/postgres.integration.ts`、`apps/agent/package.json`；新增 `apps/agent/src/db/test-postgres.ts`、`I/schema.integration.ts` 和 `apps/agent/drizzle/` 下生成的 SQL、快照与 journal 变更。

**接口：** 复用 `createDatabasePools(env)` 的 `db`、`appPool`、`close()`。导出 `user`、`account`、`session`、`verification` 四个表；`prepareIdentityDatabase(): Promise<ReturnType<typeof createDatabasePools>>` 仅在测试容器核验并迁移后返回。

- [x] **1. 写测试。** 从现有数据库测试提取容器核验与测试环境配置，保留原测试的卷和端口检查。新增 `test:identity`。测试连续两次执行 Agent 包的 `db:migrate`，中间写入夹具，验证关联、会话保留和观测库无认证表。

```ts
test('重复迁移保留认证表与会话', async () => {
  const pools = await prepareIdentityDatabase()
  try {
    const { rows } = await pools.appPool.query("select table_name from information_schema.tables where table_schema='auth' order by table_name")
    assert.deepEqual(rows.map(row => row.table_name), ['account', 'session', 'user', 'verification'])
  } finally { await pools.close() }
})
```

- [x] **2. 确认红灯。** `pnpm db:test:up && pnpm --filter agent test:identity`，预期只有 schema、缺少四表。
- [x] **3. 实现。** 在现有 `auth` schema 按锁定版本的核心模型定义列、类型、唯一邮箱、唯一会话令牌与用户外键；执行 `pnpm db:generate`，审查只新增认证对象，不引入第二套迁移器。
- [x] **4. 复验。** 串行执行 `pnpm test:db && pnpm db:test:up && pnpm --filter agent test:identity`，确认原有双库测试及新增约束、重复迁移测试通过。
- [x] **5. 提交。** `feat(agent): 用 Drizzle 管理认证表迁移（3.2）`。

### Task 3.3：持久化注册、登录与会话生命周期

**文件：** 新增 `I/auth.ts`、`I/server.ts`、`I/fixture.ts`、`I/session.integration.ts`；修改 `I/smoke.mjs`、`apps/agent/package.json`、`pnpm-lock.yaml`。

**接口：** 使用 3.2 四表和 `type Pools = ReturnType<typeof createDatabasePools>`。导出 `type AuthOptions = { db: Pools['db']; baseURL: string; origins: string[]; secret: string; registrationOpen?: boolean }`、`createAuth(options: AuthOptions)`、`type Auth = ReturnType<typeof createAuth>`、`startServer(options: AuthOptions): Promise<{ url: string; close(): Promise<void> }>`。测试夹具 `startFixture(registrationOpen?: boolean)` 提供 `url`、`restart(): Promise<void>` 和 `close(): Promise<void>`，重启保留配置、地址和数据库。

- [x] **1. 写测试。** 使用临时测试账户和独立 HTTP 客户端，覆盖缺失密钥、注册、重复邮箱、错误密码、正确登录、恢复、重启、退出、过期与撤销。断言按会话内容而非仅状态码判断。

```ts
// 服务重启保留会话；退出、撤销和过期分别回到匿名状态
assert.equal(restored?.user.id, registered.user.id)
assert.equal(duplicateUserCount, 1)
assert.equal(afterWrongPassword, null)
assert.deepEqual([afterLogout, afterRevocation, afterExpiry], [null, null, null])
```

- [x] **2. 确认红灯。** `pnpm --filter agent test:identity`，确认临时存储不能跨服务重启恢复。先接通测试入口，不能以导入错误代替断言失败。
- [x] **3. 实现。** 将 3.1 的挂载逻辑提取到隔离服务，使用 `drizzleAdapter` 的 `pg` 提供方和显式四表映射。启用邮箱密码，按选项控制注册，禁用延迟失效的会话缓存。仅发布注册、登录、退出、读取和管理本人会话所需的认证路径。测试固定有效密钥跨重启复用，生产入口不引用夹具。探针改由 `tsx` 加载共享服务。
- [x] **4. 复验。** `pnpm --filter agent test:identity && pnpm typecheck:agent`，所有生命周期场景通过，日志只包含非敏感结果。
- [x] **5. 提交。** `feat(agent): 持久化账户与登录会话（3.3）`。

### Task 3.4：账户更新与多设备语义

**文件：** 修改 `I/auth.ts`、`I/server.ts`；新增 `I/account.integration.ts`。

**接口：** 使用 `startFixture(true)`。增加 `POST /auth/update-user` 的昵称字段 `name` 和 `POST /auth/change-password` 的 `currentPassword`、`newPassword`，服务端决定撤销其他设备。

- [x] **1. 写测试。** 同一用户两台设备加独立用户，检查昵称同步、错误改密、成功改密、本人单设备撤销与另一个用户不受影响。

```ts
// 改密前后，按当前设备、其他设备、独立用户排序
assert.equal(refreshedName, newName)
assert.deepEqual(afterFailedChange, [true, true, true])
assert.deepEqual(afterChange, [true, false, true])
assert.deepEqual([oldPasswordAccepted, newPasswordAccepted], [false, true])
```

- [x] **2. 确认红灯。** `pnpm --filter agent test:identity`，预期账户更新尚未发布或其他设备未失效。
- [x] **3. 实现。** 用 Better Auth 原生更新能力，限制可更新字段，服务端强制 `revokeOtherSessions: true`，将当前设备的新 Cookie 传回。不得自行处理密码散列。
- [x] **4. 复验。** 重跑 `pnpm --filter agent test:identity`，确认当前登录有效、其他设备需重新登录、另一用户状态不变。
- [x] **5. 提交。** `feat(agent): 支持昵称改密和多设备会话管理（3.4）`。

### Task 3.5：关闭注册与本机首账户初始化

**文件：** 修改 `I/auth.ts`、`I/server.ts`、`apps/agent/package.json`；新增 `I/bootstrap.ts`、`I/bootstrap.integration.ts`。

**接口：** 使用 `AuthOptions`。本机 `bootstrapFirstUser(pool: Pools['appPool'], options: Omit<AuthOptions, 'db'>, input: { email: string; name: string; password: string }): Promise<void>`；`pnpm --filter agent identity:init` 仅在已核验的测试环境交互运行。

- [x] **1. 写测试。** 默认和显式关闭注册时空库也拒绝公开注册；开放时拒绝初始化。模拟初始化失败后重试，再以两个独立连接并发初始化，检查正常登录、重复调用与日志。

```ts
// 两次并发调用恰好一次成功
assert.equal(results.filter(r => r.status === 'fulfilled').length, 1)
assert.equal(userCount, 1)
assert.deepEqual([publicSignupAllowed, existingLoginAllowed], [false, true])
assert.equal(logContainsSensitiveInput, false)
```

- [x] **2. 确认红灯。** `pnpm --filter agent test:identity`，确认缺少受控创建流程，或空库注册行为不符合规格。
- [x] **3. 实现。** 默认关闭注册。维护命令无回显读取密码，在同一数据库事务内串行化首户检查与创建；使用事务绑定的 Drizzle 和仅供本机调用的 Better Auth 实例，失败回滚。不得更改运行中服务的开关或新增 HTTP 初始化入口。
- [x] **4. 复验。** 重跑 `pnpm --filter agent test:identity`，确认并发不重复创建，失败后可重试，初始化后仍关闭注册。
- [x] **5. 提交。** `feat(agent): 控制公开注册与首账户初始化（3.5）`。

### Task 3.6：统一 HTTP 和 SSE 的服务端身份

**文件：** 新增 `I/identity.ts`、`I/identity.integration.ts`；修改 `I/server.ts`。

**接口：** 使用 `Auth`、`startFixture(true)`。导出 `resolveIdentity(auth: Auth, headers: Headers): Promise<{ userId: string; resourceId: string } | null>`，供 `GET /identity`、`GET /identity-stream` 共用。

- [x] **1. 写测试。** 两个用户交错请求，验证身份仅来自会话；覆盖匿名、过期、退出、撤销、数据库不可用和未发布的旧业务入口。

```ts
// 在发送任何事件之前确定身份
assert.deepEqual(identity, { userId: user.id, resourceId: user.id })
assert.equal(anonymous.status, 401)
assert.ok(unavailable.status >= 500 && unavailable.status < 600)
assert.equal(unavailable.headers.get('content-type')?.includes('text/event-stream') ?? false, false)
assert.deepEqual(events, [user.id, 'done'])
```

- [x] **2. 确认红灯。** `pnpm --filter agent test:identity`，预期普通身份路由缺失或流式路由尚未共用身份解析。
- [x] **3. 实现。** 由 `auth.api.getSession({ headers })` 得到稳定用户 ID，写入请求级上下文。在开启流之前处理无会话与数据库错误；每次连接重新解析。隔离实例只发布白名单路由。
- [x] **4. 复验。** `pnpm --filter agent test:identity && pnpm typecheck:agent`，确认两类入口均拒绝失效会话且故障不产生事件。
- [x] **5. 提交。** `feat(agent): 统一普通与流式请求的身份上下文（3.6）`。

### Task 3.7：跨端数据库会话验收

**文件：** 修改 `I/smoke.mjs`、`I/fixture.ts`、`apps/desktop/scripts/identity.smoke.cjs`、`apps/agent/package.json`。测试为真实跨端 smoke。

**接口：** `pnpm --filter agent smoke:identity` 调用 `tsx src/identity-validation/smoke.mjs`；将 3.1 临时服务替换成 `startFixture(true)`，使用 3.6 两个受保护入口。

- [x] **1. 写测试。** Web 注册，Electron 单独登录同一测试账户；两端刷新、重启服务、分别访问普通接口和 SSE；撤销 Desktop 后重连，最后 Web 退出。使用临时测试输入，不经命令行传递密码或复制 Cookie。

```js
// 同一用户、独立会话，撤销仅影响指定设备
assert.equal(web.userId, desktop.userId)
assert.equal(independentSessions, true)
assert.deepEqual(afterRestart, [200, 200])
assert.deepEqual(afterDesktopRevoked, [200, 401])
assert.equal(afterWebLogout, 401)
```

- [x] **2. 确认红灯。** 运行 `pnpm --filter agent exec tsx src/identity-validation/smoke.mjs`，确认旧探针的分端注册不满足同一用户与重启断言。
- [x] **3. 实现。** 编排两端测试生命周期，逐端复查 3.1 的来源、Cookie、事件顺序与失效重连。结束时释放窗口、服务、连接和临时用户。只记录版本、来源、状态与通过项。
- [ ] **4. 复验。** 串行运行 `pnpm db:test:up && pnpm --filter agent test:identity && pnpm --filter agent smoke:identity && pnpm typecheck && pnpm test`。预期全部退出码为 0；缺少浏览器、Electron 或 PostgreSQL 均标为未覆盖，不得关闭 R03。
- [x] **5. 提交。** `test(agent): 验收跨端数据库会话与流式重连（3.7）`。整分支独立审查后再准备 PR，核对账本与证据。合入、部署和正式切换分别核实。
