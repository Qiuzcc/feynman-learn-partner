# AI 服务接入与供应商选择实现计划

> **面向代理式工作者** 使用 superpowers:executing-plans，在当前工作区以 Inline Execution 顺序执行。用复选框（`- [ ]`）跟踪进度。

**目标** 让新用户只填写一家平台的凭据即可使用模型、语音、搜索与网页读取。老用户保留已接入的服务、会话默认值及工作流绑定。

**架构** 设置服务统一管理目录、连接、版本与选择，前端只持有当前工作区的快照和临时草稿。运行时按用户解析服务，搜索工具与直接搜索共用适配器。先兼容现有数据，再交付百炼，最后开放火山引擎整套接入。

**技术栈** 现有 TypeScript、pnpm、Hono OpenAPI、Zod、Drizzle、PostgreSQL、Mastra、React、TanStack Router、Vitest、Testing Library 与 Node 测试框架。

**规格** [已确认设计](../specs/2026-12-21-ai-services-design.md) · [离线原型](../prototypes/2026-12-21-quick-setup.html) · [供应商调研](../../百炼与火山引擎接入调研.md)

**执行记录** 已在 `feat/ai-services` 分支完成 15 项开发任务。勾选范围为本地实现、模拟厂商验证和隔离库演练。未使用真实厂商账号或生产数据，未对外发布。真实计费、账号授权与生产恢复仍待发布前验证，详见[验收矩阵与回退记录](../../百炼与火山引擎接入调研.md#多平台开发验收与回退演练2026-12-21)。

## 全局约束

- 先读 `AGENTS.md`、`apps/web/AGENTS.md`、`apps/web/ARCHITECTURE.md` 和上述规格。已批准的结构变化限于新增百炼凭据引用、搜索多供应商存储与解析、设置批量接入、分项切换与导航。保留现有身份、加密、HTTP、数据库及 UI 依赖。不引入供应商 SDK、独立密钥服务或新的跨功能依赖。
- 执行前用 `git status --short`、`git diff --cached --stat`、`git rev-parse HEAD` 记录基线，保留已有改动。根目录执行 `pnpm db:test:up`、`pnpm typecheck`、`pnpm test`，记录既有失败。数据库测试只用 `apps/agent/tests/helpers/postgres.ts` 校验的 `feynman-learn-partner-test`、`127.0.0.1:5433`，串行运行。迁移由 Drizzle 生成，核对实际下一编号、快照及日志。不得清空现有开发库。
- 路径缩写：A 为 `apps/agent/src`，S 为 `apps/agent/src/services/settings`，T 为 `apps/agent/src/mastra/tools`，I 为 `apps/agent/tests/integration/api`，W 为 `apps/web/src`，F 为 `apps/web/src/features/settings`，P 为 `docs/superpowers/prototypes`。文中 `{x,y}` 表示同目录下两个文件。新增测试与生产文件同名时，`.test.ts(x)` 按对应扩展名创建。
- 命令在仓库根执行。任务中标注的集成测试用 `pnpm --filter agent exec node --import tsx --test --test-concurrency=1 tests/integration/api/文件名.integration.ts`，替换为该项列出的具体文件，可在同一命令列出多份。单元测试用 `pnpm --filter agent test 路径` 或 `pnpm --filter web test 路径`，路径相对于对应包。每项先确认新断言因目标行为缺失而失败，修复后同命令通过。跨边界改动再跑对应包 typecheck，Web 跨模块改动加 `pnpm --filter web check:deps`。
- 各任务独立提交。只暂存该项列出的实际变更，检查 `git diff --cached --stat`，按给定主题用 `git commit --only -m "主题" -- 本项文件路径` 提交，检查 `git show --stat HEAD`。不推送。仅在执行计划时提交，编制计划不提交。
- 全程使用 `requireOwner`、当前 `Scope`、`If-Match: "版本号"`。外部调用在事务外，写入通过 `user_settings.version` 比较并递增一次。任何失败都不能把凭据写入日志、错误正文、浏览器持久化或快照。自动化测试用合成凭据和可注入传输。真实调用前核对已授权的测试账号、预算和服务开通范围。
- 北京标准 API，百炼共享工作空间 ID 与一把标准 Key。方舟、豆包语音和豆包搜索凭据分开。单批最多 50 个模型，探测并发上限 3。每项服务开关只控制本次接入。按目录顺序取首个成功模型补空默认值。语音和搜索为空或仅有一家时自动选用，追加不改选。手动切换必须先测试。预设目录不自动授予账号访问权。
- 已发布的 DeepSeek、GLM、MiniMax、Moonshot、Step、自定义模型、两家语音和 DeepSeek 搜索保持可用。模型引用沿用 `modelEntryId` 和 `connectionId`。不要更改旧会话、复述与工作流的绑定。保持 `web-search`、`web-fetch` 工具 ID 及历史消息可读性。

## 审查重点

1. 先选模型再筛选或收起，隐藏选项仍提交，首选模型失败时按目录补位。由 Task 6、11 验证。
2. 旧设置已选火山语音和 DeepSeek 搜索，追加百炼后仍使用原供应商。由 Task 1、7、12 验证。
3. 同平台有两个工作空间或多个服务共用一把密钥，换搜索密钥不能误改语音和模型。由 Task 2、7 验证。
4. 网页读取返回 HTTP 200 但业务失败或正文为空，搜索不可入库，原选择保留。由 Task 5、6、13 验证。
5. 提交中切换工作区、版本冲突或响应丢失，旧响应不得污染新账号，重试不重复测试成功项。由 Task 6、9、11 验证。

## 文件与交付边界

| 位置 | 职责与依赖 | 交付 |
| --- | --- | --- |
| `A/db/schema.ts`、`apps/agent/drizzle/`、`A/cli/verify-restore.ts` | 增量迁移、复合归属约束、恢复检查 | 1–2 |
| `S/settings.ts`、新增 `S/search-settings.ts`、`S/bailian-credentials.ts`、`S/ai-services.ts`、`S/service-selection.ts` | SettingsStore 持有版本事务，按用户解析凭据、准备探测和提交结果。不得从 Web 或 API 路由反向取状态 | 1–2、6–8 |
| `S/provider-presets.ts`、新增 `S/ai-service-model-presets.ts`、`A/mastra/models/model-registry.ts` | 服务端拥有目录、官方端点和能力映射，原型从同一来源生成 | 3、13 |
| `T/search-client.ts`、`T/{bailian,volcengine}-search.ts`、`A/runtime/{runtime,mastra}.ts` | 适配器只接收本次调用的凭据和传输。运行时将用户配置解析为客户端，工具消费客户端 | 4–5、13 |
| `A/schemas/settings.ts`、`A/api/routes/settings.routes.ts`、`A/api/routes/settings.ts`、`W/lib/http/rpc-types.ts` | 服务端定义严格契约，客户端从 RPC 推导类型 | 6–9 |
| `F/api.ts`、新增 `F/use-ai-services.ts`、`F/ai-services.tsx`、`F/service-provider-settings.tsx`、`W/routes/settings/` | 请求和缓存跟随 Scope，设置功能持有草稿，路由负责装配。聊天只使用已有模型选项入口 | 9–14 |
| `I/ai-services.integration.ts`、`F/ai-services.test.tsx`、`docs/百炼与火山引擎接入调研.md` | 单平台、混用、升级和发布验收 | 12、15 |

## 阶段一　兼容旧配置，建立运行时边界

### Task 1：迁移已配置的搜索服务

**文件** 修改 `A/db/schema.ts`、`S/settings.ts`、`A/cli/verify-restore.ts`，新增 `S/search-settings.ts`、`I/search-settings.integration.ts` 和 `apps/agent/drizzle/0017_search_settings.sql` 及对应 meta。复用 `I/settings.integration.ts` 和 `I/credentials.integration.ts`。

**接口** `SearchProvider = 'deepseek' | 'bailian' | 'volcengine'`。`readSearchSettings(db, userId): Promise<SearchSettings>` 返回 `{active, providers}`，每项仅有供应商、配置状态、测试状态、时间和脱敏错误。`writeSearchSettings(tx, userId, record, activate): Promise<void>` 分离保存与选用。

- [x] 在隔离测试库以迁移前数据验证 `assert.equal(after.active,'deepseek')`、`assert.equal(empty.active,null)`、`assert.equal(secondRun.length,1)`，另测跨用户外键拒绝、已选其他平台不被回填覆盖。用独立临时数据库或事务夹具跑迁移 SQL，避免对共享测试库降级。
- [x] 运行 `search-settings.integration.ts`，确认缺少多供应商表和旧数据映射。
- [x] 执行 `pnpm --filter agent db:generate --name=search_settings`。用 `(user_id,provider)` 主键建立 `web_search_settings`，含密文、nonce、状态、时间与错误。在 `user_settings` 加可空 `active_web_search_provider` 及复合外键。只迁有密钥的行，先插入再补空选择，按键跳过重复。旧 DeepSeek 密文沿用 `{userId,purpose:'search',id:userId}`，新供应商用独立作用域。保留旧字段，只从新表读写，旧 `webSearch` 投影固定取 DeepSeek。
- [x] 重跑上述三份集成测试和 `pnpm --filter agent test:db`。检查迁移无删列、无明文、无无关 schema 差异，恢复验证能解开迁入项。
- [x] 提交 `feat(agent): 迁移多供应商联网搜索设置`。

### Task 2：限定百炼凭据复用范围

**文件** 修改 `A/db/schema.ts`、`S/{credentials,settings,speech,search-settings}.ts`、`A/cli/verify-restore.ts`，新增 `S/bailian-credentials.ts`、`I/bailian-credentials.integration.ts`、`apps/agent/drizzle/0018_bailian_credentials.sql` 及 meta。

**接口** `resolveBailianCredential(db, owner, source): Promise<{workspaceId:string,apiKey:string}>` 只在服务端使用。`bindBailianCredential(tx, owner, source, targets): Promise<string>` 返回引用 ID。source 是新凭据或用户已有连接引用。targets 仅接受同空间的百炼模型连接、语音、搜索。

- [x] 测试 `assert.equal(sharedRefs.size,1)`，跨账号、跨工作空间、伪造自定义 URL 均拒绝。旧语音首次共享后原记录仍可用，事务失败时保留旧密文。最后一个引用解除前不能删除记录。
- [x] 运行 `bailian-credentials.integration.ts` 确认共享路径缺失。
- [x] 生成 `bailian_credentials` 迁移。建立用户、ID、工作空间、密文和时间字段。模型、语音、搜索表增加带归属的可空引用，约束仅百炼可引用，独立密文及必要 nonce 与引用必须恰有一种。为语音补测试状态、时间、脱敏错误。兼容旧行没有测试时间。沿用 `createCredentials`，增加 `purpose='bailian'`，按新记录 ID 封装。旧记录复用时按原作用域解密后重封装，不能直接复制密文。
- [x] 更新 `secret`、`prepareSpeechSettings`、`createSpeechResolver`、搜索读取和备份验证，覆盖独立和共享两种存储。重跑本项及 `credentials.integration.ts`、`speech-settings.integration.ts`、`settings.integration.ts` 和 Agent typecheck，验证无空密文解密调用。
- [x] 提交 `feat(agent): 支持同一工作空间内复用百炼凭据`。

### Task 3：统一服务端模型预置与能力映射

**文件** 将 `P/ai-service-model-presets.ts` 的数据迁至 `S/ai-service-model-presets.ts`，修改 `P/sync-ai-service-presets.mjs`、`S/provider-presets.ts`、`A/schemas/settings.ts`、`A/mastra/models/{model,model-registry}.ts`、`A/runtime/runtime.ts`。新增 `S/ai-service-model-presets.test.ts`，扩展 `A/mastra/models/model-registry.test.ts`。同步调整规格与调研文档的目录链接。

**接口** `getAiServicePresets(enabled): ProviderPreset[]`、`modelBaseUrl(providerId,workspaceId?): string`。`toReasoningProviderOptions` 增加模型 ID 上下文，按平台和实际 ID 查表。保留 `modelReasoning` 对目录外已存条目的回退。

- [x] 固定初始快照 `expect(counts).toEqual({bailian:[3,39],volcengine:[3,8]})`。断言同名 GLM 的平台 ID 不同，首项为 `qwen3.7-plus` 和 `doubao-seed-2-2-turbo-261215`。非法工作空间、客户端替换端点均拒绝。
- [x] 跑 `pnpm --filter agent test ai-service-model-presets model-registry` 确认缺少目录与转换。
- [x] 服务端加入系列、凭据要求和可选能力元数据，按调研逐项核对原生 ID、上下文、工具、结构化输出和思考档位，未知不声明。北京百炼使用 `https://{WorkspaceId}.cn-beijing.maas.aliyuncs.com/compatible-mode/v1`，工作空间沿用现有 Zod 正则。保留旧五家及自定义行为。新平台通过显式可用清单发布，阶段一不开放，原型脚本读取完整目录且只生成一次两家数据。
- [x] 先运行 `node docs/superpowers/prototypes/sync-ai-service-presets.mjs`，检查 `P/2026-12-21-quick-setup.html` 的快照差异。重跑单测、`pnpm --filter agent test knowledge-doc-generator` 和同步命令的 `--check` 模式。验证目录更新保留历史选择，工作流和聊天发送的参数均按平台转换。
- [x] 提交 `refactor(agent): 统一平台模型目录和推理参数映射`。

### Task 4：解耦搜索工具和 DeepSeek 客户端

**文件** 新增 `T/search-client.ts`，修改 `T/{deepseek-client,web-search,web-fetch}.ts`、`A/mastra/agents/personal-assistant.ts`、`A/runtime/{runtime,mastra}.ts`、`S/settings.ts`。测试 `T/deepseek-tools.test.ts`、`A/mastra/agents/personal-assistant.test.ts`、`I/runtime.integration.ts`。

**接口** `SearchClient.search(input,signal?): Promise<{results:SearchResult[]}>` 和 `fetchPage(input,signal?): Promise<{title:string,content:string}>`。`getRequestSearchClient(context): Promise<SearchClient|null>` 先校验请求所属用户。直接搜索与两项工具使用同一按用户构造的客户端工厂。

- [x] 测试三个入口命中相同配置，`assert.equal(unconfigured.status,409)` 用于直接搜索。测试工具缺配置提示、空可选评分、历史字段、纯文本、取消、Unicode 截断及并发不同账号无串用。
- [x] 运行 `pnpm --filter agent test deepseek-tools personal-assistant` 和 `runtime.integration.ts`，确认不能注入通用客户端。
- [x] 迁出通用输入与结果契约，保留 DeepSeek 特有解析。保留工具 ID、查询长度 1–128、结果数 1–50、默认 5、`WEB_FETCH_MAX_CHARACTERS` 和截断信息。来源日期、图标、评分和权威度允许缺失。移除工具说明和直接搜索返回类型的厂商限定，保留测试环境的 DeepSeek 地址替换边界。无配置或失败不切换供应商。
- [x] 重跑红测和 `pnpm --filter web test web-tool`，验证历史检索展示不回归。阶段一结束时，旧用户不重新输入密钥即可使用原搜索与语音。
- [x] 提交 `refactor(agent): 统一联网搜索与网页读取的运行时接口`。


## 阶段二　百炼单平台闭环

### Task 5：百炼搜索和网页读取适配器

**文件** 新增 `T/bailian-search.ts`、`T/bailian-search.test.ts`，修改 `T/search-client.ts`、`S/model-connection-tester.ts` 及其测试。

**接口** `createBailianSearchClient({workspaceId,apiKey,fetchImpl}): SearchClient`，`probeSearch(client,signal): Promise<{search:ProbeResult,fetch:ProbeResult}>`。`ProbeResult` 是成功或带脱敏错误码的失败，未执行的子步骤记为跳过。

- [x] 为 [MCP 工具列表](https://help.aliyun.com/zh/model-studio/mcp-api/tool/list)和[工具调用](https://help.aliyun.com/zh/model-studio/mcp-api/tool/call)准备脱敏夹具。断言 `expect(fetchProbe.ok).toBe(false)` 覆盖 HTTP 200 但 `success=false`、`data.isError=true`、正文为空。覆盖缺少可选字段、工具缺失与权限不足。
- [x] 跑 `pnpm --filter agent test bailian-search model-connection-tester`，确认新适配器缺失。
- [x] 在官方北京端点解析 WebSearch 和 WebFetch 的工具名与入参，核对返回的标题、来源 URL、摘要和正文。无效 URL 不传递，拒绝带凭据、非公开地址或非 HTTP(S) 的读取。固定测试词和公开页面，不使用用户内容。区分鉴权、授权、限流、超时、格式和取消。仅当两个步骤都成功才允许写入搜索配置。
- [x] 重跑测试，验证模拟网络只命中允许端点，模型不依赖内置联网选项，不需要 DeepSeek Key。没有实测样本的字段在 Task 12 核对后才能对外开放。
- [x] 提交 `feat(agent): 接入百炼搜索与网页读取工具`。

### Task 6：按项探测与原子保存

**文件** 新增 `S/ai-services.ts`、`S/ai-services.test.ts`、`I/ai-services.integration.ts`。修改 `A/schemas/settings.ts`、`S/{settings,model-connection-tester,speech,search-settings,bailian-credentials}.ts`。

**接口** `SettingsStore.connectServices(version:number,input:ConnectServicesInput,signal:AbortSignal): Promise<ConnectServicesResult>`。输入 `{provider,modelIds,speech,webSearch,credentials}`，百炼凭据为 `{shared:{apiKey,workspaceId}}` 或 `{shared:{connectionId}}`。结果 `{settings,results}`，每项含 `service`、可选 `modelId` 或 `step`、`status`、`autoSelected`、可选 `errorCode`。结果状态限定 `saved | failed | skipped`，搜索子步骤单独记录探测结果。拒绝无关或重复的凭据来源。

- [x] 测试 `expect(maxInFlight).toBeLessThanOrEqual(3)`，反序返回、第一项无权限、第二项成功、搜索成功但读取失败时，`assert.equal(defaultId,second.id)`，旧搜索不变，版本只加 1。测试全部失败、全部已存在、没有开启服务、51 个模型、跨用户引用、取消及两个同版本并发提交。
- [x] 运行 `pnpm --filter agent test ai-services` 和 `ai-services.integration.ts`，确认现有整批失败和无条件改选不符合断言。
- [x] 复用 `workspace` 正则、`testSpeechConnection`、`probeSearch`、模型逐项探测。平台预置只允许目录 ID。移除同连接重复项并按目录排序，服务端拒绝已知的百炼 `sk-sp-` 套餐密钥。先核对版本和来源再探测，不在事务内等待厂商。已存在的项目标跳过，全部跳过时返回原快照。超时和取消向下传递，部分失败只重试缺项。
- [x] 复用 `versionedChange`、`initialDefaults` 和同一事务内的写入函数。将 `writeSpeechSettings` 拆出独立的选用步骤。模型逐条成功入库，优先保留旧可用模型和既有默认值。显式复用百炼连接时仅为成功项创建引用。冲突、事务异常或提交前取消时不留半条连接。原有 `createModels` 等入口不退化。
- [x] 重跑上述测试和 `settings.integration.ts`、`speech-settings.integration.ts`。确认全部失败不增加版本，冲突一方 409，密钥和厂商原始响应不出现在返回或日志中。
- [x] 提交 `feat(agent): 批量接入已通过测试的 AI 服务`。

### Task 7：区分追加、切换、换密钥和重新测试

**文件** 新增 `S/service-selection.ts`、`I/service-selection.integration.ts`，修改 `S/{settings,ai-services,bailian-credentials,search-settings,speech}.ts` 和 `A/schemas/settings.ts`。

**接口** `SettingsStore.manageService(version,input,signal): Promise<ConnectServicesResult>`。`ManageServiceInput` 以 `action` 区分 `add | switch | replace | retest`。目标为服务与供应商或已保存连接 ID，换模型密钥时附 `confirmedModelIds`。新增平台模型使用 Task 6，共享同一套测试和默认值逻辑。

- [x] 测试 `assert.equal(afterAppend.active,before.active)`、`assert.equal(afterSwitch.active,target)`。覆盖旧语音保存意图、旧搜索只传密钥、未接入目标、切换失败、取消、重测失败及同一百炼空间多条可复用连接。
- [x] 运行 `service-selection.integration.ts` 验证新增与改选尚未分离。
- [x] 追加只补空或唯一选项，显式切换只使用已接入目标并先验证。兼容旧语音显式选用，旧搜索仅更新 DeepSeek。重新测试从保存记录读取，更新测试状态、时间和脱敏错误，保留所有当前选择。单项换密钥只替换该项引用。
- [x] 同模型连接的密钥变更先核对受影响条目集合，未确认或集合已变时拒绝。并发上限 3，全部绑定模型通过才换整条连接，失败不影响独立服务。守住旧模型接口的换密钥入口，禁止追加模型时隐式改密钥。
- [x] 重跑本项与 `bailian-credentials.integration.ts`、`speech-settings.integration.ts`、`settings.integration.ts`，比较变更前后的连接 ID、密钥归属与工作流绑定。
- [x] 提交 `feat(agent): 分离服务接入与当前选择`。

### Task 8：发布版本化设置契约

**文件** 修改 `A/schemas/settings.ts`、`S/{settings,speech,provider-presets}.ts`、`A/api/routes/{settings,settings.routes}.ts`、`A/api/server.ts`、`A/main.ts`。测试 `A/api/openapi.test.ts`、`I/{openapi,ai-services,service-selection}.integration.ts`。同步修正 `W/lib/http/rpc.type-test.ts` 和受新增字段影响的设置测试夹具。

**接口** `GET /settings` 同版本返回 `providerPresets`、`connections`、`models`、`conversationDefaults`、`workflowModels`、`speechSettings`、`searchSettings`、`reusableConnections`、`version`。保留 `webSearch` 兼容字段及 `GET /settings/speech`。`POST /settings/ai-services` 调用 `connectServices`，`PUT /settings/ai-services` 调用 `manageService`。

- [x] 断言 `assert.equal(response.settings.version,before.version+1)`。检查旧字段仍只表示 DeepSeek、未登录、缺 If-Match、400、409、422、部分成功 200，验证响应中没有密钥、密文或可跨用户使用的引用。两项 API 注册到 OpenAPI 与 RPC。
- [x] 跑 `pnpm --filter agent test openapi` 和本项三份集成测试，确认新路由及字段缺失。
- [x] 沿用 `requireOwner`、`version(c)`、请求取消信号及现有中间件。用同一数据库快照读取各配置，避免拼接错版；兼容历史默认值补齐后重读版本。成功和全部失败均提供逐项结果，只有成功写入才改变版本。百炼开放目录，保留火山语音，暂不暴露整套方舟配置。传输注入同时覆盖验证和运行时，不将新平台流量发送给 DeepSeek 测试代理。
- [x] 重跑测试及 `pnpm --filter agent rpc:types`、`pnpm --filter web typecheck`。查看生成契约中密钥仅存在于写请求，旧调用方保持可用。
- [x] 提交 `feat(api): 提供 AI 服务快照与批量接入接口`。

### Task 9：Web 端草稿、请求和密钥提示

**文件** 修改 `W/lib/http/{rpc-types,rpc.type-test}.ts`、`F/api.ts`、`F/models/use-model-options.ts`，新增 `F/use-ai-services.ts` 和 `F/api-key-field.tsx`。测试 `F/api.test.ts`、`F/versioned-settings.test.tsx`、新增 `F/api-key-field.test.tsx` 和 `F/use-ai-services.test.tsx`。

**接口** `settingsApi(scope).connectServices(version,input)` 与 `manageService(version,input)` 返回 RPC 推导的结果。`useAiServices(scope)` 提供 `settings,drafts,busy,results,submit,manage,retry,reset`。`ApiKeyField` 接收平台、服务、值、变更回调和错误提示，复用设置现有密码显示控制。

- [x] 断言 `expect(sent.headers['If-Match']).toBe('"7"')`。覆盖选择卡片后再切回、取消、Scope 失效、旧版本响应、409 和响应丢失。测试 `sk-sp-` 前有空白仍即时提示、改正清除，非百炼和自定义不误伤。
- [x] 跑 `pnpm --filter web test features/settings/api.test use-ai-services api-key-field versioned-settings`，确认缺少新契约与组件。
- [x] 各供应商草稿按当前 Scope 和编辑期隔离。复用时不发送明文，新输入时不发送旧引用。单次提交禁止连点，422 展示逐项失败。409 或提交结果不明先重读并对比，不自动重复计费操作。丢弃旧身份结果，只发布更高或相同有效版本，刷新模型选项和关联设置。离开时取消并清空凭据。
- [x] 使用规格 `3` 的四条提示、误填错误和 `aria-describedby`。百炼套餐密钥阻止按钮和回车提交，火山各项仅提示正确来源。不把任何密钥写入路由、缓存或本地存储。重跑测试和 Web typecheck。
- [x] 提交 `feat(web): 管理 AI 服务草稿与密钥校验`。

### Task 10：高级配置的三个分项

**文件** 修改 `F/models/{model-settings,add-model-dialog}.tsx`、`F/{speech-settings,web-search-settings}.tsx`，新增 `F/service-provider-settings.tsx`，更新各自同名测试和 `F/conversation-settings.test.tsx`。复用 `F/settings-ui.tsx`，保留原四个设置接口在兼容路径的语义。

**接口** `ServiceProviderSettings({service})` 接受 `'speech' | 'webSearch'`，使用 `useAiServices`。模型添加按接入平台分组，新增百炼复用 Task 6，原厂和自定义保留现有处理。

- [x] 用 Testing Library 断言 `expect(screen.queryByRole('radio')).toBeNull()` 限定在模型列表内。验证添加不覆盖默认模型、同名平台可辨、编辑删除保护和受影响模型确认。搜索和语音验证无选项、唯一选项、追加两家、单选预览、取消和切换失败。
- [x] 运行 `pnpm --filter web test model-settings add-model-dialog speech-settings web-search-settings conversation-settings`，确认现有单保存流程和新交互不符。
- [x] 单选区只渲染已接入项，未接入项走「接入其他供应商」。区分草稿选中和「当前使用」。改选提交成功才更新，重测不切换。明确列出换密钥受影响模型、工作空间和共用服务，用户取消不提交。各密钥输入复用 Task 9，模型管理保留原有编辑、删除和自定义能力。
- [x] 重跑红测及 `pnpm --filter web check:deps`，确认高级配置可分别接入百炼的每项服务。
- [x] 提交 `feat(web): 支持分项添加模型和切换服务供应商`。

### Task 11：AI 服务入口、概览与首次接入

**文件** 新增 `W/routes/settings/ai-services.tsx`、`F/{ai-services,service-model-picker}.tsx`、`F/ai-services.test.tsx`。修改 `W/routes/settings/index.tsx`、`W/app/workspace/use-auth-navigation.ts`、`F/{settings-tabs,settings-layout}.tsx`、`F/settings-route-storage.ts`、`F/models/model-options.ts` 和 `apps/web/ARCHITECTURE.md`。扩展 `F/settings-layout.test.tsx`、`F/settings-route-storage.test.ts`、`F/models/model-options.test.ts`。

**接口** `AiServices` 按快照显示概览或表单。`ServiceModelPicker({models,connectedIds,selectedIds,onChange})` 只报告新增 ID。五个一级标签和三个二级标签共享路径映射。工具栏、示例数据与模拟进度不进产品。

- [x] 测试首次选择百炼、第一个自研模型、三个开关，`expect(submitted.modelIds).toEqual([firstId,thirdId])` 覆盖反序勾选、筛选与折叠。未选新模型禁用。测试旧地址高亮、键盘导航、未登录跳转、服务概览、跳过项目、状态不明和仅重试失败项。
- [x] 运行 `pnpm --filter web test ai-services settings-layout settings-route-storage model-options`，确认旧导航不能呈现新入口。
- [x] 顶层依次为 AI 服务、账户设置、会话配置、工作流、外观。新用户默认 `/settings/ai-services`，保留历史位置和原三个分项路由。同步授权白名单和位置校验，路由树通过现有生成器更新。模型按系列和名称或 ID 筛选，已接入项只读。保存前提示预期默认值、可能开通或计费，保存后展示实际选用和失败原因。重复提交只重试未保存项，独立密钥丢弃后要求重填。
- [x] 重跑红测、`pnpm --filter web build`、`pnpm --filter web typecheck`、`pnpm --filter web check:deps`。检查生成路由差异及原复述、模型选择器深链。禁止手改 `W/routeTree.gen.ts`。
- [x] 提交 `feat(web): 增加 AI 服务概览与单平台接入入口`。


### Task 12：百炼单平台验收

**文件** 扩展 `apps/agent/tests/helpers/providers.ts`、`I/{ai-services,runtime,workflow,retelling-finish}.integration.ts`、`F/ai-services.test.tsx`，核对 `A/runtime/runtime.ts` 和 `A/services/retelling/assessment.ts` 的模型能力判断。实测结果写入 `docs/百炼与火山引擎接入调研.md`。

**接口** 测试夹具提供 `createBailianFixture(): {fetchImpl:typeof fetch,calls:ProviderCall[]}`，以注入方式替代外部传输，记录能力、请求目标及脱敏结果。沿用现有可注入语音连接。仅测试环境提供夹具。

- [x] 新账户只填一把百炼 Key 和一个工作空间，串联模型保存、流式对话、语音、复述报告、知识工作流、工具检索、读取来源与直接搜索。断言 `assert.equal(deepseekCalls.length,0)`。另一账号保留旧火山语音及 DeepSeek 搜索，追加百炼不改选。覆盖未授权模型、空正文和换工作空间。
- [x] 运行本项四份集成测试和 `pnpm --filter web test ai-services`，从缺少模拟响应或错误的调用目标开始验证。
- [x] 补全夹具和全链路用例。对已知不支持工具调用或结构化输出的模型，在依赖该能力的操作发出前返回明确的换模型提示，并断言未产生该次外部调用。未声明能力的历史模型沿用原路径。将真实工具名、字段、错误码与测试样本逐项比对。仅在已授权测试环境使用真实账号走一次完整流程，记录平台、时间、能力和脱敏结论。无授权时明确标记实测未完成，不把模拟结果算作真实可用。
- [x] 重跑测试及 `pnpm --filter agent test:backend`。检查没有回落 DeepSeek，百炼密钥不发给自定义端点，旧用户无重配提示。该阶段达到可独立验收状态后再开放百炼入口。
- [x] 提交 `test(agent): 覆盖百炼单平台接入与旧配置兼容`。

## 阶段三　火山引擎与多平台共存

### Task 13：接入方舟和豆包搜索

**文件** 新增 `T/volcengine-search.ts` 及同名测试，修改 `T/search-client.ts`、`S/{ai-services,service-selection,search-settings,provider-presets,ai-service-model-presets}.ts`、`A/schemas/settings.ts`、`A/mastra/models/model-registry.ts`。测试 `S/ai-services.test.ts`、`A/mastra/models/model-registry.test.ts`、`I/ai-services.integration.ts`。

**接口** `createVolcengineSearchClient({apiKey,fetchImpl}): SearchClient`。`provider='volcengine'` 时 `credentials` 只接受已勾选的 `models`、`speech`、`webSearch` 三组，每组分别使用 `{apiKey}` 或同用途 `{connectionId}`。禁止 `shared`、跨用途复用或覆盖预置域名。

- [x] 以三把不同合成密钥验证 `expect(new Set(destinationsByKey[key]).size).toBe(1)`，按产品统计。测试方舟流式与推理档位、搜索正常但 Fetch 无权、空 `ContentText`、网页失败、超时取消及仅开启语音。
- [x] 跑 `pnpm --filter agent test volcengine-search ai-services model-registry` 和 `ai-services.integration.ts`，确认缺少火山适配。
- [x] 方舟模型使用 `https://ark.cn-beijing.volces.com/api/v3` 和实际版本 ID。保留语音小时版 `volc.seedasr.sauc.duration` 及现有 WebSocket。搜索和网页读取复用豆包搜索按量 Key，分别调用 `/search_api/web_search` 和 `/search_api/fetch`，校验目标页状态、空内容与业务错误，不假定正文是 Markdown。加入运行时和探测工厂，确认订阅密钥错误不影响模型或语音的成功写入。
- [x] 重跑红测、`pnpm --filter agent test volcengine` 和 Agent typecheck，验证已有语音仍正常。启用火山模型和整套服务的能力清单，保留百炼独立配置。
- [x] 提交 `feat(agent): 接入火山方舟和豆包联网搜索`。

### Task 14：火山分项凭据与混用体验

**文件** 修改 `F/{ai-services,service-provider-settings,api-key-field,service-model-picker}.tsx`、`F/use-ai-services.ts`、`F/models/add-model-dialog.tsx`。测试 `F/{ai-services,web-search-settings,speech-settings,conversation-settings,workflow-settings}.test.tsx`、`W/features/chat/components/model-selector.test.tsx`。

**接口** `volcengine` 草稿按服务保存独立的新密钥或复用引用。复用 `connectServices`、`manageService` 和现有模型选项缓存。表单、模型弹窗及高级配置共用同一目录与提示。

- [x] 验证 `expect(Object.keys(payload.credentials)).toEqual(['speech'])` 对应只开启语音。再覆盖三开关、已有火山语音、追加第二家、折叠筛选、同时接入三种来源的 GLM、手动切换失败与重试。
- [x] 运行 `pnpm --filter web test features/settings model-selector`，确认缺少三组独立凭据交互。
- [x] 依服务端可用清单展示火山卡片。随开关只收集所需新密钥，显示真实缺少数量和分别获取链接。复用凭据时不回填。按平台和实际模型 ID 选择，聊天、会话配置和工作流列表展示接入平台。新增搜索不会改选模型或语音，切换模型不联动搜索。保留旧原厂和自定义入口。
- [x] 重跑红测、Web typecheck 和 `pnpm --filter web check:deps`，对照原型检查百炼、火山和混用概览，核对切换 Scope 后草稿不可恢复。
- [x] 提交 `feat(web): 支持火山按服务接入和多平台模型选择`。

### Task 15：迁移回归、发布与回退演练

**文件** 在前序接口与版本测试基础上，新增 `I/ai-services-upgrade.integration.ts` 与 `S/verify-credentials.ts`。扩展 `I/{schema,runtime,service-selection,joint}.integration.ts`、模型探测、设置重测和聊天选择器测试，补充 Chromium 键盘验证。在 `docs/百炼与火山引擎接入调研.md` 记录验证矩阵、迁移对账和回退结果。

**接口** 使用真实设置路由和生产运行时，供应商网络以注入夹具隔离。数据库迁移从旧版 `0016_drop_speech_resource_id` 快照和空库分别开始，备份验证沿用 `A/cli/verify-restore.ts`。

- [x] 测试 `assert.deepEqual(after.oldBindings,before.oldBindings)`，对比模型连接、条目、会话、工作流、默认推理档位、语音和搜索。覆盖同用户双窗口 409、提交后断网再读取、改密钥失败、无授权引用与跨用户缓存。
- [x] 先运行上述集成测试和 `pnpm --filter web test versioned-settings`，确认夹具能检出遗漏的旧绑定、错误归属或恢复失败。
- [x] 在隔离库备份并演练暂停旧写入、增量迁移、数量与外键对账、旧密文解密、新增共享凭据、备份恢复和再次使用。回退先隐藏新增入口并保留兼容服务端。恢复旧二进制前用一致备份或经验证的反向迁移，明确写入差额处理，不直接删表或回放旧密钥。
- [x] 依次执行 `pnpm typecheck`、`pnpm test`、`pnpm --filter agent test:db`、`pnpm --filter agent test:backend`、`pnpm --filter web lint`、`pnpm --filter agent build`、`pnpm --filter web build` 和原型快照 `--check`。与基线比对，新增失败全部修复，检查路由、数据库快照、OpenAPI 与依赖图差异。
- [x] 浏览器核对桌面及 320、375 px 宽度、明暗主题、键盘、深链与取消。按规格第 6 节逐行记录模拟和已授权的真实验证，分别覆盖百炼单平台、火山单平台和两家混用。确认首次开通费用提示、三项服务实际调用和报告生成；未实测能力单列，不宣布已验证。
- [x] 提交 `test: 验证 AI 服务升级与多平台回退路径`，核对 `git status --short` 和任务提交记录，交付变更、验证结果和剩余限制。
