# Desktop 安装包 CI/CD 设计

## 方案

采用用户选定的 GitHub Actions 三平台构建和标签发布。macOS Apple Silicon、macOS Intel、Windows x64 在各自系统上打包，使用原生工具生成两个 DMG 和一个 NSIS EXE。单机交叉构建会增加平台工具依赖。沿用未签名配置，保留本机 macOS 打包入口。

## 行为与边界

- 手动运行只上传 Actions Artifacts。推送 `desktop-vX.Y.Z` 标签时校验版本与 `apps/desktop/package.json` 一致，三项构建全部成功后才创建对应 GitHub Release。文件名包含版本、平台和架构。
- 使用仓库变量 `VITE_BACKEND_BASE_URL` 指定服务地址，未配置则失败。默认关闭遥测，无需生产密钥。仅发布任务可写仓库内容。排除源码映射和解包目录。
- 复用现有 Web 和 Electron 构建逻辑，修正 Windows 命令兼容性。使用锁文件、桌面端类型检查与测试、产物检查，记录触发和首次配置步骤。
- 仅交付仓库配置，不推送、打标签、发布或修改仓库远端设置。暂不增加 Linux、签名、公证、自动更新或官网链接变更。
