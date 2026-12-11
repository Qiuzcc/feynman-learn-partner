import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'

import { PageHeader } from '@/components/workspace/page-header'

describe('placeholder pages', () => {
  it('keeps the disclaimer as the default subtitle', () => {
    render(<PageHeader title="x" />)

    expect(screen.getByText('内容由大模型生成，请注意甄别')).toBeInTheDocument()
  })
})
