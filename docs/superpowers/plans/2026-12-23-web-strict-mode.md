# Web StrictMode 技术债治理实现计划

> **面向代理式工作者**　按项目约定使用 superpowers:executing-plans，在当前工作区逐任务执行。用 `- [ ]` 跟踪步骤。

**目标**　在不重复发送、计费或写入，不丢失会话、草稿和编辑内容的前提下，为 Web、Electron 渲染器和全部 Testing Library 测试默认启用 StrictMode。

**架构**　会话层拥有运行记录，Slot 只绑定实例。编辑器独占本次挂载的异步资源。各功能按请求的实际影响处理重放，沿用工作区隔离和现有依赖方向。先在临时严格组验证，最后一次切换应用根和测试根。

**技术栈**　仓库锁定的 React / React DOM 19.3.1、TypeScript、Vite、TanStack Router、Assistant UI、Milkdown Crepe、Vitest、jsdom、React Testing Library、Playwright、Electron。

**规格**　阅读[已确认的治理方案](../specs/2026-12-23-web-strict-mode-design.md)及[64 项回归清单](./2026-12-23-web-strict-mode-cases.md)。清单保留迁移前基线。13 项任务已执行，结果见下方各任务记录及验收表。

## 全局约束

- 只拿到单个任务简报时，先读 `docs/superpowers/plans/2026-12-23-web-strict-mode.md` 的“建立对照”和该任务引用的步骤。Task 1 开始前完成批次 0。Task 12、13 共享同一组旅程命令和文末验收表。
- 从仓库根执行。遵守 `AGENTS.md`、`apps/web/AGENTS.md` 与 [Web 架构](../../../apps/web/ARCHITECTURE.md)。不创建 worktree、不派发子代理。计划获准执行后每个 Task 独立提交。仅暂存该步实际修改的文件、对应清单行和进度，先看 `git diff --cached --check` 与暂存差异。若文档尚未入库，随首个任务纳入三份文档。下列提交主题均用于将来的实施。
- 路径缩写 `W = apps/web/src`、`F = W/features`、`C = F/chat/conversations`、`R = F/chat/runtime`、`M = W/components/markdown`、`K = F/knowledge-base`、`D = F/knowledge-doc`、`S = F/settings`。同名测试写全后缀。清单指 `docs/superpowers/plans/2026-12-23-web-strict-mode-cases.md`。
- 已批准的自动检查调整仅为 Task 13 的 Testing Library 全量默认严格模式。入口组装 Provider，`conversations` 不引用 `runtime`，共享代码不依赖功能或入口。`components/assistant-ui` 的生产依赖限内部、第三方、`components/ui` 和 `lib/utils` 的 `cn`。不调整分层、白名单、API、计费、存储、路由生成物或生产依赖，不引入全局去重层。涉及新跨模块引用、移动、重导出时立即执行 `pnpm --filter web check:deps`。
- 效果清理必须可重复，旧回调按绑定、请求代次和 Scope 判定。取消信号覆盖调用方和 Scope。写入及高成本调用按一次有效意图计数，不能用取消证明未发出。允许读取取消重启，必须验证写回、错误和恢复。禁止跳过用例、屏蔽警告、盲改次数、放宽超时或用通用 ref 拦截第二次挂载。
- 下文 `webStrict` 和 `webBoth` 为“建立对照”中定义的临时 shell 函数。新 shell 先重载它们。每个任务用原有失败用例或新增行为测试确认红灯，再最小修复。若上游已消除症状，记录原因并保留行为断言，不人为制造失败。按清单写入归因及复测证据。跨任务共用文件时按用例名筛选，注明其余红灯归属。每批结束跑 `pnpm --filter web test`，预期默认组全绿。发现原有普通组失败，先记录并区分既有问题。
- 批次 1 为 Task 1–2，批次 2 为 Task 3，批次 3 为 Task 4–12，批次 4 为 Task 13。每个提交均须能独立运行普通组。提交前记录命令、结果、未覆盖环境及相关文件，不把临时配置、测试库、凭据、原始日志或构建产物纳入提交。

## 审查重点

1. 相同 key 和同一个运行时对象重新绑定后旧清理才执行，当前会话仍然可用（Task 1–2）。
2. 编辑器 A 创建未完成就切换 B，A 的失败或销毁晚到，B 的内容和就绪状态仍正确（Task 3）。
3. A → B → A 快速返回同一文档，第一次访问即使最后返回也不能覆盖当前草稿（Task 5）。
4. 关闭确认框后同一轮立即重开，旧微任务不得把焦点移出新弹窗（Task 7）。
5. 旧账号和新账号共享消息 ID 或文档 ID，旧估算、验证和设置请求晚到也不能更新新工作区（Task 5、9–11）。

---

## 文件与职责

| 任务 | 生产文件与边界 | 测试及交付 |
| --- | --- | --- |
| 1–2 | `C/chat-runtime-registry.ts` 管理记录和绑定，`C/conversations-context.ts`、`C/conversations-provider.tsx` 暴露绑定，`R/conversation-runtime-slot.tsx` 持有解绑 | 注册表、Slot、Host、Provider、草稿与真实聊天集成，01–15 |
| 3 | `M/markdown-editor.tsx` 管理 Crepe 异步生命周期 | 编辑器单元与真实 Crepe 集成，16–17 |
| 4–5 | `C/use-conversation-list.ts` 发起建议，`K/document-page.tsx` 管理访问，路由继续预加载 | 建议、访问、深链与模块复用，18–24 |
| 6–8 | `K/knowledge-page.tsx`、`K/confirm-dialog.tsx`、`D/use-knowledge-doc-run.ts` 分别管理列表、焦点和任务 | 列表、弹窗、轮询与面板，25–43 |
| 9–11 | 优先修改测试夹具。核查设置、估算、身份和复述当前实现，只有独立行为测试失败才修生产逻辑 | 设置六个测试文件、估算、离线和复述，44–64 |
| 12 | `apps/web/scripts/guest-public-services.browser.mjs` 增补真实旅程，沿用隔离服务 | 两组全量、浏览器、桌面及副作用取证 |
| 13 | `W/main.tsx`、`W/test/setup.ts`、`apps/web/ARCHITECTURE.md` | 切换默认值，双端构建验收及回退记录 |

## 建立对照（批次 0，随 Task 1 留证）

- [x] 记录 `git status --short`、`git rev-parse --short HEAD`、`node -v`、`pnpm -v`。对照 `fe21e0d` 时普通组 1049 项通过，严格组 985 项通过、63 项失败、1 项停滞。按文件和完整用例名核对清单，区分基线漂移与新增问题。
- [x] 在仓库根的同一个 shell 定义以下临时命令。严格组沿用原配置并追加 setup。进程组看门狗仅管理此次启动的 Vitest 及其子进程，单独保护卡死用例。临时目录可跨步骤重用，交付时移除本次生成的临时文件。

```bash
STRICT_DIR=$(mktemp -d)
WEB_DIR="$PWD/apps/web"
cat > "$STRICT_DIR/setup.mjs" <<EOF
import { configure } from '$WEB_DIR/node_modules/@testing-library/react/dist/index.js'
configure({ reactStrictMode: true })
EOF
cat > "$STRICT_DIR/strict.config.mts" <<EOF
import base from '$WEB_DIR/vitest.config.ts'
export default { ...base, test: { ...base.test,
  setupFiles: [...base.test.setupFiles, '$STRICT_DIR/setup.mjs'] } }
EOF
webStrict() {
  pnpm --filter web exec vitest run --maxWorkers=5 --config "$STRICT_DIR/strict.config.mts" "$@"
}
webBoth() {
  pnpm --filter web exec vitest run --maxWorkers=5 "$@" && webStrict "$@"
}
webEditorProbe() {
  pnpm --filter web exec node -e '
    const child = require("node:child_process").spawn("node_modules/.bin/vitest",
      ["run","--config",process.argv[1],"markdown-editor.integration","-t","projects imported markup"],
      {detached:true, stdio:"inherit"})
    const timer = setTimeout(() => process.kill(-child.pid,"SIGKILL"), 30000)
    child.on("exit", code => { clearTimeout(timer); process.exitCode = code ?? 124 })
  ' "$STRICT_DIR/strict.config.mts"
}
```

- [x] 运行 `pnpm --filter web exec vitest run --maxWorkers=5 --reporter=json --outputFile="$STRICT_DIR/base.json"`。执行 `webEditorProbe`，若阻塞应在 30 秒退出并记为未通过。仅在阻塞时用 `webStrict -t '^(?!.*projects imported markup)' --reporter=json --outputFile="$STRICT_DIR/strict.json"` 取剩余基线，否则不加 `-t`。Task 3 后禁止排除此例。
- [x] 在基线报告中核查 `testResults[].assertionResults[]` 的 `fullName`、`status` 与首条失败信息。最终重跑不得只比较总数。

### Task 1：让运行记录和实例解绑拥有独立生命周期

**文件**　修改 `C/chat-runtime-registry.ts`，测试 `C/chat-runtime-registry.test.ts`、`R/chat-runtime-host.test.tsx`。核对 `C/use-conversation-actions.ts` 的删除动作。

**接口**　`ChatRuntimeRegistry.attachRuntime(runtimeKey: string, runtime: AssistantRuntime): () => void` 返回幂等解绑函数。保留 `detachRuntime(runtimeKey: string): void` 供显式删除，`detachAll(): void` 供工作区释放。仅 `activateRuntime(record: ChatRuntimeRecord): void` 可创建记录。

- [x] **写测试**　新增 `ignores an old release for a rebound instance` 和 `cancels once in either disposal order`。在现有 `renderHook`、`record`、`runtime` 夹具上分别执行同实例重绑、解绑后 abort、abort 后解绑、真实卸载、预留转运行及删除后迟到注册。

```ts
// 在 act 中激活 a 后，连续两次注册同一 live，调用第一次返回的 release
expect(result.current.records[0]?.runtime).toBe(live)
expect(result.current.activeRuntimeKey).toBe('a')
// 两种退出顺序各用独立夹具
expect(live.thread.cancelRun).toHaveBeenCalledTimes(1)
expect(result.current.runningCount).toBe(0)
```

- [x] **确认红灯**　`webStrict chat-runtime-registry.test chat-runtime-host.test`，当前注册不返回解绑函数。核对已有并发上限为 3。
- [x] **实现**　每次注册创建独立令牌，按 key 关联本次绑定。解绑只清除匹配的实例，保留记录、分页、消息标记和预留。缺失或已失效记录返回空清理。运行中 Slot 解绑后保留可取消引用至本轮微任务。同一实例及时重绑会使旧清理失效。若未重绑，解绑会取消仍在生成的实例。正常切页由 Host 保持运行中 Slot 挂载。如果同一个 key 换成不同实例，先确认旧生成已结束或取消，避免遗留后台流。移除和淘汰时同步清理令牌。
- [x] **处理退出**　Scope abort 同步使绑定失效，先取出需取消实例并去重，清空引用与预留后再取消，防止订阅重入。Provider 监听解绑与最终销毁分开，按本次挂载令牌延至微任务确认真实卸载，同步重绑可撤销该销毁，不能延迟 Scope abort。覆盖预留释放后非活动且停止的记录被回收。
- [x] **验证**　`webBoth chat-runtime-registry.test chat-runtime-host.test`、`pnpm --filter web typecheck`。两组通过，无重复取消，第四路仅在有名额后允许。此时 Slot 尚未使用新返回值。
- [x] **提交**　`fix(chat): 分离运行记录与实例绑定的释放时机`

**执行记录**　fe21e0d，Node 26.8.1，pnpm 11.28.5。普通组 1048 通过、1 失败，严格组 984 通过、64 失败、1 停滞，差异见清单。新增测试先失败 4 项，修复后两组各 20 项通过，类型检查通过。

### Task 2：接入 Slot 并守住草稿首发与后台生成

**文件**　修改 `R/conversation-runtime-slot.tsx`、`C/conversations-context.ts`、`C/conversations-provider.tsx`。测试 `R/conversation-runtime-slot.test.tsx`、`R/chat-runtime-integration.test.tsx`、`F/chat/pages/chat-page.test.tsx`、`F/auth/guest-flow.test.tsx`、`W/app/app-shell.test.tsx`。核对 `W/app/workspace/draft-transfer.tsx`、`C/use-draft-conversation.ts` 和 `R/chat-runtime-host.tsx`。

**接口**　消费 Task 1 的 `attachRuntime(key, runtime): () => void`。从展示层 Context 的 Pick 和 Provider value 移除 `detachRuntime`，删除动作继续直接使用注册表。保持 `ensureDraftThread(runtimeKey: string): Promise<string>` 及草稿读取接口。

- [x] **写测试**　保留真实 Host、Provider 和 Slot 路径，新增 `keeps one live binding through draft promotion`。记录初始 key，发送后断言 `expect(promoted.runtimeKey).toBe(initialKey)`、`expect(requests).toHaveLength(1)`。对每次注册分别记录释放和退订，挂载后各剩一份，卸载后为零。
- [x] **确认红灯**　`webStrict chat-runtime-integration.test conversation-runtime-slot.test`。复现清单 01–15，新草稿和历史页均停在加载态。
- [x] **实现**　Slot 的 Effect 捕获本次 release，清理时释放本次绑定并清空对应 ref。独立线程订阅仍返回 unsubscribe。移除旧测试中对展示层删除接口的假设。用每次注册独立的释放 spy。模拟 Host 按 key 稳定挂载，避免每次 records 更新都重建订阅。草稿仅在有效运行时就绪后消费一次，不在渲染期消费。
- [x] **验证**　`webBoth chat-runtime-integration.test conversation-runtime-slot.test chat-runtime-host.test chat-page.test guest-flow.test workspace-recovery.test`。另跑 `webBoth app-shell.test conversations-provider.test -t 'delet|cancel|promot|running|settle'`，核对删除超时不丢会话，切页不取消后台生成，首发成功仅一次、登录仅回填、结果不明不补发。其余面板和建议失败留在 Task 4、5、8。跑 `pnpm --filter web typecheck`、`pnpm --filter web test`。
- [x] **提交**　`fix(chat): 让会话重挂载保留运行时和首发草稿`

**执行记录**　双组各 107 项聊天与草稿、21 项取消及删除测试通过。修正模拟 Host 订阅与迟到计时器跨用例污染。类型检查和普通全量 1055 项通过。

### Task 3：隔离 Crepe 的创建、销毁和迟到回调

**文件**　修改 `M/markdown-editor.tsx`、`M/markdown-editor.test.tsx`、`M/markdown-editor.integration.test.tsx`。核对 `M/markdown-editor.css`、`M/markdown-reading.tsx`、`M/markdown-outline.ts`、`M/mermaid-host.ts` 的容器假设。

**接口**　保持 `MarkdownEditor(props: MarkdownEditorProps)`、`MarkdownEditorHandle.flush(): void`。每次创建独占 DOM 宿主、Crepe、监听器、创建 Promise 和清理闭包，全部局限在 `EditorInstance`。

- [x] **写测试**　扩展现有 `createGate`，新增 `drops a disposed create before it starts` 与 `ignores late create success and failure after switching documents`。在渲染前为下一次有效创建配置可控 Promise。覆盖 A 未完成切 B、A 拒绝、销毁拒绝、当前失败后重试。
- [x] **确认红灯**　`webStrict markdown-editor.test.tsx` 检查 17，`webEditorProbe` 检查 16。先处理单例停滞，避免阻塞后续全量。
- [x] **实现**　在微任务开始前检查 disposed，延后构造与 create，首轮失效不构造。为有效创建挂载独立子宿主，保留 React 外层 ref 和样式。清理立即标记失效、撤销监听及定时器、移除自己的宿主，按引用清空 flush 和实例。已开始创建的实例在创建结算后调用一次 destroy 并处理拒绝，避免销毁与创建重叠。旧通知、复制回调、只读切换及 Portal 更新均检查归属。
- [x] **修正时序断言**　使用 `await waitFor(() => expect(latest().created).toBe(1))` 等待本次实例，逐例清空实例记录，禁止命中上一例。改造同步读取 latest 的用例。读写切换后断言 `expect(latest()).toBe(instance)`，卸载结算后 `expect(instance.destroyed).toBe(1)`。验证未就绪时 flush 安全，失焦保留最后输入。
- [x] **验证**　先 `webEditorProbe` 返回 0，再 `webBoth markdown-editor markdown-reading markdown-outline mermaid-host mermaid-preview`，8 项原集成全部通过。真实编辑器验证导入标记、代码块、图表、快速 A/B 切换、只读权限、保存和无残留，浏览器夹具按 Task 12 复用。跑 `pnpm --filter web test`。此后严格全量保留全部用例。
- [x] **提交**　`fix(web): 隔离 Markdown 编辑器的异步创建和销毁`

**执行记录**　停滞用例返回 0，编辑器双组各 36 项通过（含原 8 项集成和额外全屏失败项）。普通全量 1058 项、类型检查通过。临时 Chromium 严格根验证 A/B、编辑、卸载，完整保存流程留待 Task 12。

### Task 4：限制欢迎建议的一次有效派发

**文件**　修改 `C/use-conversation-list.ts`、`C/conversations-provider.test.tsx`，复核 `C/api.ts`、`W/app/providers/workspace-providers.tsx`。

**接口**　保留 `useConversationList(scope: Scope, skipSuggestions: boolean)` 与 `getWelcomeSuggestions(scope, { signal }): Promise<string[]>`。工作区持有建议，草稿复用。

- [x] **写测试**　保留 18–19 的 `expect(apiMocks.getWelcomeSuggestions).toHaveBeenCalledTimes(1)`。新增 `skips disposed and anonymous suggestion requests`，卸载早于派发、匿名、skip 三种情况均零次。切 Scope 后让旧请求最后返回，断言当前建议不变。
- [x] **确认红灯**　`webStrict conversations-provider.test -t 'suggestion'`，定位到首次加载发生两次。
- [x] **实现**　保留同步 guard 及 AbortController，延迟一轮微任务后再次核对两个 signal 再发起 POST。清理时取消，返回后仍检查有效性。保持列表 refresh、失败降级和草稿复用逻辑独立，不跨工作区缓存。
- [x] **验证**　`webBoth conversations-provider.test chat-runtime-integration.test guest-flow.test`。符合条件的首次加载恰好一次，新草稿不额外生成。Task 12 从请求侧再次计数。
- [x] **提交**　`fix(chat): 避免重挂载重复生成欢迎建议`

**执行记录**　首次加载一次，早退、匿名和禁用为零，旧请求不覆盖新工作区。双组各 90 项通过。

### Task 5：限制文档访问写入并验证预加载复用

**文件**　修改 `K/document-page.tsx`、`K/document-page.test.tsx`、`W/app/app-shell.test.tsx`。核对 `K/api.ts`、`W/routes/knowledge/$documentId.tsx`、`W/components/ui/async-view.tsx`、`D/workspace-run.test.tsx`。

**接口**　保留 `knowledgeApi(scope).visitKnowledgeDocument(id: string, f?: typeof fetch)` 和 `preloadMarkdownEditor(): Promise<void>`。访问 POST 更新最近访问时间，模块预加载仅获取代码。

- [x] **写测试**　新增 `keeps the latest A after A B A visits`。每次真实导航先等该次请求开始，最后才返回第一次 A。断言 `expect(visit.mock.calls.map(([id]) => id)).toEqual(['a', 'b', 'a'])`，最后一次 A 的已编辑正文不变。覆盖同 ID 换户、过期 404 不跳转、导出不重访。
- [x] **确认红灯**　`webStrict document-page.test` 和 `webStrict app-shell.test workspace-run.test -t 'direct knowledge document url|inaccessible deep link'`，核对 20–24。
- [x] **实现**　每次 Effect 独立局部 active 标志和 controller，派发前在微任务内检查 active、当前 requestKey 和 Scope。使用合并信号的局部 Scope 调用现有 API，清理取消。成功、失败、finally 都校验本次有效性，防止同 key 旧响应回写。保持编辑、放弃、导出、显式重入语义。
- [x] **区分两类断言**　AppShell 验证详情直达触发预加载且可编辑、visit 仅一次。保留真实 `createAsyncView` 的底层 `expect(load).toHaveBeenCalledTimes(1)` 断言，必要时在 `W/components/ui/async-view.test.tsx` 增加连续两次 preload 共享同一 Promise 的断言。避免把预加载函数调用数当作网络下载次数。
- [x] **验证**　用 `webBoth` 重跑上述两组过滤器及 `webBoth async-view.test`，全部通过。AppShell 面板与 workspace-run 另一项在 Task 8。
- [x] **提交**　`fix(web): 防止重复记录文档访问和迟到响应覆盖草稿`

**执行记录**　双组各 32 项文档与模块、2 项路由测试通过，A/B/A 各访问一次，旧响应未覆盖编辑。

### Task 6：稳定知识库列表的取消和乱序恢复

**文件**　修改 `K/knowledge-page.tsx` 和 `K/knowledge-page.test.tsx`。沿用 `K/api.ts`。

**接口**　`knowledgeApi(scope).listKnowledgeDocuments({ tab, query, sort }, f?: typeof fetch)`。保留 requestKey、reloadVersion 和 250 ms 搜索防抖，写操作继续使用工作区 Scope。

- [x] **写测试**　新增 `aborts the superseded list without cancelling a row write`，让 API 替身记录每次传入 Scope 的 signal。断言 `expect(previous.signal.aborted).toBe(true)`、`expect(write.signal.aborted).toBe(false)`，旧列表在删除后晚到也不能恢复该行或篇数。
- [x] **确认红灯**　`webStrict knowledge-page.test`，按 25–38 核对额外读取、空态、旧搜索、导入/收藏/删除、身份切换。
- [x] **实现**　列表 Effect 独占 controller，结合 Scope 信号，仅用于读取。派发前按当前 loadKey 与活动标记跳过已清理的任务。响应仍核对版本与有效性，保留写操作开始后的同批次保护。旧请求即使忽略取消也不得回写。
- [x] **更新夹具并验证**　按 tab、query、sort、用户与显式刷新阶段返回受控 Promise，保留无多余全库补查、同一行禁止并发、写入一次的约束。运行 `webBoth knowledge-page.test`，验证 26 个原用例及新增测试、空列表和错误重试均通过。
- [x] **提交**　`fix(web): 隔离知识库列表读取与行操作的生命周期`

**执行记录**　原 14 例与补充取消断言先失败。双组 26 项通过，额外严格组重跑通过。用 abort 事件验证切页取消读取，写入保留。

### Task 7：保证确认框重开后的焦点和背景状态

**文件**　修改 `K/confirm-dialog.tsx`、`K/confirm-dialog.test.tsx`。保持 `ConfirmDialog(props: ConfirmDialogProps)` 的受控打开和关闭接口。

- [x] **写测试**　新增 `keeps focus inside a reopened dialog`。触发按钮聚焦后打开、关掉并立即重开，冲刷微任务，断言 `expect(cancel).toHaveFocus()`。真正关闭后 `expect(trigger).toHaveFocus()`，覆盖已删除触发器与原本 inert 的背景。
- [x] **确认红灯**　`webStrict confirm-dialog.test`，复现 39 中焦点回到 body。
- [x] **实现**　用 ref 保存本轮外部触发器及打开代次，不把对话框内取消按钮当成原触发器。清理同步解绑键盘监听并恢复各兄弟节点原 inert 值。仅代次仍匹配、无新弹窗接管、触发器仍连接且可聚焦时才执行延后恢复。
- [x] **验证**　`webBoth confirm-dialog.test document-page.test knowledge-page.test`。复核 Esc、Shift+Tab、忙碌状态、取消和确认各一次。
- [x] **提交**　`fix(web): 保留确认框重挂载前的焦点和背景状态`

**执行记录**　两组各 60 项通过，包括立即重开、触发器移除与原 inert 恢复。

### Task 8：校验知识文档恢复、轮询和面板

**文件**　核查 `D/use-knowledge-doc-run.ts`、`D/knowledge-doc-context.tsx`。修改 `D/use-knowledge-doc-run.test.ts`、`D/knowledge-doc-context.test.tsx`、`D/workspace-run.test.tsx`、`W/app/app-shell.test.tsx`。

**接口**　沿用 `useKnowledgeDocRun(options: UseKnowledgeDocRunOptions): UseKnowledgeDocRunResult`、`reload(): Promise<KnowledgeDocRun[] | null>`、`startOrOpen(clientAnchorMessageId?: string): Promise<void>`。

- [x] **写测试**　新增 `keeps one poll and no post after exit`，用假时钟验证运行中 1500 ms 一次、暂停中 5000 ms 一次，未返回时不重叠。abort 后推进时钟不再轮询、启动任务或 PATCH 草稿。跨窗口草稿场景仍断言 `expect(apiMocks.cancelKnowledgeDocRun).toHaveBeenCalledTimes(1)`。
- [x] **确认红灯**　`webStrict knowledge-doc-context.test use-knowledge-doc-run.test workspace-run.test app-shell.test`，核对 40–43。观察实际 HTTP 方法，区分额外 GET 与创建任务。
- [x] **修正测试**　按 threadId、请求方法、主动 reload 和取消冲突发生前后配置响应。收到 `DRAFT_CONFIRMATION_REQUIRED` 后返回另一窗口的草稿并展示确认。AppShell 面板替身按 Effect 加减活动计数，打开仅一个，关闭后归零，验证真实 DOM 与 threadId。显式 reload 以调用前后增量计算。
- [x] **验证与必要修复**　`webBoth knowledge-doc-context.test use-knowledge-doc-run.test workspace-run.test app-shell.test`。若仍有重复轮询或旧任务写回，在现有 identity、version 和 cleanup 上修复，保留主动刷新、取消重试和恢复流程。重跑至通过。
- [x] **提交**　仅测试改动用 `test(web): 校验知识任务重挂载与面板生命周期`，若修复实际缺陷使用 `fix(web)`。

**执行记录**　双组各 86 项通过。复核 GET 与写入分离，1500/5000 毫秒轮询不重叠，离开后无提交。

### Task 9：按设置请求的业务含义验证加载、保存和冲突

**文件**　修改 `S/models/add-model-dialog.test.tsx`、`S/models/model-settings.test.tsx`、`S/speech-settings.test.tsx`、`S/web-search-settings.test.tsx`、`S/versioned-settings.test.tsx`、`S/use-ai-services.test.tsx`。复核 `S/api.ts`、`S/models/use-model-options.ts`、`S/use-ai-services.ts`。

**接口**　保留 `useSettingsForm(initial?: SettingsView, open?: boolean)`、`useAiServices(scope: Scope)`、`invalidateModelOptions(scope: Scope): void`。测试在各自文件内以请求路径和方法筛选，按用户动作推进响应阶段，每次返回全新的 Response。

- [x] **写测试**　新增 `keeps an open draft when an earlier load finishes late`。延迟旧 GET，打开新编辑器后补回旧响应，已输入名称和凭据不被替换。断言 `expect(writes).toHaveLength(1)`、`expect(new Headers(writes[0]![1]?.headers).get('If-Match')).toBe('"0"')`。模拟换户后旧版本不能写入新 Scope。
- [x] **确认红灯**　`webStrict src/features/settings/`，核对 44–56。区分首个 GET 消耗一次性响应、取错请求体、真实的重复写入。
- [x] **调整夹具**　取消对 transport 固定索引的依赖。初始化阶段持续返回同一版本或同一错误，点击重试前切换响应。明确区分模型选项失效、表单重新加载、冲突和身份改变。请求前后比较新增写入和重读，不放松取消时零写入、重试不重放编辑及未改密钥不传的要求。
- [x] **核对生产保护**　确认 `useAiServices` 的组合取消、表单 active、模型选项 generation 与版本判断。若有效请求仍遭旧成功或失败覆盖，在所属 Hook 加当前 Scope 与本次代次检查，保留选项共享和表单草稿隔离。
- [x] **验证**　`webBoth src/features/settings/ guest-flow.test`。AI 服务提交遇到普通版本冲突或断线后重读，模型表单遇到版本冲突时等待用户主动重载。身份 409 的原始证据覆盖模型表单，AI 服务提交路径见下方独立审查复测。已配置密钥不回填。只在模拟数据中检查字段，不输出凭据。
- [x] **提交**　`test(web): 按业务动作验证设置加载和提交`，如含生产修复用 `fix(web)`。

**执行记录**　13 项严格失败均为夹具或取样问题。已核对 active、Scope、generation、版本及组合取消。新增旧读取晚到后草稿和提交身份测试，设置与游客组普通、严格各 150 项通过。

### Task 10：验证上下文估算的取消及消息隔离

**文件**　修改 `W/components/assistant-ui/elements/use-context-usage.test.tsx`。核对同目录 `use-context-usage.ts`、`F/chat/components/context-usage.test.tsx`。

**接口**　`useContextUsage(running?: boolean, loadEstimate?: (signal: AbortSignal) => Promise<number>): Reading`。保留消息 ID 和加载函数身份双重判断，维持 Assistant UI 的依赖限制。

- [x] **写测试**　新增 `keeps only the current estimate while pending`，捕获每个 signal，并在 Promise 未结算时断言 `expect(signals.filter(s => !s.aborted)).toHaveLength(1)`。换到同消息 ID 的另一会话，前一组 signal 全部已取消，第二组返回 33 后旧值不能覆盖。
- [x] **确认红灯**　`webStrict use-context-usage.test`，核对 57–62 中按调用总数失败的情形。
- [x] **调整断言**　先验证旧请求失效，再返回结果。保留无需求时零调用、估算失败为 null、官方数值 80 覆盖迟到估算 500、卸载后无有效请求。注意请求完成后的 cleanup 可能取消全部 signal，活动数必须在请求进行中测量。若旧值仍能回写，在同 Hook 内修正有效性判断。
- [x] **验证**　`webBoth use-context-usage.test src/features/chat/components/context-usage.test`，含草稿、流式生成和无元数据路径。
- [x] **提交**　`test(chat): 验证上下文估算取消及跨会话隔离`，如含生产修复用 `fix(chat)`。

**执行记录**　6 项严格失败均为总调用数假设。待决中恰有一个有效 signal，跨会话、卸载、新消息均取消旧请求，迟到 500 不覆盖 33 或 80。双组各 22 项通过。

### Task 11：覆盖桌面断线和复述恢复

**文件**　修改 `W/app/desktop-offline.test.tsx` 和 `F/retelling/overview-page.test.tsx`。复核 `F/auth/session.ts`、`F/auth/session-provider.tsx`、`F/retelling/api.ts`、`F/retelling/use-retelling.ts`、`F/retelling/room-page.test.tsx`。

**接口**　保留 `Session.mount(): () => void`、`readAccount(signal: AbortSignal, onSessionUser?: (id: string) => void): Promise<Account | null>`、`useRetellingQuery<T>(load: (api: Api, key: string) => Promise<T>, key?: string)`。

- [x] **写测试**　新增 `rejects a late verification from the previous workspace`。使用可控阶段「离线 → 仍离线 → 连接中 → 成功」，每次点击前切换阶段。断言 `expect(retry).toBeDisabled()`、`expect(screen.queryByRole('textbox')).toBeNull()`，当前请求成功后输入可用，旧身份晚到不恢复旧工作区。
- [x] **确认红灯**　`webStrict desktop-offline.test overview-page.test`，核对 63–64 中一次性错误被已清理请求提前消费。
- [x] **修正夹具**　复述概览在用户点击前始终返回 503，点击后对当前日期与时区返回成功，显式重试多一次有效读取。检查所有旧 signal 已取消。确认同一 Scope 下静默复核与阻塞复核的原有优先级，保持 `/auth/get-session` 和 `/identity` 两次校验。仅在当前结果仍被覆盖时修所属模块的取消或写回。
- [x] **验证**　`webBoth desktop-offline.test src/features/auth/ src/features/retelling/ workspace-gate.test workspace-preload.test`。主页和恢复草稿均不申请录音，主动开始后只有一条有效连接，退出关闭连接和采集，重试不重复评估。按清单核对 01–64 均已有归因及模块结果。
- [x] **提交**　`test(web): 覆盖身份复核与复述重试的取消时序`，如含生产修复用 `fix(web)`。

**执行记录**　按离线、重连、成功推进模拟响应，旧复核无法恢复前一工作区。复述组监听每个旧请求的取消事件，重试只新增一次当天读取。双组各 124 项通过，64 行均已归因。

### Task 12：完成两组全量与真实页面验收准备

**文件**　扩展 `apps/web/scripts/guest-public-services.browser.mjs`、`apps/web/scripts/retelling.browser.mjs`。沿用 `apps/agent/tests/helpers/guest-browser-fixture.ts`、`apps/agent/tests/helpers/retelling-fixture.ts` 的隔离测试服务。记录到本计划末尾的验收表。Task 3 先复用现有复述脚本的登录、导入与模拟服务步骤，在临时测试会话中手动复测编辑器。此任务再把场景固定为回归断言。

**接口**　保持 `runJourney()`、`GUEST_DESKTOP=1` 和原来的测试入口。只在测试脚本内新增 `observeRequests(page)`，返回 `{ count(method, pathname), dispose() }`，count 返回数字，dispose 解绑监听。客户端按 request 计数，另按 response 记录收到服务端响应的次数和状态。若发生取消，使用夹具端的临时请求日志核对是否到达。已有 `control('count')` 只记录模拟厂商总调用增量，不代替某个路由的次数。

- [x] **写验收断言**　游客首发在首条回答可见时核对 `assert.equal(count('POST', '/guest-sessions'), 1)`、`assert.equal(count('POST', '/conversations'), 1)`、`assert.equal(count('POST', '/chat/personalAssistant'), 1)`。匿名欢迎建议为零。正式账号配置模拟服务后刷新进入允许建议的工作区，断言 `assert.equal(count('POST', '/suggestions/welcome') - before, 1)`，再开草稿增量为零。一次进入文档只产生一个对应 visit POST，保存仅一次 PATCH。
- [x] **验证断言能发现回退**　用隔离的计数器夹具连续传入两次同路径 POST，确认单次断言失败。移除故意重复输入后执行真实旅程。保留原脚本所有断言，记录失败动作和脱敏计数，不记录正文、Cookie 或密钥。
- [x] **补足真实交互**　用已有游客会话切换知识库再返回，验证历史和输入。以可控的模拟流验证生成中切页不取消。临时测试文档 A 含代码块，独立审查后补入 OCR 注释和配对的 `<font>` 标记，B 含普通正文。快速切换 A/B，验证唯一的当前编辑器、目录与只读权限，编辑保存后重新进入，确认无旧内容覆盖。覆盖确认框重开焦点、换户、桌面离线恢复和模拟录音释放。用单独数据避免改变原复述旅程的 1 份文档、1 次完成、2 轮报告断言。
- [x] **验证全量**　`pnpm --filter web test`，再以相同 worker 数运行 `pnpm --filter web exec vitest run --maxWorkers=5 --reporter=json --outputFile="$STRICT_DIR/normal-final.json"` 和 `webStrict --reporter=json --outputFile="$STRICT_DIR/strict-final.json"`。按基线文件、全名和重复次数比对两组，原 1049 项及新增用例均通过，64 行有证据，未挂起或跳过。检查渲染、初始化、ref、监听清理、控制台及第三方警告，区分已有 jsdom 环境提示。新增生命周期问题回到所属任务修复。
- [x] **运行双端旅程**　在隔离测试 PostgreSQL、Chromium、Electron 可用的环境按下列顺序执行。先验证现有普通入口。对照严格入口时仅在本次本地测试中暂用 Task 13 的根包裹，完成后只撤回本次临时入口差异。不要把普通入口跑通计作严格入口验收。运行夹具时使用独立端口、临时用户目录、模拟音频和模型，退出后关闭本次进程。

```bash
pnpm db:test:up
pnpm --filter web exec node --test --test-concurrency=1 scripts/guest-public-services.browser.mjs scripts/retelling.browser.mjs
GUEST_DESKTOP=1 pnpm --filter web exec node --test scripts/guest-public-services.browser.mjs
```

- [x] **提交**　`test(web): 验证双端重挂载下的请求次数和交互`。若有重复写入、计费、跨账号更新、生成无法取消、阻塞或丢失内容，不进入默认切换。

**执行记录**　隔离计数器正确拒绝双 POST。默认命令及两组 5 worker 报告均为 133 文件、1068/1068，按文件和全名含重复次数核对原 1049 项无缺失，新增 19 项。另补修工作区退出后的迟到激活和预留，修正欢迎建议等待夹具。测试 PostgreSQL 健康，普通和临时严格入口的 Chromium 两条、Electron 一条旅程分别通过。根探针分别只建立一次和建立、清理、再建立。游客首问三个 POST 各 1、建议 0，会员刷新建议 1、再开草稿增量 0，文档每次进入 visit 1、保存 PATCH 1。生成中切页、编辑回读、确认焦点、录音释放、换户和桌面重连均通过。普通与严格均有 jsdom scrollTo、脚本标签与 Vue 构建标志提示。

### Task 13：统一开启 StrictMode 并验收生产构建

**文件**　修改 `W/main.tsx`、`W/test/setup.ts`、`apps/web/ARCHITECTURE.md`。更新本计划验收表和回归清单。核查 `apps/web/vitest.config.ts`、`apps/web/vite.config.ts`、`apps/desktop/electron/main.ts`。

**接口**　保持 `createRoot(container).render(...)` 和 `pnpm --filter web test`。Web 和桌面共用同一个 React 根，测试只配置 Testing Library 的根。

- [x] **切换前确认**　Task 12 的两组报告和旅程通过。用临时组件在真实入口及默认 RTL render 根分别记录无依赖变更的 Effect 建立与清理。在首次挂载稳定、卸载前检查 `expect(events).toEqual(['setup', 'cleanup', 'setup'])`，原普通根应只记录一次 setup。
- [x] **切换**　在 `main.tsx` 导入 `StrictMode`，移除旧决定及债务注释，保留字体、CSS、容器检查与 App。公共 setup 从 `@testing-library/react` 引入 configure，保留原 cleanup、ResizeObserver 等。同步架构说明中运行记录、实例解绑、Scope 退出、编辑器释放及默认严格测试的约定。

```tsx
createRoot(container).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
```

```ts
configure({ reactStrictMode: true })
```

- [x] **确认生效**　默认 RTL、Vite Web 和桌面开发渲染器均观察到预期序列。移除临时探针与所有迁移配置，不再使用 webStrict。确认没有 `reactStrictMode: false`、局部豁免或多余测试根。使用原命令执行下列检查，预期均退出 0，重跑 Task 12 的三条旅程命令。

```bash
pnpm --filter web check:deps
pnpm --filter web typecheck
pnpm --filter web lint
pnpm --filter web test
pnpm --filter desktop test
```

- [x] **Web 生产验收**　按 Task 12 的 fork 方式启动隔离夹具并保持 IPC 存活，将服务回环地址记为 `TEST_ORIGIN`，home 传本次预览进程的回环地址。默认端口 3000 已占用时使用独立空闲端口，等待新进程报告监听地址并验证模拟后端来源后再交互。在临时测试配置中把桌面来源 `app://mastra-shell` 加到该夹具的 origins，保留原有回环 URL 检查，不改正式服务。运行 `VITE_BACKEND_BASE_URL="$TEST_ORIGIN" pnpm --filter web build`，再运行 `pnpm --filter web start`。用临时账号验证启动、历史聊天、文档读写。记录后停止本次预览，方可覆盖 `apps/web/out`。
- [x] **桌面生产验收**　确认 `TEST_ORIGIN` 非空且指向隔离服务。执行 `VITE_BACKEND_BASE_URL="$TEST_ORIGIN" pnpm --filter web build:desktop`、`VITE_BACKEND_BASE_URL="$TEST_ORIGIN" pnpm --filter desktop build:main`，主进程也会在构建时写入后端地址。在独立临时应用目录放置桌面 package.json、dist 和本次 out 的副本 `resources/web`，使用项目 Electron、临时用户目录启动，不设置 `DESKTOP_RENDERER_URL`。确认从 `app://mastra-shell/index.html` 启动，历史、文档、重启和唤醒正常。退出后断开夹具 IPC，确认服务正常退出。禁止覆盖已有桌面资源或连接开发者默认服务。
- [x] **核对与回退**　对照验收表逐项填入命令、结果和未覆盖原因，缺失环境不得标记完成。若仅开发入口阻断，单独撤回入口包裹并保留严格测试与复现。若生产行为退化，按任务回退对应生命周期变更并保留回归测试。重新执行受影响双端验证。
- [x] **提交**　核对 `git status --short` 和暂存差异，确保无临时文件、第三方资产或探针。验收通过后提交 `feat(web): 默认启用应用和测试的 React StrictMode`。

**执行记录**　默认 RTL 的临时断言从仅 setup 的失败转为 setup、cleanup、setup 通过，与开发双端一致。移除探针及两处局部 StrictMode，保留统一根，无局部豁免。按上列原命令依赖 25 项、类型、lint、Web 1068 项、桌面 32 项通过。最终入口重跑 Task 12 的两条 Chromium 及一条 Electron 旅程全部通过。隔离夹具下 Web build、start 与桌面 build:desktop、build:main 均成功。两端历史重载、导入编辑及保存回读通过。独立 Electron 从 app://mastra-shell/index.html 启动，重启后历史与模拟离开 61 分钟后的身份复核通过。测试后端正常退出，已还原原 Web 输出并用本地开发配置重建桌面主进程。Vite 仍提示配置加载兼容性及部分产物大于 500 kB。无须触发回退。

## 实施验收记录

| 检查 | 对应任务 | 实施时填写的证据 | 当前状态 |
| --- | --- | --- | --- |
| 迁移基线 | 1 | 提交、版本、双组结果、单例超时 | 已记录于 Task 1 |
| 聊天、草稿、并发和清理 | 1–2 | 取消次数、首发次数、真实 Host 结果 | 已通过，见 Task 2 |
| 编辑器 | 3、12 | 退出 0，原 8 项及 A/B 保存回读通过 | 已通过 |
| 请求与交互 | 4–11 | 清单 18–64 均有归因及模块结果 | 已通过 |
| 全量及真实旅程 | 12 | 两组 1068 项，三条旅程各跑两种入口，见 Task 12 | 已通过 |
| 默认测试与静态检查 | 13 | 三处探针序列符合预期，1068 + 32 项及静态检查通过 | 已通过 |
| 最终双端 | 13 | 三个开发旅程、两份生产构建、历史回读与桌面恢复 | 已通过 |

## 独立审查后的修复与复测

审查范围为 `fe21e0d..22a8d16`。上表保留首次迁移的结果。本轮在默认严格模式下新增 4 个用例，并加强原有设置与浏览器测试。

| 场景 | 修复与验证证据 |
| --- | --- |
| 确认框在身份复核期间暂时隐藏 | Chromium 中基线和原分支都能复现 Esc 后焦点落在 body。触发器跟随业务打开状态，焦点限制与背景 inert 跟随实际可见状态。普通和严格模式下，遮罩解除后先聚焦取消按钮，按 Esc 回到原按钮。 |
| 换户后打开同 ID 文档 | 旧访问成功或返回 404 时，新账号的路径、可保存草稿和各一次访问保持不变。临时移除响应有效性判断，两个测试分别捕获草稿被覆盖和跳回列表。 |
| AI 服务提交 | 原实现遇到 `409 identity_changed` 后额外读取设置。修复后由 `workspaceFetch` 触发一次身份复核，清空凭据，不重读旧设置或重放提交。普通冲突及断网仍各新增一次 GET。 |
| 搜索与语音设置 | 首次加载完成后记录请求总数。预览、取消及重开后无新增请求，保留零写入断言。临时注入一次额外 GET 时两项测试均失败。 |
| 导入标记 | Chromium 旅程使用包含 OCR 注释、成对字体标签和代码块的文档。只读时能展开识别内容并隐藏标签，编辑时原文可见，取消不产生 PATCH。 |

- `pnpm --filter web test` 通过 133 个文件、1072 项。临时普通模式对照覆盖 6 个相关文件、51 项。桌面 32 项、依赖 25 项、Web 类型检查和 lint 通过。
- Task 12 的 Chromium 两条旅程和 Electron 一条旅程通过。身份复核用真实会话请求和受控返回时序验证。
- 首次生产复测遇到 3000 端口占用，该次结果作废。改用独立回环端口，确认预览进程和后端来源后，Web 与 Electron 生产构建的 OCR、遮罩焦点、聊天历史、保存回读均通过，桌面重启与唤醒复核通过。已恢复本地构建产物。
