import { Spinner } from '@/components/ui/feedback'
import { useLayoutEffect, useRef, useState, type FormEvent } from 'react'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from '@/components/ui/dialog'
import { ConversationApiError } from '@/lib/http/request'
import { readSession, registrationOpen, signIn, signUp } from './api'
import { useSession } from './session-provider'
import { PasswordField } from './password-field'

const maxNameLength = 24

export function AuthDialog({ cancel }: { cancel: () => void }) {
  const { verify, state, withIdentityChange } = useSession()
  const scope =
    state.kind === 'ready' && state.scope.kind === 'anonymous'
      ? state.scope
      : undefined
  const eligible = state.kind === 'signedOut' || !!scope
  const [mode, setMode] = useState<'login' | 'register' | 'paused'>('login')
  const register = mode === 'register'
  const [operation, setOperation] = useState<'check' | 'submit' | null>(null)
  const pending = operation !== null
  const submission = useRef<AbortController | null>(null)
  useLayoutEffect(() => () => submission.current?.abort(), [])
  const [error, setError] = useState('')
  const [email, setEmail] = useState('')
  const title = mode === 'login' ? '登录' : '注册'

  async function switchMode() {
    setError('')
    if (mode !== 'login') {
      setMode('login')
      return
    }
    const controller = new AbortController()
    submission.current = controller
    setOperation('check')
    try {
      const signal = AbortSignal.any([
        controller.signal,
        AbortSignal.timeout(5000),
      ])
      const open = await registrationOpen(signal)
      setMode(open ? 'register' : 'paused')
    } catch {
      setError('暂时无法获取注册状态，请稍后重试')
    } finally {
      setOperation(null)
      submission.current = null
    }
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (submission.current || !eligible) return
    const form = event.currentTarget
    const data = new FormData(form)
    const password = String(data.get('password'))
    if (register && password !== data.get('confirm'))
      return setError('两次输入的密码不一致')
    if (register && (password.length < 8 || password.length > 128))
      return setError('密码需为 8 至 128 个字符')
    submission.current = new AbortController()
    const signal = AbortSignal.any([
      submission.current.signal,
      AbortSignal.timeout(15_000),
    ])
    setOperation('submit')
    setError('')
    try {
      const submitted = await withIdentityChange(async () => {
        scope?.signal.throwIfAborted()
        // 弹窗打开后，另一标签可能已经建立会话。不要覆盖新身份。
        if (!scope && (await readSession(signal))) return
        signal.throwIfAborted()
        const address = email.trim()
        if (register) {
          const name =
            String(data.get('name') ?? '').trim() ||
            address.split('@')[0].slice(0, maxNameLength)
          await signUp(name, address, password, signal, scope)
        } else await signIn(address, password, signal, scope)
        signal.throwIfAborted()
        form.reset()
        setMode('login')
        return true
      }, signal)
      await verify(submitted ? 'login' : undefined)
      setError(register ? '注册成功，请登录' : '尚未建立会话，请重新登录')
    } catch (error) {
      if (
        scope &&
        (!(error instanceof ConversationApiError) || error.status === 409)
      )
        await verify()
      if (
        register &&
        error instanceof ConversationApiError &&
        error.code === 'EMAIL_PASSWORD_SIGN_UP_DISABLED'
      ) {
        setMode('paused')
        return
      }
      setError(
        register
          ? '注册失败，请检查信息后重试'
          : '登录失败，请检查邮箱和密码后重试',
      )
    } finally {
      setOperation(null)
      submission.current = null
    }
  }

  if (state.kind === 'checking' && !pending) return null

  return (
    <Dialog
      open
      onOpenChange={open => {
        if (!open && !submission.current) cancel()
      }}
    >
      <DialogContent className="p-6 pt-9" showCloseButton={!pending}>
        <DialogTitle className="sr-only">{title}</DialogTitle>
        {mode === 'paused' ? (
          <div className="grid gap-4">
            <p role="status">当前已暂停新用户注册，已有账号可正常登录。</p>
            <Button type="button" onClick={switchMode}>
              返回登录
            </Button>
          </div>
        ) : (
          <form onSubmit={submit}>
            <fieldset
              className="grid gap-4 [&_input]:h-9 [&_input]:w-full [&_input]:rounded-md [&_input]:border [&_input]:bg-background [&_input]:pl-2"
              disabled={pending || !eligible}
            >
              {register && (
                <label className="grid gap-2">
                  昵称
                  <input
                    name="name"
                    placeholder="选填，默认使用邮箱前缀"
                    maxLength={maxNameLength}
                    autoComplete="nickname"
                  />
                </label>
              )}
              <label className="grid gap-2">
                邮箱
                <input
                  type="email"
                  required
                  autoComplete="email"
                  value={email}
                  onChange={e => setEmail(e.target.value)}
                />
              </label>
              <PasswordField key={title} register={register} />
              {register && (
                <PasswordField register id="confirm" label="确认密码" />
              )}
              {error && (
                <p role="alert" className="text-destructive">
                  {error}
                </p>
              )}
              {scope && (
                <DialogDescription role="note" className="text-center">
                  登录后，游客记录将无法再次访问
                </DialogDescription>
              )}
              <Button type="submit" aria-busy={operation === 'submit'}>
                {operation === 'submit' ? (
                  <>
                    <Spinner />
                    {title}中…
                  </>
                ) : (
                  title
                )}
              </Button>
              <div className="text-center text-muted-foreground">
                {register ? '已有账户？' : '还没有账户？'}
                <Button type="button" variant="link" onClick={switchMode}>
                  {operation === 'check' ? (
                    <>
                      <Spinner />
                      检查注册状态…
                    </>
                  ) : register ? (
                    '立即登录'
                  ) : (
                    '立即注册'
                  )}
                </Button>
              </div>
            </fieldset>
          </form>
        )}
      </DialogContent>
    </Dialog>
  )
}
