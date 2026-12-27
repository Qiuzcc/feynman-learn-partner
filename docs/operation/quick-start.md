# 快速开始

## 本地 Docker 部署（推荐）

用 Docker 在本机运行 Web 应用、后端和 PostgreSQL。

**前置条件**：Git、带 Compose 的 Docker、启动 Docker 并确保本机的 `8080` 端口空闲。

以下命令适用于 macOS、Linux 和已启用 Docker 集成的 Windows WSL。

### 1.1 克隆项目

```bash
git clone https://github.com/Qiuzcc/feynman-learn-partner.git
cd feynman-learn-partner
```

后续命令都在这个目录下执行。

### 1.2 初始化配置并启动服务

根据本机环境选择以下一种方式即可。

**已安装 Node.js 和 pnpm**

建议使用 Node.js 24 和项目指定的 pnpm 11.28.5。首次运行脚本时，pnpm 可能会自动在本机安装项目依赖。如果只想在容器内安装依赖，可以使用下方的「仅使用 Docker」流程。

```bash
# 生成 .env.selfhost
pnpm selfhost:init

# 构建镜像并在后台启动服务
pnpm selfhost:build
```

**仅使用 Docker**

用临时 Node.js 容器生成配置，再通过项目的 Compose 脚本构建并启动服务。

```bash
# 生成 .env.selfhost，完成后自动删除临时容器
docker run --rm --user "$(id -u):$(id -g)" \
  -v "$PWD:/work" -w /work node:24-bookworm-slim \
  node scripts/env-init.mjs --selfhost

# 构建镜像并在后台启动服务
sh docker/selfhost/compose.sh up -d --build --wait
```

两种方式都会在项目根目录生成 `.env.selfhost`，其中包含数据库密码和后端密钥。默认配置即可启动。请将这个文件加密备份到项目目录之外，复用已有数据库时需要恢复原来的配置。

首次构建需要联网下载镜像和依赖。Docker 会启动 PostgreSQL，自动完成数据库迁移，再启动后端和 Web 应用。

### 1.3 检查服务状态

启动命令执行完成后，按所选方式查看服务状态。

| 操作         | 使用 pnpm            | 仅使用 Docker                           |
| ------------ | -------------------- | --------------------------------------- |
| 查看状态     | `pnpm selfhost:ps`   | `sh docker/selfhost/compose.sh ps`      |
| 持续查看日志 | `pnpm selfhost:logs` | `sh docker/selfhost/compose.sh logs -f` |

`postgres` 和 `agent` 应显示为 `healthy`，`web` 应显示为 `Up`。如果启动失败，可以查看日志定位原因。按 `Ctrl+C` 退出日志查看，服务会继续运行。

### 1.4 打开应用

在浏览器访问 [http://127.0.0.1:8080](http://127.0.0.1:8080)，看到首页即表示部署成功。默认仅本机可访问。产品介绍页在 [同一站点的 /home/](http://127.0.0.1:8080/home/)，点击「打开网页版」可返回应用。

默认部署未配置公共 AI 服务。要开始第一次对话，请注册并登录，在「设置 → AI 服务」中选择供应商和模型，按提示填写自己的 API Key 等信息，点击「测试并保存」。测试通过后，回到对话页发出第一个问题。

### 1.5 日常启动与停止

停止服务会保留数据库中的数据。下次启动时无需重新初始化配置。

| 操作     | 使用 pnpm            | 仅使用 Docker                                |
| -------- | -------------------- | -------------------------------------------- |
| 停止服务 | `pnpm selfhost:down` | `sh docker/selfhost/compose.sh down`         |
| 再次启动 | `pnpm selfhost:up`   | `sh docker/selfhost/compose.sh up -d --wait` |

## 二、本地运行源码

适合需要修改代码、调试前后端或开发桌面端的开发者。前端和后端直接在本机运行，Docker 只负责运行 PostgreSQL。开发环境使用独立的配置和数据库，与方式一的账号、对话和模型配置互不共享。

请先安装 Git、Node.js、pnpm 和带 Compose 的 Docker。建议使用 Node.js 24 和项目指定的 pnpm 11.28.5。启动 Docker，并确认本机的 `3000`（前端）和 `4111`（后端）端口空闲。

### 2.1 克隆项目并安装依赖

```bash
git clone https://github.com/Qiuzcc/feynman-learn-partner.git
cd feynman-learn-partner
pnpm install
```

后续命令都在项目根目录执行。如果已经按方式一克隆过项目，进入已有目录执行 `pnpm install` 即可。

### 2.2 初始化开发配置

如果要复用已有的开发数据库，请先恢复原来的 `.env`。

```bash
pnpm env:init
```

首次运行会根据 `.env.example` 生成 `.env`，自动填入数据库密码、连接地址和后端密钥，无需手动复制模板。请将 `.env` 加密备份到项目目录之外。

### 2.3 启动数据库并执行迁移

PostgreSQL 默认使用 `5432` 端口。如果该端口已被占用，请先在 `.env` 中取消 `POSTGRES_PORT` 的注释并改用空闲端口，同时修改 `DATABASE_URL` 和 `OBSERVABILITY_DATABASE_URL` 中的端口。

```bash
# 启动 PostgreSQL 并等待数据库就绪
pnpm db:up

# 执行迁移，创建应用所需的表
pnpm db:migrate
```

### 2.4 启动 Web 应用和后端

```bash
pnpm dev
```

这条命令会启动前端和后端，并监听源码变化。保持终端运行，在浏览器打开 [http://127.0.0.1:3000](http://127.0.0.1:3000)。首次使用时，注册并登录，在「设置 → AI 服务」中添加模型，点击「测试并保存」后即可开始对话。

如果页面无法连接后端，可以在另一个终端检查后端和数据库是否就绪。返回 `HTTP 200` 且响应正文为空表示正常。

```bash
curl -i http://127.0.0.1:4111/readyz
```

### 2.5 启动桌面端（可选）

桌面端会自行启动前端开发服务器，也需要使用 `3000` 端口。先按 `Ctrl+C` 停止 `pnpm dev`，保持数据库运行，再分别在两个终端执行以下命令。

```bash
# 终端 1：启动后端
pnpm dev:backend
```

```bash
# 终端 2：启动前端和 Electron 桌面窗口
pnpm dev:desktop
```

桌面端和 Web 开发版共用同一个后端，可以使用同一账号登录。

### 2.6 日常启动与停止

开发结束后，在运行开发服务的终端按 `Ctrl+C`，再执行 `pnpm db:down` 停止数据库。数据会保留在 Docker 数据卷中。

下次开发时，先执行 `pnpm db:up`，再按第 4 步或第 5 步启动应用。如果拉取的代码包含新的数据库迁移，请在启动应用前执行 `pnpm db:migrate`。

## 三、云端部署

以下以阿里云 ECS 和 RDS PostgreSQL 为例。本机负责构建镜像并通过 SSH 上传，ECS 运行 Web 和后端，RDS 保存数据。首次发布后先通过 SSH 隧道验收，再启用公网 HTTPS。

### 3.1 准备部署环境

| 位置 | 准备工作                                                                                                                                                                                                |
| ---- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 本机 | 安装 Git、Node.js 24、pnpm 11.28.5、Python 3.6+、Bash、SSH 和 SCP。启动 Docker，确认 Buildx 能构建 `linux/amd64` 镜像。                                                                                 |
| ECS  | 准备 x86_64 Linux 服务器，安装 Docker、支持 `!override` 的 Docker Compose、Bash、Python 3.6+、`flock` 和 PostgreSQL 客户端 `psql`。部署账号需要能直接执行 Docker 命令，服务器需要能访问所用的 AI 服务。 |
| RDS  | 创建 PostgreSQL 实例，允许 ECS 通过内网连接。准备好内网地址、端口和下表中的两个账号密码。                                                                                                               |
| 域名 | 准备应用域名，例如 `learn.example.com`。初始化时需要填写域名，公网解析可在验收后启用。                                                                                                                  |

在 RDS 中创建两个数据库，分别创建同名普通账号，并授予各自数据库的连接、创建 Schema 和建表权限。即使暂时关闭观测，也需要准备观测库。

| 数据库与账号名          | 用途                         |
| ----------------------- | ---------------------------- |
| `feynman_app`           | 用户、对话、知识库等业务数据 |
| `feynman_observability` | 链路、指标和日志             |

### 3.2 克隆项目并配置 SSH

在本机执行。已有源码和依赖时，直接进入项目根目录。

```bash
git clone https://github.com/Qiuzcc/feynman-learn-partner.git
cd feynman-learn-partner
pnpm install
```

发布脚本默认连接 SSH 别名 `aliyun`。在本机 `~/.ssh/config` 中添加以下配置，将地址、用户名和私钥路径替换为实际值。

```sshconfig
Host aliyun
  HostName 123.0.888.10
  User deploy
  IdentityFile ~/.ssh/id_ed25519
```

在本机执行 `ssh aliyun` 登录 ECS。如果已有其他 SSH 别名，可以在本机终端执行 `export DEPLOY_HOST=你的别名`，并将所有手动执行的 `ssh` 命令中的 `aliyun` 换成该别名。

首次部署时，在 **ECS** 上检查工具并为当前部署账号创建目录。最后一行会退出 SSH，回到本机终端。

```bash
docker info
docker compose version
python3 --version
psql --version
flock --version
sudo install -d -m 700 -o "$(id -un)" -g "$(id -gn)" /opt/feynman
exit
```

### 3.3 初始化生产配置

在**本机项目根目录**的交互式终端执行。

```bash
pnpm production:init
```

在终端依次输入应用域名（不含协议和路径）、RDS 内网地址、端口（默认 `5432`），以及 `feynman_app` 和 `feynman_observability` 的原始密码。密码输入时不会回显，无需手动转义。

脚本在 ECS 上验证两个账号的连接和建 Schema 权限，生成认证与加密密钥，写入 `/opt/feynman/.env.production`。此时尚未执行数据库迁移或启动应用。

**请将生产配置加密备份到服务器之外。** 文件权限应保持为 `0600`。已有配置时脚本会停止，迁移已有数据库时请恢复配套的原配置，否则可能无法解密已保存的 API Key。

#### 已有 ECS 如何补齐新增变量

在本机项目根目录执行以下命令。两者默认连接 SSH 别名 `aliyun`，可用 `DEPLOY_HOST` 指定其他别名。先检查目标和缺项，确认后再同步。

```bash
pnpm production:check
pnpm production:sync
```

`production:check` 对照[生产模板](../../docker/production/.env.example)只读检查变量名。退出码 0 表示齐全，1 表示有缺项，其他非零值表示执行失败。已有空值也算存在，检查通过不代表凭据有效。

`production:sync` 在 ECS 上按模板顺序追加缺失的变量、默认值及对应注释，保留已有值、注释和自定义变量。没有缺项时跳过写入和备份。有改动时先在同目录生成独立的 `.env.production.bak.*` 备份，再原子替换原文件。两份文件权限均为 `0600`。备份包含生产密钥，请妥善保管。需要撤销时，在 ECS 上确认没有其他修改或发布，再用本次输出的备份恢复原文件。

两个命令都要求已有配置为权限 `0600` 的普通文件，使用单行 `KEY=value` 格式。遇到重复变量、多行引号值或符号链接时会停止。缺少数据库连接、认证密钥或加密密钥时，同步会停止，请先从备份恢复。首次部署使用 `pnpm production:init`。

同步成功后，按需在 ECS 上填写标记为「按需填写」的项。同步不会自动重启服务。若当前版本已支持这些变量，在 ECS 上执行以下命令应用配置。若功能尚未发布，按正常流程发布新版本。

```bash
cd /opt/feynman
version=$(cat .current-release)
bash "releases/$version/release.sh" apply
```

### 3.4 首次全量发布

发布会使用本机当前工作区里的源码，包含尚未提交的改动。先用 `git status --short` 核对发布内容。如果 RDS 已有数据，请先确认有可用的恢复点。

在本机项目根目录执行以下命令。请保留 `run`，避免调用 pnpm 自带的 `deploy` 命令。

```bash
pnpm run deploy all
```

脚本在本机构建 Web、后端和数据库迁移镜像，归档到 `artifacts/releases/<版本号>/`，再上传至 ECS，执行迁移并启动服务。看到「当前应用版本」后记下版本号。如果只想在本机验证镜像构建，可用 `pnpm build:docker`，该命令不会连接 ECS。

### 3.5 通过 SSH 隧道验收

默认配置只监听 ECS 的 `127.0.0.1:8080`。如果本机正在运行方式一的服务，请先执行 `pnpm selfhost:down` 释放 `8080` 端口。后端会校验浏览器来源，请保留下面的地址和端口。

在本机新开一个终端，执行以下命令并保持连接。

```bash
ssh -o ExitOnForwardFailure=yes -N -L 127.0.0.1:8080:127.0.0.1:8080 aliyun
```

在本机打开 [http://127.0.0.1:8080](http://127.0.0.1:8080)，注册并登录，在「设置 → AI 服务」中配置模型，再回到对话页发送一条消息，确认能收到回复。

### 3.6 启用公网 HTTPS

将域名解析到 ECS 公网地址，确保安全组和服务器防火墙允许 TCP `80`、`443` 入站，且这两个端口未被其他服务占用。无需对公网开放 `8080`、后端或数据库端口。

在本机执行 `ssh aliyun`，然后在 **ECS** 上用 `vi /opt/feynman/.env.production` 修改以下配置，将示例域名换成自己的域名。

```dotenv
SELFHOST_DOMAIN=learn.example.com
PRODUCTION_HTTPS=true
```

默认允许注册。如果只供自己使用，可在完成第 5 步的注册后同时设置 `BACKEND_REGISTRATION_OPEN=false`。

保存后，在 **ECS** 上执行以下命令，让当前版本加载新配置。后续只修改生产环境变量时，也可以用这组命令，无需重新构建或迁移。

```bash
cd /opt/feynman
version=$(cat .current-release)
bash "releases/$version/release.sh" apply
```

Caddy 会自动申请证书。用实际的 HTTPS 域名打开应用，重新登录并确认对话正常。验证完成后，可在隧道终端按 `Ctrl+C` 断开连接。

### 3.7 检查产品介绍页

生产与自部署共用 `feynman-web` 镜像。Caddy 从 `/srv` 提供 Web，从 `/srv/home/` 提供介绍页。无需额外域名、端口或容器。

1. 打开同一域名的 `/home?from=readme`，确认跳转到 `/home/?from=readme`。切换三步示例，确认「下载桌面端」在新标签页打开 [GitHub Releases](https://github.com/Qiuzcc/feynman-learn-partner/releases)。
2. 点击「打开网页版」回到 `/`，检查既有 `/#/knowledge` 链接刷新后仍沿用 Web 的身份和导航流程。
3. 在网络面板检查介绍页 HTML 使用 `no-cache`，带哈希的成功响应使用长期不可变缓存。直接打开 Web 时应无 `/home/assets/` 请求。

### 3.8 后续更新与回退

在**本机项目根目录**执行 `pnpm run deploy`，脚本会根据上次成功发布的版本自动选择更新范围。增量发布也可能执行数据库迁移。若脚本提示缺少基准归档或需要全量发布，请先核对变更和数据库备份，再运行 `pnpm run deploy all`。

首次从不含 Home 的版本升级时，`.dockerignore` 和 `pnpm-lock.yaml` 等公共构建输入有变化，需要按全量流程执行 `pnpm run deploy all`，其中包含迁移步骤。介绍页本身没有新增数据库迁移。后续若仅改动 `apps/home` 的页面、素材或[桌面端发布配置](../../apps/home/src/release.ts)，`pnpm run deploy` 应只重建 Web 镜像。若增加新的构建输入，同步检查 `.dockerignore` 和 [Web 发布输入](../../docker/production/plan.mjs)。

介绍页与 Web 同版本回退。回退到接入前的版本时，`/home/` 将不可用，原有 Web 根入口仍保留。

发布失败时，先检查本机发布输出和迁移错误，再登录 **ECS** 查看容器状态和日志。

```bash
docker ps -a --filter label=com.docker.compose.project=feynman-production
docker logs --tail 100 容器ID
ls -1 /opt/feynman/releases
```

如果存在 `/opt/feynman/.pending-release`，说明版本切换尚未完成。先确认发布进程已经结束并排查失败原因，保留该标记。需要回退时，在本机按以下情况选择命令，将 `版本号` 替换为目标版本。

| 情况                               | 本机命令                                                                                                    |
| ---------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| ECS 仍保留目标版本的发布目录和镜像 | `pnpm run deploy rollback 版本号`，跳过上传和迁移                                                           |
| 仅有本地归档                       | 先执行 `pnpm run deploy verify 版本号`，校验通过后执行 `pnpm run deploy restore 版本号`，重新上传并执行迁移 |

**应用回退不会回滚数据库。** 回退前请确认旧版本兼容当前表结构。发布脚本会清理较早的版本，请另存重要归档，并单独备份生产配置和 RDS 数据。
