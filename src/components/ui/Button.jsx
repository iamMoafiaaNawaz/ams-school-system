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
      'bg-[#1e3a8a] text-white hover:bg-[#1d4ed8] active:bg-[#1e40af] border border-[#1e3a8a] shadow-sm focus:ring-[#2563eb]',
    secondary:
      'bg-white text-slate-700 hover:bg-slate-50 border border-slate-300 shadow-sm focus:ring-slate-400',
    ghost:
      'bg-transparent text-slate-700 hover:bg-slate-100 border border-transparent focus:ring-slate-400',
    danger:
      'bg-red-600 text-white hover:bg-red-700 active:bg-red-800 border border-red-600 shadow-sm focus:ring-red-500',
    print:
      'bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-700 hover:to-teal-700 active:from-emerald-800 active:to-teal-800 text-white border border-emerald-600 shadow-sm focus:ring-emerald-500',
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
