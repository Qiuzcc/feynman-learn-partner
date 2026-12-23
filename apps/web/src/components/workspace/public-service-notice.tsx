import type { PublicServiceIssue } from '@feynman-learn-partner/contracts'
import { Info } from 'lucide-react'
import { Button } from '@/components/ui/button'

export function PublicServiceNotice({
  issue,
  onLogin,
  onRetryOffline,
  registrationOpen,
}: {
  issue: PublicServiceIssue
  onLogin: () => void
  registrationOpen: boolean
  onRetryOffline?: () => void
}) {
  const busy =
    issue.code === 'rate_limited' || issue.code === 'public_service_busy'
  const retry = issue.service === 'search' ? onRetryOffline : undefined
  const title = busy
    ? '服务繁忙，请稍后重试'
    : issue.code === 'public_service_unavailable'
      ? '当前暂未提供此项免费体验'
      : issue.scope === 'global'
        ? '今日公共服务额度已用完'
        : {
            model: '今日免费模型额度已用完',
            speech: '今日免费录音时长已用完',
            search: '今日免费搜索额度已用完',
          }[issue.service]
  return (
    <div
      role="alert"
      className="@container rounded-xl bg-[#fff7e9] text-meta text-[#9a5317] dark:bg-[#382e20] dark:text-[#f6c883]"
    >
      <div className="grid grid-cols-[auto_1fr] items-center gap-x-3 px-4 py-3.5 @min-[530px]:grid-cols-[auto_1fr_auto]">
        <Info
          aria-hidden
          className="mt-0.5 hidden size-[1.125rem] self-start @min-[530px]:block"
        />
        <div className="col-span-2 @min-[530px]:col-span-1">
          <p className="font-semibold">{title}</p>
          {!busy && (
            <p className="mt-0.5 text-caption leading-5 text-foreground">
              {retry
                ? '你可以继续普通对话，或登录后配置自己的搜索服务。'
                : '登录后可使用自己配置的服务。'}
            </p>
          )}
        </div>
        {retry && (
          <Button
            size="sm"
            variant="link"
            className="mt-1 justify-self-start px-0 @min-[530px]:col-start-2"
            onClick={retry}
          >
            改用普通对话
          </Button>
        )}
        {!busy && (
          <Button
            size="sm"
            variant="link"
            className="mt-1 justify-self-start px-0 @min-[530px]:col-start-3 @min-[530px]:row-start-1 @min-[530px]:row-span-2 @min-[530px]:mt-0 @min-[530px]:px-2"
            onClick={onLogin}
          >
            {registrationOpen ? '登录 / 注册' : '登录'}
          </Button>
        )}
      </div>
    </div>
  )
}
