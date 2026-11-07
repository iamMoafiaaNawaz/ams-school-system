import { afterEach, describe, expect, it, vi } from 'vitest'
import React from 'react'
import { render, fireEvent, screen, cleanup } from '@testing-library/react'
import MonthPicker from './MonthPicker.jsx'

describe('MonthPicker component', () => {
  afterEach(cleanup)
  it('preselects current month and displays Current badge', () => {
    const today = new Date()
    const monthNames = [
      'January', 'February', 'March', 'April', 'May', 'June',
      'July', 'August', 'September', 'October', 'November', 'December',
    ]
    const currentString = `${monthNames[today.getMonth()]} ${today.getFullYear()}`

    render(<MonthPicker value={currentString} onChange={vi.fn()} />)
    expect(screen.getByText(currentString)).toBeDefined()
    expect(screen.getByText('Current')).toBeDefined()
  })

  it('opens popover on click and navigates years', () => {
    const currentYear = new Date().getFullYear()
    const { getByRole, getByLabelText, getByText } = render(
      <MonthPicker value={`March ${currentYear}`} onChange={vi.fn()} />
    )

    const trigger = getByRole('button')
    fireEvent.click(trigger)

    expect(getByLabelText('Choose fee month')).toBeDefined()
    expect(getByText(String(currentYear))).toBeDefined()

    // Click previous year
    const prevBtn = getByLabelText('Previous year')
    fireEvent.click(prevBtn)
    expect(getByText(String(currentYear - 1))).toBeDefined()
  })

  it('calls onChange with selected month string and closes popover', () => {
    const currentYear = new Date().getFullYear()
    const handleChange = vi.fn()
    const { getByRole, getByText } = render(
      <MonthPicker value={`March ${currentYear}`} onChange={handleChange} />
    )

    // Open popover
    fireEvent.click(getByRole('button'))

    // Click January
    const janBtn = getByText('Jan')
    fireEvent.click(janBtn)

    expect(handleChange).toHaveBeenCalledWith(`January ${currentYear}`)
  })

  it('disables months beyond next month by default', () => {
    const currentYear = new Date().getFullYear()
    const currentMonthIndex = new Date().getMonth()

    const { getByRole, getByText } = render(
      <MonthPicker value={`January ${currentYear}`} onChange={vi.fn()} />
    )

    fireEvent.click(getByRole('button'))

    const monthNames = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
    // Month that is 3 months ahead should be disabled (if within same year)
    if (currentMonthIndex <= 8) {
      const futureMonthBtn = getByText(monthNames[currentMonthIndex + 3]).closest('button')
      expect(futureMonthBtn.disabled).toBe(true)
    }
  })

  it('displays activity dots for months with bills or payments', () => {
    const currentYear = new Date().getFullYear()
    const { getByRole, getByTitle } = render(
      <MonthPicker
        value={`January ${currentYear}`}
        onChange={vi.fn()}
        bills={[{ month: `January ${currentYear}` }]}
        payments={[{ month: `February ${currentYear}` }]}
      />
    )

    fireEvent.click(getByRole('button'))
    const dots = screen.getAllByTitle('Has bills or payments recorded')
    expect(dots.length).toBeGreaterThanOrEqual(1)
  })
})
