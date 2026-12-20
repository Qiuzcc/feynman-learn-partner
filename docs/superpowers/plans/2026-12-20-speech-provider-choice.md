# 语音服务商单选展开实现计划

**目标**　落实[交互原型 A](../prototypes/speech-provider-choice.html)，首次配置时让用户知道只需选择一家。

**架构与技术栈**　React 设置页按现有预设渲染原生单选项。页面控制展开项，服务端返回的 `active` 决定实际使用的服务。用 Vitest 和 Playwright 验证。

**规格**　[费曼复述设计](../specs/2026-12-20-feynman-retelling-design.md)

## 全局约束

仅调整设置页，沿用原有 API、工作区隔离和版本检查。草稿仅存于页面内存。此次不接入本地识别。

## 审查重点

首次进入无默认选择。键盘切换与点击行为一致。切换查看时保留输入并重新遮挡密钥。取消只清理对应草稿。请求失败或版本冲突时以服务端状态为准。

### Task 1：单选展开和切换确认

- [x] 在 `apps/web/src/features/settings/speech-settings.test.tsx` 覆盖上述行为，确认现有双表单无法通过。
- [x] 在同目录 `speech-settings.tsx` 实现单选展开、取消、保存和当前使用状态，更新 `docs/operations/retelling.md`。
- [x] 更新 `apps/web/scripts/retelling.browser.mjs` 的选择操作。运行设置页测试、Web 类型及依赖检查和复述浏览器测试。
