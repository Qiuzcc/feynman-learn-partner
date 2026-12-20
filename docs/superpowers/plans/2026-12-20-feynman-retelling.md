# 费曼复述首版实现计划

> **面向代理式工作者：** 必需子技能为 superpowers:subagent-driven-development。按顺序逐任务实施，用 `- [ ]` 跟踪，任务审查通过后再进入下一项。

**目标：** 用户通过已有或导入的 Markdown 文档，多段语音讲解、纠错并反复评估，主动结束后获得可回顾的报告和跨会话学习摘要。

**架构：** Web 和 Electron 共用 React 页面，知识库负责导入，设置负责两家语音服务，复述模块负责采集和交互。现有 Hono 后端处理鉴权、流式语音、报告和结算，PostgreSQL 持久化文档、会话、确认转写和报告。Mastra 只保留用户资料和近期摘要，统计读取已完成的业务记录。

**技术栈：** pnpm 11.28.5、Node.js 24（仓库推荐）、TypeScript、React、TanStack Router、Web Audio、Electron、Hono、Drizzle、PostgreSQL 17、Mastra、Zod、Vitest、Playwright。

**规格：** [已确认设计](../specs/2026-12-20-feynman-retelling-design.md) · [首版交互原型](../prototypes/feynman-retelling-mvp.html) · [概览](../prototypes/feynman-retelling-mvp-home.png) · [复述页](../prototypes/feynman-retelling-mvp-room.png)。原型的模拟讲解、演示重置、预置分数和标签页暂存不进入产品。

## 执行顺序与交接

- [x] 在原工作区从 `main` 的 `dcdc1a6` 切出 `feat/feynman-retelling`。不新建 worktree。
- [x] 计划审阅通过后，控制者核对 `git branch --show-current`、`git status --short`、`git diff --cached --stat` 和 `git rev-parse HEAD`，记录执行基线。保留已有暂存的设计与原型，禁止把它们带进业务提交。
- [x] 从仓库根运行 `pnpm db:test:up`、`pnpm typecheck`、`pnpm test`，记录基线。业务集成测试使用 `apps/agent/tests/helpers/postgres.ts` 的测试容器，串行执行。已知风险是现有 Markdown 配置与合并测试的要求不符，先复现再在第 1 项修复。
- [x] 每项派发前保存 BASE，用技能目录的绝对路径运行 `bash scripts/task-brief PLAN_FILE N`。新实现者仅接收本项简报、接口上下文和报告路径，不派生代理。任务间串行，禁止同时修改共用文件。实现者提交后以 BASE 到 HEAD 生成 `review-package`，新审查者独立检查规格和质量，原实现者修复并复审。控制者维护执行账本、勾选进度，最后做整分支审查。
- [x] 顺序为 1–2 资料与文档、3–5 语音设置与厂商、6–9 会话及后端闭环、10–14 客户端、15 联调交付。每段可以独立验证，整版共用一份接口定义。任务编号只表示执行顺序，不要求未完成的页面提前暴露入口。

## 全局约束

- 本计划和 `docs/superpowers/specs/2026-12-20-feynman-retelling-design.md` 配套。当前工作区、分支 `feat/feynman-retelling`，按根 `AGENTS.md` 和 `apps/web/AGENTS.md` 执行。每任务一个独立 Conventional Commit。下文提交步骤中的 `<本项路径>` 指本任务实际改动的逐个文件。新文件先逐个 `git add -- <本项路径>`，再 `git commit --only -m "给定主题" -- <本项路径>`，核对 `git show --stat HEAD` 与原暂存区。不要用 `git add .`，不改他人改动，不自动推送。
- 路径缩写均相对仓库根。A = `apps/agent/src`，I = `apps/agent/tests/integration/api`，W = `apps/web/src`，R = `apps/web/src/features/retelling`，C = `packages/contracts/src`，D = `apps/desktop/electron`。文件栏花括号表示同目录各文件，含 `$sessionId` 的路径在 shell 中用单引号。C 的新契约从 `C/index.ts` 导出。涉及路由时运行 `pnpm --filter web build` 生成 `W/routeTree.gen.ts`，不手改。每次改跨模块依赖执行 `pnpm --filter web check:deps`，改职责时同步 `apps/web/ARCHITECTURE.md`。
- 已确认范围为 Markdown 单文件导入、阿里云百炼及火山引擎、固定倾听者、三种等价查阅方式、全篇多轮评估、JSON Schema 工作记忆。无 PDF、Word、学生角色、录音时大模型调用、原始音频存储、向量检索、独立知识点表或跨文档统计。界面遵循 `docs/superpowers/prototypes/feynman-retelling-mvp.html`，沿用主题、字号和桌面安全边距。
- 语音识别仅支持后端 `A/services/settings/speech-provider-presets.ts` 的两家预设。百炼只填 API Key 和北京工作空间 ID，火山只填 API Key 并选择预置资源档位。禁止自定义厂商、地址、模型、鉴权或音频参数，不改变普通大模型的配置能力。
- 下列为本计划提出的工程取舍，随计划评审。后端增加 `ws` 与开发类型 `@types/ws`，复用现有 Hono Node 适配器。评估取用户默认模型，单次复述固定文档快照，正文版本按内容指纹区分。近期摘要暂取最近 5 篇文档，每篇一条。暂按删除知识库原文后仍保留既有复述快照和历史设计，此处涉及留存范围，请审阅。新增模块限于下文的复述、语音及对应路由，不引入服务、队列或依赖白名单例外。如需超出这些边界的 L3 调整，按项目规则单独说明。
- 身份由服务端登录态取得，HTTP 沿用 `requireOwner`、`X-Expected-User-Id`、`workspaceFetch(scope)`。任何子资源同时核验用户和父资源，跨用户按 404 处理。Scope 释放取消请求、关闭连接并停止麦克风。禁止记录密钥、音频、正文、转写及记忆原文到日志、错误和观测数据。测试仅用合成数据、本地厂商替身、隔离测试库 `127.0.0.1:5433`。不清空开发库或真实用户数据。
- 后端运行时校验外部输入，契约只定义可公开的类型。新增表修改 `A/db/schema.ts`，在前一迁移基础上执行 `pnpm --filter agent exec drizzle-kit generate --name <本项迁移名>`，提交 `apps/agent/drizzle/` 对应 SQL、快照和 `meta/_journal.json`，检查无无关 DDL。测试代码片段表达用例名和核心断言，辅助函数由相应测试文件用真实入口、仓库夹具或受控替身实现，禁止用常量伪造返回值。根目录运行测试命令，先确认预期红灯，再实现并重跑同一命令至绿，不能把依赖、环境或类型错误当作功能失败。

## 整体验证与收尾

- [x] 第 15 项提交前从根目录依次运行以下命令，预期全部退出 0。验证时不连接真实用户库，不记录密钥。保存失败用例、修复和重跑结果。

```bash
pnpm typecheck
pnpm --filter web lint
pnpm test
pnpm --filter agent test:db
pnpm --filter agent test:mastra-pg
pnpm --filter agent test:backend
pnpm build
pnpm --filter web build:desktop
pnpm --filter desktop build:main
node --test docker/selfhost/tests/proxy.test.mjs
pnpm --filter web exec node scripts/retelling.browser.mjs
git diff --check dcdc1a6...HEAD
```

- [x] 第 15 项审查通过后，控制者核对每项验收证据，从分支起点打包完整差异交给新审查者。核实清理范围、权限、凭据、断流、统计和所有裁决，修复后复审。总结实测和未验项，不合并、不发布。

## 审查重点

1. 暂停、提交或掉线时最后一句仍在识别。等待确认后再评估，断线保留已确认部分并明确需要补讲的内容（6、9、11、13）。
2. 纠错期间旧评估返回，或双击发起评估。不得用旧转写结束，不能生成重复轮次或产生两个分母（6、7、14）。
3. 切换账号或重开窗口后旧连接继续回包。拒绝跨用户读取和过期写入，麦克风随旧工作区释放（3、6、9、11、13）。
4. 同时聊天和结束复述，记忆写入中断后重试。资料不丢、统计只计一次，旧摘要不覆盖新摘要（1、8、15）。
5. 同名文档、正文修改或模型漏项。清单只按本人同一文档和版本复用，历史可回看，错误结果不能成为有效报告（2、6、7、12）。

## 文件与职责

| 边界       | 文件及职责                                                                                                                                                    |
| ---------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 用户资料   | `A/mastra/memory/` 定义工具和指令，`A/services/conversation/` 保持聊天执行校验，`A/cli/` 提供一次性开发清理。                                                 |
| 知识库     | `A/services/document/documents.ts` 处理来源和归属，`W/features/knowledge-base/` 读入 Markdown。导入与复述互不调用内部实现。                                   |
| 语音       | `A/services/settings/` 保管凭据，`A/services/speech/` 负责厂商协议，`A/api/routes/retelling-stream.ts` 只协调流和会话。                                       |
| 复述       | `C/retelling.ts` 定义接口，`A/services/retelling/` 持有进度、评估和结算规则，`A/api/routes/retellings.ts` 装配 HTTP。语音模块不依赖复述服务。                 |
| 客户端     | `W/routes/`、`W/app/` 组合功能，`R/` 拥有复述页面状态，`W/features/settings/` 拥有配置，`D/` 处理系统权限。共享代码不反向引用功能层，复述不引用聊天内部实现。 |
| 部署和测试 | `docker/selfhost/Caddyfile` 路由到后端，I 下测试真实身份与数据库，Web 组件及浏览器测试覆盖录音和报告。                                                        |

---

### Task 1：用户级 JSON 工作记忆与开发环境清理

**文件**　改 `A/mastra/memory/{memory.ts,memory.test.ts}`、`A/services/conversation/{memory.ts,suggestions-service.ts,suggestions-service.test.ts}`、`I/{memory,execution}.integration.ts`。新增 `A/mastra/memory/profile.ts`、`A/cli/clear-legacy-working-memory.ts`、`I/working-memory.integration.ts`。

**接口**　导出 `chatProfilePatchSchema`（严格可选 name、preferences、learningTopics，后两项为字符串数组）、`parseProfile(raw?: string | null): UserProfile` 和受保护的 `learningProgress?: Record<string, {title:string; summary:string; reportId:string; completedAt:string}>`。清理入口 `clearLegacyWorkingMemory({db,store,apply}): Promise<number>` 使用业务用户和 Mastra memory store。

- [x] 先写失败测试，覆盖以下断言。

```ts
it('只改主题仍保留姓名与摘要，数组整体替换', async () => {
  expect(await afterToolPatch()).toMatchObject({
    name: '小林',
    learningTopics: ['TCP'],
    learningProgress: prior,
  })
})
it('拒绝聊天修改复述摘要', () =>
  expect(
    chatProfilePatchSchema.safeParse({ learningProgress: {} }).success,
  ).toBe(false))
test('两次清理只命中旧模板一次', async () =>
  assert.deepEqual(await clearTwice(), [1, 0]))
```

- [x] 运行 `pnpm --filter agent exec vitest run src/mastra/memory src/services/conversation/suggestions-service.test.ts && pnpm --filter agent exec node --import tsx --test --test-concurrency=1 tests/integration/api/{memory,working-memory,execution}.integration.ts`，确认旧工具要求全文，旧配置拒绝合并。
- [x] 配置 `workingMemory.schema`、`scope: "resource"`，覆盖 JSON 工具指令以只提交变化字段。直接调用实际工具验证参数、合并及只读摘要可见性。保留原聊天线程执行校验和观察记忆，欢迎建议把空对象当成空记忆。调整现有测试中的任意补丁为有效字段，保留跨实例、过期写入与隔离断言。
- [x] 开发专用 CLI 默认只报告数量，显式 `--apply` 才在停掉旧写入后按用户用 `mergeResourceWorkingMemory` 重读，旧 Markdown 置空，合法 JSON、空值和其他资源字段保持原样。拒绝非本机或自托管环境，禁止启动时执行。只用隔离夹具验证，开发库清理由交付步骤单独操作。
- [x] 重跑上述命令，确认单测和 PostgreSQL 双实例测试通过，清理不影响历史、观察记忆或新版资料，执行 `pnpm typecheck:agent`。
- [x] 仅提交本项路径，主题为 `feat(agent): 改用用户级 JSON 工作记忆`。

### Task 2：知识库导入 Markdown

**文件**　改 `A/db/schema.ts`、`A/services/document/documents.ts`、`A/api/routes/documents.ts`、`C/knowledge-documents.ts`、`W/features/knowledge-base/{api.ts,knowledge-page.tsx,knowledge-page.test.tsx}`、`I/documents.integration.ts`。新增 `W/features/knowledge-base/import-markdown.ts` 及同名单测。迁移名 `document_import`。

**接口**　`POST /knowledge-docs/import`，`ImportMarkdownInput = {fileName:string;content:string}` → `{document:KnowledgeDocumentDetail}`。`DocumentStore.importMarkdown(input)` 和 `readMarkdown(file:File):Promise<ImportMarkdownInput>`。

- [x] 先写失败测试，覆盖以下断言。

```ts
test('无聊天也能导入并编辑', async () =>
  assert.equal((await importAsAlice('笔记.md', '# 网络')).title, '网络'))
it('拒绝 PDF 和空正文', async () =>
  expect(await requestsForInvalidFiles()).toHaveLength(0))
```

- [x] 运行 `pnpm --filter agent exec node --import tsx --test tests/integration/api/documents.integration.ts && pnpm --filter web exec vitest run src/features/knowledge-base`，确认导入端点和知识库按钮缺失。
- [x] 在文档表增加 `sourceType: generated | imported`，历史行默认 generated。生成文档的 threadId 和 runId 必须同时存在并保留原复合外键，导入文档两者都为空。保留收藏、删除、搜索和 1–200000 字符校验。
- [x] 知识库选择单个 .md 或 .markdown 文件，只读 UTF-8 文本。两端校验扩展名、空白、非法二进制内容和长度。标题取首个标题，回退到去扩展名的文件名。只存标题、正文与来源。提交时防连点，成功刷新列表，失败保留原列表。
- [x] 重跑上述命令，验证同名文件有独立 ID、他人不可访问、生成文档回归通过。运行 `pnpm --filter web check:deps`。
- [x] 仅提交本项路径，主题为 `feat(knowledge): 支持知识库独立导入 Markdown`。

### Task 3：语音识别配置和凭据隔离

**文件**　改 `C/{settings,index}.ts`、`A/db/schema.ts`、`A/services/settings/{credentials,settings,settings-types}.ts`、`A/api/routes/settings.ts`。新增 `A/services/settings/{speech-provider-presets,speech}.ts`、`I/speech-settings.integration.ts`。迁移名 `speech_settings`。

**接口**　`SpeechProvider = "bailian" | "volcengine"`。`GET /settings/speech` 返回 `{version,active,providers}`，active 可空。providers 始终包含两家，公开 provider、displayName、modelLabel、apiKeyUrl、docsUrl、configured，以及百炼的 workspaceId 或火山的 resourceOptions、defaultResourceId、resourceId。`PUT /settings/speech` 带 If-Match，严格区分 `{provider:"bailian",apiKey?,workspaceId?}` 和 `{provider:"volcengine",apiKey?,resourceId?}`，保存并选中。后端 `resolveSpeech(owner:Owner):Promise<SpeechConfig>` 合并只读预设和个人参数，连接配置仅服务端可见。

- [x] 先写失败测试，覆盖以下断言。

```ts
test('仅配置一家即可，切换保留另一家密钥', async () =>
  assert.equal((await switchBack()).active, 'bailian'))
test('他人及设置响应不含密钥', async () =>
  assert.ok(!JSON.stringify(await publicViews()).includes(secret)))
test('拒绝自定义厂商、端点、模型、跨厂商字段和未知档位', async () =>
  assert.deepEqual(await invalidSpeechWrites(), [400, 400, 400, 400, 400]))
```

- [x] 运行 `pnpm --filter agent exec node --import tsx --test --test-concurrency=1 tests/integration/api/{speech-settings,settings,credentials}.integration.ts`，确认设置路由缺失。
- [x] 在 `speech-provider-presets.ts` 导出只读 `SPEECH_PROVIDER_PRESETS`。集中维护展示字段、官方密钥获取和文档链接、端点模板、模型标识、鉴权方式与资源选项。百炼北京采用 `fun-asr-realtime` 和 Bearer，火山采用豆包流式语音识别 2.0 和 X-Api-Key。两家端点依次为 `wss://{workspaceId}.cn-beijing.maas.aliyuncs.com/api-ws/v1/inference` 和 `wss://openspeech.bytedance.com/api/v3/sauc/bigmodel_async`。适配器和设置页复用预设，数据库不复制预设。用 Zod 严格校验厂商分支，拒绝额外字段，失败时不修改设置或版本。
- [x] 为本人配置建 (userId,provider) 唯一记录并保存当前选择，沿用 SettingsStore 的设置版本事务及 If-Match 冲突响应。扩展已有凭据封装的 purpose 为 speech，绑定用户和厂商。空白不覆盖，未配置时要求输入。禁止客户端指定厂商主机。
- [x] 首次配置百炼需北京工作空间 ID 和 API Key，限制 workspaceId 为单个合法子域标签。火山需新版 API Key，资源档位仅小时版 `volc.seedasr.sauc.duration`（首次默认）和并发版 `volc.seedasr.sauc.concurrent`。再次选中已有配置时沿用省略的参数。返回配置状态与版本，不伪造连接成功。
- [x] 重跑上述命令，覆盖旧版本写入、跨用户复用凭据及无有效配置。`pnpm typecheck` 通过。
- [x] 仅提交本项路径，主题为 `feat(agent): 保存并隔离两家语音服务配置`。

### Task 4：统一流式转写接口与百炼适配器

**文件**　新增 `A/services/speech/{types,bailian,bailian.test}.ts`，改 `apps/agent/package.json`、`pnpm-lock.yaml`。配置类型取自 `A/services/settings/speech.ts`。

**接口**　`SpeechEvent` 包含 ready、partial(text)、final(key,text)、done、error(code)。`SpeechStream` 提供 `send(pcm:Uint8Array):void`、`finish():Promise<void>`、`abort():void`。`openBailian(config,emit,signal):SpeechStream`，下游只看标准事件。统一音频为单声道 PCM16LE，16000 Hz。

- [x] 先写失败测试，覆盖以下断言。

```ts
it('等待就绪且收齐尾句才结束', async () =>
  expect(await replayBailian()).toEqual([
    'ready',
    'partial',
    'final',
    'final',
    'done',
  ]))
it('拒绝鉴权后关闭且脱敏', async () =>
  expect(await failHandshake()).toEqual({ type: 'error', code: 'auth' }))
```

- [x] 运行 `pnpm --filter agent exec vitest run src/services/speech/bailian.test.ts`，确认就绪前的音频和结束后的尾句时序未满足。
- [x] 通过 pnpm 为 agent 增加 `ws` 和开发类型 `@types/ws`，使用本地可控 Socket 替身。参照[百炼协议](https://help.aliyun.com/zh/model-studio/fun-asr-realtime-websocket-api)和[服务端事件](https://help.aliyun.com/zh/model-studio/fun-asr-server-events)，北京端点 `wss://{workspaceId}.cn-beijing.maas.aliyuncs.com/api-ws/v1/inference`，Bearer 认证，模型 `fun-asr-realtime`。
- [x] 发 run-task，等 task-started 才允许音频，按 sentence_end 归一临时与确认结果，使用任务内分句索引去重。finish-task 后收尾到 task-finished。连接和收尾均设超时，错误或取消只清理一次，禁止输出厂商原始报错和密钥。
- [x] 重跑上述命令，确认重复 final、空心跳、迟到结果和取消均通过。`pnpm typecheck:agent` 通过。
- [x] 仅提交本项路径，主题为 `feat(agent): 接入百炼实时流式转写`。

### Task 5：火山引擎流式转写和厂商选择

**文件**　新增 `A/services/speech/{volcengine,volcengine-codec,volcengine.test,index}.ts`。

**接口**　复用 `SpeechEvent`、`SpeechStream`、`SpeechConfig`。`openVolcengine(config,emit,signal):SpeechStream`，统一导出 `openSpeech(config:SpeechConfig,emit:(e:SpeechEvent)=>void,signal:AbortSignal):SpeechStream`。

- [x] 先写失败测试，覆盖以下断言。

```ts
it('全量包重复分句只确认一次', async () =>
  expect(await finalTextsFromFrames()).toEqual(['第一句', '第二句']))
it('坏帧中止且不切换厂商', async () =>
  expect(await malformedFrame()).toMatchObject({
    code: 'protocol',
    fallbacks: 0,
  }))
```

- [x] 运行 `pnpm --filter agent exec vitest run src/services/speech/volcengine.test.ts`，确认二进制帧未正确还原分句。
- [x] 按[火山引擎双向流式协议](https://docs.volcengine.com/docs/doubao-voice/bidirectional-streaming-automatic-speech-recognition-websocket?lang=zh)对接 `wss://openspeech.bytedance.com/api/v3/sauc/bigmodel_async`。使用 X-Api-Key、X-Api-Resource-Id、连接标识。2.0 档位仅 `volc.seedasr.sauc.duration` 和 `volc.seedasr.sauc.concurrent`。使用官方首包、音频包、末包格式，按帧头判定长度、序号和压缩，用 Node zlib，限制解压体积。
- [x] 开启分句结果，以已确定分句的时序位置归一 final，未确定尾部替换 partial。处理累计返回、末包标志、非零错误和中断。固定二进制样例独立于编码器，避免编解码同时写错。
- [x] 重跑上述命令，执行 `pnpm --filter agent exec vitest run src/services/speech`，两家相同输入轨迹下输出相同事件语义。
- [x] 仅提交本项路径，主题为 `feat(agent): 接入火山引擎并统一转写事件`。

### Task 6：复述草稿、正文快照与确认转写

**文件**　新增 `C/retelling.ts`、`A/services/retelling/sessions.ts`、`A/api/routes/retellings.ts`、`I/retellings.integration.ts`，改 `C/index.ts`、`A/db/schema.ts`、`A/api/{middleware/access,server}.ts`、`A/services/document/documents.ts`。迁移名 `retelling_sessions`。

**接口**　`AccessMode = "closed" | "outline" | "reference"`。`POST /retellings {documentId,mode}`、`GET /retellings/:id`、`PATCH /retellings/:id {revision,mode?,edits?:{segmentId,text}[]}` 返回 `SessionView`（id、documentId、title、markdown、contentVersion、mode、revision、transcriptVersion、segments、reports、status、finalReportId、finishedAt、memoryStatus）。`sessionsFor(owner,db)` 提供 create/get/patch 和 `begin(id,revision,action:"new"|"resume")`、`append(id,epoch,key,text,durationMs)`、`seal(id,epoch,reason:"pause"|"segment"|"interrupted")`，均返回最新视图，begin 另返回 epoch。

- [x] 先写失败测试，覆盖以下断言。

```ts
test('两段确认文本可恢复且跨用户不可见', async () =>
  assert.deepEqual(await restoredTexts(), ['甲', '乙']))
test('改查阅方式不改转写版本，旧流不可回写', async () =>
  assert.equal(await staleAppendStatus(), 409))
```

- [x] 运行 `pnpm --filter agent exec node --import tsx --test tests/integration/api/retellings.integration.ts`，确认缺失草稿接口或更换连接后仍能覆写。
- [x] 建立本人会话及有序片段表，创建时事务内核验本人文档，保留原 documentId 和独立快照，避免外键阻塞文档删除。会话保留开始时的标题、Markdown、正文指纹、状态 draft/finished、版本与流代次，预留 finalReportId、finishedAt、memoryStatus（未完成时均为空）。片段保留文本、时长及最后确认序号。每次新建均以本人当前正文为准，收藏和访问不改变指纹。查询最新未结束草稿供首页恢复。文档删除后不允许继续创建复述，历史与草稿按本人快照保留，不能因删除而误删其他用户数据。
- [x] 按 owner 限定 SQL。开始新连接递增代次，旧代不能写。每代按递增序号幂等追加，按确认句保存。暂停可续原段，结束本段后另开。掉线只恢复已确认文字。只要出现有效新增或修正就推进 transcriptVersion。模式变化仅更新 mode，避免与追加抢写。修改转写必须先停流，版本冲突返回 409。异常重启后允许本人以新代次恢复，永不自动开麦。
- [x] 注册精确的 HTTP 路由和访问白名单，沿用现有身份检查与错误格式。客户端不能修改正文快照、用户、报告或状态。
- [x] 重跑上述命令，验证多窗口、重连、跨账号、正文修改、空片段和时长不重复累计。运行 `pnpm --filter agent exec node --import tsx --test tests/integration/api/schema.integration.ts`。
- [x] 仅提交本项路径，主题为 `feat(agent): 持久化复述草稿和分段转写`。

### Task 7：一次调用生成报告并复用同版本知识点清单

**文件**　新增 `A/services/retelling/{assessment,assessment.test,reports}.ts`、`I/retelling-reports.integration.ts`，改 `C/retelling.ts`、`A/db/schema.ts`、`A/api/{routes/retellings,server}.ts`、`A/runtime/runtime.ts`。迁移名 `retelling_reports`。

**接口**　`POST /retellings/:id/reports {transcriptVersion} → Report`。`Report` 包含 id、sessionId、documentId、contentVersion、transcriptVersion、round、createdAt、summary、changes、followUpQuestions、knowledgePoints、mastered、total。每项 `{id,name,status,reason}`，状态限 mastered/partial/misunderstood/unverified。`assess(input:AssessmentInput,model:LanguageModel):Promise<AssessmentResult>`，`saveReport(owner,sessionId,transcriptVersion):Promise<Report>`。

- [x] 先写失败测试，覆盖以下断言。

```ts
it('首次只调用一次，首次五项补讲六项', async () =>
  expect(await twoRounds()).toEqual([
    [5, 8, 1],
    [6, 8, 1],
  ]))
test('同版本另开复述仍用原八项', async () =>
  assert.deepEqual(await nextSessionIds(), firstIds))
test('旧评估迟到不覆盖纠错', async () =>
  assert.equal(await editDuringAssessment(), 409))
```

- [x] 运行 `pnpm --filter agent exec vitest run src/services/retelling/assessment.test.ts && pnpm --filter agent exec node --import tsx --test tests/integration/api/retelling-reports.integration.ts`，确认模型调用次数或清单不变量缺失。
- [x] 从当前用户的默认模型配置解析绑定并复用现有凭据、模型构造和推理选项，缺配置引导设置，不创建聊天。用注入的兼容模型本地替身测试。单次非流式请求要求 JSON 并经 Zod 校验，关闭自动重试。模型输入包含原文快照、全部修正转写、本次前一轮和已有清单。不得传入查阅行为。无清单时同一请求先按整篇原文列出要点，再逐项判断。超出上下文容量或响应无效时明确失败，保留草稿，禁止静默截断。
- [x] 会话无活动流且有有效转写才能评估。报告表关联本人会话、文档版本和当轮转写快照，唯一键 (sessionId,transcriptVersion) 与 (sessionId,round)。按用户、文档和正文版本从已存报告读取清单，跨会话只复用 ID 与名称，逐项评估以当前有效转写为准，不因未提及而判误解。清单非空、无重复、遗漏或替换。顺序按原清单还原。后端统计 mastered 项和全量分母，未提及记 unverified。
- [x] 模型请求在事务外。短事务按用户、文档和正文版本加 PostgreSQL 事务级 advisory lock 并锁本人会话行，复核版本、最新清单和未结束状态。并发首次评估冲突不写第二份清单。相同提交返回原报告，进行中的重复请求合并或返回 409。
- [x] 重跑上述命令，验证不同正文、同名不同文档、切模式、二次纠错、漏项、伪造 ID、同版本并发与无模型错误。历史不变且不更新记忆。
- [x] 仅提交本项路径，主题为 `feat(agent): 按正文版本复用知识点并生成复述报告`。

### Task 8：主动结束、原子更新学习摘要和概览查询

**文件**　新增 `A/services/retelling/{finish,progress,overview}.ts`、`I/retelling-finish.integration.ts`，改 `A/api/{routes/retellings,server}.ts`、`C/retelling.ts`。会话表第 6 项预留 finalReportId、finishedAt、memoryStatus。

**接口**　`POST /retellings/:id/finish {reportId,transcriptVersion} → FinishResult = {status:"finished",memoryStatus:"pending"|"synced"}`。`GET /retellings/overview?date=YYYY-MM-DD&timeZone=… → Overview`，含所有本人文档、草稿 ID、最近完成报告、已复述文档数、七天逐日完成次数。`GET /retellings/history?documentId=… → SessionSummary[]`，通过本人会话 GET 取历轮详情。`writeProgress(owner:Owner,report:Report,finishedAt:string):Promise<void>`。

- [x] 先写失败测试，覆盖以下断言。

```ts
test('先评估三轮再重复结束，只结算一次', async () =>
  assert.deepEqual(await countsByStep(), [0, 0, 0, 1, 1]))
test('无聊天线程时可与聊天并发写入', async () =>
  assert.deepEqual(await retainedKeys(), ['learningProgress', 'preferences']))
test('延迟重试不能覆盖新报告', async () =>
  assert.equal(await finalMemoryId(), newer.id))
```

- [x] 运行 `pnpm --filter agent exec node --import tsx --test tests/integration/api/retelling-finish.integration.ts`，确认未结束的报告或重复点击污染统计。
- [x] 事务内核对登录用户、文档、最后报告和转写版本，未评估、仍录音或过期均返回 409。仅首次标记 finished、finishedAt 和 pending。锁定内容，重试保留原完成时间。概览由已结束会话派生，按用户时区今天及前六个自然日分组，文档去重用 documentId，最近一次取最终报告。草稿与历史分开。已删除原文的记录标注「原文已删除」，只按快照恢复或回看，禁止从快照新建文档。删除后读取和结束操作以本人会话快照校验，无需原文仍存在。
- [x] 复用第 1 项 UserProfile。通过 Mastra memory store 的 `mergeResourceWorkingMemory({resourceId,merge})` 原子合并，来源只取本人已结算报告。按 documentId 保存 title、summary、reportId、completedAt，按时间和稳定 ID 排序留最近 5 篇。禁止额外模型调用、虚拟聊天或读后全文覆盖。旧结果不回滚更新，禁止因 unverified 推断遗忘。成功标 synced。失败保留 pending，重试同一 finish，只补写记忆。
- [x] 重跑上述命令，使用两个服务实例、真实测试库和故障注入验证重启重试、其他用户不可见、时区跨零点及“同一文档两次复述，计一篇两次”。
- [x] 仅提交本项路径，主题为 `feat(agent): 结算复述并更新学习摘要及概览`。

### Task 9：受保护的语音连接和尾句落库

**文件**　新增 `A/api/routes/retelling-stream.ts`、`I/retelling-stream.integration.ts`，改 `A/api/{server,middleware/access}.ts`、`C/retelling.ts`、`docker/selfhost/Caddyfile` 和 `docker/selfhost/tests/proxy.test.mjs`。

**接口**　`GET /retellings/:id/stream` 仅 WebSocket。首条 `{type:"start",expectedUserId,revision,action:"new"|"resume"}`，收到 ready 才发二进制 PCM，末条 `{type:"stop",reason:"pause"|"segment"}`。`StreamEvent` 为 ready(epoch)、partial(text)、confirmed(segment,revision,transcriptVersion)、stopped(session)、error(code)。消费第 3、5、6 项的 resolveSpeech、openSpeech 和 sessionsFor。

- [x] 先写失败测试，覆盖以下断言。

```ts
test('提交时尾句先落库再 stopped', async () =>
  assert.deepEqual(await events(), [
    'ready',
    'partial',
    'confirmed',
    'stopped',
  ]))
test('来源、身份或归属不符时不连接厂商', async () =>
  assert.equal(await upstreamStartsForRejectedClients(), 0))
```

- [x] 运行 `pnpm --filter agent exec node --import tsx --test tests/integration/api/retelling-stream.integration.ts`，确认握手被旧白名单拒绝或尾句未保存。
- [x] 使用 `@hono/node-server` 的 upgradeWebSocket 与 `serve({websocket:{server}})`，server 为 ws 的 noServer 实例。严格匹配升级路径、请求 Origin、会话 Cookie 和 requireOwner。浏览器无法设置业务自定义头，仅该升级路径改由首帧核对 expectedUserId，普通 HTTP 仍检查原头。首帧超时、未认证、用户不符、无权文档、未配置均不得开上游，URL 不带密钥或身份令牌。Caddy 明确代理 /retellings 和子路径。
- [x] 开始前绑定本人和会话代次，每 30 秒及提交确认句前复核登录状态，首帧后禁止二次 start。每帧至多 3200 字节，队列最多积压 2 秒并在异常时终止。厂商 final 按 key 去重后顺序持久化才发 confirmed。partial 不持久化。stop 后等厂商尾包和所有写入再 seal，网络异常、超时、服务退出时释放连接并标记中断。禁止迟到帧重开已关闭片段。
- [x] 重跑上述命令，重跑 `node --test docker/selfhost/tests/proxy.test.mjs` 和 `pnpm --filter agent exec node --import tsx --test tests/integration/api/expected-user.integration.ts`。两家本地替身覆盖断流、超时、暂停续段及服务关闭。
- [x] 仅提交本项路径，主题为 `feat(agent): 建立鉴权语音流并可靠保存确认转写`。

### Task 10：设置页配置与切换语音厂商

**文件**　新增 `W/routes/settings/speech.tsx`、`W/features/settings/{speech-settings.tsx,speech-settings.test.tsx}`。改同目录 `api.ts`、`settings-tabs.tsx`、`settings-route-storage.ts`、`W/app/workspace/use-auth-navigation.ts`、`apps/web/ARCHITECTURE.md`、生成路由树。

**接口**　`/settings/speech` 挂载 `SpeechSettings`。`settingsApi(scope).getSpeech()` 和 `saveSpeech(version,input)` 读写 GET/PUT /settings/speech。契约取自 C/settings.ts。

- [x] 先写失败测试，覆盖以下断言。

```ts
it('百炼配置成功后密钥不回填', async () =>
  expect(await savedKeyInput()).toHaveValue(''))
it('版本冲突不会假装已切换到火山引擎', async () =>
  expect(await activeAfter409()).toBe('bailian'))
it('仅显示预设允许的业务字段', async () =>
  expect(await editableFieldsByProvider()).toEqual({
    bailian: ['apiKey', 'workspaceId'],
    volcengine: ['apiKey', 'resourceId'],
  }))
```

- [x] 运行 `pnpm --filter web exec vitest run src/features/settings/speech-settings.test.tsx`，确认缺失语音设置和已配置状态。
- [x] 使用 GET 返回的两家预设展示只读模型名称、获取 API Key 和官方文档入口。火山档位用下拉框，首次默认小时版，已配置时回显原选择。仅提交当前厂商允许的字段，不复用大模型设置中的自定义入口。
- [x] 沿用现有设置版本控制、访客登录意图和上次标签页记忆。显示阿里云百炼工作空间 ID、火山引擎资源档位、各自密钥输入和当前选择。只配置其中一家即可，保存期间禁重复，409 后重读，换用户后清空敏感输入。页面不出现模拟连接和不存在的连通性测试。
- [x] 生成路由，核实设置入口、刷新和登出。更新 Web 设置职责说明，不把密钥放入路由、浏览器存储或错误详情。
- [x] 重跑上述命令，执行 `pnpm --filter web exec vitest run src/features/settings`、`pnpm --filter web check:deps` 和 `pnpm typecheck:web`，均通过。
- [x] 仅提交本项路径，主题为 `feat(web): 增加语音识别设置`。

### Task 11：浏览器采集与桌面麦克风权限

**文件**　新增 `R/audio/{capture,pcm,pcm.test,pcm.worklet,capture.test}.ts`、`D/{microphone,microphone.test}.ts`，改 `D/main.ts`、`apps/desktop/electron-builder.yml`。核对 `D/app-protocol.ts` 的工作模块资源加载。

**接口**　`startCapture(onFrame:(pcm:ArrayBuffer)=>void,signal:AbortSignal):Promise<{stop():Promise<void>}>`。`createPcmEncoder(rate:number)` 以 `push(samples:Float32Array)` 和 `flush()` 输出 ArrayBuffer[]。`installMicrophonePermissions(session:Session,allowedOrigins:string[]):void`。

- [x] 先写失败测试，覆盖以下断言。

```ts
it('跨处理块保持采样时长', () => expect(encodedBytes(44100, 1)).toBe(32000))
it('迟到的麦克风授权也会释放轨道', async () =>
  expect(await trackStopsAfterAbort()).toBe(1))
it('不允许第三方页面和摄像头', () =>
  expect(videoOrForeignAllowed()).toBe(false))
```

- [x] 运行 `pnpm --filter web exec vitest run src/features/retelling/audio && pnpm --filter desktop exec vitest run electron/microphone.test.ts`，确认采样长度、取消后释放或权限限制缺失。
- [x] 在用户操作后获取音频，AudioWorklet 处理单声道和跨块重采样为 16 kHz PCM16LE。每 100 ms 输出 3200 字节，停止时先冲刷残帧再释放 worklet、AudioContext 和全部 tracks，重复 stop 安全。处理 48/44.1 kHz、限幅、拒绝授权、设备拔出及非安全来源提示，禁止落盘。
- [x] 桌面仅允许可信应用主框架请求音频，保留已有的非音频权限策略，配置 macOS NSMicrophoneUsageDescription。验证开发窗口及打包版 app://mastra-shell 加载处理器脚本，打包不走外部 CDN。
- [x] 重跑上述命令，执行 `pnpm --filter web build:desktop`、`pnpm --filter desktop build:main` 和 `pnpm --filter desktop test`，记录实际权限弹窗留到联调验证。
- [x] 仅提交本项路径，主题为 `feat(desktop): 支持受控麦克风采集及音频转换`。

### Task 12：学习概览、历史报告与启动面板

**文件**　新增 `W/routes/retellings/{index,$sessionId}.tsx`、`R/{api.ts,overview-page.tsx,prepare-dialog.tsx,report-view.tsx,overview-page.test.tsx}`。改 `W/features/knowledge-base/{knowledge-page.tsx,knowledge-page.test.tsx}`、`W/app/{app-sidebar.tsx,app-sidebar.test.tsx,workspace/use-auth-navigation.ts}`、`apps/web/ARCHITECTURE.md` 和生成路由树。

**接口**　`retellingApi(scope)` 提供 `overview(date,timeZone)`、`history(documentId)`、`create(documentId,mode)`、`get(id)`，复用 C/retelling.ts 的 Overview、SessionSummary、SessionView。`ReportView({report,previous?})` 只读，`OverviewPage({onOpen:(id:string)=>void})` 通过路由注入导航。

- [x] 先写失败测试，覆盖以下断言。

```ts
it('同文档三轮只算一次完成', () => expect(weekCountFromOverview()).toBe(1))
it('恢复草稿不重新创建', async () =>
  expect(await openDraft()).toEqual({ id: 's1', creates: 0 }))
it('首次复述无角色选择和导入按钮', () =>
  expect(screen.queryByText(/学生|导入 Markdown/)).toBeNull())
```

- [x] 运行 `pnpm --filter web exec vitest run src/features/retelling/overview-page.test.tsx src/app/app-sidebar.test.tsx`，确认概览和导航行为缺失。
- [x] 路由 `/retellings`，侧栏「费曼复述」。用 workspaceFetch 获取全部本人文档，按原型显示已复述篇数、今天及前六天柱图、每日记录、最近报告的已掌握 X / Y 项、搜索及全部/草稿/已复述/未复述筛选。优先展示最近草稿，否则用最近报告的追问。已删除原文的记录隐藏新建入口，仅可回看和恢复已有草稿。知识库删除确认框说明复述快照保留，覆盖相应文案测试。空库链接到知识库，复述页面无上传入口。
- [x] 居中对话框可选历史复述及轮次。报告按四态显示明细、依据、变化和追问，按当轮快照查看转写。启动面板默认完全脱稿，另可选大纲提示和自由查阅。未配置时链接语音设置或模型设置。onOpen 导航到 `/retellings/$sessionId`。本项先在详情路由展示本人会话标题、已存转写及返回按钮。第 13 项在此基础上接入录音。
- [x] 重跑上述命令，执行 `pnpm --filter web build` 和 `pnpm --filter web check:deps`，验证无数据、草稿、历史、多文档和访客场景。
- [x] 仅提交本项路径，主题为 `feat(web): 展示复述概览和历轮报告`。

### Task 13：独立倾听者页面、多段录音、纠错与恢复

**文件**　新增 `R/{room-page.tsx,listener.tsx,transcript.tsx,stream.ts,use-retelling.ts,room-page.test.tsx,stream.test.ts}`，改 `R/api.ts`、`W/routes/retellings/$sessionId.tsx`、`W/routes/retellings/index.tsx`、`W/app/{app-shell.tsx,app-shell.test.tsx}`、`apps/web/ARCHITECTURE.md` 和生成路由树。

**接口**　`/retellings/$sessionId` 组装 `RoomPage`。`retellingApi(scope).patch(id,input):Promise<SessionView>`。`connectStream(scope,session,action,onEvent):Promise<{send(frame:ArrayBuffer):void;stop(reason:"pause"|"segment"):Promise<SessionView>;abort():void}>` 使用第 9 项 StreamEvent。`useRetelling(id)` 暴露 session、phase、start、pause、endSegment、edit、setMode、drain 和 reload，`drain():Promise<SessionView>` 返回已确认快照。

- [x] 先写失败测试，覆盖以下断言。

```ts
it('查阅原文后再打开，计时和滚动位置保留', async () =>
  expect(await toggleReference()).toMatchObject({
    starts: 1,
    stops: 0,
    scrollTop: 120,
  }))
it('临时字幕替换，确认句追加一次，暂停才可纠错', async () =>
  expect(await transcriptAfterEdit()).toEqual(['还能发送']))
it('恢复不申请麦克风权限', async () =>
  expect(await restoreDraft()).toEqual({ micCalls: 0, phase: 'paused' }))
```

- [x] 运行 `pnpm --filter web exec vitest run src/features/retelling/room-page.test.tsx src/features/retelling/stream.test.ts`，确认模式切换或恢复时错误地启动采集。
- [x] 从当前 Scope 的服务 origin 构造 ws/wss 地址，按协议发送 expectedUserId、revision、action，ready 后才发送音频。通过状态 idle/connecting/recording/draining/paused/segmented/error 防重入。暂停、离开和评估统一 drain，先停采集冲刷残帧，再发送 stop 和等待 stopped。断线清除临时字幕，重新读取服务器草稿，提示未识别部分需补讲。注销、换服务、卸载和身份过期立即取消并释放轨道。
- [x] 只在已登录有效工作区的该路由隐藏侧栏，保留身份遮罩和桌面边距。准备面板创建成功后导航，首次开始须来自用户动作，刷新或恢复只显示继续操作。居中薄荷绿耳机倾听者、两行字幕、完整转写与隐藏控制，底部计时、暂停、结束本段和下一段。大纲取标题，原文安全渲染 Markdown，阅读面板独立滚动，不重挂录音控制器。
- [x] 用确认事件更新已保存状态，未确认内容绝不显示为已保存。暂停或分段后逐段编辑，保存后刷新版本，冲突提示重载，不覆盖远端。模式切换只改布局和过程偏好，返回首页保留草稿。
- [x] 重跑上述命令，执行 `pnpm --filter web check:deps`、`pnpm typecheck:web` 和 `pnpm --filter web exec vitest run src/app/app-shell.test.tsx`，覆盖切账号、切模式、重复事件和拒绝授权。
- [x] 仅提交本项路径，主题为 `feat(web): 实现倾听者复述和转写草稿恢复`。

### Task 14：评估、补讲和主动结束闭环

**文件**　新增 `R/{assessment-dialog.tsx,finish-dialog.tsx,assessment-flow.test.tsx}`，改 `R/{room-page.tsx,api.ts,use-retelling.ts,overview-page.tsx}`。

**接口**　`retellingApi(scope).assess(id,transcriptVersion):Promise<Report>` 和 `finish(id,reportId,transcriptVersion):Promise<FinishResult>` 使用第 7、8 项 HTTP 契约。`AssessmentDialog` 复用 `ReportView`，`FinishDialog` 展示最终摘要和写入状态。

- [x] 先写失败测试，覆盖以下断言。

```ts
it('提交等到最后一句确认', async () =>
  expect(await sentVersions()).toEqual([3]))
it('修正后旧报告不能结束', async () => expect(await staleFinishCalls()).toBe(0))
it('确认结束前不写记忆，pending 只重试原报告', async () =>
  expect(await retryIds()).toEqual(['r2', 'r2']))
```

- [x] 运行 `pnpm --filter web exec vitest run src/features/retelling/assessment-flow.test.tsx`，确认缺少等待尾句、报告版本检查和确认交互。
- [x] 提交前 drain，以返回的 transcriptVersion 请求评估。相同版本打开旧报告。禁用空提交和重复请求。加载、失败和关闭保留草稿，迟到响应不得覆盖新内容。仅报告显示追问。继续复述时带上轮追问并新增片段，不限轮次。修正或补讲后提示重新评估。
- [x] 点击结束先确认最终报告及摘要，再由「结束并更新记忆」调用 finish。成功后刷新概览。pending 明示报告已保存、记忆待同步，在历史报告提供重试。关闭对话框不作成功处理。确认前离开不写入。
- [x] 重跑上述命令，执行 `pnpm --filter web exec vitest run src/features/retelling` 和 `pnpm typecheck:web`，确认历轮只读、回到首页统计正确。
- [x] 仅提交本项路径，主题为 `feat(web): 串联评估补讲与记忆更新`。

### Task 15：跨端联调、自托管验证与交付说明

**文件**　新增 `apps/web/scripts/retelling.browser.mjs`、`apps/agent/tests/helpers/retelling-fixture.ts`、`docs/operations/retelling.md`，修改 `README.md`、`docker/selfhost/tests/{proxy.test,upstream}.mjs`。按验证结果修复所属任务，不把业务修复混入说明提交。

**接口**　从根目录执行 `pnpm --filter web exec node scripts/retelling.browser.mjs`。脚本用 agent 的 tsx 子进程启动隔离后端，启动 Vite 和 Chromium，finally 关闭服务与浏览器，复用 `prepareBackendDatabase`、本地识别替身与模型替身。仅测试注入替身，不开放产品调试入口。

- [x] 先写失败测试，覆盖以下断言。

```ts
test('真实页面从导入到补讲结束', async () =>
  assert.deepEqual(await runJourney(), {
    documents: 1,
    completed: 1,
    rounds: 2,
  }))
test('代理可升级并正常收到确认帧', async () =>
  assert.equal(await throughProxy(), 'confirmed'))
```

- [x] 运行 `pnpm --filter web exec node scripts/retelling.browser.mjs`，确认任一关键交互断开时用例能报出对应步骤，先以故障替身验证断言有效。
- [x] 用合成麦克风和两种协议替身走通 Markdown 导入、配置、三种查阅方式、两段录音、刷新恢复、纠错、两轮报告、确认结束、统计和新聊天读取摘要。校验工作区切换后无数据串用。扩充 Caddy 测试到实际升级。核对成品构建包含音频处理器和后端运行依赖。
- [x] 与原型对照 1280×850、960×640 和窄屏，测试暗色、键盘和窗口缩放。手工验证 macOS 开发与打包版的授权、拒绝、退出及释放，记录实际平台和结果。分别用本人已配置的测试账号在获准的环境小样本联调两家，缺少许可、设备或密钥时列为未验项，不声称通过，不默认产生付费请求。
  - 验收记录　已覆盖三种窗口尺寸、深色、键盘、合成音轨释放及桌面构建音频脚本加载。macOS 系统麦克风授权、拒绝、安装包退出与真实设备释放，以及两家厂商真实账号识别尚未验证。
- [x] 写清用户配置、远程 HTTPS/WSS、缺权限排查、旧版停止写入、CLI 预览与一次性本机清理、切换到 JSON、失败重试和升级回退边界。文档明确旧 Markdown 清空后无法从 JSON 还原，清理只用于开发环境且不接入自动启动。
- [x] 重跑上述命令，运行 `pnpm typecheck`、`pnpm --filter web lint`、`pnpm test`、`pnpm --filter agent test:db`、`pnpm --filter agent test:mastra-pg`、`pnpm --filter agent test:backend`、`pnpm build`、`pnpm --filter web build:desktop`、`pnpm --filter desktop build:main`、`node --test docker/selfhost/tests/proxy.test.mjs` 和 `git diff --check dcdc1a6...HEAD`，预期全部退出 0，记录结果。确认无凭据、音频和个人数据进入工件。
- [x] 仅提交本项路径，主题为 `test: 覆盖费曼复述跨端流程及部署验收`。

## 开发验收记录

分支 `feat/feynman-retelling` 从 `dcdc1a6` 开始，15 个独立任务提交后增加整分支审查修复 `1ae1808`。复审确认工作记忆观测脱敏、按新原文另建复述、浏览器音频积压保护、评估失败提示、按段纠错及空段续录均已修复。分支未合并，未推送。

### 复验结果

- 最终提交通过类型检查、Web lint 和 24 项架构检查。保留原有 session-provider.tsx Hook 警告、jsdom 的 scrollTo 提示及构建体积提示。
- 单元测试通过 1,085 项，包含 Agent 240 项、Web 819 项和桌面 26 项。隔离数据库 1 项、Mastra 与观测 18 项、后端接口 65 项、代理 2 项和 Chromium 全程 1 项均通过。
- Agent、Web 和桌面构建通过。桌面构建设置了本地 VITE_BACKEND_BASE_URL。分支差异检查通过，未引入架构规则例外。
- 浏览器使用合成音轨、两种语音协议和模型替身，验证导入、配置、三种查阅方式、刷新恢复、两轮评估、结束、统计、新聊天与账号隔离。真实厂商识别效果、macOS 系统授权和安装包硬件释放未验。未执行真实数据库清理或迁移。部署前参阅[操作说明](../../operations/retelling.md)。

### 实施取舍与剩余边界

- 第 6 项预留报告数组，第 7 项接入实际读取。逐句确认只返回最新片段集合和版本，完整报告与快照按会话读取。迁移测试显式比对表名，新增业务表需同步维护清单。
- 进入复述页后由用户点击开始录音。暂停可继续原段或直接录下一段。首页默认恢复最新草稿，原文仍在时也可另开复述。首次创建已落库但响应丢失时，重试可能多建一份空草稿。
- 开发清理保留空白和合法 JSON，损坏且无法解析的 JSON 也会被视为旧资料。仅新导出的结构化工作记忆和工具副本脱敏，旧观测记录及普通聊天正文保留。匹配记忆关键词的 JSON 观测副本重新序列化时，超大整数可能丢精度。
- 两家连接与收尾超时均为 10 秒。持续数据库故障可能留下录音中标记，恢复连接后可以新代次接管。Markdown 标题采用轻量提取，多行列表后紧接分隔线可能误判，导入失败提示也可能被稍后返回的列表刷新清除。
