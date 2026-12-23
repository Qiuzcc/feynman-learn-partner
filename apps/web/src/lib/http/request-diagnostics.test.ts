import { it, expect } from 'vitest'
import { readRequestId, throwApiError } from './request'
import { diagnosticText } from '../telemetry'
it('only accepts response UUID, keeps it through HTTP failures', async () => {
  const id = '2c37c25c-4909-4f76-b19b-410e1f814ddb'
  const response = new Response('PRIVATE_TEST_SENTINEL', {
    status: 500,
    headers: { 'x-request-id': id },
  })
  expect(readRequestId(response)).toBe(id)
  await expect(throwApiError(response)).rejects.toMatchObject({ requestId: id })
  expect(
    readRequestId(
      new Response(null, {
        headers: { 'x-request-id': 'PRIVATE_TEST_SENTINEL' },
      }),
    ),
  ).toBeUndefined()
  expect(diagnosticText({ time: 0, requestId: 'PRIVATE_TEST_SENTINEL' })).toBe(
    '1970-01-01T00:00:00.000Z unknown',
  )
})
