# 自动建立匿名工作区与统一欢迎推荐实现计划

> **面向代理式工作者：** 使用 superpowers:executing-plans 在当前工作区逐任务实现此计划。步骤使用复选框（`- [ ]`）语法进行跟踪。

**目标：** 允许体验的入口自动建立匿名工作区，删除未建号聊天路径。匿名和正式账号点击欢迎推荐均只填入并聚焦，确认发送后才提交最终文本。

**架构：** WorkspaceGate 根据已提交路由选择入口，Session 串行变更和核验身份，工作区按 Scope 挂载。聊天功能决定推荐来源，通用欢迎推荐组件统一处理填入，认证层不持有聊天草稿。

**技术栈：** React、TanStack Router、assistant-ui、Better Auth、Hono、PostgreSQL、Vitest、Playwright。

**规格：** [自动建立匿名工作区，统一欢迎页](../specs/2026-12-24-automatic-guest-session-design.md)

## 全局约束

- 已确认的 L3 范围包括身份初始化时机、路由准入、统一工作区以及移除 GuestHome 与草稿移交。首屏待身份就绪才允许输入。正式账号主动退出完成后回首页建新匿名账号。登录成功不迁移游客草稿和数据，取消保留原工作区。复用接口，不新增数据库表、模块层级或依赖。
- 应用层向 auth 传入启动命令，不让 Session 读取路由。Scope 的 epoch 和 signal 保持唯一。通用对话 UI 只依赖 [Web 架构](../../../apps/web/ARCHITECTURE.md) 允许的入口，不读取账号。不增加点击模式参数，不改回复后的追问。
- 保留 15 秒操作时限、每进程每来源 IP 每 60 秒 10 次建号、七天不活跃清理、预期用户校验、现有额度与退役事务。保留 StrictMode。身份验证失败不等于空会话，不能重发结果未知的写请求。
- 命令从仓库根执行。数据库和浏览器用隔离测试服务及一次性账号。每项行为变更先运行新增断言确认缺陷，再最小实现、复跑。完整计划采用 Inline Execution，每个任务只提交该任务相关文件一次。

## 审查重点

1. 点击推荐误发或丢焦点。Task 2、6 验证两种身份的点击、键盘、编辑、清空与请求增量。
2. 建对话先于发送失败。Task 3 验证未发送文本可恢复，已接受的消息不重放。
3. 身份锁重入、重复建号、旧结果覆盖新身份。Task 4、5 覆盖并发、退出和失效。
4. 旧桌面端契约或过期匿名 Cookie 阻塞登录。Task 1、4、6 覆盖新旧请求体与恢复。
5. 误加载私有内容、录音中断、启动退化。Task 5、6 验证入口、遮罩、录音收尾及实测性能。

## 文件分工

下表及任务中的 Web 源文件以 `apps/web/src/` 为基准，Agent 文件以 `apps/agent/` 为基准。测试与代码同目录，另列脚本和集成测试路径。

| 任务 | 主要文件及职责 |
| --- | --- |
| 1 | Agent `src/api/routes/guest.routes.ts` 放宽旧意图字段，`src/api/middleware/access.ts` 仅在残留会话用例证实需要时处理退出。Web `lib/http/rpc.type-test.ts` 检查契约 |
| 2 | `features/chat/conversations/use-conversation-list.ts` 提供数据，`components/assistant-ui/elements/{thread.aui,thread-suggestions.aui,composer.aui}.tsx` 处理编辑权限及焦点 |
| 3 | `features/chat/runtime/{chat-transport.ts,conversation-runtime-slot.tsx}` 处理创建对话前失败和文本恢复 |
| 4 | `features/auth/{session.ts,session-provider.tsx,api.ts}` 负责单次身份写入与复核，`lib/http/public-services.ts` 负责传输 |
| 5 | `app/workspace/`、外壳、路由、认证弹窗切换到统一工作区，删除旧路径，详细清单见 Task 5 |
| 6 | `apps/web/scripts/` 的游客、复述、启动脚本及 `apps/web/ARCHITECTURE.md`，完成真实旅程、基准对照和说明 |

---

### Task 1：兼容无业务意图的建号请求

**文件**　上表 Task 1，另含 Agent `tests/integration/api/{guest-access,openapi}.integration.ts`、`tests/integration/auth/guest-identity.integration.ts`。

**接口**　`POST /guest-sessions` 接收 `{ intent?: 'chat' | 'knowledge' | 'retellings' }`，响应仍为 `{ userId: string, kind: 'anonymous' }`。

- [x] 启动隔离测试库 `pnpm db:test:up`，确认健康。先按 Task 6 的启动条件采集 before 数据，保留旧客户端构建。
- [x] 在真实应用请求中增加“空对象创建游客并复用 Cookie”测试。请求带有效 Origin 和 JSON，验证 `assert.equal(created.status, 201)`、`assert.equal(reused.status, 200)` 和 ID 一致。覆盖三种旧请求、额外字段 400、无 Origin 403、正式身份 409、无公共模型且无绑定。
- [x] 运行 `pnpm --filter agent test:backend`，确认旧契约对空对象返回 400。
- [x] 将原严格对象的 intent 字段改为可选，更新 OpenAPI 摘要、请求示例与 RPC 类型用例。保留旧调用并增加 `void client['guest-sessions'].$post({ json: {} })`，非法枚举仍须类型报错。
- [x] 用有效匿名 Cookie 和已超七天的工作区复现会话残留。仅在 get-session 仍返回匿名且 identity 为 401 时验证带匹配预期用户头的退出能清理 Cookie。若失败，先运行 `pnpm --filter agent test:identity` 确认，再仅对已核实失效的匿名退出放行。验证错误 ID、数据库故障和其他接口不能走此路径。
- [x] 依次复跑 `pnpm --filter agent test:identity`、`pnpm --filter agent test:backend`、`pnpm --filter web typecheck`，预期全部通过。
- [x] 提交 `feat(agent): 支持无业务意图的匿名建号请求`。

### Task 2：欢迎推荐统一填入并聚焦

**文件**　上表 Task 2，另含 `features/chat/conversations/conversations-provider.test.tsx`、`features/chat/runtime/chat-runtime-integration.test.tsx`。静态文案取自 `features/auth/guest-home.tsx`，Task 5 删除旧副本。

**接口**　`useConversationList(scope, skipSuggestions)` 继续返回 `welcomeSuggestions: readonly string[]`。欢迎组件改收 `ThreadSuggestions({ canEditInput }: { canEditInput: boolean })`，不新增 Thread 对外参数。

- [x] 扩展匿名请求测试，验证 `expect(result.current.welcomeSuggestions).toHaveLength(3)` 和 `expect(apiMocks.getWelcomeSuggestions).not.toHaveBeenCalled()`，包含 skip 为真。保留正式账号仅请求一次和旧响应失效测试。
- [x] 将现有 `sends a welcome suggestion directly in a signed-in conversation` 改为 `it.each(['anonymous', 'member'] as const)('%s fills and focuses the draft before explicit send', ...)`。通过现有 renderChat 传入 Scope，选择真实推荐按钮，记录完整 prompt 和生成请求次数。用点击与键盘分别覆盖以下断言。

```ts
expect(input).toHaveValue(prompt)
expect(input).toHaveFocus()
expect(apiMocks.createConversation).not.toHaveBeenCalled()
expect(requests).toHaveLength(0)
expect(apiMocks.getWelcomeSuggestions).toHaveBeenCalledTimes(before)
await user.clear(input)
await user.type(input, '改写后的问题')
await user.click(screen.getByRole('button', { name: '发送消息' }))
await waitFor(() => expect(requests).toHaveLength(1))
expect(apiMocks.createConversation).toHaveBeenCalledOnce()
expect(requests[0]).toMatchObject({
  messages: [{ role: 'user', parts: [{ type: 'text', text: '改写后的问题' }] }],
})
```

- [x] 运行 `pnpm --filter web exec vitest run conversations-provider.test.tsx chat-runtime-integration.test.tsx`，确认匿名推荐为空、正式点击直接发送。
- [x] 将三条静态提示定义为聊天功能的模块级只读数组。匿名同步返回，跳过生成。正式账号保持动态结果、取消和原抑制条件。
- [x] 在 ThreadRoot 将 canEditInput 传给欢迎推荐，使用 `SuggestionPrimitive.Trigger send={false}`，沿用组件填入完整 prompt。若 SDK 不恢复焦点，由同一 ThreadRoot 持有输入框 ref，经 Composer 绑定当前输入，激活时聚焦，不使用全局选择器。保留 canSend 对真实发送和追问的限制。
- [x] 复跑上述测试及 `pnpm --filter web run check:deps`。确认清空恢复当前推荐、组合输入不误触、附件和已有消息隐藏推荐、不可编辑时不能填入。
- [x] 提交 `feat(chat): 统一欢迎推荐填入行为并恢复游客静态推荐`。

### Task 3：保护首次发送失败时的草稿

**文件**　上表 Task 3 及同目录 `chat-runtime-integration.test.tsx`、`chat-transport.test.ts`、`conversation-runtime-slot.test.tsx`。

**接口**　保留 `ensureDraftThread(runtimeKey: string): Promise<string>`。仅当测试暴露缺口时，在 transport 的 beforeSend 失败分支向当前 slot 传递 `onDraftRejected?: (message: UIMessage, cause: unknown) => void`。

- [x] 在匿名真实运行时增加“建对话被拒保留编辑文本”，模拟 createConversation 返回公共服务未配置或额度耗尽。验证 `expect(input).toHaveValue(original)`、`expect(requests).toHaveLength(0)`。另测等待期间用户已输入新文本、创建结果未知和已有线程已接受消息。
- [x] 运行 `pnpm --filter web exec vitest run chat-runtime-integration.test.tsx chat-transport.test.ts conversation-runtime-slot.test.tsx`。区分建对话失败与聊天已发出的失败，若现有行为满足则只保留有价值的回归测试。
- [x] 对缺口按相同 Scope、runtimeKey 和消息 ID 回收未发出的乐观项。原输入为空才恢复，已有新文本时提供失败原文供复制。复用 ServiceFeedback，结果不明时刷新列表，已发出则保留原线程对账，不自动重放。
- [x] 复跑上述测试，确认只在显式重试后发出一条消息，切换账号不回填。
- [x] 按实际差异提交 `fix(chat): 保留建对话失败时的草稿` 或仅测试提交。

### Task 4：会话层提供单次建号命令

**文件**　上表 Task 4，另含 `features/auth/session.test.ts`、`lib/http/public-services.test.ts` 和 `app/workspace/use-workspace-lifecycle.ts` 中当前的建号调用。

**接口**　向 useSession 暴露 `ensureAnonymous(signal: AbortSignal): Promise<void>` 和 `resetGuestEntry(): void`。前者接收入口资格的取消信号，后者只解除失效或失败拦截，不直接写入身份。新调用使用 `startGuest(signal: AbortSignal): Promise<string | null>`，同步将现有 beginGuest 调用改为只传 signal，旧客户端兼容由 Task 1 的服务端承担。先保留 guest 判别值供旧页面编译，下一任务统一改名。

- [x] 增加“并行建号仅写一次”“锁内已有账号跳过创建”“复核空值不自动重试”“待退出和失效不建号”。用既有模拟服务统计 POST，验证 `expect(createGuest).toHaveBeenCalledTimes(1)`、`expect(ready(session).scope.kind).toBe('anonymous')`。对 409、429、400、404、超时、Cookie 未保存和复核不一致分别断言无重复写入。
- [x] 执行 `pnpm --filter web exec vitest run src/features/auth/session.test.ts src/lib/http/public-services.test.ts`，确认新命令缺失或请求体不匹配。
- [x] 增加发送空 JSON 的建号调用。在 Session 合并同一在途操作，利用原身份锁，锁内重读会话及退出标记。等待锁可取消，15 秒超时。已有账号走普通复核。写入开始后只读对账，复核成功才发布 Scope 并广播。禁止持锁调用再次取锁的命令。
- [x] 按规格第 4 节实现原因保留、失败恢复及同身份遮罩。复核事件合并，处理 A/B/A、无 Web Locks 降级和旧操作晚到。Task 1 证实存在残留时才启用失效会话退出，复核为空后仍须提示登录。
- [x] 复跑上述测试和 `pnpm --filter web typecheck`。保证旧入口在切换前仍能运行，verify 单独调用不发建号 POST。
- [x] 提交 `feat(auth): 集中处理匿名会话创建与复核`。

### Task 5：切换入口并删除未建号聊天路径

**文件**　修改 `app/workspace/{workspace-gate.tsx,use-workspace-lifecycle.ts,use-auth-navigation.ts}`、`app/providers/workspace-providers.tsx`、`app/{app-shell,app-sidebar}.tsx`、`routes/index.tsx`、`routes/settings/{route,index}.tsx`、`features/settings/settings-tabs.tsx`、`features/auth/{session.ts,auth-context.ts,auth-dialog.tsx,service-feedback.tsx}`、`lib/http/public-services.ts` 及对应测试。删除 `features/auth/guest-home.tsx`、`features/auth/guest-intent.ts`、`app/workspace/draft-transfer.tsx`。

**接口**　使用 Task 4 的两个命令。无会话状态统一为 `{ kind: 'signedOut'; reason: 'empty' | 'expired' | 'creationFailed' }`，失败详情随失败分支传递。AuthContext 只暴露打开登录和 registerDrain。路由资格判断留在 app/workspace。

- [x] 改写 `features/auth/guest-flow.test.tsx` 与 `app/workspace/workspace-gate.test.tsx` 的旧入口测试。覆盖规格第 3 节每类路由及 StrictMode。断言公开冷启动 `expect(createGuest).toHaveBeenCalledTimes(1)`，私有、失效和待退出路径 `expect(createGuest).not.toHaveBeenCalled()`，取消私有登录不发详情请求。
- [x] 执行 `pnpm --filter web exec vitest run guest-flow.test.tsx workspace-gate.test.tsx app-sidebar.test.tsx desktop-offline.test.tsx app-storage-failure.test.tsx`，确认旧实现等待首次操作或仍显示未建号输入框。
- [x] Gate 按已提交的规范化路径精确匹配规格清单。只允许 empty 自动创建。绑定入口的 signal 不随 checking 阶段取消。失效和私有地址先登录，明确返回后 replace 首页并解除拦截。主动退出必须先完成原账号退出。恢复页区分明确无会话、离线、存储异常及待退出。
- [x] 空会话登录提交前在锁内重读，匿名登录沿用预期用户头、录音收尾与登录提示。验证取消保留输入和焦点，成功销毁原 Scope。按规格区分原链接登录、切换账号和正式账号冷启动的动态建议请求。
- [x] 删除列出的三个文件和规格第 6 节中的旧字段、预检和首次自动发送。根路由使用 LandingPage，侧栏直接导航，离线态不依赖聊天上下文。将相关测试替身和旧 guest 判别值一起迁移，保留原有注册开关、恢复、输入法与登录竞争覆盖。
- [x] 运行 `pnpm --filter web test`、`pnpm --filter web typecheck`、`pnpm --filter web run check:deps`，预期全绿。审查入口、AuthContext、推荐组件及所有旧调用方，确认没有旁路写入或自动发送。
- [x] 提交 `refactor(web): 自动进入匿名工作区并移除游客首发移交`。

### Task 6：真实旅程与发布验收

**文件**　`apps/web/scripts/{guest-public-services.browser,retelling.browser,startup.browser}.mjs`、`apps/web/ARCHITECTURE.md` 及本计划的验收记录。

**接口**　复用现有隔离服务和 Playwright 请求计数。启动测试使用一次性测试账号，提供 STARTUP_URL、STARTUP_STATE、STARTUP_THREAD、STARTUP_LAST_TEXT、STARTUP_DOCUMENT，凭据不写入仓库。

- [x] 基线在 Task 1 开始时采集。运行 `pnpm --filter web build --manifest`，用测试服务提供该构建，执行 `STARTUP_LABEL=before pnpm --filter web exec node scripts/startup.browser.mjs`。记录版本、网络条件、可输入时间与关键 JS。缺少真实环境时记录限制。
- [x] 在 page.goto 或桌面导航前监听建号，改掉点击操作后等待 201 的断言。匿名和正式分别点击推荐，核对点击前后 `/conversations`、`/chat/personalAssistant`、`/suggestions/welcome` 的 POST 增量为 0。编辑后主动发送，前两者各增加 1。正式账号先进入允许生成的冷启动工作区。
- [x] 运行 `pnpm --filter web exec node --test --test-concurrency=1 scripts/guest-public-services.browser.mjs scripts/retelling.browser.mjs`，验证共享 Cookie 的双标签、窄屏、私有链接、无模型、登录退出及录音收尾。
- [x] 运行 `GUEST_DESKTOP=1 pnpm --filter web exec node --test scripts/guest-public-services.browser.mjs`，验证离线、重连、已有匿名会话恢复和登录切换。
- [x] 用相同条件重新构建并运行 `STARTUP_LABEL=after pnpm --filter web exec node scripts/startup.browser.mjs`。分列空 Cookie 首访、匿名刷新和正式账号的中位数、P90、请求次数及关键 JS。记录建号失败、限频和清理积压的观察方法。
- [x] 更新架构文档和验收记录。运行 `pnpm typecheck`、`pnpm test` 与 `pnpm exec prettier --check apps/web/ARCHITECTURE.md docs/superpowers/plans/2026-12-24-automatic-guest-session.md`，预期全部通过。复核新旧版本组合，记录先发布 Agent、再发布客户端的顺序，不执行生产发布。
- [x] 提交 `test(web): 覆盖自动建号与统一欢迎推荐旅程`。

## 验收记录

### 功能与回归

- Agent 的 `test:identity` 通过 10 项，`test:backend` 通过 98 项。隔离 PostgreSQL 实测旧请求体、空对象创建与复用、正式账号冲突，以及过期匿名工作区残留 Cookie 的受限退出。
- `pnpm typecheck`、`pnpm test`、`pnpm --filter web run lint`、`pnpm --filter web build --manifest` 通过。全仓测试包括 Agent 339 项、Web 1,110 项和桌面 75 项。Web 依赖检查 25 项通过。
- 上述 Chromium 两条旅程和 Electron 旅程通过。使用真实页面、本地 Agent、隔离数据库及模拟模型和录音输入。匿名、正式账号点击欢迎推荐均聚焦填入，点击时没有建对话、聊天或再次生成推荐的请求。编辑并发送一次后，建对话和聊天各一次。集成测试核对最终文本、键盘、清空及失败草稿。
- Chromium 私有链接取消登录未建号或读取聊天详情。同源双标签并发首访只建一次且取得同一身份。无 Web Locks 的环境仅保证单页合并。Electron 首窗启动较早，使用资源计时与实际身份核对首次建号，后续请求用 Playwright 计数。
- 验收期间修复服务受限时取消登录未恢复输入焦点、其他标签先登录或建号结果与 Cookie 不一致时沿用原地址的问题。取消登录保留草稿，本页完成正式登录可恢复初始私有地址，外部换户返回首页。已删除游客专用提示，沿用现有工作区服务提示。启动测试显式等待异步模块就绪。

### 首屏数据

使用 Chromium 160.0.8195.19、生产构建、本机同源模拟 API，网络延迟 80 ms，下行 10 Mbps、上行 5 Mbps。每个场景各采集 10 次，比较 `c70c114` 和本次最终构建。缺少真实 STARTUP 环境参数，未测生产数据库和异地服务时延。不同场景并行采样，机器负载会影响数值。

表中可输入时间为中位数 / P90，单位 ms。请求数为采样时导航与资源条目总数的中位数，含缓存命中。关键 JS 为闲时加载前启动的脚本按文件 gzip 后合计字节数的中位数。刷新列也计入缓存中的脚本体积。

| 入口 | 改前可输入 | 改后可输入 | 请求数，前 → 后 | 关键 JS，前 → 后 |
| --- | ---: | ---: | ---: | ---: |
| 游客冷启动 | 1089 / 1112 | 2289.5 / 2367 | 6 → 45 | 234125 → 566259 |
| 游客热启动 | 216.5 / 299 | 457 / 511 | 7 → 41 | 234125 → 566259 |
| 正式账号新对话冷启动 | 2543.5 / 2628 | 2320.5 / 2382 | 36.5 → 44 | 564458 → 566259 |
| 正式账号新对话热启动 | 482.5 / 522 | 440.5 / 473 | 39 → 42 | 564458 → 566259 |
| 正式账号首页恢复冷启动 | 3604 / 3650 | 3473 / 3485 | 53 → 62 | 897304 → 899110 |
| 正式账号首页恢复热启动 | 589.5 / 610 | 562.5 / 622 | 54 → 63 | 897304 → 899110 |
| 正式账号直达会话冷启动 | 3488 / 3573 | 3862 / 3922 | 45.5 → 63 | 897304 → 899110 |
| 正式账号直达会话热启动 | 591 / 636 | 1030 / 1049 | 53 → 63 | 897304 → 899110 |

旧游客首访与刷新均无账号。新游客首访先读会话、在锁内重读、创建一次，再读取会话并校验身份。刷新复用匿名 Cookie，不再建号。匿名两种场景均无动态欢迎推荐请求，正式账号采样均未建号。首次可输入变慢，主要差异是首访需加载完整工作区并完成身份核验。耗时对比不能拆分出真实数据库写入成本。

正式账号直达会话的冷、热启动也出现退化。该场景还等待最后一条历史消息进入视口和发送按钮可用，采样未出现建号请求。暂未定位额外耗时的来源，发布前应在实际部署环境复测。

### 发布和观察

1. 先部署 Agent，再更新 Web 和桌面。新 Agent 兼容带原枚举和空对象两种请求。新客户端遇到不支持空对象的旧服务时，400 或 404 会提示登录或升级服务，不循环建号。旧服务组合用契约与模拟响应验证，未执行实际发布。
2. 按状态聚合 `guest.create`，区分 201 创建、200 复用、409 身份冲突、429 限频与 5xx。复核失败与主动重试结合测试请求记录核对，避免在日志写入凭据、用户标识、私有地址和草稿。
3. 对照 `guest.cleanup` 成功、失败和处理量，跟踪已退役、超过七天不活跃及删除租约过期的工作区数量。上线后重点观察高峰期建号限频、首访可输入时间与清理积压。
