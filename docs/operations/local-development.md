# 本地调试

在仓库根目录运行，使用 pnpm 11.28.5、Docker Compose 和 Node.js（验证环境为 macOS ARM64、Node 26）。架构升级后从空 PostgreSQL 库开始，重新注册并配置模型和搜索。无需旧版数据库或导入步骤。已有的 PostgreSQL 卷会保留数据。

开发和测试脚本固定使用 `compose.db.yaml`，沿用原有卷和端口。根 `compose.yaml` 用于[自托管](self-hosting.md)，请在独立克隆配置，避免覆盖开发环境变量。

## 首次配置

```sh
pnpm install --frozen-lockfile
cp -n .env.example .env
```

已有 `.env` 时手工补齐示例中的新变量。也可通过 `DEV_ENV_FILE` 指定独立开发配置文件，作用范围仅限根目录 dev 系列命令。数据库命令仍默认读取根目录 `.env`。

1. 初次创建卷前，分别运行三次 `openssl rand -hex 24`，填入管理员、业务、观测密码。将后两者分别填入两个连接串对应的密码位置。使用默认 5432 和各自角色，库名为 `feynman_app` 和 `feynman_observability`。已有卷请沿用原密码，修改变量不会修改数据库角色。
2. 用 `openssl rand -hex 32` 生成 `BACKEND_SECRET`，用 `openssl rand -base64 32` 生成 `BACKEND_ENCRYPTION_KEY`。单独安全保管，重启时保持不变。丢失加密密钥将无法读取原来的模型和搜索密钥。
3. 本机使用 `http://127.0.0.1:4111`，两端地址一致。后端仅监听 IPv4 回环地址，需要显式非零端口，不能用 URL 会省略的默认端口。修改地址后同步调整允许的来源和客户端构建配置。开发版 Electron 使用 localhost:3000，打包版使用 app://mastra-shell。
4. 启动 Docker 后执行下列命令。新增迁移后再次运行迁移命令。不要用测试项目的 5433 地址开发。

```sh
pnpm db:up
pnpm db:migrate
```

## 日常启动

先运行 `pnpm db:up`。调试 Desktop 时开两个终端。

```sh
# 终端一，监听后端源文件变化。pnpm dev:agent 也可以
pnpm dev:backend
```

```sh
# 终端二，无 Cookie 的请求预期返回 200 和 null
curl -i http://127.0.0.1:4111/auth/get-session
pnpm dev:desktop
```

仅调试 Web 和后端可改用 `pnpm dev`。已有后端时使用 `pnpm dev:web`。Web 与 Desktop 开发服务共用 3000，二选一。后端监听 Agent 与 contracts 源码变化。启动失败时开发命令会退出，按提示修正配置后重新运行。修改环境文件后重启对应进程。

首次在本机设置 `BACKEND_REGISTRATION_OPEN=true`，通过客户端注册，在设置中添加模型、选择默认模型并按需配置搜索。不会导入旧环境变量里的供应商密钥。关闭注册后重启后端，已有用户仍可登录。匿名探测只能证明会话接口可达，还需验证登录、设置读写和重启后恢复。

按 Ctrl+C 停止开发进程。用 `pnpm db:down` 停止数据库并保留卷。生产式本地构建可运行 `pnpm --filter agent build` 和 `pnpm exec dotenv -e .env -- pnpm --filter agent start`。产物依赖已安装的 npm 包。直接运行 `start:backend` 或 `start` 时需由调用者注入环境变量。

## 隔离验证

`pnpm db:test:up` 启动 5433 测试库。数据库套件和冒烟按[验收顺序](../superpowers/plans/2026-12-17-phase-7-postgres-cutover.md#task-75全量回归与放行记录)串行运行，`pnpm test:db` 会重建测试容器，期间不要运行 Studio。

需要单独检查观测时，在两个终端依次运行 `pnpm --filter agent studio:pg` 和 `pnpm --filter agent smoke:studio:pg`。Studio 使用 4199 端口和测试库，仅用于验证，结束后按 Ctrl+C 停止。请勿输入真实凭据或私人正文。
