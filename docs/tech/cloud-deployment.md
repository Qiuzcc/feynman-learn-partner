# 云端部署

以下以阿里云 ECS 和 RDS PostgreSQL 为例。本机负责构建镜像并通过 SSH 上传，ECS 运行 Web 和后端，RDS 保存数据。首次发布后先通过 SSH 隧道验收，再启用公网 HTTPS。

## 1. 准备部署环境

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

## 2. 克隆项目并配置 SSH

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

## 3. 初始化生产配置

在**本机项目根目录**的交互式终端执行。

```bash
pnpm production:init
```

在终端依次输入应用域名（不含协议和路径）、RDS 内网地址、端口（默认 `5432`），以及 `feynman_app` 和 `feynman_observability` 的原始密码。密码输入时不会回显，无需手动转义。

脚本在 ECS 上验证两个账号的连接和建 Schema 权限，生成认证与加密密钥，写入 `/opt/feynman/.env.production`。此时尚未执行数据库迁移或启动应用。

**请将生产配置加密备份到服务器之外。** 文件权限应保持为 `0600`。已有配置时脚本会停止，迁移已有数据库时请恢复配套的原配置，否则可能无法解密已保存的 API Key。

### 已有 ECS 如何补齐新增变量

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

## 4. 首次全量发布

发布会使用本机当前工作区里的源码，包含尚未提交的改动。先用 `git status --short` 核对发布内容。如果 RDS 已有数据，请先确认有可用的恢复点。

在本机项目根目录执行以下命令。请保留 `run`，避免调用 pnpm 自带的 `deploy` 命令。

```bash
pnpm run deploy all
```

脚本在本机构建 Web、后端和数据库迁移镜像，归档到 `artifacts/releases/<版本号>/`，再上传至 ECS，执行迁移并启动服务。看到「当前应用版本」后记下版本号。如果只想在本机验证镜像构建，可用 `pnpm build:docker`，该命令不会连接 ECS。

## 5. 通过 SSH 隧道验收

默认配置只监听 ECS 的 `127.0.0.1:8080`。如果本机正在运行方式一的服务，请先执行 `pnpm selfhost:down` 释放 `8080` 端口。后端会校验浏览器来源，请保留下面的地址和端口。

在本机新开一个终端，执行以下命令并保持连接。

```bash
ssh -o ExitOnForwardFailure=yes -N -L 127.0.0.1:8080:127.0.0.1:8080 aliyun
```

在本机打开 [http://127.0.0.1:8080](http://127.0.0.1:8080)，注册并登录，在「设置 → AI 服务」中配置模型，再回到对话页发送一条消息，确认能收到回复。

## 6. 启用公网 HTTPS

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

### 检查产品介绍页

生产与自部署共用 `feynman-web` 镜像。Caddy 从 `/srv` 提供 Web，从 `/srv/home/` 提供介绍页。无需额外域名、端口或容器。

1. 打开同一域名的 `/home?from=readme`，确认跳转到 `/home/?from=readme`。切换三步示例，确认「下载桌面端」在新标签页打开 [GitHub Releases](https://github.com/Qiuzcc/feynman-learn-partner/releases)。
2. 点击「打开网页版」回到 `/`，检查既有 `/#/knowledge` 链接刷新后仍沿用 Web 的身份和导航流程。
3. 在网络面板检查介绍页 HTML 使用 `no-cache`，带哈希的成功响应使用长期不可变缓存。直接打开 Web 时应无 `/home/assets/` 请求。

## 7. 后续更新与回退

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

## 本机部署参数迁移

旧文件 `.env.production.local` 已停用。初始化通过交互输入获取域名和数据库地址，官方客户端使用 [GitHub Actions Variables](../../README.md#github-打包官方版)。生产 Web 和后端配置继续保存在 ECS。

发布清理只接受本机终端环境变量，取值范围为 1 到 999999。使用默认值时无需设置。

| 变量                      | 默认保留数量 | 对象                   |
| ------------------------- | ------------ | ---------------------- |
| `DEPLOY_LOCAL_KEEP`       | 5            | 本地发布归档           |
| `DEPLOY_LOCAL_IMAGE_KEEP` | 3            | 本地镜像版本           |
| `DEPLOY_REMOTE_KEEP`      | 3            | ECS 发布版本和关联镜像 |

首次使用新版部署脚本前，先核对旧文件中的保留数量。若有自定义值，在运行部署命令的终端导出对应变量，例如 `export DEPLOY_LOCAL_KEEP=8`。确认无需其他内容后，可自行归档或删除旧文件。脚本不会自动删除它。
