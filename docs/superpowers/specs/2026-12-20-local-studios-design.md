# 本地 Mastra Studio 分库查看

## 方案

按用户确认的方案，保留观测功能并将命令更名为 `pnpm studio:obs`（4198）。新增 `pnpm studio:app`（4199），通过只读 Agent 查看业务库中的 Mastra 会话与消息。两个进程分别读取 OBSERVABILITY_DATABASE_URL 和 DATABASE_URL，独立持有连接池与 CLI 运行目录，仅允许本机查询。共用一个进程会混合数据库权限，也无法单独停服。自定义表继续通过已有的 Drizzle Studio 查看，不启动业务后端或调用模型。
