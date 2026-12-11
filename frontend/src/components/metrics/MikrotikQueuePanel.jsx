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
  Columns2,
  List,
} from 'lucide-react'
import { queueModeService, getModeColor } from '../../services/queueMode.service'
import { useAuth } from '../../context/AuthContext'
import QueueModeConfirmModal from './QueueModeConfirmModal'
import PrioritySelect from './PrioritySelect'
import Modal from '../ui/Modal'
import { buildQueueHierarchy, groupQueueHierarchy } from '../../utils/queueTree'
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
  const [treeLayout, setTreeLayout] = useState('split') // 'split' | 'table'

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

  const { treeDisplayRows, allTreeParentNames, parentGroups, standaloneTreeRows } = useMemo(() => {
    const nodes = buildQueueHierarchy(queueTrees, {
      getName: t => t.name,
      getParent: t => t.parent,
      collapsedSet: collapsedTrees,
      search,
    })
    const parents = nodes.filter(n => n.hasChildren).map(n => n.name)
    const { parentGroups: groups, standaloneRows: standalone } = groupQueueHierarchy(nodes)

    return {
      treeDisplayRows: nodes,
      allTreeParentNames: parents,
      parentGroups: groups,
      standaloneTreeRows: standalone,
    }
  }, [queueTrees, collapsedTrees, search])

  const renderTreeStatusBadge = (t) => {
    if (t.disabled) {
      return (
        <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-medium bg-slate-100 text-slate-500">
          Disabled
        </span>
      )
    }
    if (t.is_overloaded) {
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-rose-100 text-rose-700 animate-pulse">
          <AlertTriangle size={11} /> OVERLOAD
        </span>
      )
    }
    if (t.usage_percent >= 80) {
      return (
        <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-semibold bg-amber-100 text-amber-700">
          Warning
        </span>
      )
    }
    return (
      <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-semibold bg-emerald-100 text-emerald-700">
        Normal
      </span>
    )
  }

  const renderCompactTraffic = (rateFormatted, maxFormatted, percent, isOverloaded) => {
    const clamped = Math.min(percent ?? 0, 100)
    let barColor = 'bg-emerald-500'
    let pctColor = 'text-slate-500'
    if (percent >= threshold || isOverloaded) {
      barColor = 'bg-rose-500'
      pctColor = 'text-rose-600 font-bold'
    } else if (percent >= 80) {
      barColor = 'bg-amber-500'
      pctColor = 'text-amber-600 font-semibold'
    }

    return (
      <div className="w-full space-y-1">
        <div className="flex items-baseline justify-between gap-2 text-[11px] leading-tight">
          <span className="font-medium text-slate-700 truncate">
            {rateFormatted} <span className="text-slate-400 font-normal">/ {maxFormatted}</span>
          </span>
          <span className={`font-mono text-[10px] shrink-0 ${pctColor}`}>
            {clamped}%
          </span>
        </div>
        <div className="w-full h-1.5 bg-slate-100 rounded-full overflow-hidden">
          <motion.div
            initial={{ width: 0 }}
            animate={{ width: `${clamped}%` }}
            transition={{ duration: 0.4, ease: 'easeOut' }}
            className={`h-full rounded-full ${barColor} ${percent >= threshold ? 'animate-pulse' : ''}`}
          />
        </div>
      </div>
    )
  }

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
              <div className="w-10 h-10 rounded-xl bg-zinc-900 text-white flex items-center justify-center shrink-0">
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
          {queueType === 'tree' && parentGroups.length > 0 && (
            <div className="inline-flex items-center bg-slate-100 p-0.5 rounded-lg border border-slate-200/70 shrink-0">
              <button
                type="button"
                onClick={() => setTreeLayout('split')}
                className={`inline-flex items-center gap-1 px-2 py-1 text-[11px] font-semibold rounded-md transition cursor-pointer ${
                  treeLayout === 'split'
                    ? 'bg-white text-slate-800 shadow-xs'
                    : 'text-slate-500 hover:text-slate-700'
                }`}
                title="Tampilan 2 kolom berdampingan (Download & Upload)"
              >
                <Columns2 size={12} />
                <span className="hidden md:inline">Split</span>
              </button>
              <button
                type="button"
                onClick={() => setTreeLayout('table')}
                className={`inline-flex items-center gap-1 px-2 py-1 text-[11px] font-semibold rounded-md transition cursor-pointer ${
                  treeLayout === 'table'
                    ? 'bg-white text-slate-800 shadow-xs'
                    : 'text-slate-500 hover:text-slate-700'
                }`}
                title="Tampilan tabel tunggal penuh"
              >
                <List size={12} />
                <span className="hidden md:inline">Tabel</span>
              </button>
            </div>
          )}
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
              className="w-full pl-9 pr-3 py-1.5 text-xs bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-zinc-900/10 focus:border-zinc-900 text-slate-700"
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
        treeDisplayRows.length === 0 ? (
          <div className="border border-slate-200 rounded-xl bg-white shadow-sm py-10 text-center text-xs text-slate-400 italic">
            Tidak ada Queue Tree yang ditemukan.
          </div>
        ) : treeLayout === 'split' && parentGroups.length > 0 ? (
          <div className="space-y-4">
            <div className={`grid grid-cols-1 ${parentGroups.length >= 2 ? 'xl:grid-cols-2' : ''} gap-4 items-start`}>
              {parentGroups.map(({ root, children, direction }) => {
                const t = root.item
                const isCollapsed = collapsedTrees.has(t.name)
                const isDownload = direction === 'download'
                const isUpload = direction === 'upload'

                const headerTint = t.is_overloaded
                  ? 'bg-rose-50/70 border-rose-200'
                  : 'bg-slate-50/80 border-slate-200/80'

                const iconWrap = isDownload
                  ? 'bg-zinc-900 text-white'
                  : isUpload
                  ? 'bg-white border border-slate-300 text-zinc-800'
                  : 'bg-slate-200 text-slate-700'

                const subBadge = 'bg-white border border-slate-200 text-slate-600'

                return (
                  <div
                    key={t.id || t.name}
                    className={`rounded-2xl border bg-white shadow-sm overflow-hidden ${
                      t.is_overloaded ? 'border-rose-300' : 'border-slate-200'
                    }`}
                  >
                    {/* Parent Card Header */}
                    <div
                      onDoubleClick={() => canEditSingle && openEditQueue('tree', t)}
                      title={canEditSingle ? `Klik 2× untuk setting queue ${t.name}` : undefined}
                      className={`px-4 py-3 border-b ${headerTint} ${canEditSingle ? 'cursor-pointer select-none' : ''}`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2.5 min-w-0">
                          <button
                            type="button"
                            onClick={() => toggleCollapseTree(t.name)}
                            onDoubleClick={(e) => e.stopPropagation()}
                            className="w-6 h-6 rounded-lg bg-white border border-slate-200 hover:border-zinc-400 flex items-center justify-center text-slate-500 hover:text-zinc-900 shrink-0 cursor-pointer transition shadow-2xs"
                            title={isCollapsed ? 'Buka cabang' : 'Lipat cabang'}
                          >
                            {isCollapsed ? <ChevronRight size={13} /> : <ChevronDown size={13} />}
                          </button>

                          <div className={`w-7 h-7 rounded-lg flex items-center justify-center shrink-0 ${iconWrap}`}>
                            {isDownload ? (
                              <ArrowDown size={14} />
                            ) : isUpload ? (
                              <ArrowUp size={14} />
                            ) : (
                              <FolderTree size={14} />
                            )}
                          </div>

                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <span className="font-mono font-bold text-sm text-slate-900 truncate">
                                {t.name}
                              </span>
                              <span className={`text-[10px] font-semibold px-1.5 py-0.5 rounded-full shrink-0 ${subBadge}`}>
                                {root.descendantCount} sub
                              </span>
                            </div>
                            <div className="flex items-center gap-1.5 text-[11px] text-slate-500 font-mono mt-0.5 flex-wrap">
                              <span>parent: {t.parent}</span>
                              <span className="text-slate-300">•</span>
                              <span>Prio {t.priority ?? '8'}</span>
                              {t.limit_at_routeros && t.limit_at_routeros !== '0' && (
                                <>
                                  <span className="text-slate-300">•</span>
                                  <span>Limit-At {t.limit_at_routeros}</span>
                                </>
                              )}
                            </div>
                          </div>
                        </div>

                        <div className="flex items-center gap-1.5 shrink-0">
                          {t.dropped > 0 && (
                            <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold bg-rose-100 text-rose-700" title="Packet drops">
                              {t.dropped} drops
                            </span>
                          )}
                          {renderTreeStatusBadge(t)}
                          {canEditSingle && (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation()
                                openEditQueue('tree', t)
                              }}
                              onDoubleClick={(e) => e.stopPropagation()}
                              className="p-1.5 rounded-lg text-slate-400 hover:bg-white hover:text-zinc-900 transition cursor-pointer"
                              title={`Setting queue ${t.name}`}
                            >
                              <Pencil size={13} />
                            </button>
                          )}
                        </div>
                      </div>

                      <div className="mt-2.5">
                        {renderCompactTraffic(t.rate_formatted, t.max_limit_formatted, t.usage_percent, t.is_overloaded)}
                      </div>
                    </div>

                    {/* Child Table */}
                    {!isCollapsed && children.length > 0 && (
                      <div className="overflow-x-auto">
                        <table className="w-full text-left text-xs">
                          <thead className="bg-slate-50/70 border-b border-slate-100 text-slate-500 font-semibold uppercase tracking-wider text-[10px]">
                            <tr>
                              <th className="py-2 pl-4 pr-2">Nama Queue</th>
                              <th className="py-2 px-2 text-center w-12">Prio</th>
                              <th className="py-2 px-2 whitespace-nowrap w-16">Limit-At</th>
                              <th className="py-2 px-2 w-44">Trafik / Max</th>
                              <th className="py-2 px-2 text-center w-16">Drops</th>
                              <th className="py-2 px-2 text-right w-20">Status</th>
                              {canEditSingle && <th className="py-2 pl-1 pr-3 text-right w-10">Aksi</th>}
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100">
                            {children.map(({ item: child, depth, hasChildren: childHasKids, descendantCount: childDescCount }) => {
                              const childCollapsed = collapsedTrees.has(child.name)
                              const nestedDepth = Math.max(0, depth - 1)
                              return (
                                <tr
                                  key={child.id || child.name}
                                  onDoubleClick={() => canEditSingle && openEditQueue('tree', child)}
                                  title={canEditSingle ? `Klik 2× untuk setting queue ${child.name}` : undefined}
                                  className={`transition-colors ${
                                    canEditSingle ? 'cursor-pointer select-none' : ''
                                  } ${
                                    child.is_overloaded
                                      ? 'bg-rose-50/40 hover:bg-rose-50/70'
                                      : childHasKids
                                      ? 'bg-slate-50/70 hover:bg-slate-100/70'
                                      : 'hover:bg-slate-50/80'
                                  }`}
                                >
                                  <td className="py-2 pl-4 pr-2">
                                    <div
                                      className="flex items-center gap-1.5"
                                      style={{ paddingLeft: `${nestedDepth * 16}px` }}
                                    >
                                      {nestedDepth > 0 && (
                                        <span className="text-slate-300 font-mono text-[11px] select-none shrink-0">└─</span>
                                      )}
                                      {childHasKids ? (
                                        <button
                                          type="button"
                                          onClick={() => toggleCollapseTree(child.name)}
                                          onDoubleClick={(e) => e.stopPropagation()}
                                          className="w-4 h-4 rounded bg-white border border-slate-200 hover:border-zinc-400 flex items-center justify-center text-slate-500 hover:text-zinc-900 shrink-0 cursor-pointer transition"
                                          title={childCollapsed ? 'Buka cabang' : 'Lipat cabang'}
                                        >
                                          {childCollapsed ? <ChevronRight size={10} /> : <ChevronDown size={10} />}
                                        </button>
                                      ) : (
                                        <span
                                          className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                                            child.disabled
                                              ? 'bg-slate-300'
                                              : child.is_overloaded
                                              ? 'bg-rose-500'
                                              : child.usage_percent >= 80
                                              ? 'bg-amber-500'
                                              : 'bg-zinc-500'
                                          }`}
                                        />
                                      )}
                                      <div className="min-w-0">
                                        <div className="flex items-center gap-1.5">
                                          <span className={`font-mono truncate ${childHasKids ? 'font-bold text-slate-900' : 'font-semibold text-slate-800'} ${child.disabled ? 'opacity-60' : ''}`}>
                                            {child.name}
                                          </span>
                                          {childHasKids && (
                                            <span className="text-[9px] font-semibold px-1.5 py-0.5 rounded-full bg-slate-200/80 text-slate-700 shrink-0">
                                              {childDescCount} sub
                                            </span>
                                          )}
                                        </div>
                                        {child.comment && (
                                          <div className="text-[10px] text-slate-400 italic truncate max-w-[200px]">
                                            {child.comment}
                                          </div>
                                        )}
                                      </div>
                                    </div>
                                  </td>
                                  <td className="py-2 px-2 text-center">
                                    <span className="inline-flex items-center justify-center w-5 h-5 rounded-md bg-slate-100 font-mono font-bold text-slate-700 text-[11px]">
                                      {child.priority ?? '8'}
                                    </span>
                                  </td>
                                  <td className="py-2 px-2 font-mono text-[11px] whitespace-nowrap">
                                    <span className={child.limit_at_routeros && child.limit_at_routeros !== '0' ? 'text-slate-700 font-medium' : 'text-slate-400'}>
                                      {child.limit_at_routeros ?? '0'}
                                    </span>
                                  </td>
                                  <td className="py-2 px-2">
                                    {renderCompactTraffic(child.rate_formatted, child.max_limit_formatted, child.usage_percent, child.is_overloaded)}
                                  </td>
                                  <td className="py-2 px-2 text-center">
                                    {child.dropped > 0 ? (
                                      <span className="inline-flex items-center px-1.5 py-0.5 rounded-full text-[10px] font-bold bg-rose-100 text-rose-700">
                                        {child.dropped}
                                      </span>
                                    ) : (
                                      <span className="text-slate-400 font-mono text-[11px]">0</span>
                                    )}
                                  </td>
                                  <td className="py-2 px-2 text-right whitespace-nowrap">
                                    {renderTreeStatusBadge(child)}
                                  </td>
                                  {canEditSingle && (
                                    <td className="py-2 pl-1 pr-3 text-right">
                                      <button
                                        type="button"
                                        onClick={() => openEditQueue('tree', child)}
                                        className="p-1 rounded-lg text-slate-400 hover:bg-slate-100 hover:text-zinc-900 transition cursor-pointer"
                                        title={`Setting queue ${child.name}`}
                                      >
                                        <Pencil size={13} />
                                      </button>
                                    </td>
                                  )}
                                </tr>
                              )
                            })}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </div>
                )
              })}
            </div>

            {/* Standalone Queue Trees (root entries without children) */}
            {standaloneTreeRows.length > 0 && (
              <div className="border border-slate-200 rounded-2xl overflow-hidden bg-white shadow-sm">
                <div className="px-4 py-2.5 bg-slate-50/80 border-b border-slate-200/80 flex items-center justify-between">
                  <span className="font-display font-bold text-xs text-slate-700 uppercase tracking-wider">
                    Queue Tree Lainnya ({standaloneTreeRows.length})
                  </span>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-slate-50/50 border-b border-slate-100 text-slate-500 font-semibold uppercase tracking-wider text-[10px]">
                      <tr>
                        <th className="py-2 px-4">Nama Tree</th>
                        <th className="py-2 px-3">Parent</th>
                        <th className="py-2 px-2 text-center w-14">Prio</th>
                        <th className="py-2 px-3 w-20">Limit-At</th>
                        <th className="py-2 px-3 w-48">Trafik / Max</th>
                        <th className="py-2 px-2 text-center w-16">Drops</th>
                        <th className="py-2 px-3 text-right w-24">Status</th>
                        {canEditSingle && <th className="py-2 px-3 text-right w-12">Aksi</th>}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {standaloneTreeRows.map(({ item: t }) => (
                        <tr
                          key={t.id || t.name}
                          onDoubleClick={() => canEditSingle && openEditQueue('tree', t)}
                          title={canEditSingle ? `Klik 2× untuk setting queue ${t.name}` : undefined}
                          className={`hover:bg-slate-50/70 transition-colors ${canEditSingle ? 'cursor-pointer select-none' : ''} ${t.is_overloaded ? 'bg-rose-50/40' : ''}`}
                        >
                          <td className="py-2 px-4 font-mono font-semibold text-slate-800">
                            <div>{t.name}</div>
                            {t.comment && <div className="text-[10px] text-slate-400 italic font-sans font-normal">{t.comment}</div>}
                          </td>
                          <td className="py-2 px-3 font-mono text-slate-500">{t.parent}</td>
                          <td className="py-2 px-2 text-center">
                            <span className="inline-flex items-center justify-center w-5 h-5 rounded-md bg-slate-100 font-mono font-bold text-slate-700 text-[11px]">
                              {t.priority ?? '8'}
                            </span>
                          </td>
                          <td className="py-2 px-3 font-mono text-slate-600">{t.limit_at_routeros ?? '0'}</td>
                          <td className="py-2 px-3">
                            {renderCompactTraffic(t.rate_formatted, t.max_limit_formatted, t.usage_percent, t.is_overloaded)}
                          </td>
                          <td className="py-2 px-2 text-center">
                            {t.dropped > 0 ? (
                              <span className="inline-flex items-center px-1.5 py-0.5 rounded-full text-[10px] font-bold bg-rose-100 text-rose-700">
                                {t.dropped}
                              </span>
                            ) : (
                              <span className="text-slate-400 font-mono text-[11px]">0</span>
                            )}
                          </td>
                          <td className="py-2 px-3 text-right">{renderTreeStatusBadge(t)}</td>
                          {canEditSingle && (
                            <td className="py-2 px-3 text-right">
                              <button
                                type="button"
                                onClick={() => openEditQueue('tree', t)}
                                className="p-1 rounded-lg text-slate-400 hover:bg-slate-100 hover:text-zinc-900 transition cursor-pointer"
                                title={`Setting queue ${t.name}`}
                              >
                                <Pencil size={13} />
                              </button>
                            </td>
                          )}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </div>
        ) : (
          <div className="border border-slate-200 rounded-xl overflow-hidden bg-white shadow-sm">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50/80 border-b border-slate-200 text-slate-600 font-semibold uppercase tracking-wider text-[11px]">
                  <tr>
                    <th className="py-2.5 px-4">Nama Tree</th>
                    <th className="py-2.5 px-3">Parent</th>
                    <th className="py-2.5 px-2 text-center w-16">Priority</th>
                    <th className="py-2.5 px-3 w-24">Limit-At</th>
                    <th className="py-2.5 px-3 w-52">Trafik / Max Limit</th>
                    <th className="py-2.5 px-2 text-center w-20">Drops</th>
                    <th className="py-2.5 px-3 text-right w-24">Status</th>
                    {canEditSingle && <th className="py-2.5 px-3 text-right w-14">Aksi</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {treeDisplayRows.map(({ item: t, depth, hasChildren, descendantCount }) => {
                    const isCollapsed = collapsedTrees.has(t.name)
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
                            ? 'bg-slate-50/80 hover:bg-slate-100/70'
                            : 'hover:bg-slate-50/70'
                        }`}
                      >
                        <td className="py-2.5 px-4">
                          <div
                            className="flex items-center gap-1.5"
                            style={{ paddingLeft: `${depth * 20}px` }}
                          >
                            {depth > 0 && (
                              <span className="text-slate-300 font-mono text-xs select-none shrink-0">└─</span>
                            )}
                            {hasChildren ? (
                              <button
                                type="button"
                                onClick={() => toggleCollapseTree(t.name)}
                                onDoubleClick={(e) => e.stopPropagation()}
                                className="w-5 h-5 rounded-md bg-white border border-slate-200 hover:border-zinc-400 flex items-center justify-center text-slate-500 hover:text-zinc-900 shrink-0 cursor-pointer transition"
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
                                  <span className="text-[9px] font-semibold px-1.5 py-0.5 rounded-full bg-white border border-slate-200 text-slate-600">
                                    {descendantCount} sub
                                  </span>
                                )}
                              </div>
                              {t.comment && <div className="text-[11px] text-slate-400 italic mt-0.5">{t.comment}</div>}
                            </div>
                          </div>
                        </td>
                        <td className="py-2.5 px-3 font-mono text-slate-600">
                          {t.parent}
                        </td>
                        <td className="py-2.5 px-2 text-center">
                          <span className="inline-flex items-center justify-center w-6 h-6 rounded-lg bg-slate-100 font-mono font-bold text-slate-700 text-[11px]">
                            {t.priority ?? '8'}
                          </span>
                        </td>
                        <td className="py-2.5 px-3 font-mono text-slate-600">
                          {t.limit_at_routeros ?? '0'}
                        </td>
                        <td className="py-2.5 px-3">
                          {renderCompactTraffic(t.rate_formatted, t.max_limit_formatted, t.usage_percent, t.is_overloaded)}
                        </td>
                        <td className="py-2.5 px-2 text-center">
                          {t.dropped > 0 ? (
                            <span className="inline-flex items-center gap-0.5 px-2 py-0.5 rounded-full text-[11px] font-bold bg-rose-100 text-rose-700">
                              {t.dropped}
                            </span>
                          ) : (
                            <span className="text-slate-400 font-mono text-xs">0</span>
                          )}
                        </td>
                        <td className="py-2.5 px-3 text-right">
                          {renderTreeStatusBadge(t)}
                        </td>
                        {canEditSingle && (
                          <td className="py-2.5 px-3 text-right">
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
                  })}
                </tbody>
              </table>
            </div>
          </div>
        )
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
                <PrioritySelect
                  value={editQueue.priority}
                  disabled={savingQueue}
                  size="md"
                  onChange={val => setEditQueue(prev => ({ ...prev, priority: val }))}
                />
              ) : (
                <input
                  type="text"
                  value={editQueue.priority}
                  disabled={savingQueue}
                  onChange={e => setEditQueue(prev => ({ ...prev, priority: e.target.value }))}
                  placeholder="8/8"
                  className="w-full px-4 py-2.5 text-sm font-mono rounded-xl border border-slate-200 bg-slate-50 focus:bg-white outline-none focus:border-zinc-900 focus:ring-2 focus:ring-zinc-900/10 transition"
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
                  className="w-full px-4 py-2.5 text-sm font-mono rounded-xl border border-slate-200 bg-slate-50 focus:bg-white outline-none focus:border-zinc-900 focus:ring-2 focus:ring-zinc-900/10 transition"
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
                  className="w-full px-4 py-2.5 text-sm font-mono font-semibold rounded-xl border border-slate-200 bg-slate-50 focus:bg-white outline-none focus:border-zinc-900 focus:ring-2 focus:ring-zinc-900/10 transition"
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

