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

一句话概括：**环境之间分实例，业务与观测分数据库，模块之间分 Schema，用户之间按 ID 分数据**

| 隔离层级            | 实现方式                            | 解决的问题                     |
| ------------------- | ----------------------------------- | ------------------------------ |
| 第一层：环境隔离    | 独立 PostgreSQL 实例、Docker 数据卷 | 开发、自托管、生产环境互不影响 |
| 第二层：数据库隔离  | 独立 Database、数据库账号、连接池   | 业务数据与观测数据分离         |
| 第三层：Schema 隔离 | `auth`、`app`、`mastra`             | 不同业务模块的表分类管理       |
| 第四层：用户隔离    | `userId`、`resourceId`、会话鉴权    | 不同用户只能访问自己的数据     |

![image-20261224161103840](https://qiuzcc-typora-images.oss-cn-shenzhen.aliyuncs.com/images/20261224161103898.png)

### 第一层：开发、自托管、云部署

项目支持三种运行方式，每种方式默认使用独立的数据库实例。

![image-20261224194508457](https://qiuzcc-typora-images.oss-cn-shenzhen.aliyuncs.com/images/20261224194509082.png)

三套环境的配置对照：

| 配置       | 本地开发          | 本地自托管        | 云端生产     |
| ---------- | ----------------- | ----------------- | ------------ |
| 部署模式   | `dev`             | `selfhost`        | `cloud`      |
| Web 端口   | 3000              | 8080              | HTTPS 域名   |
| 数据库     | Docker PostgreSQL | Docker PostgreSQL | RDS          |
| 数据库地址 | `127.0.0.1:5432`  | `postgres:5432`   | RDS 内网地址 |
| 配置文件   | `.env`            | `.env.selfhost`   | 生产环境配置 |
| 数据持久化 | 独立 Docker 卷    | 独立 Docker 卷    | RDS 存储     |

### 第二层：业务数据、观测数据

进入任意一套环境后，项目又将 PostgreSQL 划分为两个独立的 Database、两个独立的数据库账号。

![image-20261224194737923](https://qiuzcc-typora-images.oss-cn-shenzhen.aliyuncs.com/images/20261224194737975.png)

这里通过 Mastra 支持单独设置 observability 数据库的特性，设置了单独的观测数据库（目前主要在本地开发使用，云部署的观测使用了阿里云 Nodejs 监控 sdk 的 Mastra 插件），这么设计的考虑是，用户的 AI 对话属于核心业务数据，可以和账号、知识库一起备份；运行日志则可以单独管理和清理。

### 第三层：auth、app、mastra

在 `feynman_app` 业务数据库内部，又使用了 PostgreSQL 的 **Schema（模式）** 来组织不同模块的数据。

可以把 Schema 理解为数据库内部的文件夹。三个 Schema 分别由不同的模块负责。

| Schema   | 职责                | 管理方式                |
| -------- | ------------------- | ----------------------- |
| `auth`   | 身份认证、登录会话  | Better Auth + Drizzle   |
| `app`    | 项目自身的业务数据  | Drizzle                 |
| `mastra` | AI 对话、消息和记忆 | Mastra PostgreSQL Store |

**Schema 在这里主要承担模块划分和命名空间管理。** 三个业务 Schema 共用业务数据库连接池，没有分别配置独立的数据库登录角色，因此不能将它们视为严格的权限边界。

### 第四层：不同用户

项目采用的是**共享数据库、共享表、按用户 ID 隔离数据**的方式。

![image-20261224195558478](https://qiuzcc-typora-images.oss-cn-shenzhen.aliyuncs.com/images/20261224195558536.png)

但目前用户隔离的实现逻辑还不够严谨，依赖于后端代码逻辑，如果后续开发新功能时，遗漏了用户归属校验，就可能产生越权访问风险。更严谨的方式应该是采用 PostgreSQL RLS（行级安全策略），可以作为后续完善的待办。

## Cookie 隔离

目前本地 Docker 自托管和本地开发的 Web 地址使用的是相同的 http://127.0.0.1，仅靠端口区分（自托管是 8080，开发时 3000）；但浏览器 cookie 却不区分端口号，为了避免登录状态相互覆盖，本地开发和自托管使用了不同的 Cookie 前缀。

| 环境       | Session Cookie              |
| ---------- | --------------------------- |
| 开发环境   | `feynman-dev.session_token` |
| 自托管环境 | `better-auth.session_token` |
