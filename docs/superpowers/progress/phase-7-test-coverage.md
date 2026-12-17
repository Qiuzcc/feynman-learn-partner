# Phase 7 测试去向

**重构后路径**　下表保留 Phase 7 当时的文件名。当前集成测试位于 [tests/integration](../../../apps/agent/tests/integration/)。B 对应 `api/`，P 的存储与恢复用例在 `mastra/`，其余在 `observability/`。压缩单测位于 [api/routes/compaction.test.ts](../../../apps/agent/src/api/routes/compaction.test.ts)。认证测试已改用正式后端，流式会话通过实际聊天接口验证。

对照基线 `93e4725` 的 `apps/agent/src`。下表省略旧文件的 `.test.ts`，目标 B、P 分别为 `backend`、`pg-validation` 下的 `.integration.ts`。按产品行为归并，独立后端使用真实 PG 及回环供应商替身。Vitest 中的 InMemoryStore 只用于不验证持久化的工厂、配置和工作流逻辑。

| 旧测试 | 保留或替代证据 |
| --- | --- |
| mastra/index、cors | B/dev 的开发命令失败退出、B/entry 的源码启动与注册开关、B/server 的登录白名单、B/expected-user 的预检。旧单例和默认 CORS 退役 |
| mastra/chat-route、chat-route-settings、server/context-routes、suggestions-routes、thread-mutation-guard | B/chat 的同线程冲突、模型隔离、上下文、建议、失败和取消，B/execution 的旧代拒写与释放。进程内互斥由租约替代 |
| mastra/context-usage-fallback | backend/compaction.test.ts 对新流处理器检验阈值、错误与结束时机。新流等待压缩后释放租约 |
| mastra/memory、agents/personal-assistant | 原文件保留配置、标题变更和工具单测。P/business 的重建 Store、B/conversations 的重启及标题持久化、B/memory 的记忆隔离、双服务 V3/V4 |
| mastra/model、model-registry | 保留兼容模型、请求上下文与推理选项。环境工厂和全局默认模型退役，B/runtime 检验双用户请求级解析 |
| mastra/tools/deepseek-tools、server/settings-repository、settings-routes | 保留纯工具单测。B/runtime 的双用户搜索、无配置拒绝、密钥轮换，B/settings 的迟到写入、版本冲突、自定义模型推理级别校验与批量错误脱敏，B/credentials 的密文绑定和 B/expected-user 的换户保护 |
| server/conversation-routes、conversation-service、conversation-service.integration | B/conversations 的重启、排他分页、分支前缀与失败清理，B/memory 的归属、改名、配置与删除保护 |
| server/latest-user-edit.integration、observational-memory-maintenance.integration | B/conversations 真实消息和观察记录的编辑、重建、空前缀与分支补偿。仅替换观察模型。原同名非集成单测保留 |
| server/knowledge-document-repository、knowledge-document-service、knowledge-document-routes | B/documents 的排序、字面搜索（含通配符和反斜杠）、编辑后重试保留首次保存时间、收藏、访问、编辑、拒绝跨用户访问、无效保存、重试与删除。B/schema 验证重复迁移 |
| server/knowledge-doc-routes、knowledge-doc-service、mastra/workflows/knowledge-doc | B/workflow 的锚点、暂停重启、恢复权限、终态，B/joint 的双进程恢复。后两个原文件保留业务单测 |
| mastra/observability、observability-maintenance、observability-maintenance.integration | P/observability 的三信号脱敏，P/capacity 的分区保护与低水位，P/lifecycle、network 的断连恢复。D03 取消条数策略 |
| mastra/storage-url、server/settings-migration、conversation-title-migration、conversation-title-migration.integration | D06 空库初始化，退休文件 URL、导入 CLI、旧线程回填。旧 CLI 用例会读取根 .env，切换前整文件排除，切换后不保留排除规则 |

其他文件原位保留，包括模型连接、设置类型、标题预览、上下文、欢迎建议、文档生成器和对话摘录。验证命令和结果见[执行记录](feynman-learn-partner.md)。

7.4 清理后未设置 Vitest 排除项。旧 CLI、全局单例和重复服务测试已删除，原文件夹中的请求级模型、工具和业务模块保留。冻结安装后 `pnpm --filter agent why` 分别查询两个旧依赖均无路径。锁文件中只剩 Drizzle 声明的可选 peer 元数据。

7.5 在 5433 串行复验双库、Mastra PG、身份、后端与独立构建。身份套件的普通请求、事件流及会话恢复用例显式构造一分钟前已过期的会话，避免依赖同一毫秒内的时钟先后。客户端验收覆盖两套服务，结果见[本地回归](feynman-learn-partner.md#本地回归)。
