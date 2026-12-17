# Phase 6 · Web / Desktop 双端接入实现计划

> **面向代理式工作者：** 必需子技能：使用 superpowers:subagent-driven-development（推荐）或 superpowers:executing-plans，逐任务实现此计划。步骤使用复选框（`- [ ]`）语法进行跟踪。

**目标：** 让两端用户无需配置服务即可打开公共首页，按需登录后在独立后端继续自己的学习，换户、换服务和重启不串数据。

**架构：** 公共外壳常驻，私人工作区随已核验主体和代次挂载。每次请求绑定发起时的工作区，服务端只信任会话，额外比对预期主体。Desktop 仅交付 Electron 外壳和 Web 资源，构建时确定服务和持久分区。

**技术栈：** TypeScript、React、TanStack Router、Vite、AI SDK、Hono、Better Auth、Mastra、PostgreSQL、Electron、Vitest、node:test。

**规格：** [已批准设计及 V1–V6](../specs/2026-12-17-phase-6-client-integration-design.md) · [执行账本](../progress/feynman-learn-partner.md) · 基线 `99af292` · 分支 `feat/phase-6-client-integration`。

## 全局约束

- 按 D10 原地独立分支、`subagent-driven-development` 串行执行，每项由新的实现者完成、独立审查规格与质量。2026-12-17 计划已确认。每项开始更新账本当前位置；结束记录证据、缺口、下一步，下一项补前一提交哈希。每 Task 一次中文 Conventional Commit，整分支独立审查一次，单 PR，不自动合并。
- 各项最后一步均指：勾选已证实步骤，`git diff --check`，只暂存该项文件、计划及账本，核对 `git diff --cached --stat` 后按给定消息提交。6.1 一并带入已批准设计和 #7 合入记录。不得暂存原型、分享目录或编辑器配置。
- 仅使用本机隔离 PostgreSQL（5433）及本地模型、搜索替身；不读开发 `.env`，不运行根 `db:migrate`，不访问真实供应商。先验证替身已注入，意外外联立即停止。不同数据库套件串行运行，每套前 `pnpm db:test:up` 并核实回环地址、端口和测试库；不重置开发卷。
- 认证、普通请求、流式请求及取消共用同一服务解析和凭据策略。保留 `app://mastra-shell`；非回环要求 HTTPS。真实 Electron 无法直连则停止并另审，不改用前端令牌或临时桥接。
- 不迁移旧数据，不删除旧库和旧入口（Phase 7）。不引入注册开关查询、服务配置页、设备管理或游客账户。原型场景栏不进产品。自动化验证行为和协议，不锁定文案、尺寸或样式类名。

## 审查重点

1. 连按发送、取消再登录：仅一层弹窗，文字仍在，无自动发送或付费调用（6.4）。
2. 账户切换时旧请求刚发出或迟到：广播未达也不能误写，A → B → A 不接受旧结果（6.1、6.3）。
3. 网络中断后刷新或重启：待退出状态继续锁定，重试不退出新主体（6.3）。
4. 旧深链、列表暂时失败或本机存储不可用：不展示旧内容、不误清有效选择，正常权限核验不降级（6.6）。
5. 设置和身份同时变化：区分两种 409，不用新版本自动覆盖旧表单（6.7）。

---

## 文件与执行约定

下文路径相对于仓库根，`B/` = `apps/agent/src/backend/`，`W/` = `apps/web/src/`，`F/` = `apps/web/src/features/`，`D/` = `apps/desktop/`。花括号枚举同目录文件。每项列出主要落点，同步修改受签名影响的调用方与已有测试，不手改生成路由树。

| 边界 | 新建 | 修改职责 |
| --- | --- | --- |
| 身份契约 | `B/expected-user.integration.ts` | `B/server.ts` 在业务与账户写入前核对主体；同步集成客户端 |
| 客户端基础 | `W/lib/workspace.ts`、`F/auth/{api,session}.ts`、`F/auth/session-provider.tsx` | `W/lib/{config,request}.ts` 负责地址、凭据、失效；会话层负责代次与锁定 |
| 界面 | `F/auth/{auth-dialog,guest-home}.tsx`、`F/settings/{account-settings,change-password-dialog}.tsx`、`W/routes/settings/account.tsx` | 根路由分流，侧栏、设置和聊天共享认证入口 |
| 业务 | `W/lib/workspace-storage.ts` | 迁移 chat、settings、knowledge-base 和 knowledge-doc 的请求及恢复，不复制业务实现 |
| 桌面与验收 | `D/electron/service.ts`、`B/client.smoke.mjs` | 打包脚本、主进程及隔离联测；测试文件见各项 |

按 6.1 → 6.10 顺序执行，先完成基础契约，再依次切换业务；中间提交只证明该项，不单独发布。命令从仓库根运行：`BTEST` = `pnpm --filter agent test:backend`，`WEB <筛选>` = `pnpm --filter web exec vitest run <筛选>`，`DESK` = `pnpm --filter desktop test`。红灯必须命中指定断言，环境、导入和编译错误不算；绿灯为相同命令零失败、对应包 `pnpm --filter <包名> typecheck` 退出 0。使用现有测试夹具构造以下断言中的输入，代码为关键断言而非完整文件。

### Task 6.1：服务端预期主体契约（V2、V3）

**文件：** 修改 `B/{server,fixture}.ts`、`B/{server,chat,settings,documents,workflow,joint}.integration.ts`，新增 `B/expected-user.integration.ts`。核对 `B/{conversation,chat,settings,document,workflow}-routes.ts` 的入口覆盖。

**接口：** 复用 `requireOwner(headers: Headers): Promise<Owner>`；在 `B/server.ts` 增加 `checkExpectedUser(headers: Headers, userId: string): void`。失败返回 `409 {error:'identity_changed'}`；无会话优先 401，服务故障 503。

- [x] 1. 用两个真实测试会话和旧窗口请求验证 `assert.equal(stale.status,409)`、`assert.equal((await stale.json()).error,'identity_changed')`、`assert.deepEqual(afterB,beforeB)`。覆盖缺头、错误头、正确头、未登录、预检、流、改昵称、改密及退出。
- [x] 2. 运行 BTEST，确认旧实现接受错配请求。
- [x] 3. 在 Hono 业务入口和三个账户写入口比对同一请求会话与 `X-Expected-User-Id`，在调用处理器前终止错配；不得消费原始请求体或丢失多条 Cookie。`/identity`、会话查询、注册、登录与 OPTIONS 不要求该头。将 `B/fixture.ts` 的 `registerClient` 返回值扩展为原字段加 `userId:string`，从成功注册响应的副本读取，不消耗原响应。同步所有走新服务的测试客户端，保留故意缺头样例。
- [x] 4. 重跑 BTEST、Agent 类型检查和 `pnpm --filter agent test:identity`；验证预检允许身份头及 `If-Match`，验证 B 的资料、数据和登录仍在。
- [x] 5. 提交 `feat(agent): 校验双端请求的预期账户`。

### Task 6.2：统一服务源与请求传输（V2、V3、V6）

**文件：** 修改 `apps/web/vite.config.ts`、`W/lib/{config,request}.ts`；新增 `W/lib/workspace.ts`；测试 `W/lib/config.test.ts`、新增 `W/lib/workspace.test.ts`。

**接口：** `resolveServiceOrigin(value: string | undefined, desktop: boolean, webOrigin: string): string`；`Scope = Readonly<{origin:string; userId:string; epoch:number; signal:AbortSignal}>`；`workspaceFetch(scope: Scope, fetchImpl?: typeof fetch): typeof fetch`。沿用 `request<T>(path, init, fetchImpl)` 的 JSON/204 解码，保留原始流响应。

- [x] 1. 增加 `expect(resolveServiceOrigin(undefined,false,'https://learn.test')).toBe('https://learn.test')`、`expect(sent.headers.get('X-Expected-User-Id')).toBe('A')`、`expect(sent.credentials).toBe('include')`。覆盖 Desktop 缺值、非回环 HTTP、凭据、路径、查询、片段、其他来源和调用方取消。
- [x] 2. 运行 `WEB src/lib/config src/lib/workspace`，确认现有默认 4111 和请求头不符。
- [x] 3. Web 默认同源，显式使用 `VITE_BACKEND_BASE_URL` 时规范化为 origin；移除 `VITE_MASTRA_URL` 和旧注入依赖。Vite 关闭文件式环境加载，直接从构建进程显式注入公开地址，Desktop 缺失或无效时构建报错。私有 fetch 捕获不可变 scope、合并取消信号、拒绝跨源目标；公共认证也带 Cookie，但不带主体头。保留状态和错误码，识别身份冲突时不得消耗调用方的流。
- [x] 4. 重跑上述 WEB、Web 类型检查和 `pnpm --filter web build`；清除进程中的地址后单独执行 `pnpm --filter web build:desktop` 应因缺地址失败，不以其他构建错误代替。
- [x] 5. 提交 `feat(web): 统一服务地址与工作区请求传输`。

### Task 6.3：身份核验、换户与退出锁（V2、V3）

**文件：** 新增 `F/auth/{api,session}.ts`、`F/auth/session-provider.tsx` 和 `F/auth/session.test.ts`，修改 `W/lib/workspace.ts` 的失效通知接线。

**接口：** `Account = {id:string; name:string; email:string}`；`readAccount(signal: AbortSignal): Promise<Account|null>`；`useSession()` 暴露 `state`、`verify():Promise<void>`、`signOut():Promise<void>`。状态为 `checking | guest | ready | unavailable | signingOut`，仅 ready 提供 `account` 和 6.2 的 `scope`。`isCurrent(scope:Scope):boolean` 必须比较代次。

- [x] 1. 使用可控 Promise 和两个共享存储的窗口模拟：`expect(isCurrent(firstA)).toBe(false)`、`expect(afterLate401.account.id).toBe('A')`、`expect(restarted.state.kind).toBe('signingOut')`、`expect(signOutB).not.toHaveBeenCalled()`。覆盖空 200、主体不一致、并发 401、503、存储写失败与重试。
- [x] 2. 运行 `WEB src/features/auth/session`，确认迟到结果或待退出恢复断言失败。
- [x] 3. 先 `/auth/get-session`，非空再 `/identity` 比对 ID。启动、重新可见、`pageshow` 及跨窗口身份通知先遮蔽再核验；只有身份改变才重建工作区。用代次和 AbortController 使旧回调失效，业务 401 或 `409 identity_changed` 合并核验，不把普通认证失败当掉线。
- [x] 4. 退出先以服务源为键持久化待退出主体 ID，通知其他窗口并卸载私人视图，再用原身份头 POST `/auth/sign-out`。存储写失败时锁住当前窗口并提示重试，不报告成功。重启优先处理标记；空会话或其他主体不再发旧退出，清除对应标记并重新核验。广播只发变更通知，不发资料。重跑 WEB 与类型检查。
- [x] 5. 提交 `feat(web): 管理账户核验与跨窗口退出状态`。

### Task 6.4：公共外壳与按需登录（V1、V2）

**文件：** 修改 `W/app/{app,app-shell,app-sidebar}.tsx`、`W/routes/{__root,index}.tsx`、`W/routes/settings/{route,index}.tsx`、`F/auth/api.ts`；新增 `F/auth/{auth-dialog,guest-home}.tsx`、`F/auth/guest-flow.test.tsx`；回归 `W/app/app-storage-failure.test.tsx`。

**接口：** `openAuth(intent: 'account'|'draft'|'login'|{path:string}):void` 仅存受信任站内目标；`signIn(email:string,password:string):Promise<void>`、`signUp(name:string,email:string,password:string):Promise<void>`。认证后调用 6.3 的 `verify()`；`takeGuestDraft():string|null` 只消费一次。

- [x] 1. 用角色和表单行为断言 `expect(privateRequests).toHaveLength(0)`、`expect(screen.getAllByRole('dialog')).toHaveLength(1)`、`expect(send).not.toHaveBeenCalled()`；覆盖取消保留草稿、注册无会话、键盘关闭、私人深链取消及访客外观可用。
- [x] 2. 运行 `WEB guest-flow app-storage-failure`，确认原全局 Provider 会请求私人数据。
- [x] 3. 将主题和字号留在公共层，根路由仅 ready 时挂载 ConversationsProvider、KnowledgeDocBridge、ChatRuntimeHost。公共首页复用输入外观，不启动模型、历史或建议请求。发送、选择模型、搜索与私人路由触发弹窗；取消深链用 replace 回首页。核验中等待，故障显示重试。齿轮访客默认外观，Tab 入口同样受控。
- [x] 4. 侧栏底部单行左「登录」或头像昵称、右主题与设置图标。共用无可见标题的弹窗，提供读屏名称、焦点恢复、密码清理、确认校验、防连点、登录注册互切。成功后仅恢复有效目标或待发送草稿，不重放操作；注册无会话回登录保留邮箱。重跑 WEB 与类型检查。
- [x] 5. 提交 `feat(web): 支持公共首页和按需认证弹窗`。

### Task 6.5：账户设置与改密（V1、V2）

**文件：** 新增 `W/routes/settings/account.tsx`、`F/settings/{account-settings,change-password-dialog}.tsx`、`F/settings/account-settings.test.tsx`；修改 `F/settings/{settings-tabs.tsx,settings-layout.tsx,settings-route-storage.ts}`、`F/auth/api.ts`、`W/app/app-sidebar.tsx`。

**接口：** `updateName(scope:Scope,name:string):Promise<void>`、`changePassword(scope:Scope,currentPassword:string,newPassword:string):Promise<void>`，经工作区 fetch 调 `/auth/update-user` 和 `/auth/change-password`；退出复用 6.3。

- [x] 1. 覆盖修改成功、失败保留输入、邮箱只读、取消改密和错误确认：`expect(updateBody).toEqual({name:nextName})`、`expect(changeBody.revokeOtherSessions).toBe(true)`、`expect(signOut).toHaveBeenCalledTimes(1)`。
- [x] 2. 运行 `WEB account-settings`，确认现有设置缺少对应操作。
- [x] 3. 新增首个 Tab `/settings/account` 及路由白名单，保留其余顺序。昵称入口直达，保存后重新读取资料更新侧栏。改密弹窗保留标题和其他设备退出说明，清除敏感输入，成功核验当前会话。退出后清空私人路由及输入，不新增账户菜单。
- [x] 4. `pnpm --filter web build` 生成路由，再运行 `WEB account-settings settings-route` 与 Web 类型检查；验证改密失败没有改变当前身份。
- [x] 5. 提交 `feat(web): 接入账户设置与密码修改`。

### Task 6.6：会话、聊天流和非空恢复（V3、V4、V5）

**文件：** 新增 `W/lib/workspace-storage.ts`、`F/chat/workspace-recovery.test.tsx`；修改 `F/chat/{api.ts,chat-transport.ts,conversations-provider.tsx,chat-runtime-registry.ts,chat-runtime-host.tsx,conversation-runtime-slot.tsx}`、`F/settings/settings-route-storage.ts`、`W/routes/chat/$threadId.tsx`。回归 `F/chat/chat-runtime-integration.test.tsx`。

**接口：** `scopeKey(scope:Scope,kind:'thread'|'settings'):string` 使用 JSON 编码的 `[origin,userId,kind]`，不含代次；`selectThread(ids:readonly string[],target:string|null,last:string|null):string|null`。`createChatTransport` 与会话 API 的依赖改为发起时绑定的 `workspaceFetch(scope)`，不从全局读取当前用户。

- [x] 1. `expect(selectThread(['a','b'],null,'b')).toBe('b')`、`expect(selectThread(['a','b'],'a','b')).toBe('a')`、`expect(selectThread([],null,'b')).toBeNull()`。补列表失败不覆盖、存储异常降为内存、旧 URL、同 ID 不同服务、非首项历史内容、退出中流和迟到建议。
- [x] 2. 运行 `WEB workspace-recovery chat-runtime-integration`，确认旧全局选择或发送体不符。
- [x] 3. 仅在列表成功后解析有效目标 → 本人上次位置 → 首项 → 草稿。明确不可读的私人深链回新草稿；本次待发草稿优先，不自动提交。选中 ID 持久化，Tab 使用会话存储。换户清 URL、旧运行时与回调，登出不删除本人下次恢复所需的选中 ID。
- [x] 4. 对照 `B/{conversation,chat}-routes.ts` 切换 `/conversations` 及消息、分叉、模型配置、更新删除，接入 `/chat/personalAssistant`、`/context/usage`、`/context/compact`、`/suggestions/welcome`。去掉客户端资源归属，保留线程、AI SDK 流事件、停止与终态；旧代次不能更新 UI 或触发后续请求。重跑 WEB、`WEB src/features/chat` 及类型检查。
- [x] 5. 提交 `feat(chat): 隔离会话恢复与流式运行时`。

### Task 6.7：用户配置与版本冲突（V3、V5）

**文件：** 修改 `F/settings/{api.ts,use-model-options.ts,model-settings.tsx,add-model-dialog.tsx,web-search-settings.tsx,conversation-settings.tsx}` 及对应写入调用方；新增 `F/settings/versioned-settings.test.tsx`。

**接口：** `SettingsView = SettingsResponse & {version:number}` 对齐 `B/settings.ts` 的 `View`，不改旧全局响应。`settingsApi(scope:Scope)` 返回 `getSettings():Promise<SettingsView>` 和现有五个写方法，写方法在原业务参数前加 `version:number`，返回 `Promise<SettingsView>`，删除外部可选 fetch 参数，测试在传输层注入。

- [x] 1. 覆盖首版 0、五类写入、跨户 pending 请求、冲突和密钥：`expect(headers.get('If-Match')).toBe('"0"')`、`expect(writes).toHaveLength(1)`、`expect(update).not.toHaveProperty('apiKey')`。区分身份冲突与设置冲突。
- [x] 2. 运行 `WEB versioned-settings`，确认原请求没有版本头。
- [x] 3. 编辑时捕获表单来源版本，创建、更新、删除模型及保存搜索、对话默认值都携带该版本。成功采用返回快照；普通 409 提供重新加载，不自动重试。模型未改密钥则省略，搜索空值不发替代密钥。取消模块级跨户 pending 复用；无模型沿用添加引导。
- [x] 4. 运行 `WEB src/features/settings`、Web 类型检查及 BTEST，确认旧表单不能覆盖其他端修改，身份冲突转 6.3 而非设置重载。
- [x] 5. 提交 `feat(web): 按用户版本保存模型与对话配置`。

### Task 6.8：知识库、任务恢复与身份路径收口（V3、V5）

**文件：** 修改 `F/{knowledge-base,knowledge-doc}/api.ts`、`F/knowledge-doc/use-knowledge-doc-run.ts`、`F/chat/knowledge-doc-bridge.tsx`、`W/routes/knowledge/$documentId.tsx`；新增 `F/knowledge-doc/workspace-run.test.tsx`，移除不再引用的 `W/lib/identity.ts` 及旧本机身份专用测试。

**接口：** `knowledgeApi(scope:Scope)`、`runApi(scope:Scope)` 分别绑定两组现有 API，去掉 `resourceId` 参数，保留现有业务参数和服务端响应字段；`useKnowledgeDocRun` 从当前私人工作区取 scope。

- [x] 1. 覆盖切户时轮询、延迟保存和旧深链：`expect(createRun).not.toHaveBeenCalled()`、`expect(saveAfterExit).not.toHaveBeenCalled()`、`expect(visibleDocuments).not.toContainEqual(documentA)`；确认恢复先读已有 run，删除后不重建。
- [x] 2. 运行 `WEB workspace-run`，确认旧请求归属或取消行为不符。
- [x] 3. 以 `B/{document,workflow}-routes.ts` 为准，接入 `/knowledge-docs` 列表、访问、编辑、收藏、删除及 `/knowledge-docs/runs` 列表、详情、草稿、resume。断订阅不等于服务端取消，不盲目重发；失效文档回列表。清除全部旧客户端身份读写及业务请求中的归属参数，不动旧后端。
- [x] 4. 运行 `WEB src/features/knowledge`、`pnpm test:web` 与 Web 类型检查；逐项检查前端剩余 `resourceId`、`memory.resource`、旧服务地址及直接 fetch 的用途，业务调用不得绕过身份传输。
- [x] 5. 提交 `feat(web): 隔离知识文档与任务恢复`。

### Task 6.9：Desktop 去内置后端与服务分区（V3、V6）

**文件：** 修改根 `package.json`、`D/{package.json,electron-builder.yml}`、`D/scripts/{build-main,package-resources}.mjs`、`D/electron/{main,preload,app-protocol}.ts`；新增 `D/electron/{service,service.test}.ts`。删除只服务于内置进程的 `D/electron/{agent-process,port}.ts` 及其专用测试；核对 `D/electron/settings.ts`，仅移除本机 Agent 配置和对应测试。

**接口：** `partitionFor(origin:string):string` 返回 `persist:flp-` 加规范化服务源的 SHA-256 十六进制摘要。主进程构建与 Web 构建使用同一 `VITE_BACKEND_BASE_URL` 值，`session.fromPartition` 的协议处理器与 BrowserWindow 指向同一分区。

- [x] 1. 增加 `expect(partitionFor(a)).not.toBe(partitionFor(b))`、`expect(partitionFor(a)).toBe(partitionFor(normalizedA))` 及分区内资源可加载、无地址构建失败测试。核对打包资源列表不含 Agent。
- [x] 2. 运行 DESK，确认原分区或资源契约失败。
- [x] 3. 移除子进程启动、等待、日志、退出重启、端口及地址 IPC；保留静态协议、导航和窗口行为。调整 `dev:desktop` 不启动或等待 Agent，去掉 `DESKTOP_MASTRA_URL`；打包只生成 Web 和外壳，清除历史 Agent 资源。主进程构建校验同 6.2，分区创建在窗口加载前。
- [x] 4. 重跑 DESK、Desktop 类型检查和 `VITE_BACKEND_BASE_URL=http://127.0.0.1:4111 pnpm package:desktop`。检查 macOS 包内无 Agent、无本机数据库依赖；服务离线仍能打开外壳。运行证据留给 6.10 复验。
- [x] 5. 提交 `refactor(desktop): 按服务分区并移除内置后端`。

### Task 6.10：双端联合验收与交付证据（V1–V6）

**文件：** 新增 `B/{client.smoke,client-smoke-server}.mjs`，修改 `apps/agent/package.json` 增加 `smoke:client` = `node --import tsx src/backend/client.smoke.mjs`。复用 `B/{fixture.ts,joint.integration.ts}` 的测试服务与替身模式、`apps/agent/src/identity-validation/smoke.mjs` 和 `D/scripts/identity.smoke.cjs` 的客户端启动方式；不可把旧身份探针当成产品验收。

**接口：** `pnpm --filter agent smoke:client` 启动受控独立服务、真实 Web 和 Electron 产品窗口，退出码非零表示断言失败或客户端未运行，结束时关闭进程与测试配置目录。只输出场景编号、非敏感结果和版本。

- [x] 1. 先写验收断言：`assert.equal(firstPrivatePaintOwner,expectedOwner)`、`assert.equal(restoredThread,secondThread)`、`assert.equal(unexpectedProviderCalls,0)`、`assert.equal(localAgentChildren,0)`。用隔离负例（例如预期错误线程）运行一次确认脚本确实报错，随后恢复正确断言，不提交故意失败的配置。
- [x] 2. 串行准备 S1、S2：先在 S1 完成双账户恢复与换户，关闭全部服务及连接，保留测试客户端配置目录；核实 5433 隔离容器后，为两个服务分别创建临时业务库并执行现有迁移。S2 使用不同服务源、同一邮箱和不同内容，验证旧深链时保留 S1 记录，最后仅回收本次创建的临时库。Web 在同一测试浏览器配置下使用独立站点，不能仅靠端口隔离 Cookie。Desktop 复用同一测试 userData 先后启动两个地址的构建；进入 S2 首次登录前不得恢复 S1 的会话或选中位置。使用本机响应替身覆盖模型与搜索；只记录场景和断言，不导出 Cookie、密钥或正文。
- [x] 3. 在 Chromium 和 Electron 分别完成 V1 公共入口与取消、V2 注册登录改密撤销及断网退出、V3 A/B 换户、双服务、后退、流中退出和重启。Web 加两标签延迟广播的误写验证。人工检查明暗主题、长昵称、窄窗、折叠、键盘与已批准原型；不以 DOM 单测代替。
- [x] 4. V4 两端各创建至少两条非空会话，选中非首项，核实刷新、根路径重开、Desktop 重启、换户返回、删除和空列表的实际消息归属。V5 完成配置冲突、聊天停止、文档生成恢复。V6 检查真实安装包、进程树和应用占用端口，离线启动再恢复。缺任一证据不得标记对应项通过。
- [x] 5. 运行 `pnpm typecheck && pnpm test`；按全局约束逐套准备后串行执行 `pnpm test:db`、`pnpm --filter agent test:mastra-pg`、`pnpm --filter agent test:identity`、`pnpm --filter agent smoke:identity`、BTEST、`pnpm --filter agent smoke:client`。全部零失败并记录版本、协议、来源、结果与未覆盖环境，不能用本机结果宣称远端 HTTPS 已验收。
- [x] 6. 将 V1–V6 证据写到账本，V4 实证齐全才关闭 R05，R04 继续交 Phase 7。提交 `test(client): 验证双端登录隔离与非空恢复`。

## 分支交付门槛

完成所有 Task 后，对 `99af292..HEAD` 做一次独立整分支审查，复核 #7 M1（找不到原文继续标待核实）。修复后复验受影响矩阵并补录提交，核对账本和 PR 范围。按授权创建一个 PR，登记链接，不自动合并；合入、部署与最终归档分别核实，不提前宣告。
