import { it, expect, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import { ApiKeyField } from './api-key-field'
it('套餐密钥提示仅用于百炼', () => {
  const props = {
    service: 'models' as const,
    onChange: vi.fn(),
    value: '  sk-sp-example',
  }
  const { rerender } = render(<ApiKeyField {...props} provider="bailian" />)
  expect(screen.getByLabelText('API Key')).toHaveAccessibleDescription(
    /这是百炼套餐密钥/,
  )
  rerender(<ApiKeyField {...props} provider="bailian" value="standard" />)
  expect(screen.getByLabelText('API Key')).toHaveAccessibleDescription(
    /百炼标准/,
  )
  rerender(<ApiKeyField {...props} provider="volcengine" />)
  expect(screen.getByLabelText('API Key')).toHaveAccessibleDescription(
    /方舟标准/,
  )
})
