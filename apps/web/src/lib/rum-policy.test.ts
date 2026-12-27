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
import { projector } from './rum-policy'
it('rotates desktop wire identity when the renderer workspace changes', () => {
  const cfg = {
    deploymentMode: 'dev',
    endpoint:
      'https://fixture.log.aliyuncs.com/rum/web/v2?workspace=w&service_id=x@y',
    release: 'desktop-1234567890abcdef',
  } as const
  const project = projector(
    cfg,
    location.origin,
    new AbortController().signal,
    'electron',
  )
  const send = (epoch: string) =>
    project({
      events: [
        {
          event_type: 'exception',
          message: 'react.client_error',
          properties: { epoch, release: 'renderer-1234567890abcdef' },
        },
      ],
    })
  const first = crypto.randomUUID()
  const a = send(first)
  expect(a?.session.id).toBe(send(first)?.session.id)
  expect(a?.session.id).not.toBe(send(crypto.randomUUID())?.session.id)
  expect(a?.app.version).toBe('renderer-1234567890abcdef')
  expect(JSON.stringify(a)).not.toContain(first)
})
it('录音事件双层投影只保留诊断白名单', () => {
  const raw = {
    event_type: 'custom',
    type: 'retelling',
    name: 'retelling.recording',
    properties: {
      operation_id: crypto.randomUUID(),
      display: 'not_received',
      permissionBefore: 'unknown',
      permissionAfter: 'denied',
      failureReason: 'permission_denied',
      errorRendered: true,
      sentFrames: 2,
      device: 'PRIVATE_TEST_SENTINEL',
      text: 'PRIVATE_TEST_SENTINEL',
    },
  }
  const safe = projectEvent(projectEvent(raw))
  expect(safe).toMatchObject({
    properties: {
      display: 'not_received',
      sentFrames: 2,
      permissionAfter: 'denied',
      failureReason: 'permission_denied',
      errorRendered: true,
    },
  })
  expect(JSON.stringify(safe)).not.toContain('PRIVATE_TEST_SENTINEL')
})

it('录音错误只允许固定分类和布尔渲染标志', () => {
  const event = projectEvent({
    event_type: 'custom',
    type: 'retelling',
    name: 'retelling.recording',
    properties: {
      display: 'not_received',
      failureReason: 'PRIVATE',
      errorRendered: 'PRIVATE',
    },
  })
  expect(JSON.stringify(event)).not.toContain('PRIVATE')
})
