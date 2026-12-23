import { expect, it } from 'vitest'
import { allowRequest, projectEvent } from './rum-policy'
it('limits tracing to exact origin and public business routes', () => {
  const origin = 'https://test.invalid'
  expect(allowRequest('/chat/personalAssistant', origin)).toBe(true)
  for (const path of [
    '/api/auth',
    '/api/settings',
    '/%2e/chat/personalAssistant',
    '/chat/personalAssistant?token=x',
    origin + '.evil/chat/personalAssistant',
    origin + ':82/chat/personalAssistant',
  ])
    expect(allowRequest(path, origin)).toBe(false)
})
it('rebuilds event and drops unknown types', () => {
  const secret = 'PRIVATE_TEST_SENTINEL'
  expect(projectEvent({ event_type: 'action', name: secret })).toBeNull()
  const e = projectEvent({
    event_type: 'exception',
    message: 'react.client_error',
    properties: { email: secret },
    cause: secret,
    stack: secret,
    view: { url: secret },
  })
  expect(e).toMatchObject({ message: 'react.client_error' })
  expect(JSON.stringify(e)).not.toContain(secret)
})
