import { readFileSync } from 'node:fs'
import { describe, expect, it, vi } from 'vitest'
import { guardSelectWheel, sanitizeNumberInput } from './inputBehavior.js'

describe('shared input behavior', () => {
  it('keeps only whole-number digits for integer fields', () => {
    expect(sanitizeNumberInput('Rs. -1,250.75')).toBe('125075')
    expect(sanitizeNumberInput('')).toBe('')
  })

  it('allows one decimal point and removes other characters', () => {
    expect(sanitizeNumberInput('-12.5.7abc', true)).toBe('12.57')
    expect(sanitizeNumberInput('.75', true)).toBe('.75')
    expect(sanitizeNumberInput('12.', true)).toBe('12.')
  })

  it('uses text inputs instead of native number input types throughout the app', () => {
    const appSource = readFileSync(new URL('../App.jsx', import.meta.url), 'utf8')
    const numberFieldSource = readFileSync(new URL('../NumberField.jsx', import.meta.url), 'utf8')
    expect(appSource).not.toMatch(/type=["']number["']/)
    expect(numberFieldSource).toContain('type="text"')
  })

  it('prevents select wheel changes while delegating page scrolling', () => {
    const select = {}
    const event = {
      target: { closest: (selector) => selector === 'select' ? select : null },
      deltaX: 0,
      deltaY: 120,
      preventDefault: vi.fn(),
    }
    const scrollPage = vi.fn()

    expect(guardSelectWheel(event, scrollPage)).toBe(true)
    expect(event.preventDefault).toHaveBeenCalledOnce()
    expect(scrollPage).toHaveBeenCalledWith(select, 0, 120)
  })

  it('does not intercept wheel events outside selects', () => {
    const event = { target: { closest: () => null }, preventDefault: vi.fn() }
    expect(guardSelectWheel(event, vi.fn())).toBe(false)
    expect(event.preventDefault).not.toHaveBeenCalled()
  })
})
