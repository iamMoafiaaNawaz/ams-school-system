import React from 'react'

export default function Checkbox({
  checked = false,
  onChange,
  label,
  description,
  id,
  disabled = false,
  className = '',
  ...props
}) {
  const checkboxId = id || (label ? `check-${label.toLowerCase().replace(/[^a-z0-9]/g, '-')}` : undefined)

  return (
    <label
      htmlFor={checkboxId}
      className={`inline-flex items-start gap-2.5 cursor-pointer select-none min-h-[36px] py-1 ${
        disabled ? 'opacity-50 cursor-not-allowed' : ''
      } ${className}`}
    >
      <div className="relative flex items-center justify-center mt-0.5">
        <input
          type="checkbox"
          id={checkboxId}
          checked={checked}
          disabled={disabled}
          onChange={(event) => onChange?.(event.target.checked)}
          className="peer h-5 w-5 shrink-0 rounded-md border border-slate-300 text-[#1e3a8a] focus:ring-2 focus:ring-[#1e3a8a] focus:ring-offset-1 disabled:cursor-not-allowed"
          {...props}
        />
      </div>
      {(label || description) && (
        <div className="flex flex-col">
          {label && <span className="text-xs md:text-sm font-semibold text-slate-800">{label}</span>}
          {description && <span className="text-xs text-slate-500">{description}</span>}
        </div>
      )}
    </label>
  )
}
