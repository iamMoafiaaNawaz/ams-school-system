import { useEffect, useState } from 'react'
import { sanitizeNumberInput } from './lib/inputBehavior.js'

export default function NumberField({
  label,
  helperText,
  error,
  id,
  className = '',
  required = false,
  allowDecimal = false,
  onChange,
  value,
  defaultValue,
  ...props
}) {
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

  const inputId = id || (label ? `input-${label.toLowerCase().replace(/[^a-z0-9]/g, '-')}` : undefined)

  const inputEl = (
    <input
      id={inputId}
      required={required}
      className={label || helperText ? `w-full min-h-[44px] px-3.5 py-2 bg-white text-slate-900 border rounded-xl text-sm transition-colors duration-150 focus:outline-none focus:ring-2 disabled:bg-slate-50 disabled:text-slate-500 disabled:cursor-not-allowed ${
        error
          ? 'border-red-400 focus:ring-red-400 focus:border-red-500'
          : 'border-slate-300 focus:ring-blue-600 focus:border-transparent'
      } ${className}` : className}
      {...props}
      type="text"
      inputMode={allowDecimal ? 'decimal' : 'numeric'}
      data-number-field="true"
      value={displayValue}
      onChange={handleChange}
    />
  )

  if (!label && !helperText && !error) {
    return inputEl
  }

  return (
    <div className="flex flex-col gap-1.5 w-full">
      {label && (
        <label htmlFor={inputId} className="text-xs md:text-sm font-bold text-slate-700">
          {label} {required && <span className="text-red-500">*</span>}
        </label>
      )}
      {inputEl}
      {error && <span className="text-xs text-red-600 font-medium" role="alert">{error}</span>}
      {!error && helperText && <span className="text-xs text-slate-500">{helperText}</span>}
    </div>
  )
}
