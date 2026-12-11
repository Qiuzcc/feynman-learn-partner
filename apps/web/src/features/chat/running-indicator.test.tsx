import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'

import { RunningIndicator } from './running-indicator'

describe('RunningIndicator', () => {
  it('exposes an accessible running status', () => {
    render(<RunningIndicator />)
    expect(screen.getByRole('img', { name: '运行中' })).toBeInTheDocument()
  })

  it('renders three animated bars at a fixed size', () => {
    const { container } = render(<RunningIndicator />)
    const svg = container.querySelector('svg')
    expect(svg).toHaveAttribute('width', '16')
    expect(svg).toHaveAttribute('height', '16')
    expect(svg?.querySelectorAll('.running-indicator-bar')).toHaveLength(3)
  })
})
