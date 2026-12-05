import { useState, useMemo, useEffect, useCallback } from 'react'
import { Link } from 'react-router-dom'
import { motion } from 'framer-motion'
import {
  AlertTriangle,
  CheckCircle2,
  Search,
  SlidersHorizontal,
  Layers,
  ArrowDown,
  ArrowUp,
  ShieldAlert,
  Activity,
  Settings2,
} from 'lucide-react'
import { queueModeService, getModeColor } from '../../services/queueMode.service'
import QueueModeConfirmModal from './QueueModeConfirmModal'
import { timeAgo } from '../../utils/helpers'

export default function MikrotikQueuePanel({
  deviceId,
  queuesData,
  threshold = 90,
  onRefreshMetrics,
}) {
  const simpleQueues = queuesData?.simple_queues ?? []
  const queueTrees   = queuesData?.queue_trees ?? []

  const [queueType, setQueueType] = useState(() =>
    simpleQueues.length === 0 && queueTrees.length > 0 ? 'tree' : 'simple'
  )
  const [search, setSearch]       = useState('')

  // Queue Modes state
  const [modes, setModes]             = useState([])
  const [modesLoading, setModesLoading] = useState(false)
  const [confirmState, setConfirmState] = useState({ open: false, modeId: null })

  const fetchModes = useCallback(async () => {
    if (!deviceId) return
    setModesLoading(true)
    try {
      const list = await queueModeService.list(deviceId)
      setModes(list)
    } catch {
      // ignore quietly
    } finally {
      setModesLoading(false)
    }
  }, [deviceId])

  useEffect(() => {
    fetchModes()
  }, [fetchModes])

  // Switch to tree tab automatically if router has only Queue Trees
  useEffect(() => {
    if (simpleQueues.length === 0 && queueTrees.length > 0 && queueType === 'simple') {
      setQueueType('tree')
    }
  }, [simpleQueues.length, queueTrees.length]) // eslint-disable-line react-hooks/exhaustive-deps

  const activeMode = useMemo(() => modes.find(m => m.is_active) || null, [modes])

  // Metrics summary
  const summary = useMemo(() => {
    const all = [...simpleQueues, ...queueTrees]
    const total = all.length
    const overloaded = all.filter(q => q.is_overloaded && !q.disabled).length
    const warning = all.filter(q => !q.disabled && !q.is_overloaded && (
      (q.download_usage_percent >= 80 && q.download_usage_percent < threshold) ||
      (q.upload_usage_percent >= 80 && q.upload_usage_percent < threshold) ||
      (q.usage_percent >= 80 && q.usage_percent < threshold)
    )).length
    const normal = total - overloaded - warning - all.filter(q => q.disabled).length

    return { total, overloaded, warning, normal }
  }, [simpleQueues, queueTrees, threshold])

  // Filtered lists
  const filteredSimple = useMemo(() => {
    return simpleQueues.filter(q => {
      const matchSearch = q.name.toLowerCase().includes(search.toLowerCase()) ||
                          (q.target && q.target.toLowerCase().includes(search.toLowerCase())) ||
                          (q.comment && q.comment.toLowerCase().includes(search.toLowerCase()))
      return matchSearch
    })
  }, [simpleQueues, search])

  const filteredTrees = useMemo(() => {
    return queueTrees.filter(t => {
      const matchSearch = t.name.toLowerCase().includes(search.toLowerCase()) ||
                          (t.parent && t.parent.toLowerCase().includes(search.toLowerCase())) ||
                          (t.packet_mark && t.packet_mark.toLowerCase().includes(search.toLowerCase()))
      return matchSearch
    })
  }, [queueTrees, search])

  const renderProgressBar = (percent, isOverloaded) => {
    let color = 'bg-emerald-500'
    let textColor = 'text-emerald-700'
    if (percent >= threshold || isOverloaded) {
      color = 'bg-rose-500'
      textColor = 'text-rose-700 font-bold'
    } else if (percent >= 80) {
      color = 'bg-amber-500'
      textColor = 'text-amber-700 font-semibold'
    }

    return (
      <div className="w-full space-y-1">
        <div className="flex justify-between items-center text-xs">
          <span className="font-mono text-slate-500 text-[11px]">{Math.min(percent, 100)}%</span>
        </div>
        <div className="w-full h-2 bg-slate-100 rounded-full overflow-hidden">
          <motion.div
            initial={{ width: 0 }}
            animate={{ width: `${Math.min(percent, 100)}%` }}
            transition={{ duration: 0.5, ease: 'easeOut' }}
            className={`h-full rounded-full ${color} ${percent >= threshold ? 'animate-pulse' : ''}`}
          />
        </div>
      </div>
    )
  }

  return (
    <div className="space-y-4">
      {/* Queue Mode Switch Bar */}
      {deviceId && (
        <div className="rounded-2xl border border-slate-200 bg-gradient-to-r from-slate-50/90 to-white p-4 shadow-2xs space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-8 h-8 rounded-xl bg-indigo-50 text-indigo-600 flex items-center justify-center shrink-0">
                <SlidersHorizontal size={16} />
              </div>
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-xs font-bold text-slate-900">Mode Queue Router</span>
                  {activeMode ? (
                    <span className={`inline-flex items-center gap-1.5 text-[11px] font-semibold px-2.5 py-0.5 rounded-full border ${getModeColor(activeMode.color).badge}`}>
                      <span className={`w-1.5 h-1.5 rounded-full ${getModeColor(activeMode.color).dot}`} />
                      Aktif: {activeMode.name}
                    </span>
                  ) : (
                    <span className="text-[11px] font-medium px-2 py-0.5 rounded-full bg-slate-100 text-slate-500">
                      Belum ada mode aktif
                    </span>
                  )}
                </div>
                <p className="text-[11px] text-slate-400 mt-0.5">
                  {activeMode?.last_applied_at
                    ? `Terakhir diterapkan ${timeAgo(activeMode.last_applied_at)}${activeMode.applied_by?.name ? ` oleh ${activeMode.applied_by.name}` : ''}`
                    : 'Pilih salah satu mode untuk mengubah priority, limit-at, dan max-limit sekaligus'}
                </p>
              </div>
            </div>

            <Link
              to={`/queue-modes?device=${deviceId}`}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-xl border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 hover:border-slate-300 transition shrink-0"
            >
              <Settings2 size={13} />
              Kelola Mode
            </Link>
          </div>

          {modesLoading ? (
            <div className="flex gap-2">
              {[1, 2, 3].map(i => (
                <div key={i} className="h-8 w-28 rounded-xl bg-slate-100 animate-pulse" />
              ))}
            </div>
          ) : modes.length === 0 ? (
            <div className="text-xs text-slate-500 bg-white border border-dashed border-slate-200 rounded-xl px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2">
              <span>Belum ada mode queue yang dibuat untuk router ini.</span>
              <Link
                to={`/queue-modes?device=${deviceId}`}
                className="font-semibold text-indigo-600 hover:text-indigo-700"
              >
                + Buat Mode Sekarang →
              </Link>
            </div>
          ) : (
            <div className="flex flex-wrap items-center gap-2">
              {modes.map(mode => {
                const c = getModeColor(mode.color)
                return (
                  <button
                    key={mode.id}
                    type="button"
                    onClick={() => setConfirmState({ open: true, modeId: mode.id })}
                    className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-xl text-xs font-semibold border transition cursor-pointer ${
                      mode.is_active
                        ? `${c.badge} ring-2 ring-offset-1 ring-slate-200 shadow-2xs`
                        : 'bg-white border-slate-200 text-slate-700 hover:border-indigo-300 hover:bg-indigo-50/40'
                    }`}
                    title={mode.description || `Klik untuk beralih ke mode ${mode.name}`}
                  >
                    <span className={`w-2 h-2 rounded-full shrink-0 ${c.dot}`} />
                    <span>{mode.name}</span>
                    <span className="text-[10px] opacity-60 font-mono">({mode.items_count ?? 0})</span>
                    {mode.is_active && <CheckCircle2 size={12} className="shrink-0" />}
                  </button>
                )
              })}
            </div>
          )}
        </div>
      )}

      {/* Critical Overload Banner */}
      {summary.overloaded > 0 && (
        <motion.div
          initial={{ opacity: 0, y: -6 }}
          animate={{ opacity: 1, y: 0 }}
          className="flex items-center gap-3 p-3.5 rounded-xl border border-rose-300 bg-rose-50/90 text-rose-800 shadow-sm"
        >
          <div className="p-2 rounded-lg bg-rose-100 text-rose-600 animate-bounce">
            <ShieldAlert size={20} />
          </div>
          <div className="flex-1 text-sm">
            <p className="font-semibold text-rose-900">
              Peringatan: {summary.overloaded} Antrean MikroTik Mengalami Overload / Buffer Penuh!
            </p>
            <p className="text-xs text-rose-700 mt-0.5">
              Trafik telah mencapai ambang batas ≥ {threshold}% atau terdeteksi adanya paket yang dibuang (packet drops). Notifikasi otomatis dikirimkan ke Telegram Bot.
            </p>
          </div>
        </motion.div>
      )}

      {/* KPI Cards */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        <div className="bg-slate-50 border border-slate-200/80 rounded-xl p-3">
          <div className="flex items-center gap-2 text-slate-500 text-xs font-medium uppercase tracking-wider mb-1">
            <Layers size={14} /> Total Queues
          </div>
          <p className="text-2xl font-bold text-slate-900 font-display">{summary.total}</p>
          <p className="text-[11px] text-slate-400 mt-0.5">Simple ({simpleQueues.length}) + Tree ({queueTrees.length})</p>
        </div>

        <div className="bg-emerald-50 border border-emerald-200/80 rounded-xl p-3">
          <div className="flex items-center gap-2 text-emerald-700 text-xs font-medium uppercase tracking-wider mb-1">
            <CheckCircle2 size={14} /> Normal
          </div>
          <p className="text-2xl font-bold text-emerald-900 font-display">{summary.normal}</p>
          <p className="text-[11px] text-emerald-600 mt-0.5">Beban &lt; 80%</p>
        </div>

        <div className="bg-amber-50 border border-amber-200/80 rounded-xl p-3">
          <div className="flex items-center gap-2 text-amber-700 text-xs font-medium uppercase tracking-wider mb-1">
            <Activity size={14} /> Warning
          </div>
          <p className="text-2xl font-bold text-amber-900 font-display">{summary.warning}</p>
          <p className="text-[11px] text-amber-600 mt-0.5">Beban 80% - {threshold - 1}%</p>
        </div>

        <div className={`rounded-xl p-3 border ${summary.overloaded > 0 ? 'bg-rose-100/80 border-rose-300' : 'bg-slate-50 border-slate-200/80'}`}>
          <div className={`flex items-center gap-2 text-xs font-medium uppercase tracking-wider mb-1 ${summary.overloaded > 0 ? 'text-rose-700' : 'text-slate-500'}`}>
            <AlertTriangle size={14} /> Overload
          </div>
          <p className={`text-2xl font-bold font-display ${summary.overloaded > 0 ? 'text-rose-700' : 'text-slate-900'}`}>
            {summary.overloaded}
          </p>
          <p className={`text-[11px] mt-0.5 ${summary.overloaded > 0 ? 'text-rose-600 font-semibold' : 'text-slate-400'}`}>
            Beban ≥ {threshold}% / Drops
          </p>
        </div>
      </div>

      {/* Controls: Type Switcher + Search */}
      <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 pt-2">
        <div className="flex bg-slate-100 p-1 rounded-xl w-fit">
          <button
            onClick={() => setQueueType('simple')}
            className={`px-3.5 py-1.5 text-xs font-medium rounded-lg transition-all ${
              queueType === 'simple'
                ? 'bg-white text-slate-800 shadow-sm'
                : 'text-slate-500 hover:text-slate-800'
            }`}
          >
            Simple Queues ({simpleQueues.length})
          </button>
          <button
            onClick={() => setQueueType('tree')}
            className={`px-3.5 py-1.5 text-xs font-medium rounded-lg transition-all ${
              queueType === 'tree'
                ? 'bg-white text-slate-800 shadow-sm'
                : 'text-slate-500 hover:text-slate-800'
            }`}
          >
            Queue Tree ({queueTrees.length})
          </button>
        </div>

        <div className="relative w-full sm:w-64">
          <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={`Cari antrean ${queueType === 'simple' ? 'atau IP...' : '...'}`}
            className="w-full pl-9 pr-3 py-1.5 text-xs bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 text-slate-700"
          />
        </div>
      </div>

      {/* Table: Simple Queue */}
      {queueType === 'simple' && (
        <div className="border border-slate-200 rounded-xl overflow-hidden bg-white shadow-sm">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50/80 border-b border-slate-200 text-slate-600 font-semibold uppercase tracking-wider text-[11px]">
                <tr>
                  <th className="py-3 px-4">Nama Antrean</th>
                  <th className="py-3 px-4">Target IP / Subnet</th>
                  <th className="py-3 px-4 w-44">
                    <span className="flex items-center gap-1"><ArrowDown size={12} className="text-blue-500" /> Download Rate</span>
                  </th>
                  <th className="py-3 px-4 w-44">
                    <span className="flex items-center gap-1"><ArrowUp size={12} className="text-emerald-500" /> Upload Rate</span>
                  </th>
                  <th className="py-3 px-4 text-center">Drops</th>
                  <th className="py-3 px-4 text-right">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredSimple.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="py-8 text-center text-slate-400 italic">
                      Tidak ada Simple Queue yang ditemukan.
                    </td>
                  </tr>
                ) : (
                  filteredSimple.map((q) => {
                    const totalDrops = q.download_dropped + q.upload_dropped
                    let statusBadge = (
                      <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-emerald-100 text-emerald-700">
                        Normal
                      </span>
                    )

                    if (q.disabled) {
                      statusBadge = (
                        <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-medium bg-slate-100 text-slate-500">
                          Disabled
                        </span>
                      )
                    } else if (q.is_overloaded) {
                      statusBadge = (
                        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-rose-100 text-rose-700 animate-pulse">
                          <AlertTriangle size={12} /> OVERLOAD
                        </span>
                      )
                    } else if (q.download_usage_percent >= 80 || q.upload_usage_percent >= 80) {
                      statusBadge = (
                        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-amber-100 text-amber-700">
                          Warning
                        </span>
                      )
                    }

                    return (
                      <tr
                        key={q.id || q.name}
                        className={`hover:bg-slate-50/70 transition-colors ${
                          q.is_overloaded ? 'bg-rose-50/40' : ''
                        }`}
                      >
                        <td className="py-3 px-4">
                          <div className="font-semibold text-slate-800">{q.name}</div>
                          {q.comment && <div className="text-[11px] text-slate-400 italic mt-0.5">{q.comment}</div>}
                        </td>
                        <td className="py-3 px-4 font-mono text-slate-600">
                          {q.target || <span className="text-slate-400">all</span>}
                        </td>
                        <td className="py-3 px-4">
                          <div className="text-[11px] font-medium text-slate-700 mb-1">
                            {q.download_rate_formatted} <span className="text-slate-400">/ {q.download_max_formatted}</span>
                          </div>
                          {renderProgressBar(q.download_usage_percent, q.is_download_overloaded)}
                        </td>
                        <td className="py-3 px-4">
                          <div className="text-[11px] font-medium text-slate-700 mb-1">
                            {q.upload_rate_formatted} <span className="text-slate-400">/ {q.upload_max_formatted}</span>
                          </div>
                          {renderProgressBar(q.upload_usage_percent, q.is_upload_overloaded)}
                        </td>
                        <td className="py-3 px-4 text-center">
                          {totalDrops > 0 ? (
                            <span className="inline-flex items-center gap-0.5 px-2 py-0.5 rounded-full text-[11px] font-bold bg-rose-100 text-rose-700">
                              {totalDrops}
                            </span>
                          ) : (
                            <span className="text-slate-400 font-mono text-xs">0</span>
                          )}
                        </td>
                        <td className="py-3 px-4 text-right">
                          {statusBadge}
                        </td>
                      </tr>
                    )
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Table: Queue Tree */}
      {queueType === 'tree' && (
        <div className="border border-slate-200 rounded-xl overflow-hidden bg-white shadow-sm">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50/80 border-b border-slate-200 text-slate-600 font-semibold uppercase tracking-wider text-[11px]">
                <tr>
                  <th className="py-3 px-4">Nama Tree</th>
                  <th className="py-3 px-4">Parent</th>
                  <th className="py-3 px-4 text-center">Priority</th>
                  <th className="py-3 px-4">Limit-At</th>
                  <th className="py-3 px-4 w-52">Trafik / Max Limit</th>
                  <th className="py-3 px-4 text-center">Drops</th>
                  <th className="py-3 px-4 text-right">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredTrees.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="py-8 text-center text-slate-400 italic">
                      Tidak ada Queue Tree yang ditemukan.
                    </td>
                  </tr>
                ) : (
                  filteredTrees.map((t) => {
                    let statusBadge = (
                      <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-emerald-100 text-emerald-700">
                        Normal
                      </span>
                    )

                    if (t.disabled) {
                      statusBadge = (
                        <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-medium bg-slate-100 text-slate-500">
                          Disabled
                        </span>
                      )
                    } else if (t.is_overloaded) {
                      statusBadge = (
                        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-rose-100 text-rose-700 animate-pulse">
                          <AlertTriangle size={12} /> OVERLOAD
                        </span>
                      )
                    } else if (t.usage_percent >= 80) {
                      statusBadge = (
                        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-amber-100 text-amber-700">
                          Warning
                        </span>
                      )
                    }

                    return (
                      <tr
                        key={t.id || t.name}
                        className={`hover:bg-slate-50/70 transition-colors ${
                          t.is_overloaded ? 'bg-rose-50/40' : ''
                        }`}
                      >
                        <td className="py-3 px-4">
                          <div className="font-semibold text-slate-800">{t.name}</div>
                          {t.comment && <div className="text-[11px] text-slate-400 italic mt-0.5">{t.comment}</div>}
                        </td>
                        <td className="py-3 px-4 font-mono text-slate-600">
                          {t.parent}
                        </td>
                        <td className="py-3 px-4 text-center">
                          <span className="inline-flex items-center justify-center w-6 h-6 rounded-lg bg-slate-100 font-mono font-bold text-slate-700 text-[11px]">
                            {t.priority ?? '8'}
                          </span>
                        </td>
                        <td className="py-3 px-4 font-mono text-slate-600">
                          {t.limit_at_routeros ?? '0'}
                        </td>
                        <td className="py-3 px-4">
                          <div className="text-[11px] font-medium text-slate-700 mb-1">
                            {t.rate_formatted} <span className="text-slate-400">/ {t.max_limit_formatted}</span>
                          </div>
                          {renderProgressBar(t.usage_percent, t.is_overloaded)}
                        </td>
                        <td className="py-3 px-4 text-center">
                          {t.dropped > 0 ? (
                            <span className="inline-flex items-center gap-0.5 px-2 py-0.5 rounded-full text-[11px] font-bold bg-rose-100 text-rose-700">
                              {t.dropped}
                            </span>
                          ) : (
                            <span className="text-slate-400 font-mono text-xs">0</span>
                          )}
                        </td>
                        <td className="py-3 px-4 text-right">
                          {statusBadge}
                        </td>
                      </tr>
                    )
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}
      {/* Switch Mode Confirmation Modal */}
      {deviceId && (
        <QueueModeConfirmModal
          open={confirmState.open}
          onOpenChange={(open) => setConfirmState(prev => ({ ...prev, open }))}
          deviceId={deviceId}
          modeId={confirmState.modeId}
          onApplied={() => {
            fetchModes()
            onRefreshMetrics?.()
          }}
        />
      )}
    </div>
  )
}

