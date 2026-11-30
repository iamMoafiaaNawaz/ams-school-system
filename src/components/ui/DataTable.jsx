import React from 'react'

export default function DataTable({
  children,
  className = '',
  wrapClassName = '',
}) {
  return (
    <div className={`w-full overflow-x-auto rounded-xl border border-slate-200/90 bg-white shadow-soft ${wrapClassName}`}>
      <table className={`w-full border-collapse text-left text-sm ${className}`}>
        {children}
      </table>
    </div>
  )
}

export function TableHead({ children, className = '', ...props }) {
  return (
    <thead className={`bg-slate-50 border-b border-slate-200 text-slate-700 text-xs uppercase tracking-wider font-semibold sticky top-0 z-10 ${className}`} {...props}>
      {children}
    </thead>
  )
}

export function TableBody({ children, className = '', ...props }) {
  return (
    <tbody className={`divide-y divide-slate-100 ${className}`} {...props}>
      {children}
    </tbody>
  )
}

export function TableRow({ children, isZebra = false, isSelected = false, className = '', ...props }) {
  return (
    <tr
      className={`transition-colors duration-100 hover:bg-blue-50/40 ${
        isZebra ? 'bg-slate-50/50' : 'bg-white'
      } ${isSelected ? 'bg-blue-50/70 font-semibold' : ''} ${className}`}
      {...props}
    >
      {children}
    </tr>
  )
}

export function TableHeaderCell({ children, className = '', ...props }) {
  return (
    <th className={`h-11 px-3 md:px-4 py-2 text-xs font-bold text-slate-600 whitespace-nowrap select-none ${className}`} {...props}>
      {children}
    </th>
  )
}

export function TableCell({ children, className = '', ...props }) {
  return (
    <td className={`min-h-[48px] px-3 md:px-4 py-2.5 text-slate-800 whitespace-nowrap text-[13.5px] sm:text-sm leading-normal tabular-nums ${className}`} {...props}>
      {children}
    </td>
  )
}
