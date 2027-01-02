import { Spinner } from '@/components/ui/feedback'
import { useState, type FormEvent } from 'react'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog'
import { changePassword } from '@/features/auth/api'
import { PasswordField } from '@/features/auth/password-field'
import { useSession } from '@/features/auth/session-provider'

export function ChangePasswordDialog({ disabled }: { disabled: boolean }) {
  const { state, verify, isCurrent } = useSession()
  const [open, setOpen] = useState(false)
  const [pending, setPending] = useState(false)
  const [error, setError] = useState('')

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (pending || state.kind !== 'ready' || !isCurrent(state.scope)) return
    const form = event.currentTarget
    const data = new FormData(form)
    const password = String(data.get('newPassword'))
    if (password !== data.get('confirm'))
      return setError('两次输入的密码不一致')
    if (password.length < 8 || password.length > 128)
      return setError('密码需为 8 至 128 个字符')
    setPending(true)
    setError('')
    try {
      await changePassword(
        state.scope,
        String(data.get('currentPassword')),
        password,
      )
      form.reset()
      setOpen(false)
      if (!state.scope.signal.aborted) await verify()
    } catch {
      if (isCurrent(state.scope)) setError('修改失败，请检查当前密码后重试')
    } finally {
      setPending(false)
    }
  }

  return (
    <Dialog
      open={open}
      onOpenChange={value => {
        if (pending) return
        setOpen(value)
        setError('')
      }}
    >
      <DialogTrigger
        disabled={disabled}
        render={<Button size="lg" type="button" variant="outline" />}
      >
        修改密码
      </DialogTrigger>
      <DialogContent showCloseButton={!pending}>
        <DialogTitle>修改密码</DialogTitle>
        <DialogDescription>
          修改成功后，其他设备将退出登录，本次登录保留。
        </DialogDescription>
        <form onSubmit={submit}>
          <fieldset
            disabled={pending}
            className="grid gap-4 [&_input]:h-9 [&_input]:w-full [&_input]:rounded-md [&_input]:border [&_input]:bg-background [&_input]:pl-2"
          >
            <PasswordField
              register={false}
              id="currentPassword"
              label="当前密码"
            />
            <PasswordField register id="newPassword" label="新密码" />
            <PasswordField register id="confirm" label="确认新密码" />
            {error && (
              <p role="alert" className="text-destructive">
                {error}
              </p>
            )}
            <DialogFooter>
              <DialogClose
                render={<Button size="lg" type="button" variant="outline" />}
              >
                取消
              </DialogClose>
              <Button size="lg" type="submit">
                {pending ? (
                  <>
                    <Spinner />
                    修改中…
                  </>
                ) : (
                  '确认修改'
                )}
              </Button>
            </DialogFooter>
          </fieldset>
        </form>
      </DialogContent>
    </Dialog>
  )
}
