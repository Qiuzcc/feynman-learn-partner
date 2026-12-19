import { useState, type FormEvent } from 'react'
import { Button } from '@/components/ui/button'
import { updateName } from '@/features/auth/api'
import { useSession } from '@/features/auth/session-provider'
import { ChangePasswordDialog } from './change-password-dialog'

export function AccountSettings() {
  const { state, verify, signOut, isCurrent } = useSession()
  const [draft, setDraft] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState(false)
  if (state.kind !== 'ready') return null
  const { account, scope } = state
  const name = draft ?? account.name
  const disabled = saving || !name.trim() || name.trim() === account.name

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (disabled || !isCurrent(scope)) return
    setSaving(true)
    setError(false)
    try {
      await updateName(scope, name.trim())
      if (scope.signal.aborted) return
      setDraft(null)
      await verify()
    } catch {
      if (isCurrent(scope)) setError(true)
    } finally {
      setSaving(false)
    }
  }

  return (
    <section className="grid max-w-lg gap-6">
      <h2 className="font-semibold">账户设置</h2>
      <form
        className="grid gap-4 [&_input]:h-9 [&_input]:rounded-md [&_input]:border [&_input]:bg-background [&_input]:px-2"
        onSubmit={save}
      >
        <label className="grid gap-2">
          昵称
          <input
            required
            autoComplete="nickname"
            maxLength={24}
            value={name}
            disabled={saving}
            onChange={event => setDraft(event.target.value)}
          />
        </label>
        <label className="grid gap-2">
          邮箱
          <input
            type="email"
            value={account.email}
            readOnly
            className="text-muted-foreground"
          />
        </label>
        {error && (
          <p role="alert" className="text-destructive">
            昵称保存失败，请重试
          </p>
        )}
        <Button
          className="justify-self-start"
          type="submit"
          disabled={disabled}
        >
          保存
        </Button>
      </form>
      <div className="flex flex-wrap gap-3 border-t pt-5">
        <ChangePasswordDialog disabled={saving} />
        <Button variant="destructive" onClick={() => void signOut()}>
          退出登录
        </Button>
      </div>
    </section>
  )
}
