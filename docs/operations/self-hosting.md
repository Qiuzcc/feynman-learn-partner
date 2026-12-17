# 单机自托管

适用于个人或可信成员。成员能指定由 Agent 访问的模型服务地址，部署前确认可访问的网络范围。默认关闭注册和观测。数据库、Agent、Studio 和管理接口均不对外发布。云服务器与托管数据库另行规划。

## 从空库启动

使用 Linux 或 macOS、Docker、Compose ≥ 2.24.4 和 OpenSSL。镜像构建需要访问镜像仓库和 npm，宿主机不需要 Node 或 pnpm。使用单独的干净克隆，以下命令均在根目录运行。请先清除终端中同名的部署环境变量，尤其是 COMPOSE_FILE 和 COMPOSE_PROJECT_NAME，避免覆盖 .env。不要在日常开发目录执行。

```sh
docker compose version
umask 077
cp -n docker/selfhost/env.example .env
chmod 600 .env
```

若已有配置则沿用原密钥。新建时，在可信终端分别生成下表各项并填入 .env。不要将值写入工单、仓库或共享终端日志。将密钥与备份分开存放。

| 变量                                                                     | 每个变量独立生成一次      |
| ------------------------------------------------------------------------ | ------------------------- |
| SELFHOST_POSTGRES_PASSWORD、SELFHOST_APP_PASSWORD、SELFHOST_OBS_PASSWORD | `openssl rand -hex 24`    |
| BACKEND_SECRET                                                           | `openssl rand -hex 32`    |
| BACKEND_ENCRYPTION_KEY                                                   | `openssl rand -base64 32` |

数据库密码仅使用上述十六进制格式。初次建卷后编辑 .env 不会修改 PostgreSQL 角色密码。丢失 BACKEND_ENCRYPTION_KEY 将无法解密已保存的模型和搜索凭据。

```sh
docker compose config --quiet
docker compose up -d --build
docker compose ps -a
curl -i http://127.0.0.1:8080/auth/get-session
```

等待 postgres 和 agent 健康、migrate 退出 0、web 运行。匿名接口应返回 200 和 null。启动命令返回不代表入口已经就绪。默认项目为 `feynman-learn-partner-selfhost`，仅本机可访问 [Web](http://127.0.0.1:8080)。保持该地址完全一致，localhost 是另一个来源。

在交互终端执行一次首账户初始化，按提示输入邮箱、昵称、密码。密码不回显。已有账户、开放注册或通过管道传入口令都会被拒绝。

```sh
docker compose exec agent node dist/first-user.mjs
```

登录后到设置添加模型、选定默认模型并按需设置搜索。首次启动没有旧数据。给其他可信成员建号时，先限制入口访问，短时设置 BACKEND_REGISTRATION_OPEN=true，运行 `docker compose up -d`。建号完成后改回 false，再次运行并验证新注册被拒绝。不要在公开入口开放任意注册。

## 切换至域名 HTTPS

准备解析到本机的域名并确保 TCP 80 和 443 可达。先停入口和后端，编辑 .env，取消下面两行注释并替换域名。域名只填主机名，无协议、端口或路径。

```dotenv
COMPOSE_FILE=compose.yaml:compose.https.yaml
SELFHOST_DOMAIN=learn.example.org
```

执行 `docker compose config --quiet` 和 `docker compose up -d --build`，检查 `docker compose ps -a` 中 8080 映射已消失。Caddy 管理证书，HTTP 跳转至 HTTPS。验证域名的 /auth/get-session 和网页登录、流式回复。签发失败检查 DNS、端口和 Caddy 日志，保留 caddy_data 与 caddy_config 卷，按私钥资料管理。切回本机时撤销这两行并重新启动。禁止跳过证书校验。

Web 使用同源地址。Desktop 需在独立的 macOS 构建目录按[开发环境](local-development.md)安装依赖，运行 `VITE_BACKEND_BASE_URL=https://learn.example.org pnpm package:desktop`。仅本机试用时替换为 `http://127.0.0.1:8080`。更换地址需重新打包、重启并验证登录和会话隔离。请勿把数据库或 Agent 密钥放入客户端变量。

## 运维与排查

- `docker compose ps -a` 先看依赖状态。迁移失败时本地检查 `docker compose logs --tail 50 migrate`，核对业务库密码和版本，保留卷，修正后重新执行启动命令。不要输出包含明文变量的完整 config。
- agent 未就绪时核实容器内部 4111 和业务连接。可执行 `docker compose exec agent node -e "fetch('http://127.0.0.1:4111/readyz').then(r=>console.log(r.status))"`。正常为 200，业务连接故障为 503。对外同路径应返回 404。
- Web 返回 5xx 时先检查 Agent。登录失败需核对来源、证书和 Cookie。日志可能含私人信息，分享前脱敏。自托管不提供 Studio。启用观测前完成 [R02](observability.md#观测访问复核r02)，获准后修改 BACKEND_OBSERVABILITY_ENABLED 并重启。观测库不可用时可能丢失信号。
- 用 `docker system df` 和卷所在磁盘容量评估构建、备份和双卷恢复空间。10 GiB 策略仅针对观测信号，业务库、WAL 和备份需要额外空间。不要全局清理。
- 停机执行 `docker compose down`，不带 -v。原配置重新启动可保留有效会话。升级前先按下节备份并保存当前源码版本与配置，再换用新版本启动。旧版服务必须先停止。若迁移后需回退，使用备份对应版本在新项目恢复。

## 停写备份

仅用于本系统的 PostgreSQL 17 双库。准备仓库外已挂载的加密存储、POSIX shell 和 sha256sum 或 shasum。示例路径须替换为实际加密卷下尚不存在的目录。确保其他写入者已停，迁移已退出，保留运行中的 postgres 和已停止的 Agent 容器。不要提前 down 或重建镜像。

```sh
source_project=feynman-learn-partner-selfhost
backup=/Volumes/Encrypted/feynman-20261217
docker compose -p "$source_project" stop web agent
sh docker/selfhost/backup.sh "$source_project" "$backup"
```

只接受成功发布的 manifest.json、feynman_app.dump、feynman_observability.dump 全套文件。校验和用于检测损坏，请另行确保备份来源可信。脚本不生成加密镜像，存放介质必须自行加密。失败时保护并检查脚本打印的临时目录，不能将其当作完整备份。日常备份完成后运行 `docker compose -p "$source_project" up -d` 恢复原服务。若接着做恢复演练，保持源入口停用，避免端口冲突。

## 恢复到独立项目

使用备份对应的代码、原认证密钥和原凭据加密密钥。为恢复项目选择未使用的项目名，保留源配置、容器与卷。确保 .env 中使用目标配置，先不要启动完整服务。脚本强制使用根 compose.yaml，不发布端口。

```sh
target=feynman-restored-20261217
sh docker/selfhost/restore.sh "$target" "$backup"
docker compose -p "$target" ps -a
```

预检验证文件、构建标识及密钥指纹。仅在空双库导入，校验角色隔离和密文后清空恢复副本中的会话与验证令牌。此时只有目标 postgres 运行。失败则停止操作，保留半成品供排查，改用全新项目重试。不要启动未通过验证的目标。源服务可用原项目名、原配置和匹配版本重启。

确认源入口仍已停止、证书与注册策略正确后执行以下命令。之后所有命令都要显式指定目标项目，避免误操默认项目。

```sh
docker compose -p "$target" up -d --build
docker compose -p "$target" ps -a
```

验证旧会话失效，所有设备重新登录。核对历史消息、知识文档正文、模型和搜索凭据实际可用、新写入及权限隔离。观测已启用时核对授权范围内的历史标记。完成验收前保留源卷及离线备份。

## 开发者验收

这些命令只用于开发或验收主机，不是部署依赖。需要完整安装的工作区、pnpm 离线缓存、Python 3、可用的 Docker 和独立端口。双端测试在 macOS 上使用 Playwright Chromium 和本机 Electron 发行包，打包源码来自当前 Git HEAD，运行时使用临时用户目录。先提交要测试的客户端改动。仅使用合成账户和容器内模拟供应商。

```sh
node --test --test-concurrency=1 docker/selfhost/tests/*.test.mjs
SELFHOST_SMOKE_MODE=http pnpm --filter agent smoke:selfhost
```

HTTP 验收需要空闲的 127.0.0.1:8080。HTTPS 验收使用隔离主机上已受两个客户端信任的测试证书，域名只解析到 127.0.0.1。测试端口 80、443 仅绑定回环，不能与正在运行的网关共存。用本机文件路径提供证书，不要提交文件。

```sh
SELFHOST_SMOKE_MODE=https \
SELFHOST_SMOKE_DOMAIN=learn.example.org \
SELFHOST_SMOKE_CERT=/absolute/path/fullchain.pem \
SELFHOST_SMOKE_KEY=/absolute/path/privkey.pem \
pnpm --filter agent smoke:selfhost
```

结果写入 `.superpowers/phase8/` 的独立运行目录。缺少信任配置时 HTTPS 检查记录 unverified 并以 2 退出。手工提供证书的验收不覆盖公网签发和续期。
