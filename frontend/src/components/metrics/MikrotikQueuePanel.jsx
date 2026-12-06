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
  ChevronDown,
  ChevronRight,
  FolderTree,
  Pencil,
  Loader2,
} from 'lucide-react'
import { queueModeService, getModeColor } from '../../services/queueMode.service'
import { useAuth } from '../../context/AuthContext'
import QueueModeConfirmModal from './QueueModeConfirmModal'
import Modal from '../ui/Modal'
import { buildQueueHierarchy } from '../../utils/queueTree'
import { timeAgo } from '../../utils/helpers'
import { toast } from '../../utils/toast'

export default function MikrotikQueuePanel({
  deviceId,
  queuesData,
  threshold = 90,
  onRefreshMetrics,
  onManageModes,
}) {
  const { can } = useAuth()
  const canApplyModes  = can('queue_modes.apply')
  const canManageModes = can('queue_modes.manage')
  const canEditSingle  = Boolean(deviceId && canManageModes)

  const simpleQueues = queuesData?.simple_queues ?? []
  const queueTrees   = queuesData?.queue_trees ?? []

  const [queueType, setQueueType] = useState(() =>
    simpleQueues.length === 0 && queueTrees.length > 0 ? 'tree' : 'simple'
  )
  const [search, setSearch]       = useState('')
  const [collapsedTrees, setCollapsedTrees] = useState(() => new Set())

  // Queue Modes state
  const [modes, setModes]             = useState([])
  const [modesLoading, setModesLoading] = useState(false)
  const [confirmState, setConfirmState] = useState({ open: false, modeId: null })

  // Direct Single Queue Edit Modal state
  const [editQueue, setEditQueue]         = useState(null)
  const [savingQueue, setSavingQueue]     = useState(false)

  const openEditQueue = (type, q) => {
    setEditQueue({
      queue_type: type,
      queue_name: q.name,
      parent_or_target: type === 'tree' ? (q.parent || 'global') : (q.target || 'all'),
      priority: String(q.priority ?? (type === 'simple' ? '8/8' : '8')),
      limit_at: String(q.limit_at_routeros ?? (type === 'simple' ? '0/0' : '0')),
      max_limit: String(q.max_limit_routeros ?? (type === 'simple' ? '0/0' : '0')),
      disabled: !!q.disabled,
    })
  }

  const handleSaveSingleQueue = async (e) => {
    e.preventDefault()
    if (!deviceId || !editQueue) return
    setSavingQueue(true)
    try {
      const res = await queueModeService.updateSingleQueue(deviceId, {
        queue_type: editQueue.queue_type,
        queue_name: editQueue.queue_name,
        priority: editQueue.priority.trim() || (editQueue.queue_type === 'simple' ? '8/8' : '8'),
        limit_at: editQueue.limit_at.trim() || (editQueue.queue_type === 'simple' ? '0/0' : '0'),
        max_limit: editQueue.max_limit.trim() || (editQueue.queue_type === 'simple' ? '0/0' : '0'),
        disabled: editQueue.disabled,
      })
      toast.success(res.message || `Queue '${editQueue.queue_name}' berhasil diperbarui.`)
      setEditQueue(null)
      onRefreshMetrics?.()
    } catch (err) {
      const msg = err?.response?.data?.details || err?.response?.data?.error || 'Gagal menyimpan pengaturan queue.'
      toast.error(msg)
    } finally {
      setSavingQueue(false)
    }
  }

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

  const toggleCollapseTree = (name) => {
    setCollapsedTrees(prev => {
      const next = new Set(prev)
      if (next.has(name)) next.delete(name)
      else next.add(name)
      return next
    })
  }

  const { treeDisplayRows, allTreeParentNames } = useMemo(() => {
    const nodes = buildQueueHierarchy(queueTrees, {
      getName: t => t.name,
      getParent: t => t.parent,
      collapsedSet: collapsedTrees,
      search,
    })
    const parents = nodes.filter(n => n.hasChildren).map(n => n.name)
    return { treeDisplayRows: nodes, allTreeParentNames: parents }
  }, [queueTrees, collapsedTrees, search])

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
        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm space-y-3.5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-10 h-10 rounded-xl bg-indigo-50 text-indigo-600 flex items-center justify-center shrink-0">
                <SlidersHorizontal size={18} />
              </div>
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-display font-bold text-base text-slate-900">Mode Queue Router</span>
                  {activeMode ? (
                    <span className={`inline-flex items-center gap-1.5 text-xs font-semibold px-2.5 py-0.5 rounded-full border ${getModeColor(activeMode.color).badge}`}>
                      <span className={`w-2 h-2 rounded-full ${getModeColor(activeMode.color).dot}`} />
                      Aktif: {activeMode.name}
                    </span>
                  ) : (
                    <span className="text-xs font-medium px-2.5 py-0.5 rounded-full bg-slate-100 text-slate-500">
                      Belum ada mode aktif
                    </span>
                  )}
                </div>
                <p className="text-xs text-slate-500 mt-0.5">
                  {activeMode?.last_applied_at
                    ? `Terakhir diterapkan ${timeAgo(activeMode.last_applied_at)}${activeMode.applied_by?.name ? ` oleh ${activeMode.applied_by.name}` : ''}`
                    : 'Pilih salah satu mode untuk mengubah priority, limit-at, dan max-limit sekaligus'}
                </p>
              </div>
            </div>

            {canManageModes && (
              onManageModes ? (
                <button
                  type="button"
                  onClick={onManageModes}
                  className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium rounded-xl border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 hover:border-slate-300 transition shadow-sm shrink-0 cursor-pointer"
                >
                  <Settings2 size={15} />
                  Kelola Mode
                </button>
              ) : (
                <Link
                  to={`/queue-modes?device=${deviceId}`}
                  className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium rounded-xl border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 hover:border-slate-300 transition shadow-sm shrink-0"
                >
                  <Settings2 size={15} />
                  Kelola Mode
                </Link>
              )
            )}
          </div>

          {modesLoading ? (
            <div className="flex gap-2">
              {[1, 2, 3].map(i => (
                <div key={i} className="h-9 w-32 rounded-xl bg-slate-100 animate-pulse" />
              ))}
            </div>
          ) : modes.length === 0 ? (
            <div className="text-sm text-slate-500 bg-slate-50/70 border border-dashed border-slate-200 rounded-xl px-4 py-3 flex flex-wrap items-center justify-between gap-2">
              <span>Belum ada mode queue yang dibuat untuk router ini.</span>
              {canManageModes && (
                onManageModes ? (
                  <button
                    type="button"
                    onClick={onManageModes}
                    className="font-semibold text-zinc-900 hover:underline cursor-pointer"
                  >
                    + Buat Mode Sekarang →
                  </button>
                ) : (
                  <Link
                    to={`/queue-modes?device=${deviceId}`}
                    className="font-semibold text-zinc-900 hover:underline"
                  >
                    + Buat Mode Sekarang →
                  </Link>
                )
              )}
            </div>
          ) : canApplyModes ? (
            <div className="flex flex-wrap items-center gap-2">
              {modes.map(mode => {
                const c = getModeColor(mode.color)
                return (
                  <button
                    key={mode.id}
                    type="button"
                    onClick={() => setConfirmState({ open: true, modeId: mode.id })}
                    className={`inline-flex items-center gap-2 px-4 py-2 rounded-xl text-sm font-medium border transition cursor-pointer ${
                      mode.is_active
                        ? `${c.badge} ring-2 ring-offset-1 ring-slate-200 shadow-sm font-semibold`
                        : 'bg-white border-slate-200 text-slate-700 hover:border-zinc-400 hover:bg-slate-50'
                    }`}
                    title={mode.description || `Klik untuk beralih ke mode ${mode.name}`}
                  >
                    <span className={`w-2.5 h-2.5 rounded-full shrink-0 ${c.dot}`} />
                    <span>{mode.name}</span>
                    <span className="text-xs opacity-60 font-mono">({mode.items_count ?? 0})</span>
                    {mode.is_active && <CheckCircle2 size={14} className="shrink-0" />}
                  </button>
                )
              })}
            </div>
          ) : (
            <div className="flex flex-wrap items-center gap-2">
              {modes.map(mode => {
                const c = getModeColor(mode.color)
                return (
                  <span
                    key={mode.id}
                    className={`inline-flex items-center gap-2 px-3.5 py-1.5 rounded-xl text-xs font-medium border ${
                      mode.is_active ? `${c.badge} font-semibold` : 'bg-slate-50 border-slate-200 text-slate-500'
                    }`}
                  >
                    <span className={`w-2 h-2 rounded-full shrink-0 ${c.dot}`} />
                    <span>{mode.name}</span>
                    {mode.is_active && <CheckCircle2 size={13} className="shrink-0" />}
                  </span>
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

        <div className="flex items-center gap-2 w-full sm:w-auto">
          {queueType === 'tree' && allTreeParentNames.length > 0 && (
            <button
              type="button"
              onClick={() =>
                setCollapsedTrees(prev =>
                  prev.size > 0 ? new Set() : new Set(allTreeParentNames)
                )
              }
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-semibold rounded-lg border border-slate-200 bg-white text-slate-600 hover:bg-slate-50 shrink-0 cursor-pointer"
            >
              <FolderTree size={13} />
              {collapsedTrees.size > 0 ? 'Buka Semua' : 'Lipat Semua'}
            </button>
          )}
          <div className="relative flex-1 sm:w-64">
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
                  {canEditSingle && <th className="py-3 px-4 text-right w-16">Aksi</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredSimple.length === 0 ? (
                  <tr>
                    <td colSpan={canEditSingle ? 7 : 6} className="py-8 text-center text-slate-400 italic">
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
                        onDoubleClick={() => canEditSingle && openEditQueue('simple', q)}
                        title={canEditSingle ? `Klik 2× untuk setting queue ${q.name}` : undefined}
                        className={`hover:bg-slate-50/70 transition-colors ${
                          canEditSingle ? 'cursor-pointer select-none' : ''
                        } ${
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
                        {canEditSingle && (
                          <td className="py-3 px-4 text-right">
                            <button
                              type="button"
                              onClick={() => openEditQueue('simple', q)}
                              className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-100 hover:text-zinc-900 transition cursor-pointer"
                              title={`Setting queue ${q.name}`}
                            >
                              <Pencil size={14} />
                            </button>
                          </td>
                        )}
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
                  {canEditSingle && <th className="py-3 px-4 text-right w-16">Aksi</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {treeDisplayRows.length === 0 ? (
                  <tr>
                    <td colSpan={canEditSingle ? 8 : 7} className="py-8 text-center text-slate-400 italic">
                      Tidak ada Queue Tree yang ditemukan.
                    </td>
                  </tr>
                ) : (
                  treeDisplayRows.map(({ item: t, depth, hasChildren, descendantCount }) => {
                    const isCollapsed = collapsedTrees.has(t.name)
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
                        onDoubleClick={() => canEditSingle && openEditQueue('tree', t)}
                        title={canEditSingle ? `Klik 2× untuk setting queue ${t.name}` : undefined}
                        className={`transition-colors ${
                          canEditSingle ? 'cursor-pointer select-none' : ''
                        } ${
                          t.is_overloaded
                            ? 'bg-rose-50/40 hover:bg-rose-50/70'
                            : hasChildren
                            ? 'bg-indigo-50/30 hover:bg-indigo-50/55'
                            : 'hover:bg-slate-50/70'
                        }`}
                      >
                        <td className="py-3 px-4">
                          <div
                            className="flex items-center gap-1.5"
                            style={{ paddingLeft: `${depth * 22}px` }}
                          >
                            {depth > 0 && (
                              <span className="text-slate-300 font-mono text-xs select-none shrink-0">└─</span>
                            )}
                            {hasChildren ? (
                              <button
                                type="button"
                                onClick={() => toggleCollapseTree(t.name)}
                                onDoubleClick={(e) => e.stopPropagation()}
                                className="w-5 h-5 rounded-md bg-white border border-slate-200 hover:border-indigo-300 flex items-center justify-center text-slate-500 hover:text-indigo-600 shrink-0 cursor-pointer transition"
                                title={isCollapsed ? 'Buka cabang' : 'Lipat cabang'}
                              >
                                {isCollapsed ? <ChevronRight size={12} /> : <ChevronDown size={12} />}
                              </button>
                            ) : (
                              <span className="w-1.5 h-1.5 rounded-full bg-slate-300 shrink-0 mx-1" />
                            )}
                            <div className="min-w-0">
                              <div className="flex items-center gap-1.5 flex-wrap">
                                <span className={`font-mono ${hasChildren ? 'font-bold text-slate-900' : 'font-semibold text-slate-800'}`}>
                                  {t.name}
                                </span>
                                {hasChildren && (
                                  <span className="text-[9px] font-semibold px-1.5 py-0.5 rounded-full bg-indigo-100 text-indigo-700">
                                    {descendantCount} sub
                                  </span>
                                )}
                              </div>
                              {t.comment && <div className="text-[11px] text-slate-400 italic mt-0.5">{t.comment}</div>}
                            </div>
                          </div>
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
                        {canEditSingle && (
                          <td className="py-3 px-4 text-right">
                            <button
                              type="button"
                              onClick={() => openEditQueue('tree', t)}
                              className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-100 hover:text-zinc-900 transition cursor-pointer"
                              title={`Setting queue ${t.name}`}
                            >
                              <Pencil size={14} />
                            </button>
                          </td>
                        )}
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

      {/* Direct Single Queue Setting Modal */}
      <Modal
        open={!!editQueue}
        onOpenChange={(open) => { if (!open && !savingQueue) setEditQueue(null) }}
        title={editQueue ? `Setting Queue: ${editQueue.queue_name}` : 'Setting Queue'}
        description={
          editQueue
            ? `${editQueue.queue_type === 'tree' ? 'Queue Tree' : 'Simple Queue'} · ${editQueue.queue_type === 'tree' ? 'Parent' : 'Target'}: ${editQueue.parent_or_target}`
            : ''
        }
        maxWidth="max-w-md"
      >
        {editQueue && (
          <form onSubmit={handleSaveSingleQueue} className="space-y-4">
            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1.5">
                Priority (1 Tertinggi — 8 Terendah)
              </label>
              {editQueue.queue_type === 'tree' ? (
                <select
                  value={editQueue.priority}
                  disabled={savingQueue}
                  onChange={e => setEditQueue(prev => ({ ...prev, priority: e.target.value }))}
                  className="w-full px-4 py-2.5 text-sm font-mono font-semibold rounded-xl border border-slate-200 bg-slate-50 focus:bg-white outline-none focus:border-indigo-500 transition"
                >
                  {[1, 2, 3, 4, 5, 6, 7, 8].map(p => (
                    <option key={p} value={String(p)}>
                      {p}{p === 1 ? ' (Tertinggi)' : p === 8 ? ' (Terendah)' : ''}
                    </option>
                  ))}
                </select>
              ) : (
                <input
                  type="text"
                  value={editQueue.priority}
                  disabled={savingQueue}
                  onChange={e => setEditQueue(prev => ({ ...prev, priority: e.target.value }))}
                  placeholder="8/8"
                  className="w-full px-4 py-2.5 text-sm font-mono rounded-xl border border-slate-200 bg-slate-50 focus:bg-white outline-none focus:border-indigo-500 transition"
                />
              )}
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1.5">
                  Limit-At
                </label>
                <input
                  type="text"
                  value={editQueue.limit_at}
                  disabled={savingQueue}
                  onChange={e => setEditQueue(prev => ({ ...prev, limit_at: e.target.value }))}
                  placeholder={editQueue.queue_type === 'simple' ? '10M/20M' : '10M'}
                  className="w-full px-4 py-2.5 text-sm font-mono rounded-xl border border-slate-200 bg-slate-50 focus:bg-white outline-none focus:border-indigo-500 transition"
                />
              </div>

              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1.5">
                  Max-Limit
                </label>
                <input
                  type="text"
                  value={editQueue.max_limit}
                  disabled={savingQueue}
                  onChange={e => setEditQueue(prev => ({ ...prev, max_limit: e.target.value }))}
                  placeholder={editQueue.queue_type === 'simple' ? '50M/100M' : '100M'}
                  className="w-full px-4 py-2.5 text-sm font-mono font-semibold rounded-xl border border-slate-200 bg-slate-50 focus:bg-white outline-none focus:border-indigo-500 transition"
                />
              </div>
            </div>

            <p className="text-xs text-slate-400">
              Format bandwidth: <code className="font-mono bg-slate-100 px-1 rounded text-slate-600">0</code> (unlimited), <code className="font-mono bg-slate-100 px-1 rounded text-slate-600">512k</code>, <code className="font-mono bg-slate-100 px-1 rounded text-slate-600">10M</code>, <code className="font-mono bg-slate-100 px-1 rounded text-slate-600">100M</code>, <code className="font-mono bg-slate-100 px-1 rounded text-slate-600">1G</code>.
            </p>

            {/* Enable / Disable Toggle */}
            <div className="flex items-center justify-between rounded-xl border border-slate-200 bg-slate-50 px-4 py-3">
              <div>
                <p className="text-sm font-medium text-slate-800">Status Queue</p>
                <p className="text-xs text-slate-500">
                  {editQueue.disabled ? 'Antrean dinonaktifkan (Disabled)' : 'Antrean aktif berjalan (Enabled)'}
                </p>
              </div>
              <button
                type="button"
                disabled={savingQueue}
                onClick={() => setEditQueue(prev => ({ ...prev, disabled: !prev.disabled }))}
                className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 focus:outline-none ${
                  !editQueue.disabled ? 'bg-emerald-500' : 'bg-slate-300'
                }`}
              >
                <span
                  className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow transition duration-200 ${
                    !editQueue.disabled ? 'translate-x-5' : 'translate-x-0'
                  }`}
                />
              </button>
            </div>

            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                disabled={savingQueue}
                onClick={() => setEditQueue(null)}
                className="px-4 py-2.5 text-sm font-medium text-slate-600 hover:text-slate-800 hover:bg-slate-100 rounded-xl transition cursor-pointer"
              >
                Batal
              </button>
              <button
                type="submit"
                disabled={savingQueue}
                className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-bold text-white bg-zinc-900 hover:bg-zinc-800 rounded-xl shadow-sm shadow-zinc-200 disabled:opacity-50 transition cursor-pointer"
              >
                {savingQueue && <Loader2 size={15} className="animate-spin" />}
                Simpan ke Router
              </button>
            </div>
          </form>
        )}
      </Modal>
    </div>
  )
}

