import React from 'react'

export default function StatCard({
  title,
  value,
  foot,
  icon: Icon,
  accent = 'blue',
  className = '',
  onClick,
}) {
  const accentStyles = {
    blue: {
      bg: 'bg-blue-50 text-blue-600',
    },
    gold: {
      bg: 'bg-amber-50 text-amber-600',
    },
    green: {
      bg: 'bg-emerald-50 text-emerald-600',
    },
    red: {
      bg: 'bg-rose-50 text-rose-600',
    },
  }

  const selected = accentStyles[accent] || accentStyles.blue

  return (
    <article
      onClick={onClick}
      className={`min-h-[142px] bg-white border border-slate-200/90 rounded-2xl p-5 md:p-6 flex flex-col items-start shadow-soft transition-all duration-150 ${
        onClick ? 'cursor-pointer hover:-translate-y-0.5 hover:shadow-md' : ''
      } ${className}`}
    >
      {Icon && (
        <div className={`w-10 h-10 rounded-xl flex items-center justify-center mb-3 ${selected.bg}`}>
          <Icon size={20} />
        </div>
      )}
      <span className="text-xs font-bold text-slate-500 uppercase tracking-wider">{title}</span>
      <strong className="text-2xl md:text-3xl font-extrabold text-slate-900 tracking-tight my-1.5 font-sans">
        {value}
      </strong>
      {foot && <small className="text-xs text-slate-400 font-medium">{foot}</small>}
    </article>
  )
}
