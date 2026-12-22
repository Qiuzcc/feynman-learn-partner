# ECS 发布与本地验证实现计划

> 使用 Superpowers executing-plans 在当前工作区内联执行。

**目标** 在 Mac 上验证面向阿里云 ECS 和独立 PostgreSQL 的部署，不发布。

**架构** 复用现有 Dockerfile、Caddy 和 HTTPS 覆盖文件。独立的 Compose 读取服务器配置，SSH 仅传镜像和发布文件。本地测试用一次性 PostgreSQL 模拟外部 RDS。

**技术栈** Bash、Node.js、Docker Buildx、Compose、PostgreSQL 17。

**规格** 本次确认的部署方案。Mac 构建 linux/amd64，通过 SSH 发布到 /opt/feynman，保留按版本回退应用的能力。相较服务器构建，这样节约 ECS 内存。相较镜像仓库，这样无需额外服务。

## 全局约束

仅本地验证，不触发远端发布、真实迁移或 DNS 修改。生产密钥留在 ECS，不读取开发或自托管文件。默认回环访问、关闭注册与观测，显式切换 HTTPS。回退不回滚数据库。

## 审查重点

- 环境串用时忽略外部导出的同名变量。
- 配置缺失时在迁移前停止。
- 迁移失败时不切换应用。
- 默认回环端口，HTTPS 模式只发布 80 和 443。
- 回退使用已加载的镜像，不执行旧版本迁移。

### Task 1：独立发布入口与本机验收

**文件** 新增 compose.production.yaml、docker/production/{deploy.sh,release.sh,.env.example,production.test.mjs,smoke.test.mjs}，更新 package.json、README.md。

**接口** 通过 pnpm run deploy 调用 Bash，分离构建、上传、迁移与发布。服务器按版本使用固定 Compose 项目名，回退时显式指定版本。复用 docker/selfhost 下的构建、代理及测试工具。

- [x] 先运行 node --test docker/production/production.test.mjs，确认缺少生产入口时失败。
- [x] 实现独立 Compose、脚本和凭据配置说明，复测缺失配置、版本选择和失败路径。
- [x] 在本地构建三份 amd64 镜像，使用临时密码与隔离网络，验证实际迁移、会话、注册开关及清理。
- [x] 核对已有自托管测试、Git 差异和 DNS，保留当前指令的未提交改动。
