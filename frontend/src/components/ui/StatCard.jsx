import { motion } from 'framer-motion'

/**
 * StatCard - KPI metric card for Dashboard.
 *
 * Props:
 *   label    - Card title (e.g., "Total Devices")
 *   value    - Main metric number
 *   icon     - Lucide icon element
 *   accent   - Tailwind bg class for icon background (e.g., 'bg-indigo-50')
 *   iconColor- Tailwind text class for icon (e.g., 'text-indigo-500')
 *   sub      - Optional subtitle below value
 *   index    - For staggered animation delay
 */
export default function StatCard({ label, value, icon, accent = 'bg-slate-100', iconColor = 'text-slate-500', sub, index = 0, loading = false, onClick, className = '', compact = false }) {
  return (
    <motion.div
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.2, delay: index * 0.05, ease: 'easeOut' }}
      onClick={onClick}
      className={`bg-white rounded-2xl border border-slate-200 shadow-sm ${
        compact ? 'p-3 sm:p-3.5 gap-2.5 sm:gap-3' : 'p-4 sm:p-5 gap-3 sm:gap-4'
      } flex items-center ${
        onClick ? 'cursor-pointer hover:border-slate-300 hover:shadow-md transition-all' : ''
      } ${className}`}
    >
      {/* Icon */}
      <div className={`flex-none rounded-xl ${compact ? 'p-2 sm:p-2.5' : 'p-2.5 sm:p-3'} ${accent}`}>
        <span className={iconColor}>{icon}</span>
      </div>

      {/* Content */}
      <div className="min-w-0 flex-1">
        <p className={`${compact ? 'text-[11px] sm:text-xs' : 'text-xs sm:text-sm'} text-slate-500 font-medium truncate`}>{label}</p>
        {loading ? (
          <div className={`${compact ? 'h-6 sm:h-7 w-14' : 'h-8 sm:h-9 w-16'} bg-slate-200 animate-pulse rounded-md mt-1 mb-0.5`}></div>
        ) : (
          <p className={`font-display ${compact ? 'text-xl sm:text-2xl' : 'text-2xl sm:text-3xl'} font-extrabold text-slate-900 leading-tight mt-0.5 tabular-nums truncate`}>
            {value ?? '-'}
          </p>
        )}
        {sub && <p className="text-[10px] sm:text-[11px] text-slate-400 mt-0.5 truncate">{sub}</p>}
      </div>
    </motion.div>
  )
}
