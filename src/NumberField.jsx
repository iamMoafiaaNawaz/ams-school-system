import { useEffect, useState } from 'react'
import { sanitizeNumberInput } from './lib/inputBehavior.js'

export default function NumberField({
  label,
  helperText,
  error: propError,
  id,
  className = '',
  required = false,
  allowDecimal = false,
  min,
  max,
  suffix,
  prefix,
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
    // Preserve digits and dot so that decimal check can trigger and display inline error
    const value = sanitizeNumberInput(event.currentTarget.value, true)
    event.currentTarget.value = value
    setDisplayValue(value)
    onChange?.(event)
  }

  // Range validation
  let rangeError = ''
  const trimmed = displayValue.trim()
  if (trimmed !== '') {
    if (!allowDecimal && trimmed.includes('.')) {
      rangeError = 'Decimals are not allowed (whole numbers only)'
    } else {
      const num = Number(trimmed)
      if (Number.isNaN(num)) {
        rangeError = 'Please enter a valid number'
      } else if (min !== undefined && max !== undefined && (num < min || num > max)) {
        rangeError = `Must be between ${min} and ${max}`
      } else if (min !== undefined && num < min) {
        rangeError = `Must be at least ${min}`
      } else if (max !== undefined && num > max) {
        rangeError = `Must be at most ${max}`
      }
    }
  } else if (required) {
    rangeError = 'This field is required'
  }

  const activeError = propError || rangeError
  const inputId = id || (label ? `input-${label.toLowerCase().replace(/[^a-z0-9]/g, '-')}` : undefined)

  const isBoxed = Boolean(label || helperText || activeError || suffix || prefix)

  const inputEl = (
    <input
      id={inputId}
      required={required}
      aria-label={props['aria-label'] || label || (props.placeholder ? props.placeholder : undefined)}
      aria-invalid={Boolean(activeError)}
      className={`w-full ${isBoxed ? 'min-h-[44px] px-3.5 py-2' : 'min-h-[38px] px-3 py-1.5'} bg-white text-slate-900 border-2 rounded-xl text-sm font-semibold shadow-xs transition-colors duration-150 focus:outline-none focus:ring-2 hover:border-blue-500 disabled:bg-slate-100 disabled:border-slate-200 disabled:text-slate-400 disabled:cursor-not-allowed ${
        prefix ? 'pl-8 ' : ''
      }${suffix ? 'pr-9 ' : ''}${
        activeError
          ? 'border-red-500 focus:ring-red-400/30 focus:border-red-600'
          : 'border-slate-400 focus:ring-blue-500/25 focus:border-blue-600'
      } ${className}`}
      {...props}
      type="text"
      inputMode={allowDecimal ? 'decimal' : 'numeric'}
      data-number-field="true"
      value={displayValue}
      onChange={handleChange}
    />
  )

  const fieldControl = prefix || suffix ? (
    <div className="relative w-full">
      {prefix && (
        <span className="pointer-events-none absolute inset-y-0 left-0 flex items-center pl-3 text-xs md:text-sm font-bold text-slate-400 select-none">
          {prefix}
        </span>
      )}
      {inputEl}
      {suffix && (
        <span className="pointer-events-none absolute inset-y-0 right-0 flex items-center pr-3 text-xs md:text-sm font-bold text-slate-400 select-none">
          {suffix}
        </span>
      )}
    </div>
  ) : (
    inputEl
  )

  if (!label && !helperText && !activeError) {
    return fieldControl
  }

  return (
    <div className="flex flex-col gap-1.5 w-full">
      {label && (
        <label htmlFor={inputId} className="text-xs md:text-sm font-bold text-slate-700">
          {label} {required && <span className="text-red-500">*</span>}
        </label>
      )}
      {fieldControl}
      {activeError && <span className="text-xs text-red-600 font-medium" role="alert">{activeError}</span>}
      {!activeError && helperText && <span className="text-xs text-slate-500">{helperText}</span>}
    </div>
  )
}
