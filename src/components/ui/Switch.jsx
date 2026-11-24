import React from 'react'

export default function Switch({
  checked = false,
  onChange,
  label,
  description,
  id,
  disabled = false,
  className = '',
  ...props
}) {
  const switchId = id || (label ? `switch-${label.toLowerCase().replace(/[^a-z0-9]/g, '-')}` : undefined)

  return (
    <div className={`flex items-start justify-between gap-3 ${className}`}>
      {(label || description) && (
        <label htmlFor={switchId} id={switchId ? `${switchId}-label` : undefined} className="flex flex-col cursor-pointer select-none">
          {label && <span className="text-xs md:text-sm font-bold text-slate-800">{label}</span>}
          {description && <span className="text-xs text-slate-500 mt-0.5">{description}</span>}
        </label>
      )}
      <button
        type="button"
        id={switchId}
        role="switch"
        aria-checked={checked}
        aria-label={props['aria-label'] || label || description || 'Toggle switch'}
        disabled={disabled}
        onClick={() => onChange?.(!checked)}
        className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-none focus:ring-2 focus:ring-[#1e3a8a] focus:ring-offset-2 disabled:opacity-50 disabled:cursor-not-allowed ${
          checked ? 'bg-[#1e3a8a]' : 'bg-slate-300'
        }`}
      >
        <span
          className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow-md ring-0 transition duration-200 ease-in-out ${
            checked ? 'translate-x-5' : 'translate-x-0'
          }`}
        />
      </button>
    </div>
  )
}
