import React from 'react'

export default function Button({
  children,
  variant = 'primary',
  size = 'md',
  icon: Icon,
  iconPosition = 'left',
  loading = false,
  disabled = false,
  type = 'button',
  className = '',
  ...props
}) {
  const baseClasses =
    'inline-flex items-center justify-center font-bold tracking-tight rounded-xl transition-all duration-150 focus:outline-none focus:ring-2 focus:ring-offset-2 disabled:opacity-50 disabled:cursor-not-allowed select-none active:scale-[0.98] whitespace-nowrap w-auto'

  const variantClasses = {
    primary:
      'bg-gradient-to-r from-[#1e3a8a] via-[#1d4ed8] to-[#2563eb] text-white hover:from-[#1e40af] hover:to-[#3b82f6] active:from-[#172554] active:to-[#1d4ed8] border border-blue-600/80 shadow-[0_6px_16px_-3px_rgba(37,99,235,0.42),inset_0_1px_0_rgba(255,255,255,0.22)] hover:shadow-[0_10px_24px_-4px_rgba(37,99,235,0.52)] hover:-translate-y-[1px] focus:ring-[#2563eb]',
    secondary:
      'bg-white text-slate-700 hover:bg-blue-50/50 hover:border-blue-300 hover:text-blue-900 border border-slate-300/90 shadow-[0_2px_8px_-2px_rgba(15,23,42,0.08)] focus:ring-blue-400',
    ghost:
      'bg-transparent text-slate-700 hover:bg-blue-50/60 hover:text-blue-900 border border-transparent focus:ring-blue-400',
    danger:
      'bg-gradient-to-r from-rose-600 to-red-600 text-white hover:from-rose-700 hover:to-red-700 active:from-rose-800 active:to-red-800 border border-rose-500 shadow-[0_6px_16px_-3px_rgba(225,29,72,0.38),inset_0_1px_0_rgba(255,255,255,0.2)] hover:shadow-[0_10px_22px_-4px_rgba(225,29,72,0.48)] focus:ring-red-500',
    print:
      'bg-gradient-to-r from-emerald-600 via-teal-600 to-cyan-600 hover:from-emerald-500 hover:to-cyan-500 active:from-emerald-700 active:to-teal-700 text-white border border-emerald-500/80 shadow-[0_6px_16px_-3px_rgba(5,150,105,0.38),inset_0_1px_0_rgba(255,255,255,0.22)] hover:shadow-[0_10px_22px_-4px_rgba(5,150,105,0.48)] hover:-translate-y-[1px] focus:ring-emerald-500',
  }

  const sizeClasses = {
    sm: 'min-h-[44px] px-3.5 py-2 text-xs gap-1.5 min-w-[70px]',
    md: 'min-h-[44px] px-4 py-2 text-sm gap-2 min-w-[84px]',
    lg: 'min-h-[50px] px-6 py-3 text-base gap-2.5 min-w-[100px]',
  }

  const spinner = (
    <svg
      className="animate-spin -ml-1 mr-2 h-4 w-4 text-current"
      xmlns="http://www.w3.org/2000/svg"
      fill="none"
      viewBox="0 0 24 24"
      aria-hidden="true"
    >
      <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"></circle>
      <path
        className="opacity-75"
        fill="currentColor"
        d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"
      ></path>
    </svg>
  )

  return (
    <button
      type={type}
      disabled={disabled || loading}
      className={`${baseClasses} ${variantClasses[variant] || variantClasses.primary} ${
        sizeClasses[size] || sizeClasses.md
      } ${className}`}
      {...props}
    >
      {loading && spinner}
      {!loading && Icon && iconPosition === 'left' && <Icon size={size === 'lg' ? 20 : size === 'sm' ? 14 : 17} className="shrink-0" />}
      {children}
      {!loading && Icon && iconPosition === 'right' && <Icon size={size === 'lg' ? 20 : size === 'sm' ? 14 : 17} className="shrink-0" />}
    </button>
  )
}
