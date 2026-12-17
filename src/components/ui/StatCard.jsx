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
      bg: 'bg-gradient-to-br from-blue-500 to-cyan-500 text-white shadow-[0_6px_16px_-3px_rgba(37,99,235,0.42)]',
      cardHover: 'hover:border-blue-300/90 hover:shadow-[0_12px_28px_-8px_rgba(37,99,235,0.22)]',
      topLine: 'from-blue-600 via-cyan-400 to-indigo-500',
    },
    gold: {
      bg: 'bg-gradient-to-br from-amber-500 to-orange-500 text-white shadow-[0_6px_16px_-3px_rgba(245,158,11,0.42)]',
      cardHover: 'hover:border-amber-300/90 hover:shadow-[0_12px_28px_-8px_rgba(245,158,11,0.22)]',
      topLine: 'from-amber-400 via-yellow-400 to-orange-500',
    },
    green: {
      bg: 'bg-gradient-to-br from-emerald-500 to-teal-500 text-white shadow-[0_6px_16px_-3px_rgba(16,185,129,0.42)]',
      cardHover: 'hover:border-emerald-300/90 hover:shadow-[0_12px_28px_-8px_rgba(16,185,129,0.22)]',
      topLine: 'from-emerald-500 via-teal-400 to-cyan-500',
    },
    red: {
      bg: 'bg-gradient-to-br from-rose-500 to-red-600 text-white shadow-[0_6px_16px_-3px_rgba(225,29,72,0.4)]',
      cardHover: 'hover:border-rose-300/90 hover:shadow-[0_12px_28px_-8px_rgba(225,29,72,0.22)]',
      topLine: 'from-rose-500 via-red-400 to-orange-400',
    },
  }

  const selected = accentStyles[accent] || accentStyles.blue

  return (
    <article
      onClick={onClick}
      className={`relative overflow-hidden min-h-[142px] bg-white border border-slate-200/90 rounded-2xl p-5 md:p-6 flex flex-col items-start shadow-[0_4px_18px_-4px_rgba(15,23,42,0.06),0_1px_3px_rgba(15,23,42,0.04)] transition-all duration-200 ${
        onClick ? `cursor-pointer hover:-translate-y-0.5 ${selected.cardHover}` : 'hover:-translate-y-0.5 hover:shadow-[0_10px_24px_-6px_rgba(15,23,42,0.1)]'
      } ${className}`}
    >
      <span className={`absolute inset-x-0 top-0 h-[3px] bg-gradient-to-r ${selected.topLine} opacity-85`} aria-hidden="true" />
      {Icon && (
        <div className={`w-10 h-10 rounded-xl flex items-center justify-center mb-3 ${selected.bg}`}>
          <Icon size={20} strokeWidth={2.2} />
        </div>
      )}
      <span className="text-xs font-bold text-slate-500 uppercase tracking-wider">{title}</span>
      <strong className="text-2xl md:text-3xl font-extrabold text-slate-900 tracking-tight my-1.5 font-sans tabular-nums">
        {value}
      </strong>
      {foot && <small className="text-xs text-slate-500 font-medium">{foot}</small>}
    </article>
  )
}
