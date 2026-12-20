# 设置二级页视觉统一实现计划

> **面向代理式工作者：** 使用 superpowers:executing-plans 在当前工作区按 Inline Execution 逐任务实现，使用复选框跟踪。

**目标**　七页共享内容边界与视觉层级，表单在卡片右下提交，列表在右上新增，外观即时生效。

**架构**　在现有 features/settings 内组合无业务状态的展示组件。页面继续持有草稿、版本与提交策略，现有路由、工作区和共享 UI 接口保持不变。

**技术栈**　仓库锁定的 pnpm 11.28.5、TypeScript、React、Tailwind CSS、现有 Button / Dialog、Vitest、Testing Library。

**规格**　[设置二级页视觉统一设计](../specs/2026-12-20-settings-visual-consistency-design.md)。先读规格及 [Web 开发约定](../../../apps/web/AGENTS.md)、[架构](../../../apps/web/ARCHITECTURE.md)。

## 执行记录

七项实现与复核已完成。按最终确认的分批方式，任务 1、2 合并为 `4cbb22b`，任务 3、7 合并为 `9249b94`，任务 4、5、6 合并为 `ac6ad08`。设计、计划和原型单独归档。依据项目 TDD 规范，单元测试覆盖行为，视觉值通过浏览器验证。

- 仓库测试通过 1,113 项（Agent 245、Web 842、Desktop 26），Web 类型检查、依赖检查与构建通过。Lint 无错误，已有一处会话提供器 Hook 警告，构建有分块大小提示。
- Chromium 加载 Web 生产构建，拦截接口返回模拟数据。检查了七页在六档内容宽度下的大字号、深色布局，以及浅色桌面交互、390px 窄屏、弹窗和冲突恢复。修复长模型 ID 反馈溢出，使用 256 个连续字符复测成功与失败反馈均未超出 390px 面板。未连接真实服务商，未启动 Electron 客户端。

## 全局约束

- 以下路径相对于 `apps/web/src/features/settings/`，命令在仓库根目录执行。提交按执行记录分组，每批仅暂存对应任务的文件。开始前记下 `git rev-parse HEAD` 和 `git status --short`，保留无关修改。
- L2。页面 → 本功能的展示组件 → 现有 UI、图标和 cn。禁止展示组件反向导入页面、调用业务 Hook 或持有请求。沿用 settings → auth、Scope、useSettingsForm 和独立语音版本。无新增包、跨功能关系或 L3 例外。不改路由树、全局样式、通用 DialogFooter、服务端及契约。
- 复用 SettingsLayout 外边距（桌面 42px / 34px、窄屏 p-7）。内容居中最大 880px，@container 以内容宽度为准。页头间隔 4px / 24px，卡距 16px，卡片内边距 16px，≥620px 为 24px。普通控件 h-9，字段间隔 16px，标签距控件 6px。底栏 mt-6 border-t pt-4，按钮 gap-2、size="lg"，次前主后，右对齐。<430px 反馈独占上一行。
- 除非另有说明，任务使用 Task 1 的 SettingsPage / SettingsCard / SettingsActions，提交统一「保存设置」「保存中…」，次按钮「取消更改」。页面传入已配置的 Button，非提交操作 type="button"。无结果时不渲染空提示。保留原有作用域、可访问名称、业务校验及加载重试。冲突恢复与例外以规格逐页约定为准。
- 沿用现有测试夹具。测试片段放在对应测试的渲染或操作之后，沿用文件内 helper，补齐所需导入。先取得预期红灯，排除环境和夹具错误。每项绿灯后执行 `pnpm --filter web typecheck` 与 `git diff --check`，预期均退出 0。

## 审查重点

1. 会话没有有效默认模型但列表非空，直接保存预选值仍可用（Task 2）。
2. 已配置搜索密钥且输入为空，仍能重验，旧密钥不会回显（Task 4）。
3. 语音切换后取消，原服务草稿保留，焦点返回当前服务（Task 5）。
4. 版本冲突或身份切换，旧请求不会被重放，旧提示不进入新工作区（Task 4、5、6）。
5. 长提示叠加窄内容区和大字号，操作组可换行且提交入口始终可达（Task 1、7）。

---

## 文件分工

| 任务 | 创建或修改 | 对应测试 |
| --- | --- | --- |
| 1 | 新建 `settings-ui.tsx` 集中页面、卡片、底栏与控件样式，修改 `workflow-settings.tsx` 接入 | 新建 `settings-ui.test.tsx`，修改 `workflow-settings.test.tsx` |
| 2 | `settings-ui.tsx` 增加普通字段，`conversation-settings.tsx` 处理有效差异 | `conversation-settings.test.tsx` |
| 3 | `account/account-settings.tsx` 拆卡，`account/change-password-dialog.tsx` 调整局部按钮 | `account/account-settings.test.tsx` |
| 4 | `settings-ui.tsx` 增加状态标签，`web-search-settings.tsx` 分离记录与反馈 | `web-search-settings.test.tsx` |
| 5 | `speech-settings.tsx` 迁移展开区及反馈 | `speech-settings.test.tsx` |
| 6 | `models/model-settings.tsx` 列表与编辑，`models/add-model-dialog.tsx` 新增弹窗 | 修改 `models/model-settings.test.tsx`，回归 `models/add-model-dialog.test.tsx`、`versioned-settings.test.tsx` |
| 7 | `appearance-settings.tsx` 迁移即时生效模板 | 修改 `appearance-settings.test.tsx`、`settings-layout.test.tsx`，全局验收 |

### Task 1：共享布局与工作流基准页

**文件**　新建 `settings-ui.tsx`、`settings-ui.test.tsx`，修改 `workflow-settings.tsx` 和 `workflow-settings.test.tsx`。

**接口**　从 settings-ui 导出以下组件（返回 ReactElement，内容槽类型为 ReactNode）及样式常量。后续任务按需使用，页面通过相对路径引入。

```tsx
type PageProps = { title: string; description: ReactNode; action?: ReactNode; children: ReactNode }
type CardProps = { title?: ReactNode; aside?: ReactNode; children: ReactNode }
type ActionsProps = { feedback?: ReactNode; secondary?: ReactNode; primary: ReactNode }
// SettingsPage(props: PageProps), SettingsCard(props: CardProps), SettingsActions(props: ActionsProps)
// settingsControlClass: string, settingsSelectClass: string, settingsCardPadding: string
```

- [x] **1. 写失败测试。** 新文件渲染带「工作流」标题、长错误、取消及提交的表单，测试「长反馈与操作分组，取消不提交」。下例 submit 是阻止默认提交的 vi.fn，feedback 由调用方传入 role="alert" 节点。工作流测试在选「单独设置」后断言同一底栏内有不完整提示与禁用保存。

```tsx
const footer = screen.getByRole('button', { name: '保存设置' }).closest('footer')!
expect(footer).toHaveClass('flex-wrap', 'justify-end', 'border-t')
expect(within(footer).getAllByRole('button').map(b => b.textContent)).toEqual(['取消更改', '保存设置'])
await user.click(within(footer).getByRole('button', { name: '取消更改' }))
expect(submit).not.toHaveBeenCalled()
// workflow-settings.test.tsx
expect(within(save().closest('footer')!).getByRole('status')).toHaveTextContent('请为大纲和正文都选择模型。')
expect(combo('生成大纲模型')).toHaveClass('h-9')
```

- [x] **2. 确认红灯。** `pnpm --filter web test settings-ui workflow-settings`，新组件缺失，旧选择器高度不符。
- [x] **3. 实现布局。** SettingsPage 统一 @container、标题说明和可换行的右侧入口，正文 grid gap-4。SettingsCard 用 rounded-xl border bg-card 和 settingsCardPadding，可选 h2 与右侧 aside。SettingsActions 渲染 footer，反馈容器 min-w-0、可断长词、mr-auto、basis-full、@min-[430px]:basis-auto，按钮组 flex-wrap justify-end。按规格实现控件类，select 复用原生选择与装饰 ChevronDown，图标居中且不拦截点击。
- [x] **4. 接入工作流。** 保留 form、fieldset、图标 legend、两阶段网格和模式选择，避免额外 h2。移除旧 38px 和独立卡片边距。沿用 sameModels、incomplete、feedback、reset 与 reload，错误用 alert，成功或提示用 status，提交中清旧反馈。保留冲突禁用和重新加载。
- [x] **5. 验证。** 重跑步骤 2 及 `pnpm --filter web check:deps`，均通过。确认切回跟随时先提示清除影响，取消仍能恢复两阶段。
- [x] **6. 提交。** 已纳入 `4cbb22b`。

### Task 2：会话配置与字段规范

**文件**　修改 `settings-ui.tsx`、`conversation-settings.tsx`、`conversation-settings.test.tsx`。

**接口**　导出 `SettingsField(props: { id: string; label: string; hint?: ReactNode; children: ReactNode }): ReactElement`，显式 htmlFor 关联子控件，说明在 label 之外。在会话页内增加 `sameDraft(a: Draft, b: Draft): boolean`，复用 draftFromSettings、settingsSelectClass 和 Task 1 三组件。

- [x] **1. 写失败测试。** 「有效默认值改回后禁用保存」使用 snapshot；「无有效默认模型仍可直接确认」用 null 和已离线 id 两种夹具，保留无可选模型时禁用测试。原成功用例先改强度再保存，mock 返回对应更新后的快照；「恢复默认」改查「取消更改」。

```tsx
const save = screen.getByRole('button', { name: '保存设置' })
expect(save).toBeDisabled()
await user.selectOptions(screen.getByLabelText('思考强度'), 'max')
expect(screen.getByRole('status')).toHaveTextContent('有未保存的更改')
await user.selectOptions(screen.getByLabelText('思考强度'), 'high')
expect(save).toBeDisabled()
// 回退夹具，等待默认模型加载后
expect(screen.getByRole('status')).toHaveTextContent('保存后将设为默认模型')
await user.click(screen.getByRole('button', { name: '保存设置' }))
expect(apiMocks.saveConversationDefaults).toHaveBeenCalledWith(7, {
  modelEntryId: 'reasoning', reasoningLevel: 'high', contextUsageLimit: 200_000,
})
```

- [x] **2. 确认红灯。** `pnpm --filter web test conversation-settings`，旧页未禁用初始保存，缺少提示和新次按钮。
- [x] **3. 迁移字段。** SettingsField 采用 grid gap-1.5 和 text-body font-medium 标签。以三个唯一 id 关联原生 select，保留强度与上限的条件显示、选项过滤、原帮助及空模型引导。字段间 gap-4，底栏放在字段网格外。
- [x] **4. 统一状态。** 比较规范化后的模型 id、可用强度与上限，隐藏字段统一成 undefined / null。edited 表示相对初始展示值的变化，fallback 表示有当前可用模型且已保存 id 不在已连接列表中。提交和按钮共用条件 `!!selectedModel && (edited || fallback) && !saving && !form.conflict`。仅 edited 时可撤销，撤销 setDraft(null)，清除结果。所有字段变更均清旧成功及普通错误。冲突时保留错误，重新加载替代撤销。成功展示「会话配置已保存」。
- [x] **5. 验证。** 重跑步骤 2，预期全部通过，确认 128K 模型提交 null 上限且不传不支持的强度。
- [x] **6. 提交。** 已纳入 `4cbb22b`。

### Task 3：账户资料与安全操作分区

**文件**　修改 `account/account-settings.tsx`、`account/change-password-dialog.tsx`、`account/account-settings.test.tsx`。

**接口**　使用 Task 1 三组件、settingsControlClass 及 Task 2 的 SettingsField。保持 AccountSettings、ChangePasswordDialog、updateName 和 useSession 对外签名。

- [x] **1. 写失败测试。** 原昵称操作改用 click('保存设置')。增加「撤销昵称不写入，安全操作在表单外」，成功用例检查刷新后的 Server name 与成功提示，失败仍保留输入。

```tsx
const { write } = await setup()
expect(screen.getByRole('heading', { level: 1, name: '账户设置' })).toBeInTheDocument()
expect(screen.getByRole('heading', { name: '账户安全' })).toBeInTheDocument()
expect(screen.getByRole('button', { name: '退出登录' }).closest('form')).toBeNull()
input('昵称', nextName)
click('取消更改')
expect(screen.getByLabelText('昵称')).toHaveValue('Original')
expect(write).not.toHaveBeenCalled()
```

- [x] **2. 确认红灯。** `pnpm --filter web test account-settings`，缺少新标题与操作。
- [x] **3. 实现资料卡。** 增加「管理个人资料与账户安全。」和「个人资料」，保留 form、只读邮箱和昵称 24 字限制。原输入不同即可撤销，trim 后非空且不同才保存。取消仅清本地草稿及反馈。更新并 verify 后仅在原 Scope 仍有效时提示「昵称已保存」，保持失败提示与输入。
- [x] **4. 实现安全卡。** 表单外两行「登录密码」「退出当前账户」，分别右置 outline 修改密码与 destructive 退出登录。调整触发器和 DialogFooter 按钮为 lg，保留密码输入、取消清理和身份检查。
- [x] **5. 验证。** 重跑步骤 2，预期包括密码错误、取消、退出和只提交昵称的测试全通过。
- [x] **6. 提交。** 已纳入 `9249b94`。

### Task 4：Web Search 与连接状态标签

**文件**　修改 `settings-ui.tsx`、`web-search-settings.tsx`、`web-search-settings.test.tsx`。

**接口**　导出 `SettingsStatus(props: { tone: 'positive' | 'neutral' | 'negative'; children: ReactNode }): ReactElement`。使用 SettingsField、settingsControlClass 和 Task 1 三组件。保留 `form.api.saveWebSearch(version, { apiKey })`。

- [x] **1. 写失败测试。** 原「保存」改查「保存设置」。保留已配置空串提交版本 7、刷新时间与状态、未配置空值禁用的测试。新增「取消清空并遮挡密钥」「冲突后只允许显式重载」。后者从 @/lib/http/request 导入 ConversationApiError。

```tsx
// 输入 search-key 并点击显示之后
await user.click(screen.getByRole('button', { name: '取消更改' }))
expect(key).toHaveValue('')
expect(key).toHaveAttribute('type', 'password')
expect(apiMocks.saveWebSearch).not.toHaveBeenCalled()
// 独立冲突用例，已输入新 key
apiMocks.saveWebSearch.mockRejectedValueOnce(new ConversationApiError('conflict', 409))
await user.click(screen.getByRole('button', { name: '保存设置' }))
const reload = await screen.findByRole('button', { name: '重新加载' })
expect(screen.getByRole('button', { name: '保存设置' })).toBeDisabled()
expect(apiMocks.getSettings).toHaveBeenCalledTimes(1)
await user.click(reload)
await waitFor(() => expect(apiMocks.getSettings).toHaveBeenCalledTimes(2))
expect(apiMocks.saveWebSearch).toHaveBeenCalledTimes(1)
```

- [x] **2. 确认红灯。** `pnpm --filter web test web-search-settings`，撤销及新保存入口缺失。
- [x] **3. 实现状态与记录。** SettingsStatus 使用非实时 span、rounded-full、text-meta，positive 沿用语音页 emerald 深浅色，neutral 用 muted，negative 用 destructive。DeepSeek 卡片按 configured 和 status 显示「未配置」「未测试」「连接正常」「连接失败」，保留时间与 lastError。密钥显隐按钮放在关联输入旁，保留 aria-label。
- [x] **4. 接入底栏。** 提交函数和按钮都拦截 saving、conflict 或未配置且 trim 后为空。已有密钥且留空时保留空串请求，显示「留空将使用已有密钥重新测试连接」。有输入允许撤销，取消、重载和成功清空并遮挡。成功显示「连接验证通过，设置已保存」，失败保留输入，输入变化清旧反馈，冲突只提供手动重载和禁用的主按钮。
- [x] **5. 验证。** 重跑步骤 2，全部通过。核实重新测试未回填密钥，静态记录不占用 role="status"。
- [x] **6. 提交。** 已纳入 `ac6ad08`。

### Task 5：语音服务商卡片与局部反馈

**文件**　修改 `speech-settings.tsx`、`speech-settings.test.tsx`。

**接口**　使用 SettingsPage、settingsCardPadding、settingsControlClass、SettingsActions 和 Task 4 的 SettingsStatus。内部 ProviderCard、ProviderForm 逐层传递 `success?: string` 和 `onClearSuccess: () => void`。保留 SaveSpeech、Draft 与现有 onCancel 可选契约。

- [x] **1. 写失败测试。** 扩展「查看另一家取消」与「百炼配置成功」两个用例。新增「已配置的非当前服务无修改可直接切换」，以 server(snapshot('ws-old', true)) 起步，点击 volcOption()。

```tsx
// 原服务是火山，正在查看百炼
await user.click(within(ali()).getByRole('button', { name: '取消更改' }))
expect(volcOption()).toHaveFocus()
expect(key(volc())).toHaveValue('volc-draft')
// 百炼成功用例
expect(await within(ali()).findByRole('status')).toHaveTextContent('连接验证通过，语音识别设置已保存。')
// 独立切换用例
expect(save(volc())).toHaveAccessibleName('切换使用')
expect(save(volc())).toBeEnabled()
expect(active()).toBe('bailian')
```

- [x] **2. 确认红灯。** `pnpm --filter web test speech-settings`，旧取消文案不符，成功消息在表单外。
- [x] **3. 迁移卡片。** 保留动态说明、单选 fieldset 与选中边框，服务商卡间 gap-4，头部和展开区复用内边距，避免双层边框。用 SettingsStatus 区分「当前使用」和「已配置」，未配置保留原字段提示。将百炼说明和开通链接移至字段区域，保留 id、链接及关联属性。
- [x] **4. 移动反馈。** SettingsActions 放在表单字段网格之后。保留现有 disabled、验证中文案、「保存修改」「切换使用」「保存并使用」分支。仅 current 存在且非 active 时传 outline「取消更改」，沿用 cancel 清理和回焦。成功消息仅传给新 active 的展开表单，修改或切换后清除。失败沿用 verificationMessage、speech-save-error 与 aria-invalid。409 仍重载并在列表层提示，保留 Scope 取消检查。
- [x] **5. 验证。** 重跑步骤 2，所有测试通过，包含重试、重复提交、冲突、草稿隔离及登出清理。
- [x] **6. 提交。** 已纳入 `ac6ad08`。

### Task 6：模型管理列表与弹窗

**文件**　修改 `models/model-settings.tsx`、`models/add-model-dialog.tsx` 和 `models/model-settings.test.tsx`。只读回归 `models/add-model-dialog.test.tsx` 及 `versioned-settings.test.tsx`。

**接口**　使用 SettingsPage 的 action、SettingsCard 的 title / aside、SettingsStatus 和 settingsControlClass。保持 ModelSettings、AddModelDialog 及现有 API 原签名，不引入页级提交。

- [x] **1. 写失败测试。** 增加「行状态随快照显示且不新增保存栏」，在原 describe 内测试三种状态。保留空列表唯一添加入口及行操作的可访问名称。

```tsx
it.each([['connected', '连接正常'], ['untested', '未测试'], ['error', '连接失败']] as const)(
  '行状态 %s 显示 %s', async (status, label) => {
    apiMocks.getSettings.mockResolvedValue({ ...snapshot, models: [{ ...snapshot.models[0]!, status }] })
    render(<ModelSettings />, { wrapper: withWorkspaceScope() })
    const row = await screen.findByRole('listitem')
    expect(row).toHaveTextContent(label)
    expect(screen.getByRole('button', { name: '测试连接 gpt-5' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: '保存设置' })).not.toBeInTheDocument()
  },
)
```

- [x] **2. 确认红灯。** `pnpm --filter web test model-settings add-model-dialog versioned-settings`，原列表缺少状态标签。
- [x] **3. 迁移列表。** 右上仅一个 lg「添加模型」，卡片标题「已添加的模型」与数量并排。保留骨架、空说明、重试。状态置于模型信息旁，长名称可截断，图标组右对齐并可整体换行。保留能力摘要、删除保护及原因、连接测试结果和错误恢复。
- [x] **4. 对齐弹窗。** 复用普通输入样式，保持复合选择器、密码显隐与校验。新增及编辑 DialogFooter 的取消、恢复用 outline，主次文字按钮用 lg，原「保存模型」「保存」和关闭确认不变。保留编辑空密钥省略及版本 0 请求。
- [x] **5. 验证。** 重跑步骤 2，所有测试通过，包含 identity_changed、Scope 切换及显式冲突恢复。
- [x] **6. 提交。** 已纳入 `ac6ad08`。

### Task 7：外观即时保存与七页验收

**文件**　修改 `appearance-settings.tsx`、`appearance-settings.test.tsx`、`settings-layout.test.tsx`。只读核对 `settings-layout.tsx`、`settings-tabs.tsx` 与前六项差异。

**接口**　使用 SettingsPage 和 SettingsCard。保留 useFontSize、FONT_SIZE_STORAGE_KEY 和原单选组。无 SettingsActions。

- [x] **1. 写失败测试。** 增加「字号位于卡片内且仍命名单选组」，扩展路由测试的直接打开参数表，补入 /settings/account 和 /settings/speech。对每个已登录页面限定在 tabpanel 中检查内容标题，沿用现有 renderWithRouter 夹具并从 Testing Library 导入 within。

```tsx
// 外观测试，在 FontSizeProvider 内渲染
expect(screen.getByRole('heading', { level: 2, name: '字号' })).toBeInTheDocument()
expect(screen.getByRole('group', { name: '字号' })).toBeInTheDocument()
expect(screen.getAllByRole('radio')).toHaveLength(3)
expect(screen.queryByRole('button', { name: '保存设置' })).not.toBeInTheDocument()
// 路由参数表的每一行
const panel = within(await screen.findByRole('tabpanel'))
expect(await panel.findByRole('heading', { level: 1, name: title })).toBeInTheDocument()
expect(panel.getAllByRole('heading', { level: 1 })).toHaveLength(1)
```

- [x] **2. 确认红灯。** `pnpm --filter web test appearance-settings settings-layout`，现有 legend 缺少卡片内的二级标题。
- [x] **3. 迁移外观。** 用 SettingsCard 的 title 传入带 id 的「字号」文本，内部无边框 fieldset 通过 aria-labelledby 关联该 id。保留小、标准、大和即时反馈，统一选中边框与 focus-visible，不增加提交入口。
- [x] **4. 验证自动检查。** 重跑步骤 2 和以下命令，均退出 0，记录实际结果。构建不应产生需提交的路由或依赖变更。

```bash
pnpm --filter web test src/features/settings
pnpm --filter web check:deps
pnpm --filter web typecheck
pnpm --filter web lint
pnpm --filter web test
pnpm --filter web build
```

- [x] **5. 浏览器验收。** 使用现有开发环境或从根目录运行 `pnpm dev`，用测试账户打开 /settings/account。以内容容器实际宽度检查下表，记录环境、观察结果和未覆盖项。不要用真实密钥制作截图。

| 场景 | 通过标准 |
| --- | --- |
| 880px，依次切七个标签 | 标题左缘、首卡上下起点和卡片边缘一致（说明换行除外）。账户两卡独立。表单提交右下，新增右上，外观无底栏 |
| 620 / 619px，展开侧栏 | 内边距 24 / 16px，工作流阶段列转换无重叠，语音帮助链接不挤占操作组 |
| 430 / 429 / 320px，长错误、大字号 | 低于 430px 反馈先占整行，主操作靠右可达，无页面横向溢出，弹窗窄屏可操作 |
| 深浅主题、键盘和慢请求 | 可辨选中、禁用、成功和错误，Tab 顺序正确，取消不提交，提交中无重复写入，弹窗关闭回焦 |
| 登录与游客，正常、空、失败和重载 | 游客可用外观，其他页沿用登录引导。用测试夹具覆盖不可稳定制造的异常，分开记录实机和自动化证据 |

- [x] **6. 复核与提交。** 已纳入 `9249b94`。
