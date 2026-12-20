import { expect, it, vi } from 'vitest'
import { welcomeSuggestions } from './context.routes'
import { InvalidOutput, parseOutput } from '../openapi'
it('建议返回非字符串时拒绝输出且不记录建议内容', () => {
  const log = vi.spyOn(console, 'error').mockImplementation(() => {})
  try {
    expect(() =>
      parseOutput(
        welcomeSuggestions.responses[200].content['application/json'].schema,
        { suggestions: [42, 'private'] },
        welcomeSuggestions.operationId,
        200,
      ),
    ).toThrow(InvalidOutput)
    expect(JSON.stringify(log.mock.calls)).not.toContain('private')
  } finally {
    log.mockRestore()
  }
})
