# 费曼学习搭档

费曼学习搭档是一款支持 Web 和桌面端的 AI 学习助手。你可以通过对话理解一个概念，把讨论整理成知识文档，再用自己的话讲一遍，看看哪些地方还没讲清楚。

## 产品理念：用一次复述检验理解

假设你刚学了复利，想知道自己能不能把它讲给别人听。

1. **对话学习**。问一句「同样是年利率 5%，为什么单利和复利的差距会越来越大？」再围绕具体例子追问。
2. **整理知识**。把对话生成的知识文档保存到知识库，补上自己的例子。已有笔记也可以直接以 Markdown 格式导入。
3. **费曼复述**。选中这篇文档，试着用自己的话讲清楚第二年的利息是怎么算的。讲完后，查看 AI 的反馈和追问。
4. **回顾与重讲**。从复述报告中找出遗漏的知识点，再讲一遍，对照历轮报告查看进步。

知识文档和复述报告都可以导出为 Markdown，方便在自己的笔记工具里继续整理。

## 项目架构

浏览器和 Electron 桌面端共用一套 React 界面，连接同一个 Node.js 后端。对话回复通过 HTTP 流式返回，费曼复述通过 WebSocket 实时传输语音和字幕。

```mermaid
flowchart TB
    Browser["浏览器"] --> UI["React 学习界面"]
    Desktop["Electron 桌面端"] --> UI
    subgraph Backend["Node.js 后端"]
        API["Hono API · Better Auth"]
        API --> Services["对话 · 知识库 · 费曼复述"]
        Services --> Mastra["Mastra 智能体与工作流"]
    end
    UI -->|HTTP / WebSocket| Backend
    Services ---> Speech["语音识别"]
    Services -->|复述评估| Model["大模型"]
    Mastra --> Model
    Mastra --> Search["联网搜索"]
    Mastra --> DB[("PostgreSQL")]
    Services --> DB
```

后端通过 Mastra 组织 AI 对话和知识文档生成，调用语音识别服务将复述转为文字，再由模型对照原文给出反馈。会话、知识文档和复述报告保存在 PostgreSQL 中。

[详细架构设计](docs/tech/architecture.md)

## 目录划分

| 目录                                     | 职责                                  |
| ---------------------------------------- | ------------------------------------- |
| [apps/home](apps/home)                   | 产品介绍页和语音复述示例              |
| [apps/web](apps/web)                     | 对话、知识库、费曼复述和设置界面      |
| [apps/desktop](apps/desktop)             | Electron 桌面窗口、导航和应用打包     |
| [apps/agent](apps/agent)                 | Hono API、身份认证、AI 服务和数据存储 |
| [packages/contracts](packages/contracts) | 跨端共享的类型、常量和复述消息协议    |

## 快速开始

### 方式一：本地 Docker 部署（推荐）

用 Docker 在本机运行 Web 应用、后端和 PostgreSQL。已有 Node.js 和 pnpm 的开发者可以使用项目提供的快捷命令，也可以全程只用 Docker 完成部署。

开始前请安装 Git 和带 Compose 的 Docker，启动 Docker 并确保本机的 `8080` 端口空闲。以下命令适用于 macOS、Linux 和已启用 Docker 集成的 Windows WSL。

#### 1. 克隆项目

```bash
git clone https://github.com/Qiuzcc/feynman-learn-partner.git
cd feynman-learn-partner
```

后续命令都在这个目录下执行。

#### 2. 初始化配置并启动服务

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

#### 3. 检查服务状态

启动命令执行完成后，按所选方式查看服务状态。

| 操作         | 使用 pnpm            | 仅使用 Docker                           |
| ------------ | -------------------- | --------------------------------------- |
| 查看状态     | `pnpm selfhost:ps`   | `sh docker/selfhost/compose.sh ps`      |
| 持续查看日志 | `pnpm selfhost:logs` | `sh docker/selfhost/compose.sh logs -f` |

`postgres` 和 `agent` 应显示为 `healthy`，`web` 应显示为 `Up`。如果启动失败，可以查看日志定位原因。按 `Ctrl+C` 退出日志查看，服务会继续运行。

#### 4. 打开应用

在浏览器访问 [http://127.0.0.1:8080](http://127.0.0.1:8080)，看到首页即表示部署成功。默认仅本机可访问。产品介绍页在 [同一站点的 /home/](http://127.0.0.1:8080/home/)，点击「打开网页版」可返回应用。

默认部署未配置公共 AI 服务。要开始第一次对话，请注册并登录，在「设置 → AI 服务」中选择供应商和模型，按提示填写自己的 API Key 等信息，点击「测试并保存」。测试通过后，回到对话页发出第一个问题。

#### 日常启动与停止

停止服务会保留数据库中的数据。下次启动时无需重新初始化配置。

| 操作     | 使用 pnpm            | 仅使用 Docker                                |
| -------- | -------------------- | -------------------------------------------- |
| 停止服务 | `pnpm selfhost:down` | `sh docker/selfhost/compose.sh down`         |
| 再次启动 | `pnpm selfhost:up`   | `sh docker/selfhost/compose.sh up -d --wait` |

### 方式二：本地运行源码

适合需要修改代码、调试前后端或开发桌面端的开发者。前端和后端直接在本机运行，Docker 只负责运行 PostgreSQL。开发环境使用独立的配置和数据库，与方式一的账号、对话和模型配置互不共享。

请先安装 Git、Node.js、pnpm 和带 Compose 的 Docker。建议使用 Node.js 24 和项目指定的 pnpm 11.28.5。启动 Docker，并确认本机的 `3000`（前端）和 `4111`（后端）端口空闲。

#### 1. 克隆项目并安装依赖

```bash
git clone https://github.com/Qiuzcc/feynman-learn-partner.git
cd feynman-learn-partner
pnpm install
```

后续命令都在项目根目录执行。如果已经按方式一克隆过项目，进入已有目录执行 `pnpm install` 即可。

#### 2. 初始化开发配置

如果要复用已有的开发数据库，请先恢复原来的 `.env`。

```bash
pnpm env:init
```

首次运行会根据 `.env.example` 生成 `.env`，自动填入数据库密码、连接地址和后端密钥，无需手动复制模板。请将 `.env` 加密备份到项目目录之外。

#### 3. 启动数据库并执行迁移

PostgreSQL 默认使用 `5432` 端口。如果该端口已被占用，请先在 `.env` 中取消 `POSTGRES_PORT` 的注释并改用空闲端口，同时修改 `DATABASE_URL` 和 `OBSERVABILITY_DATABASE_URL` 中的端口。

```bash
# 启动 PostgreSQL 并等待数据库就绪
pnpm db:up

# 执行迁移，创建应用所需的表
pnpm db:migrate
```

#### 4. 启动 Web 应用和后端

```bash
pnpm dev
```

这条命令会启动前端和后端，并监听源码变化。保持终端运行，在浏览器打开 [http://127.0.0.1:3000](http://127.0.0.1:3000)。首次使用时，注册并登录，在「设置 → AI 服务」中添加模型，点击「测试并保存」后即可开始对话。

如果页面无法连接后端，可以在另一个终端检查后端和数据库是否就绪。返回 `HTTP 200` 且响应正文为空表示正常。

```bash
curl -i http://127.0.0.1:4111/readyz
```

#### 5. 启动桌面端（可选）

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

#### 日常启动与停止

开发结束后，在运行开发服务的终端按 `Ctrl+C`，再执行 `pnpm db:down` 停止数据库。数据会保留在 Docker 数据卷中。

下次开发时，先执行 `pnpm db:up`，再按第 4 步或第 5 步启动应用。如果拉取的代码包含新的数据库迁移，请在启动应用前执行 `pnpm db:migrate`。

## 自动打包和发布桌面端

### 本地打包自托管版

在 macOS 上运行 `pnpm package:desktop`。命令只读取项目根目录的 `.env.selfhost`，首次使用见[快速开始](#快速开始)。默认连接安装客户端的机器上的 `http://127.0.0.1:8080`。启用 `compose.https.yaml` 时使用 `SELFHOST_DOMAIN` 对应的 HTTPS 地址。连接其他服务器时，在文件中显式设置 `VITE_BACKEND_BASE_URL`，它优先于前两种地址。

### GitHub 打包官方版

[Desktop installers 工作流](.github/workflows/desktop.yml) 分别生成 macOS Apple Silicon、macOS Intel 的 DMG 和 Windows x64 的 NSIS EXE。三个安装包都未签名，macOS 版本未经公证，安装时系统可能提示风险或阻止运行。CI 默认关闭遥测。

1. 在仓库 **Settings → Secrets and variables → Actions → Variables** 中添加 `VITE_BACKEND_BASE_URL`，例如 `https://learn.example.org`。使用非回环 HTTPS 地址，不含路径、参数或密钥。该地址会写入客户端。无需上传任何环境文件。
2. 工作流进入默认分支后，在 **Actions → Desktop installers → Run workflow** 选择分支手动试打包。各平台会执行桌面端类型检查、测试及构建。运行结束后在 **Artifacts** 下载对应平台的压缩包。手动运行不会创建 Release。
3. 正式发布前更新 [Desktop 版本号](apps/desktop/package.json) 并提交。对要发布的提交推送同版本标签。例如版本为 `0.1.0` 时，在该提交上执行以下命令。

```bash
git tag desktop-v0.1.0
git push origin desktop-v0.1.0
```

标签必须为 `desktop-vX.Y.Z`，且版本与应用一致。三个平台都成功后，发布任务使用 GitHub 提供的 `GITHUB_TOKEN` 创建 Release，附上三个安装包。仓库策略须允许该任务写入仓库内容。请限制发布标签的创建权限。若同名 Release 已存在，工作流不会覆盖它。

发布后按下方说明维护产品介绍页的下载链接。两种渠道的监控设置见[桌面端打包](docs/tech/monitoring.md#桌面端打包)。

## 单独预览产品介绍页

安装工作区依赖后，在项目根目录运行 `pnpm --filter home dev`，打开终端显示的 `/home/` 地址。介绍页无需启动后端。默认的 `pnpm dev` 仍启动学习应用与后端。

```bash
pnpm --filter home typecheck
pnpm --filter home test
pnpm --filter home build
pnpm --filter home preview
```

独立预览只提供介绍页。要检查「打开网页版」及既有 Hash 链接，使用上面的 Docker 部署。演示播放[真实界面截图](apps/home/CAPTURES.md)，使用示例数据，不会录音或发起评估。

桌面端发布后，在 [release.ts](apps/home/src/release.ts) 将 `release` 从 `null` 改成包含版本 `version`、平台 `platform`、架构 `arch` 和下载链接 `url` 的对象。先核验本仓库 GitHub Releases 中的实际安装包，使用对应的 HTTPS 直链。重新构建后检查按钮和目标文件。安装包撤下或链接失效时将配置恢复为 `null` 并重新发布。空配置或格式校验失败时只显示发布页入口，页面不会在线探测下载地址。

## 云端部署

[云端部署指南（阿里云 ECS + RDS PostgreSQL）](docs/tech/cloud-deployment.md)

## 游客体验配置

配置好 AI 服务后，游客无需注册账号或填写自己的 API Key，就能体验 AI 对话、知识文档生成和费曼复述等功能。你可以按需开放这些功能，并设置每日用量上限。

**游客使用的 AI 服务默认关闭，开启后的调用费用由部署者承担。** 游客登录或注册后，系统只使用个人账号的服务配置。游客记录不会转入个人账号，建议在登录或注册前导出需要保留的知识文档和复述报告。

[游客体验配置指南](docs/tech/guest-experience.md)

## 可拔插的监控系统

项目可以在不接入云监控的情况下运行。需要排查线上问题时，可以按需为 Web、桌面端和后端分别启用阿里云监控。例如，当用户反馈「发出问题后很久才看到回复」时，可以结合客户端请求耗时和后端首段回复耗时，判断延迟发生在哪个环节。

**云监控默认关闭。** 启用总开关和对应客户端开关并配置有效的上报地址后，Web 和桌面端会自动按采样率发送诊断数据。开发者也可以独立使用 Mastra 查看 AI 对话和工作流的执行记录，数据保存在自己的 PostgreSQL 观测库中。

[监控配置与验证指南](docs/tech/monitoring.md)

## 技术文档

| 文档                                                | 主要内容                                                                         |
| --------------------------------------------------- | -------------------------------------------------------------------------------- |
| [项目架构设计](docs/tech/architecture.md)           | Web、桌面端与后端如何协作，如何处理对话、生成知识文档和评估费曼复述。            |
| [前后端 API 与界面一致性](docs/tech/consistency.md) | 前端如何从后端路由推导接口类型，如何通过主题变量和通用组件统一配色、字号与交互。 |
| [Web 性能优化](docs/tech/web-performance.md)        | 如何加快首屏加载和页面切换，优化长对话与图表渲染，并验证优化效果。               |
| [环境隔离](docs/tech/environment-isolation.md)      | 本地开发、本地自托管和云端部署如何隔离数据、配置与登录状态。                     |
| [云端部署](docs/tech/cloud-deployment.md)           | 如何在阿里云 ECS 和 RDS PostgreSQL 上部署应用、启用 HTTPS、更新和回退版本。      |
| [游客体验配置](docs/tech/guest-experience.md)       | 如何为游客配置模型、联网搜索和语音识别服务，设置每日额度并验证配置。             |
| [监控系统的实现与配置](docs/tech/monitoring.md)     | Mastra 观测与阿里云监控各自采集哪些数据，如何按需启用、验证和排查问题。          |

## 许可证

本项目采用 [MIT 许可证](LICENSE)。
