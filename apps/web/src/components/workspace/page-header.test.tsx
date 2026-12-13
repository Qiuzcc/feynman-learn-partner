import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'

import { PageHeader } from './page-header'

describe('PageHeader', () => {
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
