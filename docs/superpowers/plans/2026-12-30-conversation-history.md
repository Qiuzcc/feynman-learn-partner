# 会话记录一期 · 置顶、独立文件夹与侧栏分页 实现计划

> **面向代理式工作者：** 使用 superpowers:executing-plans，在当前工作区按 Inline Execution 逐任务执行。步骤使用复选框跟踪。

**目标：** 让 Web 和 Electron 用户跨设备整理会话，按需读取长列表，可靠恢复未加载的旧会话。

**架构：** Agent 在 app 保存整理关系，使用业务库只读查询连接 Mastra 线程摘要，按分区过滤后分页。Web 的 ConversationsProvider 组合摘要缓存、分区状态和现有聊天运行时。侧栏与聊天标题栏共用操作，聊天消息链路保持原状。

**技术栈：** pnpm 11.28.5、TypeScript、PostgreSQL、Drizzle、Hono Zod OpenAPI、React、TanStack Router、Base UI、Vitest、Testing Library、Node test。

**规格：** [一期设计](../specs/2026-12-30-conversation-history-design.md) 与 [交互原型](../prototypes/2026-12-30-conversation-history.html)。实现前阅读两者，范围以一期设计为准。

## 全局约束

- 在当前工作区按编号依次执行。各项均以 docs/superpowers/specs/2026-12-30-conversation-history-design.md 为验收依据。前序任务交付的类型以实际导出为准，接口变更需同步调用方和测试。

- 仅交付一期。无搜索入口、最近访问、消息定位或新消息分页。保留 GET /conversations、ConversationDTO、/chat/$threadId、每页 50 条的聊天历史和现有虚拟列表。沿用窄屏抽屉、长标题覆盖层、滚动停止 500ms 后隐藏的滚动条。首版不引入侧栏虚拟化。
- 一期边界包括 app 两表、业务库只读线程适配器、七个新增 HTTP 操作和局部导航调整。禁止变更 Mastra 表或索引、观测库、依赖白名单、Electron IPC。若性能证据要求越界，单独评审，不能直接做。由 requireOwner 生成 Owner，userId 管整理，resourceId 管线程，成员和游客同样隔离。只记录聚合指标和模板路径。
- Web 按 apps/web/scripts/architecture/rules.mjs 约束，app 组装，chat/pages 与 runtime 可引用 components、conversations，components 可引用 conversations，禁止反向引用。共享 lib 和 UI 不导入业务。Agent 由 api/server.ts 装配，路由校验，services/conversation 编排，mastra/storage 封装框架表读取。通过 conversationRoutes 推导 RPC，Web 不直接导入 Agent。
- 下文路径前缀 A = `apps/agent/src/`，I = `apps/agent/tests/integration/api/`，W = `apps/web/src/`，C = `apps/web/src/features/chat/`。花括号逐项展开。命令从仓库根运行。执行前记录 `git status --short`，已有暂存项与未跟踪的规格、原型不自动纳入功能提交。每项只提交本任务文件，用 `git add -- <本任务明确路径>` 后 `git commit --only -m "本项指定消息" -- <相同路径>`，新迁移逐文件列入。每次核对提交和剩余状态。规划阶段不提交。
- 行为任务先做下列具名用例，断言示例中的变量取自真实调用、响应或用户交互。先运行本任务验证命令确认因缺失行为失败，补足最小实现再复跑。缺模块时先放可运行的最小接口以确认断言失败。类型契约用 tsc，展示用实际浏览器，不锁定文案、类名、尺寸。已有重构路径先跑原测试。每项提交前 `git diff --check` 无输出。
- 数据库只用 `pnpm db:test:up` 和 tests/helpers/postgres.ts 校验过的测试项目、5433 端口及测试迁移。沿用 prepareBackendDatabase、registerClient、随机用户、独立端口和 t.after 清理。串行运行集成测试，不清空共享卷，不对开发或生产库运行测试迁移。

## 审查重点

1. 错用客户端身份、跨用户关联、游客回收与并发删除。Task 1–4 验证复合外键、404、锁顺序与删除补偿。
2. 先分页后过滤、同时间丢行、错误游标。Task 2、4、12 以全量旧接口对照静态遍历。
3. 空页误开草稿、缓存缺失误关知识面板、后台运行丢失。Task 6–8 验证非首页导航。
4. 迟到响应覆盖新归属、首发归档失败重发消息。Task 6、8、9、11 用可控并发和请求计数验证。
5. 多目录串页、自动加载死循环、兼容回退造成全量请求。Task 5、10、12 验证请求轨迹和双端行为。

---

## 文件职责与交付顺序

| 任务 | 新建或修改的生产文件                                                                                                                                                                                                                  | 职责                           |
| ---- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------ |
| 1    | A/db/schema.ts，apps/agent/drizzle                                                                                                                                                                                                    | 两张业务表和迁移               |
| 2    | A/schemas/conversation-organization.ts、A/mastra/storage/conversation-sidebar.ts、A/services/conversation/{conversation-dto,sidebar}.ts、A/api/routes/conversations.ts                                                                | 共用 DTO 转换、只读查询、游标  |
| 3    | A/services/conversation/organization.ts、A/mastra/storage/conversation-sidebar.ts、A/api/routes/conversations.ts                                                                                                                      | 目录与归属事务、线程删除清理   |
| 4    | A/api/routes/{conversations.routes,conversations}.ts、A/api/{server,http-telemetry}.ts、A/observability/http-policy.ts                                                                                                                | 路由、依赖注入与脱敏           |
| 5    | W/lib/http/rpc-types.ts、C/conversations/organization-api.ts                                                                                                                                                                          | 类型推导、客户端与旧服务端兼容 |
| 6    | C/conversations/{sidebar-state,use-sidebar-pages}.ts                                                                                                                                                                                  | 分区状态、并发和刷新           |
| 7    | C/conversations/{use-conversation-list,use-conversation-navigation,use-conversation-actions,use-draft-conversation,conversation-controls,conversations-context}.ts、C/conversations/conversations-provider.tsx、C/pages/chat-page.tsx | 切换真实数据源，恢复与删除     |
| 8    | C/conversations/{use-organization-actions,use-conversation-actions,conversations-context}.ts、C/conversations/conversations-provider.tsx、C/runtime/conversation-runtime-slot.tsx                                                     | 写入同步、标题与生成           |
| 9    | C/conversations/{use-draft-conversation,conversation-controls,conversations-context}.ts、C/conversations/conversations-provider.tsx                                                                                                   | 草稿归属和首发                 |
| 10   | C/components/{conversation-list,conversation-section}.tsx、C/conversations/conversation-groups.ts、W/app/app-shell.tsx、W/lib/storage/workspace-storage.ts                                                                            | 可见行、展开、分页及滚动       |
| 11   | C/components/{conversation-list,conversation-menu,folder-menu,organization-dialogs}.tsx、C/pages/chat-page.tsx、W/app/app-shell.tsx                                                                                                   | 入口、菜单、表单、确认与提示   |
| 12   | I/conversation-sidebar-scale.integration.ts、docs/tech/{database-design,backend-architecture,web-architecture,web-performance}.md                                                                                                     | 规模验证、回归与发布说明       |

按编号执行。Task 4 结束后可独立验证新旧服务端协议。Task 5–9 先完成状态与导航，Task 10–11 才完成可发布的客户端。Task 12 验收前不发布中间版本。下列接口名称为本计划约定，测试文件在对应任务内列出。

### Task 1：业务表与迁移

**文件** 修改 A/db/schema.ts、I/schema.integration.ts，生成 apps/agent/drizzle/0020_conversation_organization.sql、meta/0020_snapshot.json、meta/_journal.json。若执行时已有后续迁移，沿用生成器的下一序号。

**接口** 导出 conversationFolders、conversationOrganization 两个 Drizzle 表。ID 与 user.id、线程 ID 一致用 text，时间为 timestamptz。

- [ ] 运行 `pnpm db:test:up`，确认测试容器健康且 tests/helpers/postgres.ts 的隔离校验通过。
- [ ] 在现有重复迁移测试更新表清单。新增 `test('目录归属和用户级联')`，真实写入断言 `await assert.rejects(crossOwnerInsert, {code:'23503'})`、`await assert.rejects(caseDuplicate, {code:'23505'})`、`assert.equal(rowsAfterUserDelete.length,0)`。用 pg 原始错误或 Drizzle cause。不同用户允许同名。
- [ ] 运行 `pnpm --filter agent exec node --import tsx --test --test-concurrency=1 tests/integration/api/schema.integration.ts`，确认新增断言因本项行为缺失而失败。
- [ ] 创建 app.conversation_folders，id 主键、user_id、name、created_at、updated_at，唯一 (user_id,id) 和 (user_id,lower(name))。两表 user_id 都级联 auth.user。名称去首尾空白后限制 1–40 个 Unicode 码点。
- [ ] 创建 app.conversation_organization，主键 (user_id,thread_id)，可空 folder_id、pinned_at，复合外键和索引均为 (user_id,folder_id)，目录删除由服务先解除关联。禁止跨 schema 关联 Mastra。
- [ ] 运行 `pnpm --filter agent db:generate --name=conversation_organization`，审查 SQL 仅新增上述对象，无旧会话回填。确认重复迁移保留已有记录。
- [ ] 复跑 `pnpm --filter agent exec node --import tsx --test --test-concurrency=1 tests/integration/api/schema.integration.ts`，预期新增断言和既有用例全部通过。
- [ ] 按全局约束提交 `feat(agent): 保存会话文件夹与置顶关系`。

### Task 2：按归属读取与稳定侧栏分页

**文件** 新建 A/schemas/conversation-organization.ts、A/mastra/storage/conversation-sidebar.ts、A/services/conversation/{conversation-dto,sidebar}.ts、I/conversation-sidebar.integration.ts，修改 A/api/routes/conversations.ts。

**接口** 复用 Task 1 表。定义 FolderSummary={id,name,createdAt,count,totalCount}，SidebarRow={conversation:ConversationDTO,folderId:string|null,pinnedAt:string|null}，SidebarPage={items:SidebarRow[],nextCursor:string|null}，SidebarSnapshot={pinned:SidebarRow[],folders:FolderSummary[],ungrouped:SidebarPage,latestThreadId:string|null}。时间对外用 ISO。`sidebarFor(db:BackendPools['db'])` 返回 `snapshot(owner:Owner):Promise<SidebarSnapshot>`、`page(owner:Owner,input:{folderId?:string,cursor?:string,limit?:number}):Promise<SidebarPage>`、`one(owner:Owner,id:string):Promise<SidebarRow>`。

- [ ] `test('同时间戳先过滤再翻页')` 构造交错归属、他人数据和 61 个相同时间的未分组线程。`assert.deepEqual(sizes,[30,30,1])`、`assert.equal(new Set(ids).size,61)`、`assert.equal(last.nextCursor,null)`。`test('全局最新位于目录且置顶仍保留原归属')` 断言 `assert.equal(snapshot.latestThreadId,newest.id)` 和 `assert.deepEqual([folder.count,folder.totalCount],[1,2])`。与旧接口逐字段对照四种标题和模型配置。覆盖空库、空目录、无整理行和跨目录游标。
- [ ] 运行 `pnpm --filter agent exec node --import tsx --test --test-concurrency=1 tests/integration/api/conversation-sidebar.integration.ts`，确认新增断言因本项行为缺失而失败。
- [ ] 先运行 `pnpm --filter agent test src/api/routes/conversations.test.ts` 与 `pnpm --filter agent exec node --import tsx --test --test-concurrency=1 tests/integration/api/conversations.integration.ts`，确认基线。将 toDTO(thread:StorageThreadType):ConversationDTO 及所需常量移至 conversation-dto.ts，保持 manual/generated/preview/none 和模型绑定，旧入口复跑。
- [ ] 适配器用 Drizzle 参数化 SQL 和业务库 REPEATABLE READ 只读事务。先限定本人 mastra_threads，再按 user_id、thread_id 左连接整理与同用户目录，缺有效目录且未置顶归日期区。复用 toDTO 前核对 pg 元数据反序列化和时间兼容。只查摘要，不能逐行补请求。
- [ ] 实现同一快照的置顶全量、所有目录含零计数、未分组 30 条和全局最新 ID。置顶按 pinnedAt、id 倒序，目录按创建时间、id 升序。单查和目录不存在或无权返回 404。
- [ ] 各页按 `COALESCE("updatedAtZ","updatedAt") DESC,id DESC` 先过滤再取 limit+1。游标从最后返回行生成，保留数据库原始时间精度，带版本、Owner 与分区，严格小于二元组续读。校验格式和归属，错误 400，不能以游标替代 SQL 归属条件。
- [ ] 复跑 `pnpm --filter agent exec node --import tsx --test --test-concurrency=1 tests/integration/api/conversation-sidebar.integration.ts`，预期新增断言和既有用例全部通过。
- [ ] 按全局约束提交 `feat(agent): 按会话归属分页读取侧栏`。

### Task 3：整理事务与线程清理

**文件** 新建 A/services/conversation/organization.ts、I/conversation-organization.integration.ts。修改 A/schemas/conversation-organization.ts、A/mastra/storage/conversation-sidebar.ts、A/api/routes/conversations.ts、I/guest-cleanup.integration.ts。

**接口** `organizationFor(deps:MemoryDeps)` 提供 `createFolder(owner,name):Promise<FolderSummary>`、`renameFolder(owner,id,name):Promise<FolderSummary>`、`removeFolder(owner,id):Promise<void>`、`organize(owner,threadId,change:OrganizationChange):Promise<SidebarRow>`、`forget(owner,threadId):Promise<void>`。owner 为 Owner，ID 和 name 为 string。OrganizationChange 为 `{action:'pin',pinned:boolean}|{action:'move',folderId:string|null}`，在 Task 2 的 schema 文件导出。

- [ ] `test('重复置顶保持原时间并可恢复')` 断言 `assert.equal(second.pinnedAt,first.pinnedAt)`、`assert.equal(unpinned.folderId,folder.id)`、`assert.equal(after.updatedAt,before.updatedAt)`。`test('移入与删除目录并发')` 断言 `assert.equal(dangling.length,0)`、`assert.equal(threadStillExists,true)`。覆盖删除置顶来源、移回日期、他人操作、运行中整理和游客清理。
- [ ] 运行 `pnpm --filter agent exec node --import tsx --test --test-concurrency=1 tests/integration/api/conversation-organization.integration.ts tests/integration/api/guest-cleanup.integration.ts`，确认新增断言因本项行为缺失而失败。
- [ ] 名称 trim 后按 Unicode 码点校验，空白和超过 40 拒绝，唯一约束冲突映射 409。目录按 owner 条件更新，失败不泄露他人资源。
- [ ] 调用 memoryFor(deps).ownedThread。对目标目录先加锁，事务内复核本人线程并用 SELECT FOR KEY SHARE 防并发删除，同线程的整理写入用事务级 advisory lock 串行化，按主键 upsert。置顶仅改 pinned_at，重复 true 保留时间，移动同时置空 pinned_at。两个字段都为空时删除整理行。不得触碰 titlePinned、线程 updatedAt 或生成租约。
- [ ] 删除目录时锁定本人目录，先清除非置顶整理行，再把置顶行 folder_id 置空，最后删除目录。核对与移动锁顺序一致，目录消失返回 404。
- [ ] 在线程原删除保护内仅在 deleteThread 成功后清理整理行。清理失败只报脱敏告警，后续在本人侧栏读取之外按用户限量重查并清理孤行，使用 NOT EXISTS 再验线程。验证删除失败时归属仍在，游客身份级联清空两表。
- [ ] 复跑 `pnpm --filter agent exec node --import tsx --test --test-concurrency=1 tests/integration/api/conversation-organization.integration.ts tests/integration/api/guest-cleanup.integration.ts`，预期新增断言和既有用例全部通过。
- [ ] 按全局约束提交 `feat(agent): 实现会话置顶和文件夹事务`。

### Task 4：HTTP、OpenAPI 与可观测性

**文件** 修改 A/schemas/conversation-organization.ts、A/api/routes/{conversations.routes,conversations}.ts、A/api/{server,http-telemetry,http-telemetry.test}.ts、A/observability/{http-policy,http-policy.test}.ts、I/openapi.integration.ts。新建 I/conversation-organization-http.integration.ts。

**接口** 在 conversationRoutes 原链注册 7 项。GET /conversations/organization/sidebar → SidebarSnapshot，GET /conversations/organization/threads → SidebarPage，GET 和 PUT /conversations/{threadId}/organization → SidebarRow。POST /conversations/organization/folders → 201 FolderSummary，PATCH、DELETE /conversations/organization/folders/{folderId} → 200 FolderSummary、204。

- [ ] `test('本人接口与旧客户端同时可用')` 断言 `assert.equal(created.status,201)`、`assert.equal(foreign.status,404)`、`assert.deepEqual(Object.keys(legacy),['conversations'])`。`test('拒绝伪造身份和页参数')` 断言 `assert.deepEqual(statuses,[400,400,400,400])`，依次传 userId、limit=0、101、跨目录游标。覆盖无身份、名称冲突、非法 action、游客和删除 204。
- [ ] 运行 `pnpm --filter agent exec node --import tsx --test --test-concurrency=1 tests/integration/api/conversation-organization-http.integration.ts tests/integration/api/openapi.integration.ts`，确认新增断言因本项行为缺失而失败。
- [ ] 按现有 createRoute、operation、output 和 statusOutput 定义严格 Zod 输入输出，page 的 limit 默认 30、整数 1–100，folderId 缺省为日期。写入目录体为 {name}，PUT 用判别联合。空白、40/41 个补充平面字符分别验证。
- [ ] 在 server.ts 装配读写服务，复用 requireOwner、rejectClientIdentity、acceptJson 和错误映射。新增路径不会被单段线程详情捕获。保留 A/api/rpc.ts 现有路由工厂推导入口。
- [ ] 更新 OpenAPI 集成测试的期望路由和响应。给 safeRoute、networkPolicy 加静态端点与动态 ID 模板，执行 `pnpm --filter agent test http-policy http-telemetry conversations.test.ts`，断言 `expect(serialized).not.toContain(privateFolderId)`，验证游标、名称和标题均未泄露。
- [ ] 运行 `pnpm --filter agent typecheck && pnpm --filter agent rpc:types`，预期退出 0，生成类型可供 Web 使用。
- [ ] 复跑 `pnpm --filter agent exec node --import tsx --test --test-concurrency=1 tests/integration/api/conversation-organization-http.integration.ts tests/integration/api/openapi.integration.ts`，预期新增断言和既有用例全部通过。
- [ ] 按全局约束提交 `feat(agent): 提供会话整理与分页接口`。

### Task 5：Web 客户端和兼容回退

**文件** 修改 W/lib/http/rpc-types.ts，新建 C/conversations/{organization-api,organization-api.test}.ts。

**接口** 从 workspaceClient 推导并导出 SidebarSnapshot、SidebarRow、SidebarPage、FolderSummary、OrganizationChange。organization-api.ts 导出 getSidebar(scope)、getSidebarPage(scope,input)、getSidebarRow(scope,id)、organizeConversation(scope,id,change)、createFolder(scope,name)、renameFolder(scope,id,name)、deleteFolder(scope,id)，返回 Task 4 对应 Promise 类型，204 为 void。scope 为 Scope，ID 和名称为 string，页参数为 {folderId?:string,cursor?:string,limit?:number}。

- [ ] `it('仅确认旧端点不存在时降级')` 用真实 workspaceClient 和拦截的 fetch，模拟 404 及旧列表成功，断言 `expect(result.mode).toBe('legacy')`。500、超时、401 断言 `expect(legacyCalls).toBe(0)`。再测路径转义、空游标省略、204 和 scope.abort。
- [ ] 运行 `pnpm --filter web test organization-api.test.ts api.test.ts`，确认新增断言因本项行为缺失而失败。
- [ ] 用已有 readJson、readEmpty 和身份头，参数只编码一次，所有请求绑定 scope.signal。禁止复制一套手写 RPC DTO。
- [ ] 增加 `loadSidebar(scope:Scope):Promise<{mode:'paged'|'legacy',snapshot:SidebarSnapshot}>`。仅新首屏路由明确未注册且旧 GET /conversations 成功时进入旧模式，构造无目录、无置顶、nextCursor=null 的日期区。新端的业务错误响应不得当成旧端，使用旧端未注册路径的实际 404 响应作为兼容夹具。只对本次工作区缓存能力，业务 404 不降级。
- [ ] 运行 `pnpm --filter web typecheck`，预期类型生成、客户端与调用样例均通过。
- [ ] 复跑 `pnpm --filter web test organization-api.test.ts api.test.ts`，预期新增断言和既有用例全部通过。
- [ ] 按全局约束提交 `feat(web): 接入侧栏分页和整理协议`。

### Task 6：分区缓存与请求并发

**文件** 新建 C/conversations/{sidebar-state,sidebar-state.test,use-sidebar-pages,use-sidebar-pages.test}.ts。

**接口** `useSidebarPages(scope:Scope)` 返回 state、`refresh():Promise<SidebarSnapshot>`、`loadMore(key:string|null):Promise<void>`、`resolve(id:string):Promise<SidebarRow|null>`、applyRow(row:SidebarRow):void、removeRow(id:string):void、invalidate(keys:(string|null)[]):void。null 代表日期，string 代表目录。SidebarState 含 mode、byId、pinnedIds、folders、latestThreadId、pages。PageState 含 ids、initialized、nextCursor、loading、error、generation。

- [ ] `it('两目录交错续页只合并各自结果')` 断言 `expect(pageA.ids).toEqual(['a1','a2'])`、`expect(requestsForA).toHaveLength(1)`。`it('移动后的旧分页响应不能恢复来源')` 断言 `expect(source.ids).not.toContain(id)`。覆盖删除、切换账号、失败保留游标、重试、400 重置一次、404 目录失效。
- [ ] 运行 `pnpm --filter web test sidebar-state use-sidebar-pages`，确认新增断言因本项行为缺失而失败。
- [ ] 用 reducer 管摘要、分区 ID、置顶顺序。页内外按 ID 去重，区分未知、未初始化、已耗尽和错误。按 ID 单查只合入摘要，不推进连续页。目录计数来自服务端摘要。
- [ ] 按 scope、分区和代次合并并发请求。一次一个分区最多一个在途续页。过期响应不可更新数据、错误或 loading。分页状态独立于聊天 pending。
- [ ] 失效时保留可见页，后台以新首页和新游标链重建到原锚点或已加载页数，整体替换。折叠目录只标脏。增加 `setVisible(key:string|null,visible:boolean):void` 与 `setAnchor(key:string|null,id:string|null):void` 供视图登记。窗口恢复刷新首屏及可见分区，卸载释放监听和请求。
- [ ] 复跑 `pnpm --filter web test sidebar-state use-sidebar-pages`，预期新增断言和既有用例全部通过。
- [ ] 按全局约束提交 `feat(web): 管理侧栏各分区的分页与失效`。

### Task 7：接入分页数据源与按 ID 导航

**文件** 修改 C/conversations/{use-conversation-list,use-conversation-navigation,use-conversation-actions,conversation-controls,conversations-context}.ts、C/conversations/{conversations-provider,conversations-provider.test,workspace-recovery.test}.tsx、C/pages/{chat-page,chat-page.test}.tsx。同步 W/app/{app-shell,app-storage-failure,desktop-offline}.test.tsx、W/features/{auth/guest-flow,settings/settings-layout}.test.tsx、C/runtime/chat-runtime-integration.test.tsx 中用旧列表初始化的夹具。

**接口** useConversationList 组合 Task 6，公开 `sidebar:ReturnType<typeof useSidebarPages>`；conversations:ConversationDTO[] 只作已知摘要视图。`resolveConversation(id:string):Promise<ConversationDTO|null>` 支持缓存与单查，`select(id):Promise<boolean>` 保持原签名。Context 新增 lastDeletedThreadId:string|null。

- [ ] `it('深链接跳过未加载的中间页')` 断言 `expect(loadedThreadId).toBe(deepId)`、`expect(pageFetch).not.toHaveBeenCalled()`。`it('空日期区删除当前项后打开全局最近线程')` 断言 `expect(activeId).toBe(latestFolderThread)`。覆盖 /chat/new、路由后退、侧栏超时、仅置顶、非聊天页、缓存移除与真正删除。
- [ ] 运行 `pnpm --filter web test conversations-provider workspace-recovery chat-page app-shell app-storage-failure desktop-offline guest-flow settings-layout chat-runtime-integration`，确认新增断言因本项行为缺失而失败。
- [ ] 把 refresh 返回值从全量数组换成 SidebarSnapshot。同步修改初始化、删除和草稿失败调用点。迁移 setConversations 的改名、模型配置及草稿清理写入到按 ID 更新，保留 titleRevisionRef 与 welcomeSuggestions。禁止第二份可写全量列表。
- [ ] URL 指定、上次访问、latestThreadId 依次解析，已知 ID 可独立于首屏请求恢复，侧栏故障时可用原 getConversation 和历史接口。确认 404 才跳过，网络失败保留重试。显式草稿直接打开，非聊天页不加载消息。前进后退复用 select，取消旧意图。
- [ ] 保留 stopAndSettle、执行保护与 dirty 检查。删除当前项才刷新全局最新并回退，确认空库才进入草稿。删除非当前项不切换。ChatPage 仅因明确删除或原有草稿规则关闭知识面板。保留当前和后台 runtime 所需摘要。
- [ ] 通过 Provider 暴露 sidebar。过渡阶段旧视图仅显示已加载摘要，保留现有交互。测试夹具提供分页首屏，单独保留旧服务端用例。运行 `pnpm --filter web typecheck` 确认全部消费者和夹具编译。
- [ ] 复跑 `pnpm --filter web test conversations-provider workspace-recovery chat-page app-shell app-storage-failure desktop-offline guest-flow settings-layout chat-runtime-integration`，预期新增断言和既有用例全部通过。
- [ ] 按全局约束提交 `refactor(web): 让会话导航脱离全量列表`。

### Task 8：整理写入与生成后的排序

**文件** 新建 C/conversations/{use-organization-actions,use-organization-actions.test}.ts。修改 C/conversations/{use-conversation-actions,conversations-context}.ts、C/conversations/{conversations-provider,conversations-provider.test}.tsx、C/runtime/{conversation-runtime-slot,conversation-runtime-slot.test}.tsx。

**接口** `useOrganizationActions(scope:Scope,sidebar:ReturnType<typeof useSidebarPages>)` 返回 pin(id:string,pinned:boolean)、move(id:string,folderId:string|null)、renameFolder(id:string,name:string)、removeFolder(id:string)，均返回 Promise<void>；`createFolder(name:string):Promise<FolderSummary>`、isPending(id:string):boolean。Context 提供 organization 和 `refreshThread(id:string):Promise<void>`。

- [ ] `it('置顶移动跨目录且计数不重复')` 断言 `expect(target.count).toBe(1)`、`expect(row.pinnedAt).toBeNull()`。`it('后台结束刷新归属而不重启聊天')` 断言 `expect(activeKey).toBe(originalKey)`、`expect(sendCount).toBe(1)`。覆盖失败保留旧值、连续点击、生成标题晚到、删除折叠目录。
- [ ] 运行 `pnpm --filter web test use-organization-actions conversations-provider conversation-runtime-slot`，确认新增断言因本项行为缺失而失败。
- [ ] 同目标写入中防重，按服务端成功响应更新来源、目标、置顶和摘要计数。失败向调用方抛出可处理错误，409 保留表单，404 刷新摘要。新建后移动分两步，移动失败只重试移动。
- [ ] 删除目录立即去除对应页与偏好，清空已知归属，保留置顶，刷新首屏和日期区。未加载的行交给服务端处理。更新当前与后台线程时维持模型、输入及消息滚动。
- [ ] 改名、分支、模型更新和生成结束通过按 ID 单查刷新摘要并失效相关分区。让 refreshThread 绕开本地命中，保留请求代次和本地标题修订。新分支默认未置顶、未分组。
- [ ] 复跑 `pnpm --filter web test use-organization-actions conversations-provider conversation-runtime-slot`，预期新增断言和既有用例全部通过。
- [ ] 按全局约束提交 `feat(web): 同步会话整理结果与生成状态`。

### Task 9：文件夹草稿与首发恢复

**文件** 修改 C/conversations/{use-draft-conversation,conversation-controls,conversations-context}.ts、C/conversations/{conversations-provider,conversations-provider.test}.tsx、C/runtime/chat-runtime-integration.test.tsx。

**接口** 保持 create():void 作为全局入口，新增 createInFolder(folderId:string):void、draftFolderId:string|null、`retryMove(threadId:string):Promise<void>`、`failedMoves:ReadonlyMap<string,string>`。复用 `ensureDraftThread(runtimeKey:string):Promise<string>`。

- [ ] `it('同草稿并发首发只建一次并归档一次')` 断言 `expect(createConversation).toHaveBeenCalledTimes(1)`、`expect(move).toHaveBeenCalledWith(realId,folderId)`。`it('归档失败仍发送且重试不重发')` 断言 `expect(sendCount).toBe(1)`、`expect(move).toHaveBeenCalledTimes(2)`。覆盖删除目标、重用草稿输入和切换运行时。
- [ ] 运行 `pnpm --filter web test conversations-provider chat-runtime-integration`，确认新增断言因本项行为缺失而失败。
- [ ] 按 runtimeKey 保存目标，重用草稿只更新提示，全局新建清除目标。发送前不建线程，草稿不能置顶。创建时冻结本次归属，沿用 draftCreationRef 去重。
- [ ] 获得真实 ID 后先绑定运行时和路由，再独立执行一次移动。失败保留已创建 ID 与重试目标，禁止让移动错误触发创建回滚或重复发送。目录 404 回日期并清除无效目标。工作区结束清理请求。
- [ ] 复跑 `pnpm --filter web test conversations-provider chat-runtime-integration`，预期新增断言和既有用例全部通过。
- [ ] 按全局约束提交 `feat(web): 支持在文件夹中创建会话`。

### Task 10：侧栏分区、展开与加载

**文件** 修改 W/app/app-shell.tsx、W/lib/storage/workspace-storage.ts、C/components/{conversation-list,conversation-list.test}.tsx、C/conversations/{conversation-groups,conversation-groups.test}.ts。新建 W/lib/storage/workspace-storage.test.ts、C/components/{conversation-section,conversation-section.test}.tsx。

**接口** AppShell 经原 conversationList.View 传 sidebar 和 workspace scope。`groupConversations(conversations:ConversationDTO[],now:Date)` 保持日期逻辑；`ConversationSection` 接收 sectionKey:string|null、items:SidebarRow[]、loading:boolean、hasMore:boolean、error:string|null、onLoad:()=>void、renderRow:(row:SidebarRow)=>ReactNode。

- [ ] `it('只加载可见展开目录且续页相互独立')` 断言 `expect(loadMore.mock.calls).toEqual([[folderA],[folderA]])`。`it('同日跨页和页外选中都不重复')` 断言 `expect(visibleIds.filter(id=>id===deepId)).toHaveLength(1)`。覆盖观察器连续触发、错误暂停与手动重试、跨午夜、存储失败和不同用户偏好。
- [ ] 运行 `pnpm --filter web test conversation-list conversation-section conversation-groups workspace-storage app-shell`，确认新增断言因本项行为缺失而失败。
- [ ] 扩展 Kind、storage、clearPositions，让本地偏好按 origin + userId 分开，过滤失效 ID。首次折叠，当前会话或主动移动展开目标，手动折叠后普通刷新不强开。空目录展示新建入口。
- [ ] 保留单个 ScrollViewport。置顶、目录、未分组按规格排序，未分组先合并再按本地日期分桶，跨日和窗口恢复重算。隐藏空分区标题。深页目标显示临时行，标明当前或已移动，不修改游标或计数，正常命中后合并。
- [ ] 以侧栏为 IntersectionObserver 根，底部预取约 160px，首页不足时继续补页，错误或耗尽即停。目录展开加载第一页，其后显式续页。折叠、卸载释放观察器，支持无观察器时手动加载。登记首个可见 ID 及偏移，更新后恢复锚点，主动导航优先。
- [ ] 在 Web 实际打开滚动列表，检查单滚动容器、停止滚动后隐藏、长标题覆盖、深页定位、加载后无意外跳动。运行 `pnpm --filter web check:deps`，预期依赖规则全部通过。
- [ ] 复跑 `pnpm --filter web test conversation-list conversation-section conversation-groups workspace-storage app-shell`，预期新增断言和既有用例全部通过。
- [ ] 按全局约束提交 `feat(web): 分区展示侧栏并按需加载会话`。

### Task 11：统一菜单与文件夹管理

**文件** 新建 C/components/{conversation-menu,folder-menu,organization-dialogs,organization-dialogs.test}.tsx。修改 C/components/{conversation-list,conversation-list.test}.tsx、C/pages/{chat-page,chat-page.test}.tsx、W/app/{app-shell,app-shell.test}.tsx。

**接口** `ConversationMenu` 接收 row:SidebarRow、`organization:ReturnType<typeof useOrganizationActions>`、onRename:()=>void、onDelete:()=>void。`FolderMenu` 接收 folder:FolderSummary 和新建、改名、删除回调。`OrganizationDialogs` 提交 `onSubmit(name:string):Promise<void>`，删除确认使用 totalCount。

- [ ] `it('键盘移动并在重名后原地重试')` 断言 `expect(input.value).toBe(entered)`、`expect(move).toHaveBeenCalledWith(id,newFolderId)`。`it('取消删除不发请求')` 断言 `expect(removeFolder).not.toHaveBeenCalled()`。覆盖固定项移动提示、触屏菜单、菜单关闭焦点、归档重试和旧接口降级。
- [ ] 运行 `pnpm --filter web test conversation-list organization-dialogs chat-page app-shell`，确认新增断言因本项行为缺失而失败。
- [ ] 用已有 @base-ui/react/menu 和共享 Dialog。会话记录标题右侧放新建文件夹。行尾省略号提供置顶切换、移动、移回日期、行内改名与删除，保留原有确认、禁用和运行指示。已置顶时明确说明移动会取消置顶。
- [ ] 文件夹支持展开、新建会话、改名、删除。空白、40 字边界与重名保留输入，Enter 提交、Esc 返回。删除显示含置顶的 totalCount 并说明保留会话。移动新建目录失败后仅重试后一步。
- [ ] ChatPage 的 PageHeader.trailing 保留右侧知识面板开关并追加当前会话菜单。标题栏改名在侧栏不可见时用对话框调用相同 rename。草稿显示归属及移回入口，归档失败提供重试。旧模式隐藏整理功能，保留已有改名删除。
- [ ] 手测鼠标、键盘焦点、触屏和抽屉。确认侧栏收起仍可操作，长标题不跳动、弹层不被滚动区裁切，Esc 不误关闭父层。运行 `pnpm --filter web typecheck && pnpm --filter web lint`，预期无新增错误。
- [ ] 复跑 `pnpm --filter web test conversation-list organization-dialogs chat-page app-shell`，预期新增断言和既有用例全部通过。
- [ ] 按全局约束提交 `feat(web): 统一会话菜单与文件夹管理交互`。

### Task 12：万级会话验收与发布说明

**文件** 新建 I/conversation-sidebar-scale.integration.ts，更新 docs/tech/{database-design,backend-architecture,web-architecture,web-performance}.md。依赖 Task 1–11。

**接口** 使用 Task 4 的七项 HTTP 操作，旧 GET /conversations 仅用作独立基准。客户端按 Task 5 的两种模式验收。

- [ ] 在隔离测试项目写 `test('万条线程按区遍历与旧列表集合相同')`，以随机成员建立 10,000 条线程，包含同时间、置顶且有原目录、空目录和多个深目录，另建他人数据。只在测试库批量准备，结束按 Owner 清理。断言 `assert.equal(first.ungrouped.items.length,30)`、`assert.equal(allReturned.length,10000)`、`assert.deepEqual(new Set(allReturned),new Set(legacyIds))`。确保数据集中未分组超过 30 条。
- [ ] 运行 `pnpm --filter agent exec node --import tsx --test --test-concurrency=1 tests/integration/api/conversation-sidebar-scale.integration.ts`，预期集合、计数和隔离均通过。该项是既有实现的规模验收；若发现缺陷，先保留失败用例再修复。
- [ ] 分别测首屏、深页和目录计数。对比新旧响应字节、SQL 次数、EXPLAIN (ANALYZE, BUFFERS)、Web 初始渲染时间和实际已挂载行数，记录数据分布、环境和冷暖样本。要求首屏无按线程或目录逐次查询，未展开目录不下载内容，续页无全量拉取。未实测的性能数值不得填入报告。
- [ ] 运行 `pnpm --filter agent test:backend`，预期真实 PostgreSQL 的 schema、游客、旧会话、OpenAPI、并发与新增集成全部通过。测试库须已运行，测试端口不能由开发服务占用。
- [ ] 运行 `pnpm typecheck && pnpm test && pnpm --filter web check:deps`，预期各工作区类型、单元测试和前端依赖检查通过。
- [ ] 运行 `pnpm build`，预期 Agent 与 Web 生产构建通过。对照 git status 排除无关生成物。
- [ ] 在已应用一期迁移的本地验收环境使用 `pnpm dev:backend`，另开终端运行 `pnpm dev:web`，退出 Web 开发服务释放 3000 端口后再运行 `pnpm dev:desktop`。两端按下表操作，用隔离测试账号记录结果，禁止连接生产。确认桌面端没有新增 IPC。
- [ ] 更新数据库归属与迁移、服务端读取和兼容接口、前端状态所有权、性能测量结果。发布顺序为迁移 → Agent → Web 和桌面端；旧客户端仍可访问全量接口，回退客户端保留 app 数据。这里只编写发布说明，不执行部署。
- [ ] 运行 `pnpm exec prettier --check docs/tech/{database-design,backend-architecture,web-architecture,web-performance}.md`，预期退出 0。对照规格第 6 节逐项附验证证据和未覆盖项。
- [ ] 按全局约束提交 `test(chat): 验证万级会话分页并记录双端验收结果`。

| 交互路径                                           | 必须观察到的结果                                               |
| -------------------------------------------------- | -------------------------------------------------------------- |
| 日期 → 目录 → 置顶 → 取消 → 删除目录               | 始终单行，归属还原，时间不因整理变化。另一设备聚焦后同步       |
| 置顶后删除原目录，再取消置顶                       | 置顶保留，取消回原日期。目录计数与删除确认数量正确             |
| 两个目录分别加载，日期区滚动，慢请求中移动或切账号 | 不串页、不复活旧行，失败只重试对应分区                         |
| 恢复深页、浏览器后退、删除当前和非当前会话         | 单查目标，正确回退。知识面板与后台生成状态不受缓存变化影响     |
| 新建目录草稿，首发时移动失败，随后重试             | 同一真实 ID，只发送一次，归属可恢复                            |
| 浅深主题、窄侧栏、抽屉、桌面标题栏和键盘           | 图标不遮挡默认标题，滚动条按时隐藏，菜单和焦点可用。无二期入口 |
| 新客户端接旧 Agent、旧客户端接新 Agent、模拟超时   | 旧模式保留聊天；超时只提示重试，网络记录无隐式全量降级         |
