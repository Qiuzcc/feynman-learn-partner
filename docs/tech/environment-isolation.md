# 环境和数据隔离

## 三套环境对照

| 项目           | 本地开发                | 本地自托管                       | 云端部署                    |
| -------------- | ----------------------- | -------------------------------- | --------------------------- |
| Web 入口       | `http://127.0.0.1:3000` | `http://127.0.0.1:8080`          | 启用 HTTPS 后使用应用域名   |
| API 入口       | `http://127.0.0.1:4111` | Web 同源，由 Caddy 转发          | Web 同源，由 Caddy 转发     |
| Compose 项目名 | `feynman-learn-partner` | `feynman-learn-partner-selfhost` | `feynman-production`        |
| 数据库地址     | `127.0.0.1:5432`        | 容器内网 `postgres:5432`         | 生产配置指定的 RDS 内网地址 |
| 部署模式       | `dev`                   | `selfhost`                       | `cloud`                     |

这里列出的是默认配置。启动步骤见 [README 快速开始](../../README.md#快速开始)和[云端部署指南](cloud-deployment.md)。

## env 变量配置

![image-20261224154441291](https://qiuzcc-typora-images.oss-cn-shenzhen.aliyuncs.com/images/20261224154446909.png)

## 数据库隔离

| 隔离层级            | 实现方式                            | 解决的问题                     |
| ------------------- | ----------------------------------- | ------------------------------ |
| 第一层：环境隔离    | 独立 PostgreSQL 实例、Docker 数据卷 | 开发、自托管、生产环境互不影响 |
| 第二层：数据库隔离  | 独立 Database、数据库账号、连接池   | 业务数据与观测数据分离         |
| 第三层：Schema 隔离 | `auth`、`app`、`mastra`             | 不同业务模块的表分类管理       |
| 第四层：用户隔离    | `userId`、`resourceId`、会话鉴权    | 不同用户只能访问自己的数据     |

![image-20261224161103840](https://qiuzcc-typora-images.oss-cn-shenzhen.aliyuncs.com/images/20261224161103898.png)

## 登录状态和客户端存储如何隔离

### 开发与自托管可以同时登录

浏览器按协议、主机和端口区分站点存储。开发页的 `3000` 和自托管页的 `8080` 属于不同来源，各自保存主题、字号和 IndexedDB 缓存。[工作区存储](../../apps/web/src/lib/storage/workspace-storage.ts)还会用后端来源、用户 ID 和记录类型组合成键，分别记住上次打开的对话和设置页。

Cookie 不按端口隔离。为了让同一浏览器同时访问本机两套服务，[开发后端](../../apps/agent/dev/backend.ts)显式使用 `feynman-dev` 前缀，自托管保留 [Better Auth 默认前缀](../../apps/agent/src/auth/auth.ts)。在默认本机 HTTP 地址下，两套会话 Cookie 分别名为 `feynman-dev.session_token` 和 `better-auth.session_token`。[会话集成测试](../../apps/agent/tests/integration/auth/session.integration.ts)覆盖了同时登录和分别退出的情况。

[桌面端](../../apps/desktop/electron/service.ts)按后端来源创建独立的持久化会话分区。桌面端和浏览器连接同一个后端、登录同一账号时，可以访问相同的业务数据，登录状态各自管理。

### 云端 SSH 验收会复用本机地址

按[云端部署指南](cloud-deployment.md)建立 SSH 隧道后，浏览器访问的仍是 `http://127.0.0.1:8080`，请求却会转发到 ECS。此时有两个容易混淆的现象。

1. **端口冲突。** 本地自托管和 SSH 隧道都需要监听本机的 `8080`。先用 `pnpm selfhost:down` 停止自托管，验收结束后关闭隧道再启动自托管。
2. **浏览器状态复用。** 同一浏览器配置文件会沿用该地址的站点存储，两套服务的同名 Cookie 也可能互相覆盖。建议用独立浏览器配置文件或新的隐私窗口验收。启用正式 HTTPS 域名后需重新登录，云端数据仍保存在原来的 RDS 中。

## 如何核对当前环境

如果看到的账号或对话与预期不符，先检查请求去向，再检查数据库。以下操作无需打印完整连接串或密钥。

1. 在浏览器开发者工具的 Network 面板找到 `/auth/get-session`，核对请求的协议、主机和端口。开发 Web 的后端地址由 [`VITE_BACKEND_BASE_URL`](../../apps/web/src/lib/config.ts) 指定，容器版 Web 默认使用页面来源。若地址为本机 `8080`，还需确认是否正在使用 SSH 隧道。
2. 在项目根目录查看两个本地项目的容器和卷。自托管命令需要已初始化的 `.env.selfhost`。

   ```bash
   pnpm db:compose ps
   pnpm selfhost:ps
   docker volume ls --filter label=com.docker.compose.volume=pgdata
   ```

3. 如果复用了已有数据卷或恢复了备份，确认数据库密码、认证密钥和加密密钥来自同一套环境。重新初始化只能生成新值，无法找回旧密钥。自托管的[备份脚本](../../docker/selfhost/backup.sh)导出两个数据库和校验清单，仍需另行加密备份 `.env.selfhost`。[恢复脚本](../../docker/selfhost/restore.sh)拒绝覆盖已有项目或数据卷，恢复后会清除旧会话和验证记录。
