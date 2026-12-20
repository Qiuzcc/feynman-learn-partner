import { ShieldCheck, UserRound } from 'lucide-react'
import {
  SettingsPage,
  SettingsCard,
  SettingsField,
  SettingsFormActions,
  SettingsFeedback,
  settingsControlClass,
} from '../settings-ui'
import { useState, type FormEvent } from 'react'
import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import { updateName } from '@/features/auth/api'
import { useSession } from '@/features/auth/session-provider'
import { ChangePasswordDialog } from './change-password-dialog'

export function AccountSettings() {
  const { state, verify, signOut, isCurrent } = useSession()
  const [draft, setDraft] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const [result, setResult] = useState<'saved' | 'error' | null>(null)
  if (state.kind !== 'ready') return null
  const { account, scope } = state
  const name = draft ?? account.name
  const disabled = saving || !name.trim() || name.trim() === account.name

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (disabled || !isCurrent(scope)) return
    setSaving(true)
    setResult(null)
    try {
      await updateName(scope, name.trim())
      if (scope.signal.aborted) return
      setDraft(null)
      await verify()
      if (isCurrent(scope)) setResult('saved')
    } catch {
      if (isCurrent(scope)) setResult('error')
    } finally {
      setSaving(false)
    }
  }

  const dirty = name !== account.name
  function edit(value: string | null) {
    setDraft(value)
    setResult(null)
  }
  return (
    <SettingsPage title="账户设置" description="管理个人资料与账户安全。">
      <SettingsCard
        title={
          <>
            <span className="grid size-8 place-items-center rounded-lg bg-primary-soft text-primary">
              <UserRound aria-hidden className="size-[18px]" />
            </span>
            个人资料
          </>
        }
      >
        <form onSubmit={save}>
          <div className="grid gap-4">
            <SettingsField id="nickname" label="昵称">
              <input
                id="nickname"
                className={settingsControlClass}
                required
                autoComplete="nickname"
                maxLength={24}
                value={name}
                disabled={saving}
                onChange={e => edit(e.target.value)}
              />
            </SettingsField>
            <SettingsField id="email" label="邮箱">
              <input
                id="email"
                type="email"
                readOnly
                value={account.email}
                className={cn(
                  settingsControlClass,
                  'bg-muted/40 text-muted-foreground',
                )}
              />
            </SettingsField>
          </div>
          <SettingsFormActions
            saving={saving}
            dirty={dirty}
            disabled={disabled}
            onCancel={() => edit(null)}
            feedback={
              <SettingsFeedback
                error={result === 'error' ? '昵称保存失败，请重试' : null}
                success={result === 'saved' ? '昵称已保存' : null}
                hint={dirty ? '有未保存的更改' : undefined}
              />
            }
          />
        </form>
      </SettingsCard>
      <SettingsCard
        title={
          <>
            <span className="grid size-8 place-items-center rounded-lg bg-primary-soft text-primary">
              <ShieldCheck aria-hidden className="size-[18px]" />
            </span>
            账户安全
          </>
        }
      >
        <div className="flex flex-wrap items-center justify-between gap-3 pb-4">
          登录密码
          <ChangePasswordDialog disabled={saving} />
        </div>
        <div className="flex flex-wrap items-center justify-between gap-3 border-t pt-4">
          退出当前账户
          <Button
            variant="destructive"
            size="lg"
            type="button"
            onClick={() => void signOut()}
          >
            退出登录
          </Button>
        </div>
      </SettingsCard>
    </SettingsPage>
  )
}
