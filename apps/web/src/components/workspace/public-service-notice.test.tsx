import { render, screen, fireEvent } from '@testing-library/react'
import { it, expect, vi } from 'vitest'
import { PublicServiceNotice } from './public-service-notice'
it('受阻后按服务与范围提示，临时异常不引导登录', () => {
  const onLogin = vi.fn(),
    onRetryOffline = vi.fn()
  const props = { onLogin, onRetryOffline, registrationOpen: false }
  const issue = {
    error: 'limit',
    service: 'model',
    scope: 'user',
    code: 'public_quota_exhausted',
  } as const
  const { rerender } = render(<PublicServiceNotice {...props} issue={issue} />)
  expect(screen.getByText('今日免费模型额度已用完')).toBeVisible()
  fireEvent.click(screen.getByText('登录'))
  expect(onLogin).toHaveBeenCalledOnce()
  rerender(
    <PublicServiceNotice
      {...props}
      issue={{ ...issue, service: 'search', scope: 'global' }}
    />,
  )
  fireEvent.click(screen.getByText('改用普通对话'))
  expect(onRetryOffline).toHaveBeenCalledOnce()
  expect(screen.getByText('今日公共服务额度已用完')).toBeVisible()
  rerender(
    <PublicServiceNotice
      {...props}
      issue={{ ...issue, code: 'rate_limited' }}
    />,
  )
  expect(screen.queryByText('登录')).toBeNull()
})
