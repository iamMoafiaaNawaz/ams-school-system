import { useEffect, useState } from 'react'
import { sanitizeNumberInput } from './lib/inputBehavior.js'

export default function NumberField({ allowDecimal = false, onChange, value, defaultValue, ...props }) {
  const [displayValue, setDisplayValue] = useState(String(value ?? defaultValue ?? ''))
  const controlled = value !== undefined

  useEffect(() => {
    if (controlled) setDisplayValue(String(value ?? ''))
  }, [controlled, value])

  const handleChange = (event) => {
    const value = sanitizeNumberInput(event.currentTarget.value, allowDecimal)
    event.currentTarget.value = value
    setDisplayValue(value)
    onChange?.(event)
  }

  return <input
    {...props}
    type="text"
    inputMode={allowDecimal ? 'decimal' : 'numeric'}
    data-number-field="true"
    value={displayValue}
    onChange={handleChange}
  />
}
