# 本地监控调试实现计划

> **面向代理式工作者：** 使用 superpowers:executing-plans 在当前工作区内联执行。

**目标：** 让开发者在两端终端区分采集、发送和 HTTP 结果。

**架构：** 沿用各自的监控生命周期，分别订阅 Node HTTP 和 Undici 诊断通道。无新增依赖。

**技术栈：** TypeScript、Electron、Node.js、Vitest。

**规格：** docs/superpowers/specs/2026-12-24-telemetry-debug-design.md

## 全局约束

仅开发环境显式启用。禁止输出原始请求、错误、地址和身份信息。不得改变采样、授权、业务请求或发送方式。

## 审查重点

检查关闭与非开发模式静默、未授权、无关请求、失败脱敏和监听清理。

### Task 1：桌面对话的本地采集和上报日志

- [x] 在 scripts/telemetry-env.test.mjs、apps/agent/src/observability/bootstrap.test.ts、apps/desktop/electron/telemetry.test.ts 验证环境隔离、初始化、网络事件和清理，确认现有实现缺少输出。
- [x] 修改 scripts/telemetry-env.mjs、后端 bootstrap.ts、arms.ts、signals.ts 与桌面 main.ts、telemetry.ts，分别在现有目录新增调试适配器。以 TELEMETRY_DEBUG=true 控制，保留原有接口默认行为。
- [x] 更新 .env.example 和 docs/tech/monitoring.md，说明日志边界和验证方式。
- [x] 运行 node --test scripts/telemetry-env.test.mjs、pnpm --filter agent test src/observability、pnpm --filter desktop test 和两端 typecheck。用隔离的 SDK 请求验证，避免触发真实云端写入。
