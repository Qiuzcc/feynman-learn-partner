# 公共 ai 服务配置

## 1. 选择向游客开放的功能

| 所需服务 | 游客可以做什么               | 每位游客每日默认额度 | 全站游客每日默认额度 |
| -------- | ---------------------------- | -------------------- | -------------------- |
| 模型     | 对话、生成知识文档、评估复述 | 30 次                | 1,000 次             |
| 联网搜索 | 在对话中让模型搜索网页       | 5 次                 | 200 次               |
| 语音识别 | 在费曼复述中将语音转为文字   | 600 秒               | 18,000 秒            |

如果只想让游客体验对话和生成知识文档，配置模型即可。要让游客进行费曼复述，请选择支持结构化输出的模型，并配置语音识别。开始复述时，两项服务都需要有剩余额度。

## 2. 为游客配置 AI 服务

根据部署方式，找到对应环境文件中的「游客公共服务」部分。本地 Docker 部署使用 `.env.selfhost`，本地运行源码使用 `.env`，云端部署使用服务器上的 `/opt/feynman/.env.production`。

以下示例使用 DeepSeek 提供模型和搜索，使用火山引擎提供语音识别。将占位值替换为对应服务的 API Key，未启用的服务保留空白。请勿将真实密钥提交到 Git。

```dotenv
# 游客使用的模型
BACKEND_PUBLIC_MODEL_PROVIDER=deepseek
BACKEND_PUBLIC_MODEL_ID=deepseek-flash
BACKEND_PUBLIC_MODEL_API_KEY=替换为模型服务密钥

# 联网搜索（可选）
BACKEND_PUBLIC_SEARCH_PROVIDER=deepseek
BACKEND_PUBLIC_SEARCH_API_KEY=替换为搜索服务密钥

# 语音识别（可选）
BACKEND_PUBLIC_SPEECH_PROVIDER=volcengine
BACKEND_PUBLIC_SPEECH_API_KEY=替换为语音识别服务密钥
```

请选择支持工具调用的模型，并填写项目为该服务商预设的模型 ID。使用阿里云百炼（`bailian`）时，还要填写对应服务的 `WORKSPACE_ID`，例如 `BACKEND_PUBLIC_MODEL_WORKSPACE_ID`。

## 3. 设置每日体验额度

你可以在同一文件中为每项服务设置单个游客和全站游客的每日上限。个人额度用完只影响该游客，全站额度用完则影响所有游客。额度每天按北京时间零点重置，留空使用默认值，设为 `0` 会停用对应服务。

模型额度按调用次数计算。游客的一次提问可能触发多次模型调用。以下示例将每位游客的每日上限设为 10 次，全站游客合计 300 次。

```dotenv
BACKEND_PUBLIC_MODEL_USER_DAILY_CALLS=10
BACKEND_PUBLIC_MODEL_GLOBAL_DAILY_CALLS=300
```

## 4. 应用配置并验证游客体验

| 部署方式         | 修改配置后如何生效                                                               |
| ---------------- | -------------------------------------------------------------------------------- |
| 本地 Docker 部署 | 执行 `pnpm selfhost:up` 或 `sh docker/selfhost/compose.sh up -d --wait`          |
| 本地运行源码     | 重启 `pnpm dev`。如果单独启动了后端，重启 `pnpm dev:backend`                     |
| 云端部署         | 按[云端部署指南](cloud-deployment.md)在服务器上执行当前版本的 `release.sh apply` |

在浏览器无痕窗口中打开应用，无需登录，直接发送一条消息并确认能收到回复。如果开放了费曼复述，再向知识库导入一篇 Markdown 文档，完成一次复述并查看报告。
