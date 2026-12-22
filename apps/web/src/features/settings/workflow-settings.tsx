import { platformModelName } from './models/model-options'
import { useState } from 'react'
import { Link } from '@tanstack/react-router'
import { FileText, ListTree } from 'lucide-react'
import type { ReasoningLevel } from '@feynman-learn-partner/contracts'
import type {
  ModelEntry,
  WorkflowModels,
  WorkflowStageModel,
} from '@/lib/http/rpc-types'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import { reasoningLabels } from '@/lib/reasoning-labels'
import {
  defaultReasoningLevel,
  supportsReasoning,
} from './models/model-options'
import {
  SettingsPage,
  SettingsCard,
  SettingsFeedback,
  SettingsFormActions,
  SettingsSelect,
} from './settings-ui'
import { useSettingsForm } from './models/use-model-options'

const modes = [
  ['follow', '跟随会话', '沿用当前会话的模型和思考强度。'],
  ['custom', '单独设置', '分别为大纲和正文选择模型和思考强度。'],
] as const
const stages = [
  ['outline', '生成大纲', ListTree],
  ['document', '生成正文', FileText],
] as const
const grid =
  'grid gap-3 @min-[430px]:grid-cols-[minmax(0,1.6fr)_minmax(130px,1fr)] @min-[620px]:grid-cols-[150px_minmax(0,1.6fr)_minmax(130px,1fr)] @min-[620px]:items-center @min-[620px]:gap-[18px]'
type Custom = Extract<WorkflowModels, { mode: 'custom' }>
const empty: Custom = {
  mode: 'custom',
  outline: { modelEntryId: '' },
  document: { modelEntryId: '' },
}

function sameModels(a: WorkflowModels, b: WorkflowModels) {
  if (a.mode === 'follow' || b.mode === 'follow') return a.mode === b.mode
  return stages.every(
    ([key]) =>
      a[key].modelEntryId === b[key].modelEntryId &&
      a[key].reasoningLevel === b[key].reasoningLevel,
  )
}

function StageRow({
  stage,
  models,
  value,
  onChange,
}: {
  stage: (typeof stages)[number]
  models: ModelEntry[]
  value: WorkflowStageModel
  onChange: (next: WorkflowStageModel) => void
}) {
  const [, title, Icon] = stage
  const model = models.find(item => item.id === value.modelEntryId)
  const unsupported = model && !supportsReasoning(model)
  const modelName = platformModelName
  return (
    <div className={grid} role="group" aria-label={title}>
      <h3 className="flex items-center gap-2 font-medium @min-[430px]:col-span-2 @min-[620px]:col-span-1">
        <Icon className="text-muted-foreground size-[18px]" aria-hidden />
        {title}
      </h3>
      <label className="relative grid min-w-0 gap-1.5">
        <span className="text-muted-foreground text-meta @min-[620px]:hidden">
          模型
        </span>
        <SettingsSelect
          aria-label={title + '模型'}
          className={model ? undefined : 'text-muted-foreground'}
          title={model && modelName(model)}
          value={model?.id ?? ''}
          required
          onChange={e => {
            const modelEntryId = e.target.value
            const selected = models.find(item => item.id === modelEntryId)
            const reasoningLevel = selected && defaultReasoningLevel(selected)
            onChange({
              modelEntryId,
              ...(reasoningLevel && { reasoningLevel }),
            })
          }}
        >
          <option value="">请选择模型</option>
          {models.map(item => (
            <option key={item.id} value={item.id} className="text-foreground">
              {modelName(item)}
              {models.some(
                other =>
                  other.id !== item.id && modelName(other) === modelName(item),
              )
                ? ' · ' + item.providerName + ' · ' + item.modelId
                : ''}
            </option>
          ))}
        </SettingsSelect>
      </label>
      {unsupported ? (
        <p className="text-meta text-muted-foreground">
          此模型不支持调节思考强度
        </p>
      ) : (
        <label className="relative grid min-w-0 gap-1.5">
          <span className="text-muted-foreground text-meta @min-[620px]:hidden">
            思考强度
          </span>
          <SettingsSelect
            aria-label={title + '思考强度'}

            disabled={!model}
            value={value.reasoningLevel ?? ''}
            required
            onChange={e =>
              onChange({
                ...value,
                reasoningLevel: e.target.value as ReasoningLevel,
              })
            }
          >
            {!model && <option value="">请先选择模型</option>}
            {model?.reasoningLevels.map(level => (
              <option key={level} value={level}>
                {reasoningLabels[level]}
              </option>
            ))}
          </SettingsSelect>
        </label>
      )}
    </div>
  )
}

export function WorkflowSettings() {
  const form = useSettingsForm()
  const { settings, loading, loadError } = form
  const [mode, setMode] = useState<WorkflowModels['mode']>()
  const [changes, setChanges] = useState<Custom>()
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [success, setSuccess] = useState(false)
  const saved = settings?.workflowModels ?? { mode: 'follow' }
  const custom = changes ?? (saved.mode === 'custom' ? saved : empty)
  const draft: WorkflowModels =
    (mode ?? saved.mode) === 'custom' ? custom : { mode: 'follow' }
  const models =
    settings?.models.filter(model => model.status === 'connected') ?? []
  const dirty = !sameModels(draft, saved)
  const incomplete =
    draft.mode === 'custom' &&
    stages.some(([key]) => {
      const entry = models.find(model => model.id === draft[key].modelEntryId)
      const level = draft[key].reasoningLevel
      return (
        !entry ||
        (supportsReasoning(entry) &&
          (!level || !entry.reasoningLevels.includes(level)))
      )
    })

  function feedback() {
    if (!dirty) return ''
    if (draft.mode === 'follow') return '保存后将清除大纲和正文的单独设置。'
    if (incomplete && models.length) return '请为大纲和正文都选择模型。'
    return '有未保存的更改'
  }

  function clearFeedback() {
    setSuccess(false)
    setError('')
  }

  function reset() {
    setMode(undefined)
    setChanges(undefined)
    clearFeedback()
  }

  function reload() {
    reset()
    form.reload()
  }

  async function save() {
    if (!dirty || incomplete || saving || form.conflict) return
    setSaving(true)
    clearFeedback()
    try {
      await form.save(version => form.api.saveWorkflowModels(version, draft))
      reset()
      setSuccess(true)
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : '保存失败，请重试')
    } finally {
      setSaving(false)
    }
  }

  return (
    <SettingsPage
      ready={!loading && !loadError && !!settings}
      title="工作流"
      description="设置仅对新任务生效，不影响进行中的任务。"
    >
      <SettingsCard>
        {loading ? (
          <p role="status" className="text-meta text-muted-foreground">
            加载中…
          </p>
        ) : loadError ? (
          <div
            role="alert"
            className="flex items-center gap-3 text-meta text-destructive"
          >
            {loadError}
            <Button variant="outline" onClick={reload}>
              重试
            </Button>
          </div>
        ) : (
          <form
            onSubmit={e => {
              e.preventDefault()
              void save()
            }}
          >
            <fieldset disabled={saving || form.conflict} className="min-w-0">
              <legend className="flex items-center gap-2.5 text-body font-semibold">
                <span className="flex size-8 items-center justify-center rounded-lg bg-primary-soft text-primary">
                  <FileText className="size-[18px]" aria-hidden />
                </span>
                知识文档生成
              </legend>
              <div className="mt-4 grid gap-3 @min-[620px]:grid-cols-2 @min-[620px]:gap-4">
                {modes.map(([id, name, description]) => {
                  const selected = draft.mode === id
                  return (
                    <label
                      key={id}
                      className={cn(
                        'flex cursor-pointer gap-3 rounded-lg border px-4 py-3.5 transition-colors has-focus-visible:ring-2 has-focus-visible:ring-ring has-focus-visible:ring-offset-2',
                        selected
                          ? 'border-primary bg-primary-soft/45'
                          : 'hover:border-muted-foreground',
                      )}
                    >
                      <input
                        type="radio"
                        name="mode"
                        value={id}
                        aria-label={name}
                        checked={selected}
                        className="mt-[3px] size-[18px] shrink-0 appearance-none rounded-full border border-muted-foreground/60 checked:border-[5px] checked:border-primary focus:outline-none"
                        onChange={() => {
                          setMode(id)
                          clearFeedback()
                        }}
                      />
                      <span>
                        <span
                          className={cn(
                            'font-medium',
                            selected && 'text-primary',
                          )}
                        >
                          {name}
                        </span>
                        <span className="mt-1 block text-meta text-muted-foreground">
                          {description}
                        </span>
                      </span>
                    </label>
                  )
                })}
              </div>
              {draft.mode === 'custom' &&
                (models.length === 0 ? (
                  <p className="mt-5 text-meta text-muted-foreground">
                    暂无已连接的模型，请先在
                    <Link
                      className="text-primary underline"
                      to="/settings/models"
                    >
                      模型管理
                    </Link>
                    中配置。
                  </p>
                ) : (
                  <div className="mt-4 grid gap-4">
                    <div
                      aria-hidden
                      className={cn(
                        grid,
                        '-mb-2 hidden text-meta text-muted-foreground @min-[620px]:grid',
                      )}
                    >
                      <span>生成阶段</span>
                      <span>模型</span>
                      <span>思考强度</span>
                    </div>
                    {stages.map(stage => (
                      <StageRow
                        key={stage[0]}
                        stage={stage}
                        models={models}
                        value={custom[stage[0]]}
                        onChange={next => {
                          setChanges({ ...custom, [stage[0]]: next })
                          clearFeedback()
                        }}
                      />
                    ))}
                  </div>
                ))}
            </fieldset>
            <SettingsFormActions
              dirty={dirty}
              saving={saving}
              disabled={!dirty || incomplete}
              onCancel={reset}
              onReload={form.conflict ? reload : undefined}
              feedback={
                <SettingsFeedback
                  error={error}
                  success={success ? '工作流设置已保存' : null}
                  hint={feedback()}
                />
              }
            />
          </form>
        )}
      </SettingsCard>
    </SettingsPage>
  )
}
