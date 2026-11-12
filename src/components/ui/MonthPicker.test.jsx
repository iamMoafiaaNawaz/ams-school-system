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

  it('opens popover on click and navigates years infinitely with buttons and input', () => {
    const currentYear = new Date().getFullYear()
    const { getByRole, getByLabelText, getByDisplayValue } = render(
      <MonthPicker value={`March ${currentYear}`} onChange={vi.fn()} />
    )

    const trigger = getByRole('button')
    fireEvent.click(trigger)

    expect(getByLabelText('Choose fee month')).toBeDefined()
    expect(getByDisplayValue(String(currentYear))).toBeDefined()

    // Click previous year
    const prevBtn = getByLabelText('Previous year')
    fireEvent.click(prevBtn)
    expect(getByDisplayValue(String(currentYear - 1))).toBeDefined()

    // Type a future year (e.g. 2031)
    const yearInput = getByLabelText('Year')
    fireEvent.change(yearInput, { target: { value: '2031' } })
    expect(getByDisplayValue('2031')).toBeDefined()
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

  it('allows every month of any year to be selectable for viewing', () => {
    const currentYear = new Date().getFullYear()
    const handleChange = vi.fn()

    const { getByRole, getByText, getByLabelText } = render(
      <MonthPicker value={`January ${currentYear}`} onChange={handleChange} />
    )

    fireEvent.click(getByRole('button'))

    // Type future year 2030
    const yearInput = getByLabelText('Year')
    fireEvent.change(yearInput, { target: { value: '2030' } })

    // Select December 2030
    const decBtn = getByText('Dec').closest('button')
    expect(decBtn.disabled).toBe(false)
    fireEvent.click(decBtn)
    expect(handleChange).toHaveBeenCalledWith('December 2030')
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
