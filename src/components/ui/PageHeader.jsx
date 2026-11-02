import React from 'react'

export default function PageHeader({
  eyebrow,
  title,
  subtitle,
  actions,
  className = '',
}) {
  return (
    <header className={`flex flex-wrap items-center justify-between gap-4 mb-6 md:mb-8 ${className}`}>
      <div className="space-y-1">
        {eyebrow && (
          <span className="text-xs font-extrabold uppercase tracking-widest text-slate-500 block">
            {eyebrow}
          </span>
        )}
        {title && (
          <h1 className="text-2xl md:text-3xl font-extrabold text-slate-900 tracking-tight leading-tight m-0">
            {title}
          </h1>
        )}
        {subtitle && (
          <p className="text-xs md:text-sm text-slate-600 m-0 leading-relaxed max-w-2xl">
            {subtitle}
          </p>
        )}
      </div>
      {actions && (
        <div className="flex items-center gap-2.5 flex-wrap ml-auto">
          {actions}
        </div>
      )}
    </header>
  )
}
