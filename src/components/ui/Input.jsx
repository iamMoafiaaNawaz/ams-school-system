import React from 'react'

export default function Input({
  label,
  error,
  helperText,
  id,
  className = '',
  required = false,
  ...props
}) {
  const inputId = id || (label ? `input-${label.toLowerCase().replace(/[^a-z0-9]/g, '-')}` : undefined)

  return (
    <div className="flex flex-col gap-1.5 w-full">
      {label && (
        <label htmlFor={inputId} className="text-xs md:text-sm font-bold text-slate-700">
          {label} {required && <span className="text-red-500">*</span>}
        </label>
      )}
      <input
        id={inputId}
        required={required}
        aria-label={props['aria-label'] || label || (props.placeholder ? props.placeholder : undefined)}
        aria-invalid={Boolean(error)}
        className={`w-full min-h-[44px] px-3.5 py-2 bg-white text-slate-900 border-2 rounded-xl text-sm transition-colors duration-150 focus:outline-none focus:ring-2 hover:border-blue-500 disabled:bg-slate-100 disabled:border-slate-200 disabled:text-slate-400 disabled:cursor-not-allowed ${
          error
            ? 'border-red-500 focus:ring-red-400/30 focus:border-red-600'
            : 'border-slate-400 focus:ring-blue-500/25 focus:border-blue-600'
        } ${className}`}
        {...props}
      />
      {error && <span className="text-xs text-red-600 font-medium" role="alert">{error}</span>}
      {!error && helperText && <span className="text-xs text-slate-500">{helperText}</span>}
    </div>
  )
}
