import { render, screen, within } from '@testing-library/react'
import { describe, expect, it } from 'vitest'

import { PageHeader } from './page-header'

describe('PageHeader', () => {
  it('shows the conversation title and the generated-content disclaimer', () => {
    render(<PageHeader title="Mastra workflow 编排记录" />)

    const header = screen.getByTestId('page-header')
    expect(
      within(header).getByText('Mastra workflow 编排记录'),
    ).toBeInTheDocument()
    expect(
      within(header).getByText('内容由大模型生成，请注意甄别'),
    ).toBeInTheDocument()
  })

  it('renders the leading and trailing slots', () => {
    render(
      <PageHeader
        title="标题"
        leading={<button type="button">左侧开关</button>}
        trailing={<button type="button">右侧开关</button>}
      />,
    )

    expect(screen.getByRole('button', { name: '左侧开关' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: '右侧开关' })).toBeInTheDocument()
  })
})
