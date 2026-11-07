import React from 'react'

export default function SectionTitle({ title, subtitle, actions, className = '' }) {
  return (
    <div className={`flex items-center justify-between gap-3 mb-4 ${className}`}>
      <div>
        <h2 className="text-[22px] font-bold text-slate-900 tracking-tight">{title}</h2>
        {subtitle && <p className="text-[14px] text-slate-500 mt-0.5">{subtitle}</p>}
      </div>
      {actions && <div className="flex items-center gap-2">{actions}</div>}
    </div>
  )
}
