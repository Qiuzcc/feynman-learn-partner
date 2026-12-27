# 语音复述跨端追踪实现计划

> **面向代理式工作者：** 使用 superpowers:executing-plans，在当前工作区 Inline Execution，逐任务实现此计划。步骤使用复选框（`- [ ]`）语法进行跟踪。

**目标：** 在阿里云从一次录音定位无音频、静音、识别、保存或显示异常，用保留麦克风缺陷的两代安装包分两轮验证。

**架构：** 后端每次有效 start 持有一个活跃的 SERVER Span，显式关联供应商 CLIENT 和本地阶段，独立结算质量指标。新包在协商 v2 后传递客户端录音上下文，RUM 记录权限与显示，旧包继续只走原协议。分别以真实导出和云端界面验证调用链、服务拓扑和跨端关联。

**技术栈：** Node.js 24、pnpm 11.28.5、TypeScript、Hono、ws、Zod、OpenTelemetry、CMS Node SDK 1.0.13、React、Electron、ARMS RUM、Vitest、node:test、Docker Compose。

**规格：** [已批准的跨端追踪设计](../specs/2026-12-27-retelling-tracing-design.md)。实施前通读规格和本计划。

## 全局约束

- 当前分支 `feat/retelling-tracing`，基线 `main@0b0ad0c`。两轮发布都包含此前合并的改动。不得另建 worktree 或回到线上旧提交摘取变更。完整执行时每任务只暂存本任务文件并单独提交，计划与规格如仍未提交随 Task 1 纳入。执行前检查 `git status -sb`，保护其他改动。下列提交指令仅在执行计划时生效。
- 顺序为 1 → 2–5 → 6（旧包复测停点）→ 7–10 → 11（新包复测停点）。任务 1 可独立验证后端与各客户端。原生跨端能力不成立仍交付第一阶段；先说明缺口并确认后续范围，不能将独立 Trace 或合成节点作为 B 通过。
- 已批准共享 WS 契约扩展、只读 Electron IPC、RUM 白名单和遥测生命周期。遵守 `apps/web/ARCHITECTURE.md`。功能层只依赖 lib 的接口，SDK 留在 app/telemetry 与后端 observability。禁止新增采集服务、存储表、SDK 依赖、授权行为和外发通知。保持签名、麦克风请求、计费、额度、身份、转写、封存和错误提示不变。用户本人触发真实录音。
- 旧客户端基准 0.1.2。每次开始或继续产生新操作，禁止按会话全局复用。脱敏后仅保留计数、枚举、时间及允许的关联键。音频只在原业务路径内存处理，严禁导出音频、字幕、原始错误、设备名、凭据、URL 和用户标识。操作号仅进明细。开关关闭、采样丢失、异常或 SDK 缺席不得干扰业务。
- 所有命令从根目录执行。行为任务先通过真实入口增加下列断言，再运行指定命令确认目标行为缺失，排除依赖、语法或环境错误后最小实现，复跑同命令至通过。示例中的结果变量来自对应夹具或导出解码，禁止在测试中复刻生产判断。每次任务提交前检查 `git diff --cached --check` 退出 0、暂存范围和依赖方向。
- 数据库集成仅用项目专用测试库。初次需要时运行 `pnpm db:test:up`，预期测试库就绪。后文 **WS 集成** 指 `pnpm --filter agent exec node --import tsx --test --test-concurrency=1 tests/integration/api/retelling-stream.integration.ts`，预期真实握手、模拟两家厂商与数据库断言全绿。仅本轮启动的测试容器在最终验证后用 `pnpm db:test:down` 关闭。
- **发布前回归** 逐条执行 `pnpm typecheck`、`pnpm --filter web lint`、`pnpm test`、`pnpm --filter agent test:backend`、`node scripts/telemetry-smoke.mjs`，预期全部退出 0，Web 依赖检查通过、测试库无回归、真实导出无敏感哨兵。阶段一、二均先核对待发布 SHA、回滚归档与数据库可恢复性，使用 [发布手册](../../operation/quick-start.md) 及 [监控手册](../../operation/telemetry.md)。阶段证据仅记脱敏结论、版本和时间，云端受限链接交给用户，不入仓。

## 审查重点

1. **两个成功 Trace 冒充统一追踪**。任务 1、3、7、10、11 核验真实 traceId、parentSpanId、kind 和控制台树。单独记录外部节点能否显示。
2. **静音或等待授权被误判**。任务 2、4、6 验证 2.999/3 秒、99%、静音尾窗与未转发，旧包权限保持 unknown。
3. **重复开流或诊断阻断录音**。任务 3、4、7、9 测并发、关机、旧协议、代理、取消、异常摘要、配额续期和一次性结算。
4. **敏感信息与跨账号串联**。任务 1、7–10 验证字节上限、双层过滤、伪造上下文、停用、主帧校验和旧回调。
5. **将发送成功等同于用户看到字幕**。任务 9–11 区分尾句、隐藏、实际 DOM 提交和证据不足，对照真实安装版。

## 文件与职责

| 所有者     | 文件范围及产出                                                                                                                                                                                                                                                           |
| ---------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 验证夹具   | `apps/agent/tests/smoke/{apm-fixture,retelling-apm}.mjs`、`apps/web/scripts/telemetry.browser.mjs`、`apps/desktop/scripts/telemetry.smoke.mjs`、`scripts/telemetry-smoke.mjs`。新增 retelling-apm，其余复用真实导出路径。                                                |
| Agent      | `apps/agent/src/observability/` 新增 `speech-quality.ts`、`retelling-trace.ts`、`speech-metrics.ts`。已有 `arms.ts`、`telemetry.ts`、`operation.ts`、`signals.ts`、`speech-operation.ts` 组合生命周期。由 `apps/agent/src/api/routes/retelling-stream.ts` 持有单次操作。 |
| 契约与连接 | `packages/contracts/src/retelling-stream.ts` 定义可选扩展；`apps/web/src/lib/http/rpc.ts` 构造连接，`apps/web/src/features/retelling/stream.ts` 负责协商、发送和接收。                                                                                                   |
| 客户端观测 | `apps/desktop/electron/{main,preload,telemetry}.ts` 负责受信 IPC；`apps/web/src/diagnostics.d.ts` 描述桥；`apps/web/src/lib/{telemetry,rum-policy}.ts` 提供安全接口；`apps/web/src/app/telemetry/{runtime,browser,electron}.ts` 适配 SDK。                               |
| 录音界面   | `apps/web/src/features/retelling/` 新增 `recording-diagnostics.ts`，由 `use-retelling.ts` 持有，`room-page.tsx` 和 `transcript.tsx` 提供显示证据。                                                                                                                       |
| 运维       | 新增 `docs/operation/retelling-tracing.md`，更新 `docs/operation/telemetry.md`、`apps/web/ARCHITECTURE.md`。新包版本在 `apps/desktop/package.json`，沿用 `.github/workflows/desktop.yml`。各任务列出测试文件。                                                           |

---

### Task 1：验证跨端追踪能力与失败边界

**文件** 新建 `docs/operation/retelling-tracing.md`。如未跟踪，同步纳入 `docs/superpowers/specs/2026-12-27-retelling-tracing-design.md` 和 `docs/superpowers/plans/2026-12-27-retelling-tracing.md`。核对 `apps/web/src/app/telemetry/{browser,electron}.ts`、`apps/desktop/electron/telemetry.ts`、`apps/agent/tests/smoke/{apm-fixture,telemetry.smoke}.mjs` 和两端已安装 SDK 的公开声明。

**接口** 输出 Web、Electron、CMS 能力矩阵。逐端记录创建父 Span、取得 W3C 上下文、导出父子关系、RUM 检索、CLIENT 外部节点、Gauge 的支持情况与版本，分别列本地证据和云端证据。

- [ ] 运行 `git merge-base --is-ancestor 0b0ad0c HEAD`，预期退出 0；记录两个 SDK 和生产基线，保留旧包。
- [ ] 运行 `node scripts/telemetry-smoke.mjs` 建立现有 HTTP 关联基线，预期启用时父子号一致、关闭时零上报。该结果不证明 WS 可用。
- [ ] 在隔离临时夹具以合成录音操作验证已安装 `@arms/rum-browser@0.1.21` 与 `@arms/rum-electron@0.0.10-beta.2` 公开接口，检查两个真实导出载荷及桌面主进程过滤。禁止用虚构 HTTP 事件、手写未导出的父 ID 或私有 SDK 状态代替。
- [ ] 用专用测试应用核对父 Span 可检索、CMS 同 Trace 接续、服务名映射与 Gauge 入库。没有授权测试应用时如实记录未验证，保留阶段一，不能宣布跨端通过。
- [ ] 写入各平台的具体公开调用签名、采样与停用行为、合成样本结果。失败路径限定为服务端根 Trace 加带来源的客户端摘要、RUM 按操作号查找，须明确告知差距。新增 SDK 或采集通道另行确认。
- [ ] 运行 `pnpm exec prettier --check docs/operation/retelling-tracing.md`，预期通过。
- [ ] 提交 `docs(observability): 记录语音跨端追踪能力与验证基线`。

### Task 2：音频质量分类与首事件计时

**文件** 新增 `apps/agent/src/observability/speech-quality.ts` 和同名 `.test.ts`。现有 speech-operation 测试只验证业务结果，新增测试负责跨帧能量和独立质量。

**接口** `createSpeechQuality(now: () => number): SpeechQuality` 返回每代独占的累加器。方法为 `mark(event: 'ready'|'stop'|'partial'|'final'|'saved'|'done'): void`、`received(bytes: number): void`、`forwarded(pcm: Uint8Array): void`、`finish(outcome: Result['outcome']): SpeechSummary`。摘要含 quality、ready 标志、收发字节和帧数、audioMs、零值与低能量占比、峰值、临时/确认/已保存数及可选 readyMs、firstPartialMs、firstFinalMs、finalizeMs。时钟使用单调毫秒，finish 幂等。

- [ ] 编写 `it('零帧门槛取 ready 到 stop，封存等待不补时')`，断言 `expect([short.quality, exact.quality]).toEqual(['unknown','no_audio'])`。覆盖未就绪、延迟授权、断连和取消。
- [ ] 编写 `it('非零偏移分片与整帧等价')`，用合成 PCM 覆盖全零、−60 dBFS 边界两侧、99% 临界值、尾窗、低音量、噪声、有信号无文字、仅临时与已保存。断言 `expect(split).toEqual(whole)`，未发生首事件为 undefined。
- [ ] 运行 `pnpm --filter agent test speech-quality`，预期因缺少累加器失败。
- [ ] 按规格 §5 顺序实现。16 kHz PCM16LE 单声道每 32 字节 1 ms，每 320 个采样点算窗口 RMS，按实际点数加权。保留标量，禁止拼接音频。零帧门槛用 ready 到 stop，近静音要求音频至少 3000 ms。首结果从首次转发算起。
- [ ] 复跑 `pnpm --filter agent test speech-quality`，预期全部通过。
- [ ] 提交 `feat(agent): 统计复述音频质量和首次识别耗时`。

### Task 3：建立真实父子 Span 并保持业务指标单次结算

**文件** 在 `apps/agent/src/observability/` 新建 `retelling-trace.ts`、`retelling-trace.test.ts`，修改 `telemetry.ts`、`operation.ts`、`arms.ts`、`signals.ts`、`signals.test.ts`。复用现有 begin/finish 和信号白名单。

**接口** `Telemetry.startRetelling(context: OperationContext, traceparent?: string): RetellingTrace`。返回 `stream: OperationHandle`、`recognize(provider: 'bailian'|'volcengine'): OperationHandle`、`phase(name: 'prepare'|'save'|'seal'): (ok: boolean) => void`、`event(name: 'ready'|'first_audio'|'first_partial'|'first_final'|'finish'|'done'): void`、`summary(value: SpeechSummary): void`。本阶段不接收外部上下文。无 SDK 和测试 sink 也有同一接口。每个句柄拥有独立终态。

- [ ] 添加 `it('交错完成的两次复述各自保持亲缘')`，断言 `expect(client.parent).toBe(server.spanId)`、`expect(client.traceId).toBe(server.traceId)`、`expect(a.traceId).not.toBe(b.traceId)`。同时验证无采样仍有两笔业务计数、SDK 抛错不外泄、重复 finish 不补建 Span、聊天行为不变。
- [ ] 运行 `pnpm --filter agent test retelling-trace signals.test operation.test`，预期缺少 startRetelling。
- [ ] 在 arms 注入用 SDK tracer manager 创建的操作工厂，显式保存父上下文，开始即创建 SERVER，供应商为 CLIENT，准备/保存/封存为 INTERNAL。使用固定 provider、审核过的地址映射，未知自定义端点省略地址，不向厂商注入上下文。
- [ ] 给已有信号导出增加内部“已有 Span”分支，仍走原 counter、duration、failure、public issue；禁止同操作结算两次。独立保护 start、event、end、metrics 异常，结束时对齐 actor、phase、code、outcome、operation_id。
- [ ] 复跑上述测试及 `pnpm typecheck:agent`，预期通过，所有 Telemetry 替身同步满足接口。
- [ ] 提交 `feat(agent): 为复述会话和识别调用建立父子链路`。

### Task 4：接入 WS 生命周期和保存证据

**文件** 修改 `apps/agent/src/api/routes/retelling-stream.ts`、`retelling-stream.test.ts`、`apps/agent/src/observability/speech-operation.ts`、`apps/agent/tests/integration/api/retelling-stream.integration.ts`。沿用真实 ws、厂商模拟器及数据库。

**接口** 使用 `startRetelling({ actor, operationId })`、`observeSpeech(trace.recognize(config.provider))` 和 `createSpeechQuality(() => performance.now())`。沿用 stream.finish 和识别 event/stop。出口统一为先 `trace.summary(quality.finish(result.outcome))` 再 `trace.stream.finish(result)`。未启用遥测不扫描 PCM。

- [ ] 在现有 setup 添加 `it('续额缓存仅在转发时计入音频')`，断言 `expect(summary.forwardedBytes).toBe(bytesSent)`，覆盖未获额度、发送抛错、正常冲刷、无数据和停机。用真实连接断言 `assert.equal(stream.operationId, recognition.operationId)`，覆盖两个厂商、相同 final 去重、尾句、保存失败及再次开始。
- [ ] 运行 `pnpm --filter agent test retelling-stream speech-operation` 和 WS 集成，预期新摘要及子阶段缺失。
- [ ] 在有效 start 建立操作。prepare 包围校验、配置、额度和 begin，调用 openSpeech 前启动识别。ready 取服务端发出时刻；合法入帧累计 received，send 成功后累计 forwarded。仅非空且去重后的结果计入，append 成功计 saved，记录首事件和发送 confirmed 数。
- [ ] 在收到 stop 时锁定时钟，区分待续额和实际 finish；额度强停单独标记。保存累计次数、总耗时和最大值，只保留首写和首错明细，封存单独计时。done 后保存失败不改写识别终态。中断等待已接收写入，清理时先结束未完成子 Span，再结束父操作。关机、异常、重入和迟到事件均不得重复结算。
- [ ] 复跑单测和 WS 集成，预期旧消息逐字段一致、额度及封存断言通过、诊断故障不改变业务。
- [ ] 提交 `feat(agent): 关联复述收帧识别和封存证据`。

### Task 5：质量指标、连接统计与 SDK 导出回归

**文件** 新建 `apps/agent/src/observability/speech-metrics.ts`、`speech-metrics.test.ts`、`apps/agent/tests/smoke/retelling-apm.mjs`。修改同目录下的 `arms.ts`、`telemetry.ts`、`retelling-trace.ts`、`apps/agent/src/api/routes/retelling-stream.ts`、`apps/agent/tests/smoke/apm-fixture.mjs`、`scripts/telemetry-smoke.mjs`。

**接口** `createSpeechMetrics(sdk: NodeSDK): SpeechMetrics` 提供 `record(value: SpeechSummary, context: OperationContext): void` 和 `opened(): (reason: DisconnectReason) => void`。后者由 `Telemetry.openedStream()` 暴露，关闭原因固定为 normal、connection、protocol、timeout、shutdown、unknown。start 前可观察的拒绝使用 `Telemetry.rejectStream(reason: 'auth'|'protocol'|'timeout'): void`，独立统计 flp.speech.rejected，不推算握手成功率。

- [ ] 新增 `it('关闭两次只减一次，未采样仍上报质量')`，断言 `expect(active).toEqual([1,2,1,0])`。真实导出脚本复用 withApmFixture，断言 `assert.equal(client.parent, server.spanId)`、`assert.equal(client.kind, 2)` 和 `assert.equal(payload.includes('PRIVATE_TEST_SENTINEL'), false)`，检查载荷恰好一个根、一笔识别，指标标签没有动态 ID。
- [ ] 运行 `pnpm --filter agent test speech-metrics`、`pnpm --filter agent build` 后运行 `node apps/agent/tests/smoke/retelling-apm.mjs`，预期新指标缺失。
- [ ] 按规格 §6 实现 flp.speech.quality、ready、finalize、first_partial、first_final、audio_duration、disconnect、connections.active。仅就绪操作记录质量；未发生的时延不补零。Counter 复用 customCounter。连接从 onOpen 到释放，按进程维护，Gauge 不支持时明确缺口。用实际 ws 关闭和错误回调验证原因优先级。
- [ ] 将新导出脚本接入完整 smoke。复跑上一步三条命令和 WS 集成，预期采样 0/100、禁用、并发、拒绝、重启和导出失败均符合规格，构建产物可运行。
- [ ] 提交 `feat(agent): 导出语音质量和连接指标并验证真实载荷`。

### Task 6：第一阶段发布、看板和旧包复测

**文件** 更新 `docs/operation/retelling-tracing.md`、`docs/operation/telemetry.md`。对照 `docker/production/{deploy.sh,plan.mjs,archive.mjs,release.sh}` 与杭州仪表盘 `dashboard-1798346003838-105163`。此任务包含外部操作，记录版本、看板快照和验收结论，不将密钥或原始导出入仓。

**接口** 输入阶段一构建及原 0.1.2。输出经验证的线上版本、指标映射表、首轮复测结论与回滚版本。后续任务以此为兼容基准。

- [ ] 执行全局发布前回归。核对 `git diff --stat 0b0ad0c...HEAD`，预期仅阶段一变更，麦克风签名未动。
- [ ] 通过 `ssh aliyun 'cd /opt/feynman && cat .current-release && test ! -e .pending-release'` 读取实际版本，记录为 PREVIOUS，预期无待完成发布。运行 `pnpm run deploy verify "$PREVIOUS"`，预期归档校验通过。核对迁移差异、RDS 恢复点和服务重启范围，存在不可恢复变更时先处理风险。
- [ ] 执行 `pnpm production:check`，预期变量齐全。基准仍为 9ab0d78 且公共输入已变化时执行 `pnpm run deploy all`，基准已变化时先重新对照 plan.mjs 决定自动增量或全量。预期发布成功、容器健康、/readyz 正常且版本切换。不要先发布新安装包。
- [ ] 备份原看板 JSON。用授权测试环境的合成样本与生产库可见数据核实名称、单位、时序类型、桶、维度和多实例聚合。原始层核对 arms_flp_operation_total 和 arms_nodejs_flp_operation_duration_seconds_*，禁止预设新映射。校验连续三次操作、进程重启及零流量，累计量用 increase，分段量用 sum_over_time，空分母显示暂无样本。
- [ ] 在现有看板保留业务口径，新增已判定量、unknown、normal 占比、零转写率、静音、无帧、仅临时、首临时/确认 P50/P95 及样本量、ready、封存、音频时长、连接和厂商分布。零转写分子为 no_audio + silent_audio + no_transcript，分母排除 unknown。无法确认入库的面板标缺口，不填模拟值。核实时间、应用、操作下钻和无采样提示，不启用通知。
- [ ] **停点一**。把线上版本、看板链接和就绪状态交给用户，等待用户用原 0.1.2 复现并提供时间。对照同窗操作号、服务端字节/能量、确认数、保存和终态，检查根与识别同 Trace、父子正确；服务拓扑另验。无帧和全静音按实际值判定，权限保持 unknown。若未复现或无采样，明确未验证并定位缺口，禁止编造通过。
- [ ] 如发布影响原业务，按手册评估数据库兼容性后用 `pnpm run deploy rollback "$PREVIOUS"` 回退并恢复看板快照，复核健康和旧版开流。回滚与正常路径互斥。
- [ ] 记录结论并运行 `pnpm exec prettier --check docs/operation/retelling-tracing.md docs/operation/telemetry.md`，预期通过。通过首轮验收且 Task 1 原生能力已证实后进入第二阶段。
- [ ] 提交 `docs(observability): 记录第一阶段语音看板和旧包复测结果`。

### Task 7：协商 v2 并安全接续客户端父上下文

**文件** 修改 `packages/contracts/src/retelling-stream.ts`（现有 index 已导出）、`apps/agent/src/api/routes/retelling-stream.ts`、`apps/agent/src/observability/{arms,retelling-trace}.ts`、`apps/agent/tests/integration/api/retelling-stream.integration.ts`、`apps/agent/tests/smoke/retelling-apm.mjs`。测试复用真实旧协议连接。

**接口** 导出 `streamProtocols = ['flp.retelling.v1','flp.retelling.v2'] as const`、`ClientSpeechSummarySchema`、`ClientSpeechSummary`、`StreamClientMessageV2Schema`、`StreamEventV2Schema`。v2 为 start 可选 traceparent、ready 可选 operationId（UUID）、stop 可选 diagnostics。摘要只允许 permissionBefore/After（granted、denied、restricted、not-determined、unknown）、captureMs、sentFrames、sentBytes、receivedPartial、receivedFinal、rendered、firstRenderMs，数值为非负安全整数，未发生可省略。v1 严格契约不变。新增 `RetellingTrace.client(value: ClientSpeechSummary): void`。

- [ ] 在集成测试覆盖无协议、仅 v1、v1 优先列表、未知协议、坏业务字段、1024/1025 字节、超 3200 字节及重放。断言 `assert.equal(ws.protocol, 'flp.retelling.v2')`、`assert.equal(badDiagnosticStop.type, 'stopped')`。导出测试覆盖有效父、全零、未知版本、未采样与根采样 0。
- [ ] 运行 WS 集成和 `node apps/agent/tests/smoke/retelling-apm.mjs`，确认现有服务器未选 v2 或未延续父上下文。
- [ ] 通过 ws handleProtocols 和实际选中协议分派契约。只在 v2 解析诊断，按 UTF-8 序列化字节限制摘要 1 KiB，无效时只丢扩展，严格验证业务对象。原始上限 3200 字节保持不变。ready 返回服务端操作号，客户端数据作为独立来源属性，不覆盖后端观测。
- [ ] 仅接受合法 W3C 00 格式、非零 trace/span ID 和 00/01 标志。用 SDK 创建显式 remote parent；拒绝 baggage 和 tracestate。未采样父不补采，已采样仍受后端本地策略上限约束，不能靠默认 parent-based 绕过根采样 0。缺失或非法时按本地根策略，不影响录音。
- [ ] 运行 `pnpm typecheck`、WS 集成、`pnpm --filter agent build` 与上述导出测试，预期兼容、同链、采样与拒绝断言通过。
- [ ] 提交 `feat(agent): 扩展复述子协议并接续受限追踪上下文`。

### Task 8：只读权限桥和 RUM 录音操作

**文件** 修改 `apps/desktop/electron/{main,preload,telemetry}.ts`、`apps/web/src/diagnostics.d.ts`、`apps/web/src/lib/{telemetry,rum-policy}.ts`、`apps/web/src/app/telemetry/{runtime,electron,browser}.ts`。扩展 `apps/desktop/electron/{main,telemetry}.test.ts`、`apps/web/src/lib/rum-policy.test.ts` 和 `apps/web/src/app/telemetry/{runtime,electron,browser}.test.ts`。

**接口** 桥 `diagnostics.microphoneStatus(): Promise<unknown>`。lib 导出 `ClientTelemetry.beginRecording?(signal: AbortSignal): RecordingTrace | undefined`。句柄含 `traceparent?: string`、`permission(): Promise<ClientSpeechSummary['permissionBefore']>`、`bind(operationId: string): void`、`mark(event: 'connect'|'open'|'capture'|'first_received'|'first_render'|'stopped'): void`、`finish(summary: ClientSpeechSummary, display: DisplayState): void`。DisplayState 限定 rendered、hidden、not_received、render_missing、unknown。沿用 Task 1 已验证的 SDK 公共接口。

- [ ] 测试 `it('非主帧拒绝，受信窗口只读取状态')`，断言 `expect(askForMediaAccess).not.toHaveBeenCalled()`。测试 `it('撤销后旧操作不得上报')`，断言 `expect(sentAfterDisable).toHaveLength(0)`。检查两端投影剔除原文、伪造属性和全部敏感哨兵。
- [ ] 运行 `pnpm --filter desktop test main.test telemetry.test` 和 `pnpm --filter web test src/app/telemetry rum-policy`，预期桥及录音接口缺失。
- [ ] 在现有受信窗口检查下注册只读 IPC，macOS 仅调用 getMediaAccessStatus，其他不支持的平台、旧桥、超时或异常返回 unknown。浏览器仅查询权限。读取异步旁路执行，绝不请求新权限或修改 microphone.ts 与签名。
- [ ] runtime 创建绑定当前 Scope 和适配器代次的录音句柄，Web 和 Electron 仅在启用时接入父 Span 和 RUM 结算。按 Task 1 的实际采样结果提供上下文，停用立即丢弃在途摘要。渲染端 projector 和主进程 fence 双层验证，禁用时不缓存。仅添加已验证的虚拟模块类型。
- [ ] 复跑上述两组测试及 `pnpm typecheck`，预期通过，既有 HTTP 跟踪与关闭路径不变。
- [ ] 提交 `feat(desktop): 提供只读麦克风状态并追踪客户端录音`。

### Task 9：客户端协商、收发和采集摘要

**文件** 修改 `apps/web/src/lib/http/rpc.ts`、`apps/web/src/features/retelling/{stream,use-retelling}.ts`、`stream.test.ts`、`room-page.test.tsx`，新增同目录 `recording-diagnostics.ts` 和 `recording-diagnostics.test.ts`。

**接口** `streamClient(origin: string, protocols?: readonly string[])` 保留 Hono RPC 类型。`connectStream` 增加末尾可选 `diagnostics?: RecordingDiagnostics`。由 Recording 持有 `createRecordingDiagnostics(trace: RecordingTrace, now: () => number): RecordingDiagnostics`，提供 traceparent、bind、mark、`samplePermission(when: 'before'|'after'): void`、`sent(bytes: number): void`、`received(kind: 'partial'|'confirmed'): void`、`rendered(): void`、`snapshot(): ClientSpeechSummary` 和 `finish(display: DisplayState): void`。无句柄保持 v1。

- [ ] 扩展 Socket 夹具，测试 `it('仅在 start 前降级一次且沿用 15000ms 期限')`，断言 `expect(sentStarts).toHaveLength(1)`、`expect(legacyStart).not.toHaveProperty('traceparent')`。覆盖旧服务器选首项、协议剥离、取消、身份拒绝、错误后 close、无效摘要和 stop 后尾句。
- [ ] 运行 `pnpm --filter web test stream.test recording-diagnostics room-page`，预期未提供协商及录音统计。
- [ ] 经 Hono webSocket 工厂发送 v1、v2 顺序列表，按实际选中协议写帧。握手失败且未发 start 时最多再试一次原连接，明确鉴权拒绝或取消不重试；浏览器拿不到拒绝细节时保留未知原因。共享总超时，解绑旧 socket，已发送 start 永不重放，stop 保持原有独立期限。
- [ ] useRetelling 通过 useClientTelemetry 注入句柄，每次 start 独占，连接前记录 connect，ready 后采集前后各旁路读取权限。仅 send 成功后记字节，接收记非空字幕。v2 stop 只取快照，不提前释放最终显示观察。保持 64000 字节缓冲限制、末帧冲刷、断连恢复及 Scope 清理。
- [ ] 复跑上述单测、`pnpm --filter web lint`、`pnpm typecheck:web`，预期通过，关闭监控时原始帧和 URL 不变。
- [ ] 提交 `feat(web): 协商复述追踪并记录采集和收发状态`。

### Task 10：显示证据与跨端端到端验证

**文件** 修改 `apps/web/src/features/retelling/{recording-diagnostics,use-retelling}.ts`、`room-page.tsx`、`transcript.tsx`、`room-page.test.tsx`、`apps/web/scripts/{retelling.browser,telemetry.browser}.mjs`、`apps/desktop/scripts/telemetry.smoke.mjs`、`scripts/telemetry-smoke.mjs`、`apps/web/ARCHITECTURE.md`。

**接口** `RecordingDiagnostics.observeDisplay(visible: boolean, mounted: boolean): void` 管理显示机会，`rendered(): void` 只在本代非空字幕对应 DOM 已提交时调用。控制器将绑定本代回调传给 Transcript，避免上传文本。RUM 最终记录由 finish 幂等提交，WS 只拿 stop 时快照。

- [ ] 添加 `it('停止后收到尾句也能观察首次显示')`、`it('隐藏或旧草稿不能制造显示证据')`。断言 `expect(states).toEqual(['unknown','render_missing'])` 覆盖连续 999/1000 ms 前台可显示但缺 DOM 提交。另测卸载、隐藏、旧节点、重复渲染、跨账号和连续录音。
- [ ] 运行 `pnpm --filter web test room-page recording-diagnostics`，预期缺少显示证据。
- [ ] 通过字幕组件提交后的回调验证本代内容，观察页面可见性、面板显示、挂载和连续机会。停止后允许尾句提交，时间不足记 unknown；仅收到有效字幕且可显示满 1 秒仍无提交才判 render_missing。无收到、主动隐藏单列。释放时清理定时器，停用或身份变化丢弃旧事件。
- [ ] 扩展现有双端 smoke 的合成场景，断言 `assert.equal(server.traceId, recording.traceId)`、`assert.equal(server.parent, recording.spanId)`、供应商父为 server，未采样仍有后端质量、关闭无客户端上报、导出无正文与音频。运行 `node scripts/telemetry-smoke.mjs`；预期现有 HTTP 夹具缺少录音父子记录而失败。用实际新包适配器驱动合成 WS 录音，接入隔离接收端并复跑，禁止放宽断言。
- [ ] 在隔离环境用真实旧镜像和当前构建验证旧/新客户端 × 旧/新后端及生产同款代理。四组均能开始、暂停、继续、保存，只有双方支持时走 v2。验证一次拒绝、断网、超时和 RUM 不可用不引发重复 start 或扣费。
- [ ] 更新架构文档，复跑组件测试、`pnpm --filter web lint` 和完整 smoke，预期通过；人工确认看得见的字幕与显示状态一致。
- [ ] 提交 `feat(web): 记录字幕显示证据并验证统一录音链路`。

### Task 11：第二阶段发布与保留缺陷的新包验收

**文件** 修改 `apps/desktop/package.json`、`docs/operation/retelling-tracing.md`。核对 `.github/workflows/desktop.yml`、`apps/desktop/scripts/ci-package.mjs`、`apps/desktop/electron-builder.yml`、`docker/production/plan.mjs`。不改授权、签名配置或发布渠道。

**接口** 输入 Task 6 的可回滚版本与 Task 10 的兼容矩阵。输出新包版本和 SHA、生产版本、两轮对照表、受限看板与真实 Trace 链接。外部发布记录随执行结果交付，不额外制造提交。

- [ ] 选择尚未发布的下一补丁版本（当前 0.1.2，优先 0.1.3），检查可用版本与本地旧包备份。在手册写清旧版权限未知、新版状态来源、回滚顺序和验收表。
- [ ] 执行全局发布前回归，另跑 `pnpm --filter desktop test ci-package.test.mjs` 和 `pnpm exec prettier --check docs/operation/retelling-tracing.md apps/desktop/package.json`，预期通过。核对与 main 的差异只包含本次升级，确认两阶段改动都在待发 SHA。
- [ ] 提交 `build(desktop): 区分语音跨端追踪验收安装包版本`。正式工作流读取远端提交，只在已获发布分支推送和工作流执行授权后同步该分支，核对远端 SHA；不合并 main，不触发正式版本标签发布。
- [ ] 以 `ssh aliyun 'cat /opt/feynman/.current-release'` 核实仍为第一阶段发布版本，将版本号记为 PREVIOUS，运行 `pnpm run deploy verify "$PREVIOUS"` 确认归档校验通过。按 Task 6 同样的健康和恢复条件执行 `pnpm run deploy`。契约变化预期重建 Agent 和 Web。若公共输入变化先复核全量发布条件。检查旧包仍可用、v2 能协商及新看板字段实际入库。
- [ ] 通过 Desktop installers 的 workflow_dispatch 选同一分支构建。核对产物 SHA、版本、官方后端、RUM 开关与采样，保留旧包。对挂载后的目标 app 和 Helper 分别执行 `codesign -d --entitlements :- "$APP"`、`codesign -dv "$APP"`（APP 分别指向两者），确认签名策略一致、音频输入 entitlement 仍缺失；条件变化则不能作为同故障对照。
- [ ] 更新看板的客户端覆盖版本、采样率和显示状态。**停点二**，用户用新安装包复现后，检查权限枚举、采集/发送、后端能量、供应商结果、落库、客户端接收和显示，分别记录 Trace 树、服务拓扑、RUM 的实测结果。不能将 unknown 解释为 denied，不能据静音直接判断签名缺失。
- [ ] 在已有正常采集条件的环境做正对照，确认有正常确认句、保存与 DOM 提交。交付两次故障和正对照的脱敏对比，注明没有实测的能力。未通过时保留诊断证据，优先回退新客户端至旧版以停止 v2，再回退 Web/后端和看板，复验 v1。麦克风修复另起任务。
