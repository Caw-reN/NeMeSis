import * as DropdownMenu from '@radix-ui/react-dropdown-menu'
import { ChevronDown, Check } from 'lucide-react'

const PRIORITY_OPTIONS = [
  { value: '1', shortTag: 'Tinggi', label: 'Tertinggi',   badge: 'bg-zinc-900 text-white' },
  { value: '2', shortTag: null,     label: 'Prioritas 2', badge: 'bg-zinc-200 text-zinc-900' },
  { value: '3', shortTag: null,     label: 'Prioritas 3', badge: 'bg-slate-200/80 text-slate-800' },
  { value: '4', shortTag: null,     label: 'Prioritas 4', badge: 'bg-slate-100 text-slate-700' },
  { value: '5', shortTag: null,     label: 'Prioritas 5', badge: 'bg-slate-100 text-slate-700' },
  { value: '6', shortTag: null,     label: 'Prioritas 6', badge: 'bg-slate-100 text-slate-600' },
  { value: '7', shortTag: null,     label: 'Prioritas 7', badge: 'bg-slate-100 text-slate-500' },
  { value: '8', shortTag: 'Rendah', label: 'Terendah',    badge: 'bg-slate-50 text-slate-500 border border-slate-200' },
]

/**
 * Custom Radix-powered Priority (1-8) dropdown selector for MikroTik Queue Trees.
 * Styled to match the Nemesis monochrome light-mode design system (zinc-900 + slate).
 */
export default function PrioritySelect({
  value,
  onChange,
  disabled = false,
  size = 'sm', // 'sm' | 'md'
}) {
  const strVal = String(value ?? '8')
  const current = PRIORITY_OPTIONS.find(o => o.value === strVal) || {
    value: strVal,
    shortTag: null,
    label: `Prioritas ${strVal}`,
    badge: 'bg-slate-100 text-slate-700',
  }

  const isMd = size === 'md'

  return (
    <DropdownMenu.Root>
      <DropdownMenu.Trigger asChild disabled={disabled}>
        <button
          type="button"
          disabled={disabled}
          className={`w-full inline-flex items-center justify-between gap-1.5 border bg-white text-left transition outline-none ${
            isMd
              ? 'px-3 py-2 text-sm rounded-xl'
              : 'px-2 py-1.5 text-xs rounded-lg'
          } ${
            disabled
              ? 'bg-slate-100 border-slate-200 text-slate-400 cursor-not-allowed'
              : 'border-slate-200 text-slate-800 hover:border-slate-400 data-[state=open]:border-zinc-900 data-[state=open]:ring-2 data-[state=open]:ring-zinc-900/10 cursor-pointer'
          }`}
        >
          <span className="inline-flex items-center gap-1.5 min-w-0">
            <span
              className={`inline-flex items-center justify-center rounded-md font-mono font-bold shrink-0 ${
                isMd ? 'w-6 h-6 text-xs' : 'w-5 h-5 text-[11px]'
              } ${disabled ? 'bg-slate-200/70 text-slate-400 border-0' : current.badge}`}
            >
              {current.value}
            </span>
            {isMd ? (
              <span className="text-xs font-medium text-slate-600 truncate">
                {current.label}
              </span>
            ) : current.shortTag ? (
              <span className="text-[11px] font-medium text-slate-500 whitespace-nowrap">
                {current.shortTag}
              </span>
            ) : null}
          </span>
          <ChevronDown
            size={isMd ? 15 : 13}
            className="text-slate-400 shrink-0 transition-transform duration-150 [[data-state=open]>&]:rotate-180 [[data-state=open]>&]:text-zinc-900"
          />
        </button>
      </DropdownMenu.Trigger>

      <DropdownMenu.Portal>
        <DropdownMenu.Content
          align="start"
          sideOffset={4}
          collisionPadding={12}
          className="z-[9999] min-w-[168px] rounded-xl border border-slate-200/90 bg-white/95 backdrop-blur-md p-1 shadow-xl shadow-slate-900/10"
        >
          <div className="px-2.5 py-1 text-[10px] font-semibold uppercase tracking-wider text-slate-400">
            Priority (1–8)
          </div>
          {PRIORITY_OPTIONS.map((opt) => {
            const active = opt.value === strVal
            return (
              <DropdownMenu.Item
                key={opt.value}
                onSelect={() => onChange(opt.value)}
                className={`flex items-center justify-between gap-2 px-2 py-1.5 rounded-lg text-xs cursor-pointer outline-none transition-colors ${
                  active
                    ? 'bg-zinc-900 text-white font-semibold'
                    : 'text-slate-700 hover:bg-slate-100 focus:bg-slate-100'
                }`}
              >
                <span className="inline-flex items-center gap-2">
                  <span
                    className={`inline-flex items-center justify-center w-5 h-5 rounded-md font-mono font-bold text-[11px] ${
                      active ? 'bg-white/20 text-white border-0' : opt.badge
                    }`}
                  >
                    {opt.value}
                  </span>
                  <span>{opt.label}</span>
                </span>
                {active && <Check size={13} className="text-white shrink-0" />}
              </DropdownMenu.Item>
            )
          })}
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  )
}
