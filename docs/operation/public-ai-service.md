# 游客公共 AI 服务配置指南

公共服务只供游客使用。已登录用户使用个人设置。三项服务默认均未配置，可按需开通。有关身份隔离和计量规则，见[设计说明](../tech/public-ai-service-design.md)。

| 想开放的能力               | 需要配置                                        |
| -------------------------- | ----------------------------------------------- |
| 游客对话、生成知识文档     | [公共模型](#公共模型)                           |
| 对话中联网查找资料         | 公共模型和[联网搜索](#联网搜索)                 |
| 录音复述与评估             | 支持结构化输出的公共模型和[语音识别](#语音识别) |
| 仅允许进入知识库或复述页面 | 无需配置公共 AI 服务                            |

## 选择配置文件

在对应文件内修改已有变量，替换示例中的占位符。密钥只交给后端，勿写入前端、桌面安装包或提交到版本库。

| 运行方式      | 修改位置                                                                                | 修改后生效                                                                                    |
| ------------- | --------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------- |
| 源码开发      | 根目录 [`.env` 模板](../../.env.example)对应的 `.env`                                   | 重启 `pnpm dev`，单独运行后端时重启 `pnpm dev:backend`                                        |
| Docker 自托管 | 根目录 `.env.selfhost`，见[模板](../../docker/selfhost/.env.example)                    | 在根目录执行 `pnpm selfhost:up`                                                               |
| 云端部署      | ECS 上的 `/opt/feynman/.env.production`，见[模板](../../docker/production/.env.example) | 在 ECS 当前运行版本目录 `/opt/feynman/releases/<当前版本>` 执行 `bash release.sh apply agent` |

## 公共模型

只开放对话时，填写下面三项即可。示例使用项目内置的 DeepSeek 预设。

```dotenv
BACKEND_PUBLIC_MODEL_PROVIDER=deepseek
BACKEND_PUBLIC_MODEL_ID=deepseek-flash
BACKEND_PUBLIC_MODEL_API_KEY=<模型密钥>
```

- 服务商可选 `bailian`、`volcengine`、`deepseek`、`glm`、`minimax`、`moonshot`、`step`。
- 模型 ID 须来自所选服务商的[内置预设](../../apps/agent/src/services/settings/provider-presets.ts)，并支持工具调用。使用百炼时另填 `BACKEND_PUBLIC_MODEL_WORKSPACE_ID`。
- 要开放新复述，验证时还需确认 `model.structuredOutput` 为 `true`。

## 联网搜索

搜索服务商可以与模型服务商不同。即使使用同一家，也要单独填写搜索密钥。

```dotenv
BACKEND_PUBLIC_SEARCH_PROVIDER=deepseek
BACKEND_PUBLIC_SEARCH_API_KEY=<搜索密钥>
```

可选 `deepseek`、`volcengine`、`bailian`。使用百炼时另填 `BACKEND_PUBLIC_SEARCH_WORKSPACE_ID`，并确保全站和单游客都至少剩余 2 次搜索额度。

## 语音识别

```dotenv
BACKEND_PUBLIC_SPEECH_PROVIDER=bailian
BACKEND_PUBLIC_SPEECH_API_KEY=<语音识别密钥>
BACKEND_PUBLIC_SPEECH_WORKSPACE_ID=<百炼工作空间ID>
```

也可使用 `volcengine`，此时将工作空间 ID 留空。语音可用后仍需公共模型完成复述评估。

## 每日限额

以下为默认值，可直接复制后按需调低。每项服务同时受单游客和全站上限约束，每天北京时间 00:00 切换到新一天的额度。

```dotenv
# 模型，单位为上游请求次数
BACKEND_PUBLIC_MODEL_USER_DAILY_CALLS=30
BACKEND_PUBLIC_MODEL_GLOBAL_DAILY_CALLS=1000

# 搜索，单位为上游请求次数
BACKEND_PUBLIC_SEARCH_USER_DAILY_CALLS=5
BACKEND_PUBLIC_SEARCH_GLOBAL_DAILY_CALLS=200

# 语音，单位为秒，分别为 10 分钟和 5 小时
BACKEND_PUBLIC_SPEECH_USER_DAILY_SECONDS=600
BACKEND_PUBLIC_SPEECH_GLOBAL_DAILY_SECONDS=18000
```

| 填写方式             | 结果                                 |
| -------------------- | ------------------------------------ |
| 留空                 | 使用该项默认限额                     |
| 整数 1 至 2147483647 | 使用指定限额                         |
| 0 或无效值           | 停用对应服务，其他服务的配置保持独立 |

**一次提问可能消耗多次模型额度。** 如需估算体验次数，先看[搜索工具调用示例](../tech/public-ai-service-design.md#一次提问会扣几次额度)。要长期关闭某项服务，可清空该服务的密钥并重新应用配置。

## 验证与排查

**第一步，检查后端是否识别配置。** 本地源码使用默认端口时，在终端执行以下无会话请求。其他环境替换为实际后端地址。

```bash
curl -sS http://127.0.0.1:4111/public-services/status
```

| 检查字段                                                  | 预期                    |
| --------------------------------------------------------- | ----------------------- |
| `model.available`、`search.available`、`speech.available` | 已启用的服务返回 `true` |
| `model.displayName`                                       | 与配置的模型对应        |
| `model.structuredOutput`                                  | 开放复述评估时为 `true` |

**第二步，以游客身份实际调用。** 无会话查询无法验证密钥、上游权限或当前游客的剩余额度。用未登录的浏览器窗口执行所需测试，实际调用会消耗额度。

| 测试                     | 成功信号                                                     |
| ------------------------ | ------------------------------------------------------------ |
| 发起普通对话             | 收到模型回复                                                 |
| 要求联网查询             | 能看到搜索工具执行并返回结果，仅有文本回复不足以确认搜索可用 |
| 开始新复述并完成一段录音 | 能看到转写，提交后获得评估                                   |

**第三步，按错误码定位。** 流式响应可能在开始后才报告错误，需同时查看响应中的业务事件。

| 错误或现象                   | 优先检查                                                                         |
| ---------------------------- | -------------------------------------------------------------------------------- |
| `available: false`           | 检查配置文件、后端是否重启、预设 ID、百炼工作空间和限额格式                      |
| `public_service_unavailable` | 按 `service` 检查对应服务的配置、密钥和上游权限                                  |
| `public_quota_exhausted`     | `scope=user` 查单游客余额，`scope=global` 查全站余额。正在执行的请求也会预占额度 |
| `rate_limited`               | 降低并发、稍后重试                                                               |
| `public_service_busy`        | 稍后重试，持续出现时检查后端和数据库状态                                         |
| `identity_changed`           | 刷新页面并确认当前身份，避免用已登录会话验证游客功能                             |
