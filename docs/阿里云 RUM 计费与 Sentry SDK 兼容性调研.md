# 阿里云 RUM 计费与 Sentry SDK 兼容性调研

> **2026-12-23 决策更新。** 项目已选定 Web RUM、Electron RUM 与 Node.js APM 原生组合。本文保留早期费用估算和 Sentry 兼容性分析，第 3 节为当时的候选验证流程。当前方案和实测范围见[线上异常观测与排查设计](superpowers/specs/2026-12-22-production-observability-design.md)。

调研日期为 2026-12-22。面向中国内地公有云、云监控 2.0、按量付费。依据阿里云中国站公开文档和 `main@e7a9bfb` 的实现，未开通资源、发出测试事件或核对具体账号账单。价格为人民币目录价，实际优惠、剩余额度和上报数据以目标账号为准。

**当时建议先在 Web 验证 Sentry SDK 直写阿里云 RUM。** 页面异常、堆栈、分组、版本和资源性能有明确支持。Electron 可试 JS 异常，原生崩溃另行评估。Agent 的 Node.js 事件有协议支持，但缺少浏览器会话和视图时可能没有控制台记录。暂时保留服务端独立的失败摘要和指标。按下文中等负载估算，1,000 日活的客户端基础会话月费约 42 元。

这份调研补充[线上异常观测设计](superpowers/specs/2026-12-22-production-observability-design.md)。首期可以暂缓自建客户端异常存储、分组与展示。服务端操作终态、跨端排障编号、采集前脱敏仍由项目负责。

## 1. 账单如何计算

[中国站 RUM 计费说明](https://help.aliyun.com/zh/arms/user-experience-monitoring/product-overview/billing-description/)列出中国内地公有云单价 **0.15 元/OCU**。OCU 是换算不同监控用量的计费单位。默认按会话计费，也可切换到按事件量计费。普通会话和普通事件选一种，自定义上报单独计算。按日结算，次日 04:00 开始计算，一般 08:00 前出账。

| 计费项                                | 每 OCU 可抵扣 | 折合每万单位，未扣免费额度 |
| ------------------------------------- | ------------: | -------------------------: |
| Web / H5 会话                         |        200 次 |                    7.50 元 |
| PC 会话                               |        100 次 |                   15.00 元 |
| 按事件量模式的加权事件                |      3,000 条 |                    0.50 元 |
| 自定义上报，每日不超过 100 万条的首档 |        600 条 |                    2.50 元 |
| 可选 Web / H5 会话回放                |         75 次 |                   20.00 元 |

- [免费额度调整公告](https://help.aliyun.com/zh/arms/product-overview/billing-announcement-free-quota-adjustment-for-arms-rum)自 2026 年 4 月 7 日起将额度拆为每月会话 80 OCU、自定义上报 20 OCU，不能互抵。按账号共享，含其他应用和地域。若其他应用没有消耗额度，会话一项等价于 16,000 次 Web **或** 8,000 次 PC，自定义一项按首档对应 12,000 条。混用时按 OCU 合并会话。
- 关闭应用、Web 超过 30 分钟无活跃上报或 PC 超过 15 分钟无活跃上报会更新会话。连续超过 4 小时会按每 4 小时向上取整拆分。站内聊天线程、登录次数、Sentry SDK 会话数都不能直接代替 RUM 的计费会话数。[PC 端已转商业计费](https://help.aliyun.com/zh/cms/cloudmonitor-2-0/billing-commercial-billing-for-arms-rum-desktop-applications)。
- 默认明细保留 30 天、指标 90 天，包含在基础权益中。明细延长至少 60 天，中国内地按扩展部分 0.0017 元/GB/天计。原设计的异常 14 天、诊断 24 小时与默认明细保留期有差异。若短期删除是硬性要求，在确认删除能力前不得把相关明细发送到 RUM。
- 按[云监控 2.0 资源归属](https://help.aliyun.com/zh/cms/cloudmonitor-2-0/resource-attribution-and-billing-description)，系统创建的 RUM 专属 SLS 存储由应用可观测计费。常规写入不再按普通 SLS 另算一遍。自行建表、加工、投递或消费可能产生额外费用。本估算不含这些操作、付费通知、其他后端监控产品和扩展存储。

### 1.1 按会话的月度预算

设 W、P 分别为计费 Web 和 PC 会话数，C 为首档自定义上报数。假设完整免费额度可用，应用全在中国内地。

```text
基础会话费 = 0.15 × max(0, W / 200 + P / 100 − 80)
自定义上报费 = 0.15 × max(0, C / 600 − 20)
```

每月按 30 天，每位日活用户每天 2 次计费会话，80% Web、20% PC。假设 Electron 在该接入方式下按 PC 计，未重复统计渲染进程。最后一列另假设每次会话发送 1 条被计为自定义上报的记录。

|  日活 | Web 会话 | PC 会话 | 会话 OCU，抵扣前 | 只计会话 | 会话加自定义上报 |
| ----: | -------: | ------: | ---------------: | -------: | ---------------: |
|   100 |    4,800 |   1,200 |               36 |     0 元 |             0 元 |
|   500 |   24,000 |   6,000 |              180 |    15 元 |         19.50 元 |
| 1,000 |   48,000 |  12,000 |              360 |    42 元 |            54 元 |
| 2,000 |   96,000 |  24,000 |              720 |    96 元 |           123 元 |
| 5,000 |  240,000 |  60,000 |            1,800 |   258 元 |           330 元 |

以 1,000 日活为例，全 Web 为 33 元，全 PC 为 78 元。若同账号额度已用完，混合使用的基础会话费为 54 元。若每天每人 20 次业务请求都另发 1 条自定义日志，每月 60 万条仅自定义部分就要 147 元，叠加基础会话为 189 元。按请求记录成功日志会明显推高开销。

### 1.2 只采异常时如何选择

按[事件量计费公式](https://help.aliyun.com/zh/arms/user-experience-monitoring/product-overview/billing-description/)，加权事件数为页面访问数 + 资源请求数 × 0.1 + 行为数 + 异常上报数。每月 5,000 条普通异常且无其他事件，抵扣前为 0.25 元。若全部归为首档自定义上报，抵扣前为 1.25 元，完整免费额度可覆盖自定义部分。两者是情景对比，不能由 SDK 函数名直接断言计费类别。

忽略免费额度和自定义项，每个 Web 会话 15 个加权事件、每个 PC 会话 30 个加权事件时两种模式等价。上述 80/20 混合场景的分界为每会话 18 个加权事件。只采错误可优先试按事件量，采集大量页面交互和资源时先对照真实用量。官方公开免费额度表只明确会话和自定义两项，未明确普通事件模式是否沿用 80 OCU，本报告对普通事件按抵扣前估算。

**不要把 2% Trace 采样率直接乘在账单上。** 异常事件、页面追踪与自定义日志走不同路径。Sentry Envelope 数量、其中的 span 数量和最终 RUM 计费量之间没有公开的一一换算关系。Electron 的端类型、无视图异常如何计费、同一异常衍生的记录如何计量，都需从用量明细确认。

## 2. 兼容程度

按[阿里云协议支持说明](https://help.aliyun.com/zh/cms/cloudmonitor-2-0/user-experience-monitoring-overview-of-sentry-sdk-access)和[接入配置](https://help.aliyun.com/zh/cms/cloudmonitor-2-0/configure-data-writing-for-the-sentry-sdk)，可以只用开源 Sentry SDK，把 DSN 指向阿里云提供的 HTTPS 地址，无需 Sentry Cloud 账号或自托管服务。仅支持 Envelope，当前明示转换落盘的 item 为 `event`、`transaction` 和 `span`。先写入 SLS，再按 RUM 数据模型展示。缺少完整会话和视图结构时可能查不到控制台记录。

| 模块或能力                        | 已有官方依据                                                                                                                                                                                                 | 本项目建议                                                                                                                                                            |
| --------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| React Web                         | `@sentry/react`、`@sentry/browser` 最低 7.0.0，支持异常、页面及资源追踪                                                                                                                                      | 先测 React 渲染错误、未处理拒绝、懒加载失败和聊天中断。最低版本仅代表协议要求。项目 [Vite 配置](../apps/web/vite.config.ts)禁用了默认环境变量注入，需显式传入公开 DSN |
| 堆栈还原                          | [RUM 支持 Vite 插件和私有上传](https://help.aliyun.com/zh/cms/cloudmonitor-2-0/automatic-parsing-of-web-h5-sourcemap-3)                                                                                      | 按真实发布版本对两套压缩产物试验。验证能还原 TSX 文件、函数和行号。不能假定 Sentry 的上传工具或调试标识自动互通                                                       |
| Electron                          | [官方提供 `@sentry/electron` 配置](https://help.aliyun.com/zh/cms/cloudmonitor-2-0/configure-data-writing-for-the-sentry-sdk)                                                                                | 区分主进程、渲染进程异常。避免复用 Web 时初始化两套 SDK。原生 minidump、附件和符号化没有此通道的完整支持承诺                                                          |
| Node.js / Hono                    | `@sentry/node` 最低 7.0.0，支持协议写入                                                                                                                                                                      | 无页面请求、后台任务、已捕获并转换的 500 和 HTTP 200 后流失败都要单测。只有在可查询、可告警、能关联编号时才考虑替代后端错误存储                                       |
| AI 调用                           | [Mastra Sentry 导出器](https://mastra.ai/integrations/observability/sentry)包含模型及工具上下文                                                                                                              | RUM 对通用 span 的支持无法证明能还原 Agent 树、Token 用量与工具关系。首期保持开发观测，生产不上报原始 AI 链路                                                         |
| 错误检索与告警                    | 支持[数据探索](https://help.aliyun.com/zh/cms/cloudmonitor-2-0/rum-data-exploration)和[分钟级异常数量告警](https://help.aliyun.com/zh/arms/user-experience-monitoring/rum-alarm-rule-indicator-description/) | 验证按版本、错误组和排障编号定位。自定义指纹、回归状态及 Issue 工作流的对等性未确认                                                                                   |
| Replay、Profiling、附件、原生崩溃 | 不在上述三类明示支持的 item 范围内                                                                                                                                                                           | 首期关闭。RUM 自身有相应产品能力时也要另核接入路径                                                                                                                    |

### 2.1 方法与字段

[阿里云 Sentry 兼容最佳实践](https://help.aliyun.com/zh/cms/cloudmonitor-2-0/rum-sentry-sdk-event-reporting-best-practices)区分了下列行为。

- `captureException(Error)` 进入异常模型，有堆栈和聚合分组。重复事件聚为同组不能推导为只计费一次。
- `captureMessage` 进入自定义日志。即便设为 error 级别，也不应代替异常采集。
- 自定义业务事件用 `startSpan` 并设置 `op = rum.custom`。名称、属性按 RUM 约定转换。这条路径可能受追踪采样影响，不能用来保证每次失败都有记录。
- 版本和环境单列。操作、阶段、错误码可作低基数标签。排障编号放受控详情字段，实测索引和查询能力。只显示在详情页却无法按编号搜索时，需保留可检索的后端映射。

### 2.2 两项上线约束

**原始事件可见性。** 上述最佳实践说明异常详情的 NodeStore 会保存 Sentry Event 原始 JSON。仅设置 `sendDefaultPii: false` 不足以兑现无正文要求。对[浏览器](https://docs.sentry.io/platforms/javascript/guides/react/data-management/data-collected/)和[服务端](https://docs.sentry.io/platforms/javascript/guides/node/data-management/data-collected/)分别核对实际输出，对错误、面包屑和追踪独立做白名单。移除 URL 参数、身份与会话标识、请求体、响应体、原始异常消息、个人路径、Prompt、工具输入输出、录音和转写。只保留能定位的构建产物名和行列。检查出站 Envelope 及控制台原始详情，不能只看聚合页。

**桌面端的选择。** 若必须检测原生崩溃，可单独评估[阿里云 Electron SDK](https://help.aliyun.com/zh/cms/cloudmonitor-2-0/integrating-with-an-electron-application)。项目使用[按后端来源隔离的 session](../apps/desktop/electron/service.ts)，需注册对应 partition，避免自动采集与 Web 重复。[配置参考](https://help.aliyun.com/zh/cms/cloudmonitor-2-0/sdk-configuration-reference-of-electron)显示原生崩溃采集默认开启，应先关闭并检查其他自动采集项。未经专门审查不上传内存转储。

## 3. 最小验证与决策

1. **建立基线。** 只在隔离工作空间使用合成数据，按 Web、Electron、Node 分应用。记录计费类型、免费余额、初始用量和版本。按[用量查询指南](https://help.aliyun.com/zh/arms/user-experience-monitoring/product-overview/billing-and-usage-query/)设置每日 OCU 限额和预警。限额触发可能停止接收数据，需同时监控采集健康。
2. **分组回放。** 保持其余条件一致，分别记录只有页面、100 个可区分的同类异常、100 条消息、100 个自定义事件的增量。分别跑错误独立上报与带视图两组。控制重复抑制和采样，记录真实发出的 item 数。若不能按应用区分计费模式，分日验证，避免影响现有应用。
3. **排障验收。** 用一个模拟排障编号贯穿 Web 与后端，触发建流后超时、后台任务失败、桌面主进程异常。依次核对出站、写入、控制台展示、按编号查找、分组、源码还原和告警。失败未采样时也要能定位。用合成敏感标记验证不出端。
4. **对账。** 次日核对用量统计中的计费会话、自定义上报和总 OCU，再对照费用与成本账单及 SLS 明细。即使金额为零也要记录抵扣前用量。用一周实际数据重新估算月费，比较按事件与按会话成本。仅在上述测试通过的端启用。

若 Web 仅上报异常无法展示，先试最少的会话和视图字段。若仍无法满足隐私或查询要求，评估原生 RUM Web SDK。若 Node 或 Electron 主进程只能写入而无法检索，不为适配 RUM 伪造页面，保留服务端结构化错误记录或独立日志查询。
