import React from 'react'

export default function PageHeader({
  eyebrow,
  title,
  subtitle,
  actions,
  className = '',
}) {
  return (
    <header className={`flex flex-wrap items-start sm:items-center justify-between gap-3 sm:gap-4 mb-5 md:mb-7 ${className}`}>
      <div className="space-y-1 min-w-0 flex-1 basis-[240px]">
        {eyebrow && (
          <span className="text-xs font-extrabold uppercase tracking-widest text-slate-500 block">
            {eyebrow}
          </span>
        )}
        {title && (
          <h1 className="font-display text-2xl sm:text-[28px] lg:text-[30px] font-extrabold text-slate-900 tracking-tight leading-tight m-0 text-balance">
            {title}
          </h1>
        )}
        {subtitle && (
          <p className="text-sm sm:text-[15px] text-slate-600 m-0 leading-relaxed max-w-2xl">
            {subtitle}
          </p>
        )}
      </div>
      {actions && (
        <div className="flex items-center gap-2 sm:gap-2.5 flex-wrap w-full sm:w-auto sm:ml-auto">
          {actions}
        </div>
      )}
    </header>
  )
}
