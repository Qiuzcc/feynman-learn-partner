import { it, expect } from 'vitest'
import { classifyPublicIssue } from './public-issue'
it('projects safe quota and busy failures only', () => {
  for (const scope of ['user', 'global']) {
    expect(
      classifyPublicIssue({
        service: 'model',
        error: 'secret',
        code: 'public_quota_exhausted',
        scope,
      }),
    ).toEqual({
      service: 'model',
      code: 'public_quota_exhausted',
      scope,
      outcome: 'rejected',
    })
  }
  expect(
    classifyPublicIssue({
      service: 'speech',
      error: '',
      code: 'public_service_busy',
    })?.outcome,
  ).toBe('failed')
  expect(classifyPublicIssue({ service: 'private' })).toBeNull()
})
