import { it, expect } from 'vitest'
import { aiLabels } from './ai-policy'
it('keeps useful model names and replaces credentials before aggregation', () => {
  for (const name of ['qwen-plus', 'vendor/chat-v2:free', 'v1.5@latest']) {
    expect(aiLabels({ modelName: name })).toEqual({ modelName: name })
  }
  for (const name of [
    'key=private',
    'model?api_key=secret',
    'sk-1234567890abcdef',
    'https://example.org?key=foo',
    'user:pass@host/model',
  ]) {
    expect(aiLabels({ modelName: name, 'gen_ai.request.model': name })).toEqual(
      { modelName: 'unknown', 'gen_ai.request.model': 'unknown' },
    )
  }
})
it('protects user-configured provider names while retaining localized labels', () => {
  expect(aiLabels({ 'gen_ai.provider.name': '自建网关.chat' })).toEqual({
    'gen_ai.provider.name': '自建网关.chat',
  })
  expect(aiLabels({ 'gen_ai.provider.name': 'https://key:pw@host' })).toEqual({
    'gen_ai.provider.name': 'unknown',
  })
})
