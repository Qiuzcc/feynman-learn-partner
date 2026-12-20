import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'

import { ContextBreakdown, formatTokenCount } from './context-breakdown.aui'

describe('ContextBreakdown', () => {
  it('renders one meter with the rounded usage percentage', () => {
    render(<ContextBreakdown used={57} limit={100} />)

    const meter = screen.getByRole('meter')
    expect(meter).toHaveAttribute('aria-valuemin', '0')
    expect(meter).toHaveAttribute('aria-valuemax', '100')
    expect(meter).toHaveAttribute('aria-valuenow', '57')
    expect(screen.getAllByRole('meter')).toHaveLength(1)
    expect(screen.queryByRole('list')).not.toBeInTheDocument()
  })

  it('distinguishes small nonzero usage from an empty window', () => {
    render(<ContextBreakdown used={10} limit={200_000} />)
    const value = Number(
      screen.getByRole('meter').getAttribute('aria-valuenow'),
    )
    expect(value).toBeGreaterThan(0)
    expect(value).toBeLessThan(1)
  })

  it('treats a zero limit as zero usage', () => {
    render(<ContextBreakdown used={10} limit={0} />)

    expect(screen.getByRole('meter')).toHaveAttribute('aria-valuenow', '0')
  })

  it('shows usage and remaining tokens', () => {
    render(<ContextBreakdown used={3_420} limit={6_000} />)

    expect(screen.getByText('3.4K / 6K')).toBeInTheDocument()
    expect(screen.getByText('剩余 2.6K')).toBeInTheDocument()
  })

  it('hides the remaining line when the limit is unknown', () => {
    render(<ContextBreakdown used={10} limit={0} />)

    expect(screen.queryByText(/剩余/)).not.toBeInTheDocument()
  })
})

describe('formatTokenCount', () => {
  it.each([
    [0, '0'],
    [999, '999'],
    [1_800, '1.8K'],
    [128_000, '128K'],
    [1_000_000, '1M'],
  ])('formats %i as %s', (value, expected) => {
    expect(formatTokenCount(value)).toBe(expected)
  })
})
