# 游客公共服务运行手册

## 启用与升级

1. 加密备份业务库、观测库和配置。按 README 中对应部署方式执行数据库迁移，确认包含 0019。原有用户默认为正式账号，个人连接保留原凭据来源。
2. 先更新 Agent，再更新 Web 和代理。暂时保持公共密钥为空，确认原有账号登录、个人配置和历史读取正常。旧版后端返回 404 时，新版 Web 仍走登录。
3. 在本地 `.env`、自托管 `.env.selfhost` 或服务器 `/opt/feynman/.env.production` 中按需填写下表。生产初始化只创建新文件，旧配置需按模板手动补充。重新创建 Agent 容器使环境生效。勿把密钥放入 VITE、镜像构建参数、模板、控制台记录或工单。不要共享 Compose 渲染结果。
4. 用新的浏览器上下文验证首问、刷新、导出及登录切换。不要在生产环境以耗尽额度的方式验收。登录、注册成功后所有标签页失去游客资料访问权，请先导出。正式用户只用自己的服务，关闭注册仍可登录或体验。

## 配置

下表各字段均加 `BACKEND_PUBLIC_` 前缀。三个服务独立校验，凭据不复用个人配置。每组都提供 `PROVIDER`、`API_KEY`、`WORKSPACE_ID` 三个后缀，工作空间仅百炼必填。模型另需 `MODEL_ID`。例如使用 `MODEL_PROVIDER=deepseek`、`MODEL_ID=deepseek-flash` 和对应的 `MODEL_API_KEY`（均需加前缀）。只支持内置预设及其固定地址。

| 能力 | 服务商                        | 单游客每日                    | 全站每日                          |
| ---- | ----------------------------- | ----------------------------- | --------------------------------- |
| 模型 | 支持工具的已启用模型预设      | MODEL_USER_DAILY_CALLS 30     | MODEL_GLOBAL_DAILY_CALLS 1000     |
| 搜索 | bailian、volcengine、deepseek | SEARCH_USER_DAILY_CALLS 5     | SEARCH_GLOBAL_DAILY_CALLS 200     |
| 语音 | bailian、volcengine           | SPEECH_USER_DAILY_SECONDS 600 | SPEECH_GLOBAL_DAILY_SECONDS 18000 |

空限额使用默认值，显式 0 或非法值停用对应能力。未配置、缺字段、未知预设只在尝试使用时提示。即使所有公共服务均未配置，新游客也能进入知识库、导入和导出文档、进入费曼复述概览并选材。只配置模型即可对话，文档生成和评估还依赖模型的结构化输出能力。新建复述草稿仍要求评估模型和语音识别均可用且均有额度。更换模型后已有会话按需重新绑定，旧工作流需核对原模型。轮换密钥或撤掉某项服务后更新所有 Agent 实例。

## 代理与检查

- Caddy 透传 `GET /public-services/status` 和 `POST /guest-sessions`。前者只返回能力和展示信息，匿名用户附带 `X-Expected-User-Id` 时可读取本人的绑定。首页首次发送通过 `GET /public-services/status?intent=chat` 预检公共模型配置和全站额度。后者要求可信 Origin 和 JSON 请求体，intent 取 chat、knowledge 或 retellings。检查 `GET /identity` 的 kind 为 anonymous 或 member。正常页面不展示余额。
- Compose 只发布 Web 端口。Agent 的 `BACKEND_TRUSTED_PROXY=caddy` 仅限不可被客户端直连的隔离网络，Caddy 以连接对端覆盖 X-Guest-Client-IP。独立服务默认读取 socket 地址。前置负载均衡时应在可信入口限流，检查共享出口是否触发合并限频，不要直接采信客户端的转发头。
- 建号按 IP 每分钟 10 次。进程内限流与并发约束不能替代网关防护。清除 Cookie 会产生新身份，全站限额由 PostgreSQL 统一约束。每个游客最多 5 篇文档，每篇最多 2 万个 Unicode 码点。达到篇数仍能修改、删除和导出。
- 以 Asia/Shanghai 零点为日界。模型与搜索按出站请求预占、结算，工具、多步生成和重试可能消耗多次。语音在上游就绪后开始计时，最多按 15 秒分段续约，按实际时长向上取整。握手失败释放预占。续额时最多暂存两秒音频，授权后按序转发，超出缓冲上限时中断并提示超时。未发出请求释放预占，已发出且结果不明时按保守规则结算。供应商的 token、时长、重试计费可能不同，另设厂商端预算提醒。
- 开启观测后，跟踪记录可包含游客对话正文。回收游客工作区不会同步删除独立观测库中的记录，需单独管理访问权限和保留期限。生产与自托管 Compose 默认关闭观测，单独运行 Agent 时可用 `BACKEND_OBSERVABILITY_ENABLED=false` 关闭。禁止记录凭据、原始音频、转写及报告。
- 检查 `app.public_usage_daily` 的 used 和 reserved，关注过期预占、持续拒绝和 `Guest maintenance unavailable`。Agent 每分钟扫描，按批次回收 7 天不活跃或已退役的游客。清理失败可重试，持续积压时检查数据库权限、锁和在途工作。

```sql
SELECT status, count(*), min(last_active_at) FROM app.guest_workspaces GROUP BY status;
SELECT service, status, count(*) FROM app.public_usage_reservations
WHERE expires_at < now() AND status IN ('reserved','sent') GROUP BY service,status;
```

## 停用、恢复与回退

- 临时停用时移除公共密钥，重建后端并检查历史下载。无需回滚数据表。保持正式账号的加密密钥不变。
- 按 README 将备份恢复到独立空项目。恢复校验仍需原加密密钥，公共绑定不存凭据，可在无公共密钥环境验证。确认旧会话失效，抽查个人配置解密和正式用户记录，然后按需重新注入公共密钥。
- 降级旧后端前先关闭入口并等待在途任务结束，备份后在维护窗口撤销匿名会话，将匿名工作区标为 retired，保留新版 Agent 完成回收。核对下列两项均为 0 后再切换旧版。存在残留时继续使用新版进行清理。切勿清空全站用量或批量删除个人连接。

```sql
BEGIN;
DELETE FROM auth.session WHERE user_id IN (SELECT id FROM auth."user" WHERE is_anonymous);
UPDATE app.guest_workspaces SET status='retired'
WHERE status='active' AND user_id IN (SELECT id FROM auth."user" WHERE is_anonymous);
COMMIT;
SELECT count(*) FROM auth."user" WHERE is_anonymous;
SELECT count(*) FROM app.model_connections WHERE credential_source='public';
```

## 隔离验收

先运行 `pnpm db:test:up`。下列测试与其他数据库集成测试串行执行，复用测试项目守卫和本地模拟服务。退出时回收本次创建的游客及正式账号。浏览器测试在 390×844 和 1350×852 下检查空库和有文档的选材位置，验证聊天、文档、报告下载及无配置重启。重启后用独立的新浏览器会话分别进入知识库和费曼复述，检验示例导入、文档刷新与导出、创建新复述草稿时的拦截。模拟设备提供音频，语音转写和模型响应均来自夹具。

```sh
pnpm --filter web exec node --test --test-concurrency=1 scripts/guest-public-services.browser.mjs scripts/retelling.browser.mjs
GUEST_DESKTOP=1 pnpm --filter web exec node --test scripts/guest-public-services.browser.mjs
```

第二条命令只用于本机桌面验收。它使用 Playwright 启动与桌面开发命令相同的 Electron 主进程，使用独立临时用户目录，测试渲染器和后端均使用动态分配的本地端口。检查首问、模拟离开一小时再聚焦触发身份核验、原生 Markdown 下载及点击侧栏「游客」直接登录。导入 Mermaid 文档后，测试窗口会最大化、进入和退出全屏，检查标题留白、关闭按钮与拖拽区的重叠情况以及关闭操作。未覆盖真实系统休眠、物理麦克风、生产供应商或签名安装包。

本次验收通过了两种视口下的游客流程、正式账号复述回归和 Electron 隔离验证。撤除公共配置后，原有成果仍可下载。另已在隔离环境验证反向代理和数据库备份恢复。
