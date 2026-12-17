import React from 'react'

export default function Tabs({
  tabs = [],
  activeTab,
  onChange,
  className = '',
}) {
  return (
    <div className={`flex items-center gap-1.5 p-1.5 bg-slate-200/65 border border-slate-200/80 rounded-xl overflow-x-auto ${className}`}>
      {tabs.map((tab) => {
        const id = typeof tab === 'string' ? tab : tab.id
        const label = typeof tab === 'string' ? tab : tab.label
        const Icon = typeof tab === 'object' ? tab.icon : null
        const isActive = activeTab === id

        return (
          <button
            key={id}
            type="button"
            onClick={() => onChange(id)}
            className={`flex items-center gap-2 px-4 py-2 rounded-lg text-xs md:text-sm font-bold whitespace-nowrap transition-all duration-150 select-none min-h-[38px] ${
              isActive
                ? 'bg-white text-[#1e3a8a] shadow-[0_4px_12px_-2px_rgba(37,99,235,0.22)] ring-1 ring-blue-500/15'
                : 'text-slate-600 hover:text-slate-900 hover:bg-white/70'
            }`}
          >
            {Icon && <Icon size={16} className="shrink-0" />}
            {label}
          </button>
        )
      })}
    </div>
  )
}
