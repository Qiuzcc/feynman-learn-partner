# 工作区状态管理分阶段实施计划

> 面向代理式工作者，使用 superpowers:executing-plans 在当前工作区逐任务实施。只执行获准阶段，每项任务独立提交，按复选框记录进度。

**目标** 让聊天与设置复用一份设置数据，再逐步迁移会话记录、文档生成、运行时和知识库。

**架构** 工作区按原始 Scope 提供独立 QueryClient。业务模块拥有自己的查询、版本规则和写入。Zustand 只持有共享的客户端状态，表单保留本地编辑基线。

**技术栈** React、TypeScript、TanStack Query v5、TanStack Router、Zustand 5、Vitest、Testing Library、Web、Electron。

**规格** [工作区状态管理设计](../specs/2027-01-01-workspace-state-design.md)

## 全局约束

- 根目录执行命令。W 代表 `apps/web/src/`，S、C、D、K 分别代表 W 下 `features/settings/`、`features/chat/conversations/`、`features/knowledge-doc/`、`features/knowledge-base/`。同名测试与源文件相邻。
- 第一阶段沿用当前分支。后续阶段分别从已合并的 main 开独立分支和 PR。每阶段开始核对前一阶段验收记录、最新接口和对应产品决策。无新增交互授权时保留原交互。第五阶段按收益选择。不要一次执行五阶段。
- 只向 web 添加 @tanstack/react-query v5。沿用现有 workspaceFetch、模块公开入口和依赖方向。禁止更改架构白名单、服务端协议、身份校验、外观、账户和独立语音接口。禁止双缓存、持久化、广播、自动重放写入、记录敏感载荷。
- 保持默认 visibilitychange，不补 window.focus。设置 staleTime=60_000、gcTime=Infinity，不轮询。默认 retry=false、refetchOnReconnect=false、networkMode='always'。Scope abort 清理，遮罩保留。知识文档尽量延续后台轮询并在恢复可见时核对。
- 每个行为任务先添加或扩展指定测试，运行所列命令确认因目标行为缺失失败。既有行为保护测试先在原实现通过。实现后复跑，要求全部通过。每项提交前检查 `git diff --cached --check` 和暂存范围，只提交该任务文件。
- 各阶段合入前执行 `pnpm --filter web test`、`pnpm --filter web typecheck`、`pnpm --filter web lint`、`pnpm --filter web build` 和 `pnpm --filter web build:desktop`，预期均退出 0。核对公开入口、依赖环、旧监听和旧状态是否清除。真实平台未覆盖项单列，不能用构建通过代替。

## 审查重点

1. Task 1–3 检查同账号重新登录、游客、StrictMode、遮罩和迟到错误。旧工作区不得重生或泄漏。
2. Task 2–6 检查过期边界、同版本更新、写后旧 GET、刷新失败和未提交草稿。不可续错时间、清屏或重置 If-Match。
3. Task 5–6 检查 422 部分成功、身份变化和敏感输入。不得缓存密钥或二次提交。
4. Task 7–10 检查游标重建、任务暂停与取消。删除不能被旧页恢复，任务不能跨线程写入。
5. Task 11–13 检查并发占位、SDK 生命周期、搜索乱序与非活跃列表。不得复制消息或展示其他条件的数据。

## 第一阶段 · 设置与工作区基础设施

按已确认的 D1、D2 验收。Task 1–6 同一 PR 发布，中间提交仅供审查。以 Task 6 的真实路由计数决定是否合入。

### Task 1：隔离工作区查询客户端

- [x] 运行 `pnpm --filter web add @tanstack/react-query@5`，核对 apps/web/package.json 和 pnpm-lock.yaml。新增 W/lib/workspace-query.test.ts，扩展 W/test/workspace-scope.tsx，测试每例新建 Scope 和 AbortController。
- [x] 运行 `pnpm --filter web test workspace-query`。断言同 Scope 两次获取严格相等，两个同 userId 的 Scope 不同，abort 后旧缓存为空且重新获取抛 AbortError。
- [x] 新增 W/lib/workspace-query.ts 的 `getWorkspaceQueryClient(scope: Scope): QueryClient`，实现 WeakMap、默认行为和一次性销毁。修改 W/components/workspace/workspace-scope.tsx，在 Scope 内绑定客户端。应用和测试包装使用同一工厂，避免渲染或普通卸载触发清理。
- [x] 复跑并运行 `pnpm --filter web test workspace-scope app-shell`，验证遮罩切换和 StrictMode 不更换实例。提交 `feat(web): 按工作区隔离查询客户端`。

### Task 2：定义设置读取、发布与核对

- [x] 新增 S/settings-query.test.ts，运行 `pnpm --filter web test settings-query`。用可控制的 Promise 验证并发读取一次、v0 接收、同版本更新、v2 写入后 v1 成功或失败不回滚、低版本不延长 dataUpdatedAt、旧 Scope 回调无效。
- [x] 新增 S/settings-query.ts，对接 S/api.ts。提供 `settingsOptions(scope: Scope)` 返回类型推导的 queryOptions，键为 `['settings'] as const`。共享请求只用 scope.signal，读取前后检查作用域，低版本以受控错误拒绝。
- [x] 实现 `acceptSettings(scope: Scope, view: SettingsView): Promise<void>`，忽略低版本，取消旧查询后再次核对版本并回填。实现 `readSettings(scope: Scope, mode: 'force' | 'reconcile'): Promise<SettingsView>`，force 以 staleTime=0 合并有效读取，reconcile 先取消再读取。未知结果用 `markSettingsStale(scope: Scope): void` 废弃旧读并仅标记失效。处理共享请求被取代的取消结果，不能向调用者返回旧视图。
- [x] 复跑，另测强制读取与核对分别复用、替换旧请求。提交 `feat(settings): 统一设置查询与版本校验`。

### Task 3：聊天改用设置投影

- [x] 扩展 S/models/use-model-options.test.tsx，运行 `pnpm --filter web test use-model-options`。断言两个消费者共享 GET，缓存更新立即改变 connected 列表和默认值，后台失败仍 ready，游客私有 GET 为零。
- [x] 修改 S/models/use-model-options.ts。保留 `useModelOptions(): ModelOptions` 与 `invalidateModelOptions(scope: Scope): void`。会员使用 settingsOptions 和稳定 select，游客保留独立公共读取。禁用不适用的查询，保持 Hook 顺序。将旧表单发布暂时转接 acceptSettings，移除会员 WeakMap 快照。
- [x] 在 W/features/chat/runtime/conversation-runtime-slot.tsx 的相邻测试覆盖 D1。未手选草稿跟随刷新，手选优先，创建后只使用已绑定的会话配置，模型失效沿用现有行为。核对 C/use-draft-conversation.ts 未手选时不传缓存默认值。模拟创建响应与本地默认值不同，确认首条聊天请求使用已创建 ID，后续设置刷新不覆盖绑定。复跑并执行 `pnpm --filter web test conversation-runtime-slot`。提交 `refactor(chat): 从设置查询派生可用模型`。

### Task 4：保护普通表单编辑基线

- [x] 扩展 S/versioned-settings.test.tsx 和下列页面同名测试。运行 `pnpm --filter web test versioned-settings model-settings add-model-dialog conversation-settings workflow-settings`。覆盖版本 0 开始编辑、后台升至 1、提交仍发送原版本、409 留稿、明确重载及 identity_changed 不重放。
- [x] 修改 S/models/use-model-options.ts 的 useSettingsForm，使用 Task 2 查询。新增 S/use-settings-draft.ts 的 `useSettingsDraft(view: SettingsView | undefined)`，返回 baseline、begin(view)、reset()。展示值来自冻结基线或当前查询，未编辑不复制数据。成功保存先发布再结束编辑。
- [x] 接入 S/models/model-settings.tsx、S/models/add-model-dialog.tsx、S/conversation-settings.tsx、S/workflow-settings.tsx。首改或弹窗开启冻结完整基线，关闭重开使用当前视图。按 D2 验证首读失败显示错误，有快照时后台失败提供非阻断提示和重试，保留编辑与保存能力。复跑并提交 `refactor(settings): 共享设置读取并保护编辑基线`。

### Task 5：接入服务配置和部分成功报告

- [x] 扩展 S/use-ai-services.test.tsx 及页面测试，运行 `pnpm --filter web test use-ai-services ai-services web-search-settings speech-settings`。覆盖 200、422、串行重测版本链、失败项重试、写入结果未知后核对、身份冲突和卸载。
- [x] 修改 S/use-ai-services.ts、S/ai-services.tsx、S/service-provider-settings.tsx、S/web-search-settings.tsx、S/speech-settings.tsx。查询只提供已确认视图，用 Task 4 基线保留草稿。敏感提交继续通过业务 Hook，保存报告用 acceptSettings，异常按原语义 reconcile。移除 S/models/use-model-options.ts 的临时 publishSettings 和其他直接 GET。
- [x] 使用虚构密钥检查 QueryCache、MutationCache 及错误对象均不含测试密钥。复跑并核对 `rg 'getSettings\(|publishSettings' apps/web/src/features/settings -g '!*.test.*'` 仅剩统一查询读取。提交 `refactor(settings): 统一服务配置读取与报告回填`。

### Task 6：验证路由、请求和真实窗口

- [x] 新增 S/settings-navigation.test.tsx，经实际路由和模拟 HTTP 测试。运行 `pnpm --filter web test settings-navigation`，用受控时钟和可见性事件断言下表。若计数异常，定位重复挂载、独立请求或旧监听并修正。
- [x] 运行全局检查。使用隔离测试账号，`pnpm --filter web dev` 启动 Web，确认本地 3000 端口后另开 `pnpm --filter desktop dev`。在浏览器切标签、并排切窗口，桌面最小化再恢复，记录 visibilityState、实际 GET /settings 数和草稿内容。仅模拟 HTTP 的结果单列。
- [x] 核对退出后同账号重登、换账号和游客。记录结果、平台缺口与 D1/D2 验收结果到 PR。提交 `test(settings): 验证跨路由缓存与可见性刷新`。

| 测试序列                                           | 预期                                                        |
| -------------------------------------------------- | ----------------------------------------------------------- |
| 空缓存依次访问 AI 服务、模型管理、会话配置、工作流 | 60 秒内合计 1 次，聊天已预热则新增 0 次                     |
| 重复点击设置图标、只触发 focus、59,999 ms 恢复可见 | 各新增 0 次，草稿与当前标签保持                             |
| 60,000 ms 恢复可见并快速切页                       | 新增 1 次，慢请求期间保留内容，失败不清屏，聊天仍可发起发送 |
| 保存返回完整设置、原 GET 晚到                      | 新增 0 次，聊天与非编辑视图均保持新版本                     |

## 第二阶段 · 会话记录 · refactor/conversation-queries

按 D3 保留删除行为与恢复测试。保留旧模式兼容，不能以刷新整页代替增量处理。

### Task 7：迁移侧边栏快照和分页

- [x] 扩展 C/use-sidebar-pages.test.ts，运行 `pnpm --filter web test use-sidebar-pages`。覆盖 paged 可见恢复一次、legacy 为零、纯 focus 为零、展开与折叠、锚点、重复游标及 400 回头一次。
- [x] 新增 C/sidebar-query.ts 的 `sidebarOptions(scope: Scope)`，键为 `['conversations','sidebar']`，仅 paged 恢复可见时刷新。修改 C/sidebar-state.ts、C/use-sidebar-pages.ts，以 Query 快照承载行和页，保留 Sidebar 对外方法与算法。移除手写订阅和 focus。使用不可变更新，避免 Map 原地修改，按请求开始时的修订号保护较新行。
- [x] 复跑并提交 `refactor(chat): 将会话分页快照迁入查询缓存`。

### Task 8：统一会话写入与恢复

- [x] 用两个同账号窗口和隔离测试会话验证 D3。A 正在流式生成且持有执行权时 B 删除，预期 B 收到 409，A 继续生成，B 不移除该行。另测本窗口删除仍先停止并等待，超时不删除。仅做回归验证，不新增跨窗口协调或服务端改造。

- [x] 扩展 C/use-organization-actions.test.ts、C/conversations-provider.test.tsx、C/workspace-recovery.test.tsx，运行 `pnpm --filter web test use-organization-actions conversations-provider workspace-recovery`。
- [x] 核对 C/use-conversation-list.ts、C/use-organization-actions.ts、C/use-conversation-actions.ts 与 C/sidebar-state.ts 的 setConversations、applyRow、removeRow、resolve，所有写入只更新 Task 7 快照。保留本地预览修订、删除标记和隐藏页失效。
- [x] 复跑并实际验证移入文件夹、置顶、重命名、删除与慢分页交错时不重复、不复活、当前会话不误跳转。提交 `refactor(chat): 统一会话变更与列表恢复`。

## 第三阶段 · 文档生成 · refactor/knowledge-doc-state

### Task 9：迁移任务列表与进度查询

- [x] 扩展 D/use-knowledge-doc-run.test.ts，运行 `pnpm --filter web test use-knowledge-doc-run`。用模拟时钟验证 running / cancelling 1,500 ms、suspended 5,000 ms、终态停止、120,000 ms 停滞判据与隐藏时继续轮询。
- [x] 新增 D/run-query.ts 的 `runKey(threadId: string)` 返回 `['knowledge-doc','runs',threadId] as const`。修改 D/use-knowledge-doc-run.ts，列表为唯一任务数据。在原 Hook 保留唯一详情定时器，按 runId 请求并用 setQueryData 合入该列表，隐藏时继续。记录列表读取与写入代次，丢弃跨代详情，禁止同时再开 refetchInterval。可见恢复核对列表，busy 时避免覆盖写入，保留 resumed 防回退、切线程失效与取消重试。
- [x] 复跑并在真实窗口观察节流和恢复，确认取消按 5、10、20 秒封顶且终态停止。提交 `refactor(knowledge): 统一文档任务查询与进度更新`。

### Task 10：隔离文档编辑与任务状态

- [x] 扩展 D/knowledge-doc-context.test.tsx、D/workspace-run.test.tsx，运行 `pnpm --filter web test knowledge-doc-context workspace-run`。验证预览、编辑、防抖写入、切换任务与取消交错。
- [x] 在 D/knowledge-doc-context.tsx 保留现有对外接口。将多个组件独立消费的编辑草稿、锚点移入 D/editor-store.ts 的 `createEditorStore()`，按原编辑身份隔离，单组件交互留本地。禁止镜像 runs。验证旧定时器不写新任务。
- [x] 复跑并提交 `refactor(knowledge): 隔离文档编辑草稿与任务快照`。

## 第四阶段 · 聊天运行时 · refactor/chat-runtime-store

### Task 11：迁移运行时注册表

- [x] 扩展 C/chat-runtime-registry.test.ts，运行 `pnpm --filter web test chat-runtime-registry`。断言同时预占上限 3、第四个拒绝、释放后可再申请、重复清理安全。
- [x] 在 C/chat-runtime-registry.ts 保持 `useChatRuntimeRegistry(signal?: AbortSignal): ChatRuntimeRegistry`，新增 C/runtime-store.ts 的 `createRuntimeStore()` 使用 Zustand vanilla。同一工作区一个注册表，按 runtimeKey 同步预占与释放，派生运行列表及计数，Scope 终止 detachAll。
- [x] 复跑并提交 `refactor(chat): 使用 Zustand 管理运行时注册与并发占位`。

### Task 12：收窄运行时订阅

- [x] 在 C/conversations-provider.test.tsx 添加独立消费者渲染计数。运行 `pnpm --filter web test conversations-provider chat-runtime-registry`。
- [x] 修改 C/conversations-provider.tsx、C/conversations-context.ts、W/features/chat/runtime/chat-runtime-host.tsx，传递稳定实例，按 selector 订阅。删除重复状态和同步引用，保留 SDK 的消息与流生命周期。
- [x] 复跑并实测三会话生成时切换、停止、草稿转正式、退出。无关订阅者不因其他会话生成状态变化重渲染。提交 `perf(chat): 缩小运行时状态订阅范围`。

## 第五阶段 · 知识库列表 · refactor/knowledge-library-query

### Task 13：复用相同条件下的文档列表

- [x] 先记录重复访问请求和加载等待，按 D4 验证相同条件返回时先展示缓存再核对。无复用需求则记录决定并结束本阶段。扩展 K/knowledge-page.test.tsx，运行 `pnpm --filter web test knowledge-page`。
- [x] 新增 K/library-query.ts，键为 `['knowledge','documents',tab,debouncedQuery,sort]`。修改 K/knowledge-page.tsx，保留 250 ms 防抖和现有 API，staleTime=0，gcTime=300_000。不同条件无占位复用。更新已删除行、相关查询失效和 recent 总数，保留多选及导入进度。
- [x] 复跑并验证快速搜索乱序、切标签、批量导入部分成功、删除后返回旧筛选。提交 `refactor(knowledge): 复用知识库列表查询`。

验收记录：本地 Vite 配合模拟 HTTP，列表延迟 600 ms。首次进入知识库、转到账户设置、再返回，改造前 Chrome 第二次进入等待约 829 ms 才看到文档。改造后 Chrome 在 26 ms、Electron 在 22 ms 检查时已展示缓存，分别在 827 ms 和 837 ms 看到新数据。两次访问合计仍为 2 次列表请求。两端均通过搜索乱序、切换分类、部分导入成功和删除后返回旧筛选验证。以上是单次观测，非生产性能指标。

每个 PR 标明可见行为、实测请求数量、平台覆盖与回退方式。出现跨账号内容、草稿丢失、重复写入、版本回退或运行时泄漏时停止合入。回退按依赖逆序进行，最后移除公共客户端。
