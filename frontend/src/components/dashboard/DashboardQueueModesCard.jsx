import { useState } from 'react'
import { Link } from 'react-router-dom'
import { Sliders, CheckCircle2, ExternalLink, Clock } from 'lucide-react'
import { getModeColor } from '../../services/queueMode.service'
import { useAuth } from '../../context/AuthContext'
import QueueModeConfirmModal from '../metrics/QueueModeConfirmModal'

/**
 * DashboardQueueModesCard
 *
 * Compact horizontal control strip for MikroTik Queue Modes.
 * Displays each router on one sleek row with quick-switch pills and zero dead whitespace.
 */
export default function DashboardQueueModesCard({
  routers = [],
  loading = false,
  onModeApplied,
}) {
  const { can } = useAuth()
  const canApply  = can('queue_modes.apply')
  const canManage = can('queue_modes.manage')

  const [confirmState, setConfirmState] = useState({
    open: false,
    deviceId: null,
    modeId: null,
  })

  const openConfirm = (deviceId, modeId) => {
    if (!canApply) return
    setConfirmState({ open: true, deviceId, modeId })
  }

  if (loading) {
    return (
      <div className="bg-white rounded-2xl border border-slate-200 shadow-sm px-4 py-3 h-14 animate-pulse flex items-center gap-3">
        <div className="h-7 w-7 rounded-lg bg-slate-100" />
        <div className="h-4 w-40 rounded bg-slate-100" />
        <div className="h-7 w-28 rounded-xl bg-slate-100 ml-2" />
        <div className="h-7 w-28 rounded-xl bg-slate-100" />
      </div>
    )
  }

  if (routers.length === 0) {
    return null
  }

  return (
    <>
      <section className="bg-white rounded-2xl border border-slate-200 shadow-sm divide-y divide-slate-100">
        {routers.map((router) => {
          const active = router.active_mode

          return (
            <div
              key={router.id}
              className="px-3.5 sm:px-4 py-3 flex flex-col lg:flex-row lg:items-center justify-between gap-2.5 lg:gap-4"
            >
              {/* Top/Left: Label + Router Identity + Mobile Manage Link */}
              <div className="flex items-center justify-between gap-2 min-w-0">
                <div className="flex items-center gap-2 min-w-0">
                  <div className="p-1.5 sm:p-2 rounded-xl bg-zinc-100 text-zinc-800 shrink-0">
                    <Sliders size={15} />
                  </div>
                  <div className="flex items-center gap-1.5 sm:gap-2 flex-wrap min-w-0">
                    <span className="text-[11px] sm:text-xs font-bold uppercase tracking-wider text-slate-400">
                      Mode Queue
                    </span>
                    <span className="text-slate-300">·</span>
                    <span
                      className={`w-2 h-2 rounded-full shrink-0 ${
                        router.status === 'up' ? 'bg-emerald-500' : 'bg-rose-500'
                      }`}
                    />
                    <Link
                      to={`/devices/${router.id}?tab=queue_modes`}
                      className="text-xs sm:text-sm font-bold text-slate-900 hover:underline truncate"
                    >
                      {router.name}
                    </Link>
                    <span className="hidden sm:inline text-xs font-mono text-slate-400">
                      {router.ip_address}
                    </span>
                  </div>
                </div>

                {canManage && (
                  <Link
                    to={`/devices/${router.id}?tab=queue_modes`}
                    className="lg:hidden h-8 inline-flex items-center gap-1 px-2.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-xs font-medium text-slate-700 transition-colors shrink-0"
                  >
                    <span>Kelola</span>
                    <ExternalLink size={11} />
                  </Link>
                )}
              </div>

              {/* Middle: Quick-Switch Mode Pills */}
              <div className="flex items-center gap-2 flex-wrap">
                {router.modes?.length > 0 ? (
                  canApply ? (
                    router.modes.map((mode) => {
                      const c = getModeColor(mode.color)
                      if (mode.is_active) {
                        return (
                          <button
                            key={mode.id}
                            type="button"
                            onClick={() => openConfirm(router.id, mode.id)}
                            title="Mode aktif — klik untuk terapkan ulang / verifikasi sinkronisasi"
                            className="h-9 inline-flex items-center gap-2 px-3.5 rounded-xl bg-zinc-900 hover:bg-zinc-800 text-white text-xs sm:text-sm font-medium shadow-sm transition-colors cursor-pointer"
                          >
                            <CheckCircle2 size={14} className="text-emerald-400 shrink-0" />
                            <span>{mode.name}</span>
                          </button>
                        )
                      }
                      return (
                        <button
                          key={mode.id}
                          type="button"
                          onClick={() => openConfirm(router.id, mode.id)}
                          className="h-9 inline-flex items-center gap-2 px-3.5 rounded-xl border border-slate-200 bg-white hover:border-zinc-400 hover:bg-slate-50 text-slate-700 text-xs sm:text-sm font-medium transition-colors cursor-pointer"
                        >
                          <span className={`w-2 h-2 rounded-full shrink-0 ${c.dot}`} />
                          <span>{mode.name}</span>
                        </button>
                      )
                    })
                  ) : active ? (
                    <span className="h-9 inline-flex items-center gap-2 px-3.5 rounded-xl bg-zinc-900 text-white text-xs sm:text-sm font-medium">
                      <CheckCircle2 size={14} className="text-emerald-400 shrink-0" />
                      <span>Aktif: {active.name}</span>
                    </span>
                  ) : (
                    <span className="text-xs text-slate-400 italic">Belum ada mode aktif</span>
                  )
                ) : canManage ? (
                  <Link
                    to={`/devices/${router.id}?tab=queue_modes`}
                    className="h-9 inline-flex items-center gap-1.5 px-3.5 rounded-xl bg-zinc-900 hover:bg-zinc-800 text-white text-xs sm:text-sm font-medium transition-colors"
                  >
                    + Buat Mode Queue
                  </Link>
                ) : (
                  <span className="text-xs text-slate-400 italic">Belum ada profil mode</span>
                )}
              </div>

              {/* Right (desktop): Last Applied + Manage Link */}
              <div className="hidden lg:flex items-center gap-3 ml-auto shrink-0">
                {active?.last_applied_at && (
                  <span
                    className="hidden xl:inline-flex items-center gap-1 text-xs text-slate-400"
                    title={`Diterapkan ${active.last_applied_at} WIB${active.applied_by ? ` oleh ${active.applied_by}` : ''}`}
                  >
                    <Clock size={12} />
                    <span>{active.last_applied_at} WIB</span>
                  </span>
                )}
                {canManage && (
                  <Link
                    to={`/devices/${router.id}?tab=queue_modes`}
                    className="h-9 inline-flex items-center gap-1.5 px-3 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 hover:border-slate-300 text-xs font-medium text-slate-700 transition-colors"
                  >
                    <span>Kelola</span>
                    <ExternalLink size={12} />
                  </Link>
                )}
              </div>
            </div>
          )
        })}
      </section>

      <QueueModeConfirmModal
        open={confirmState.open}
        onOpenChange={(open) => setConfirmState((prev) => ({ ...prev, open }))}
        deviceId={confirmState.deviceId}
        modeId={confirmState.modeId}
        onApplied={() => {
          onModeApplied?.()
        }}
      />
    </>
  )
}
