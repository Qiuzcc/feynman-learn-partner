import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, expect, it, vi } from 'vitest'
import { withWorkspaceScope } from '@/test/workspace-scope'
import { renderWithProbeRouter } from '@/test/router'
import type { WorkflowModels } from '@/lib/http/rpc-types'
import type { SettingsView } from './api'
import { WorkflowSettings } from './workflow-settings'

const api = vi.hoisted(() => ({
  getSettings: vi.fn(),
  saveWorkflowModels: vi.fn(),
}))
vi.mock('./api', () => ({ settingsApi: () => api }))

const base = {
  connectionId: 'c',
  providerId: 'deepseek',
  providerName: 'DeepSeek',
  baseUrl: 'https://example.org',
  status: 'connected',
} as const
const settings: SettingsView = {
  version: 7,
  connections: [],
  searchSettings: { active: null, providers: [] },
  speechSettings: { active: null, version: 0, providers: [] },
  reusableConnections: [],
  providerPresets: [],
  models: [
    { ...base, id: 'a', modelId: 'A', reasoningLevels: ['high', 'max'] },
    {
      ...base,
      id: 'b',
      modelId: 'B',
      defaultReasoningLevel: 'high',
      reasoningLevels: ['none', 'high'],
    },
    {
      ...base,
      id: 'c',
      modelId: 'C',
      providerId: 'custom',
      reasoningLevels: [],
    },
    { ...base, id: 'd', modelId: 'D', status: 'error', reasoningLevels: [] },
  ],
  webSearch: {
    provider: 'deepseek',
    apiKeyConfigured: false,
    status: 'untested',
  },
  conversationDefaults: {
    modelEntryId: 'a',
    reasoningLevel: 'high',
    contextUsageLimit: null,
  },
  workflowModels: { mode: 'follow' },
}
const custom: WorkflowModels = {
  mode: 'custom',
  outline: { modelEntryId: 'a', reasoningLevel: 'max' },
  document: { modelEntryId: 'b', reasoningLevel: 'high' },
}

beforeEach(() => {
  vi.resetAllMocks()
  api.getSettings.mockResolvedValue(settings)
  api.saveWorkflowModels.mockImplementation(
    async (version, workflowModels) => ({
      ...settings,
      version: version + 1,
      workflowModels,
    }),
  )
})

const combo = (name: string) => screen.getByRole('combobox', { name })
const save = () => screen.getByRole('button', { name: '保存设置' })
const changeMode = (name: string) => screen.findByRole('radio', { name })

it('opens AI services for a custom workflow without connected models', async () => {
  const user = userEvent.setup()
  api.getSettings.mockResolvedValue({ ...settings, models: [] })
  const Workspace = withWorkspaceScope()
  const { router } = await renderWithProbeRouter(
    <Workspace>
      <WorkflowSettings />
    </Workspace>,
  )
  await user.click(await changeMode('单独设置'))
  await user.click(screen.getByRole('link'))
  expect(router.state.location.pathname).toBe('/settings/ai-services')
})

it('requires both stages and clears custom settings only on save', async () => {
  const user = userEvent.setup()
  render(<WorkflowSettings />, { wrapper: withWorkspaceScope() })
  expect(await changeMode('跟随会话')).toBeChecked()
  expect(screen.queryAllByRole('combobox')).toHaveLength(0)
  await user.click(await changeMode('单独设置'))
  expect(save()).toBeDisabled()
  expect(screen.getByRole('status')).not.toBeEmptyDOMElement()
  expect(within(combo('生成大纲模型')).getAllByRole('option')).toHaveLength(4)
  await user.selectOptions(combo('生成大纲模型'), 'a')
  await user.selectOptions(combo('生成大纲思考强度'), 'max')
  expect(save()).toBeDisabled()
  await user.selectOptions(combo('生成正文模型'), 'b')
  expect(combo('生成正文思考强度')).toHaveValue('high')
  await user.click(save())
  await waitFor(() =>
    expect(api.saveWorkflowModels).toHaveBeenCalledWith(7, custom),
  )
  await user.click(await changeMode('跟随会话'))
  await user.click(screen.getByRole('button', { name: '取消更改' }))
  expect(combo('生成大纲思考强度')).toHaveValue('max')
  await user.click(await changeMode('跟随会话'))
  await user.click(save())
  await waitFor(() =>
    expect(api.saveWorkflowModels).toHaveBeenCalledWith(8, { mode: 'follow' }),
  )
  await user.click(await changeMode('单独设置'))
  expect(combo('生成正文模型')).toHaveValue('')
})

it('resets changed model levels, permits the same model twice and omits unsupported levels', async () => {
  const user = userEvent.setup()
  api.getSettings.mockResolvedValue({ ...settings, workflowModels: custom })
  render(<WorkflowSettings />, { wrapper: withWorkspaceScope() })
  expect(await changeMode('单独设置')).toBeChecked()
  await user.selectOptions(combo('生成大纲模型'), 'b')
  expect(combo('生成大纲思考强度')).toHaveValue('high')
  expect(save()).toBeEnabled()
  await user.selectOptions(combo('生成正文思考强度'), 'none')
  await user.selectOptions(combo('生成大纲模型'), 'c')
  expect(
    screen.queryByRole('combobox', { name: '生成大纲思考强度' }),
  ).toBeNull()
  await user.click(save())
  expect(api.saveWorkflowModels).toHaveBeenCalledWith(7, {
    mode: 'custom',
    outline: { modelEntryId: 'c' },
    document: { modelEntryId: 'b', reasoningLevel: 'none' },
  })
})
