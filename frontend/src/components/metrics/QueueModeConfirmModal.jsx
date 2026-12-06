import { useState, useEffect, useMemo } from 'react'
import * as Dialog from '@radix-ui/react-dialog'
import {
  X,
  ArrowRight,
  AlertTriangle,
  CheckCircle2,
  Sliders,
  Search,
  RefreshCw,
  Loader2,
  Info,
} from 'lucide-react'
import { queueModeService, getModeColor } from '../../services/queueMode.service'
import { buildQueueHierarchy } from '../../utils/queueTree'
import { toast } from '../../utils/toast'

/**
 * QueueModeConfirmModal
 *
 * Fetches live router queue values vs target mode settings (Before -> After diff),
 * displays full priority / limit-at / max-limit details, and applies changes upon confirmation.
 */
export default function QueueModeConfirmModal({
  open,
  onOpenChange,
  deviceId,
  modeId,
  onApplied,
}) {
  const [loading, setLoading]       = useState(false)
  const [applying, setApplying]     = useState(false)
  const [error, setError]           = useState(null)
  const [preview, setPreview]       = useState(null)
  const [search, setSearch]         = useState('')
  const [onlyChanged, setOnlyChanged] = useState(false)

  useEffect(() => {
    if (!open || !deviceId || !modeId) return
    let cancelled = false

    const loadPreview = async () => {
      setLoading(true)
      setError(null)
      setPreview(null)
      setSearch('')
      setOnlyChanged(false)
      try {
        const data = await queueModeService.preview(deviceId, modeId)
        if (!cancelled) setPreview(data)
      } catch (err) {
        if (!cancelled) {
          const msg = err?.response?.data?.details || err?.response?.data?.error || 'Gagal memuat preview dari router MikroTik.'
          setError(msg)
        }
      } finally {
        if (!cancelled) setLoading(false)
      }
    }

    loadPreview()
    return () => { cancelled = true }
  }, [open, deviceId, modeId])

  const filteredDiffs = useMemo(() => {
    const diffs = preview?.diffs ?? []
    const treeDiffs = diffs.filter(d => d.queue_type === 'tree')
    const simpleDiffs = diffs.filter(d => d.queue_type === 'simple')
    const out = []

    // When onlyChanged is enabled, keep only changed/missing items + their actual parent ancestors
    let visibleTreeSet = null
    if (onlyChanged) {
      const parentByName = new Map()
      for (const d of treeDiffs) {
        parentByName.set(d.queue_name, d.parent_or_target || '')
      }
      visibleTreeSet = new Set()
      for (const d of treeDiffs) {
        if (d.status !== 'unchanged') {
          visibleTreeSet.add(d.queue_name)
          // Walk up ancestors so changed child still shows under its real parent (if parent is in mode)
          let p = d.parent_or_target || ''
          const guard = new Set([d.queue_name])
          while (p && parentByName.has(p) && !guard.has(p)) {
            guard.add(p)
            visibleTreeSet.add(p)
            p = parentByName.get(p) || ''
          }
        }
      }
    }

    const treeNodes = buildQueueHierarchy(treeDiffs, {
      getName: d => d.queue_name,
      getParent: d => d.parent_or_target,
      search,
    })

    for (const n of treeNodes) {
      if (visibleTreeSet && !visibleTreeSet.has(n.name)) continue
      out.push({
        row: n.item,
        depth: n.depth,
        hasChildren: n.hasChildren,
      })
    }

    const q = search.trim().toLowerCase()
    for (const d of simpleDiffs) {
      if (onlyChanged && d.status === 'unchanged') continue
      if (
        q &&
        !d.queue_name.toLowerCase().includes(q) &&
        !(d.parent_or_target && d.parent_or_target.toLowerCase().includes(q))
      ) {
        continue
      }
      out.push({ row: d, depth: 0, hasChildren: false })
    }

    return out
  }, [preview, search, onlyChanged])

  const handleConfirmApply = async () => {
    if (!deviceId || !modeId) return
    setApplying(true)
    try {
      const res = await queueModeService.apply(deviceId, modeId)
      const r = res.result
      toast.success(
        `Mode "${res.mode?.name}" aktif! ${r.updated_count} queue diperbarui` +
        (r.missing_count > 0 ? `, ${r.missing_count} tidak ditemukan di router.` : '.')
      )
      onOpenChange(false)
      onApplied?.(res)
    } catch (err) {
      const msg = err?.response?.data?.details || err?.response?.data?.error || 'Gagal menerapkan mode queue ke router.'
      toast.error(msg)
    } finally {
      setApplying(false)
    }
  }

  const modeColor = getModeColor(preview?.mode?.color)
  const summary   = preview?.summary

  return (
    <Dialog.Root open={open} onOpenChange={(next) => { if (!applying) onOpenChange(next) }}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs animate-fade-in" />
        <Dialog.Content className="fixed left-1/2 top-1/2 z-50 w-[95vw] max-w-4xl max-h-[88vh] -translate-x-1/2 -translate-y-1/2 rounded-2xl border border-slate-200 bg-white shadow-2xl flex flex-col overflow-hidden focus:outline-none">
          {/* Header */}
          <div className="px-6 py-4 border-b border-slate-100 flex items-start justify-between gap-4 bg-slate-50/70 shrink-0">
            <div className="flex items-start gap-3 min-w-0">
              <div className="w-10 h-10 rounded-xl bg-indigo-50 text-indigo-600 flex items-center justify-center shrink-0 mt-0.5">
                <Sliders size={19} />
              </div>
              <div className="min-w-0">
                <Dialog.Title className="font-display font-bold text-xl text-slate-900 flex flex-wrap items-center gap-2.5">
                  <span>Konfirmasi Switch Mode Queue</span>
                  {preview?.mode && (
                    <span className={`inline-flex items-center gap-1.5 text-xs font-semibold px-2.5 py-1 rounded-full border ${modeColor.badge}`}>
                      <span className={`w-2 h-2 rounded-full ${modeColor.dot}`} />
                      {preview.mode.name}
                    </span>
                  )}
                </Dialog.Title>
                <Dialog.Description className="text-sm text-slate-500 mt-1">
                  {preview?.device ? (
                    <>
                      Router <strong className="text-slate-700">{preview.device.name}</strong> ({preview.device.ip_address})
                      {preview.active_mode && preview.active_mode.id !== preview.mode?.id && (
                        <>
                          {' · '}
                          <span className="text-slate-400">Mode aktif saat ini:</span>{' '}
                          <strong className="text-slate-700">{preview.active_mode.name}</strong>
                        </>
                      )}
                    </>
                  ) : (
                    'Memeriksa konfigurasi queue langsung dari router MikroTik...'
                  )}
                </Dialog.Description>
              </div>
            </div>

            <button
              type="button"
              disabled={applying}
              onClick={() => onOpenChange(false)}
              className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-200/70 transition disabled:opacity-40"
            >
              <X size={16} />
            </button>
          </div>

          {/* Body */}
          <div className="flex-1 overflow-y-auto p-6 space-y-4">
            {loading && (
              <div className="py-16 flex flex-col items-center justify-center text-slate-400 gap-3">
                <RefreshCw size={26} className="animate-spin text-indigo-500" />
                <p className="text-sm font-medium text-slate-600">Menarik data queue aktual dari router MikroTik...</p>
                <p className="text-xs text-slate-400">Membandingkan Priority, Limit-At, dan Max-Limit saat ini dengan target mode.</p>
              </div>
            )}

            {error && !loading && (
              <div className="rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-700 flex items-start gap-3">
                <AlertTriangle size={18} className="shrink-0 mt-0.5 text-rose-500" />
                <div>
                  <p className="font-semibold">Gagal Memuat Preview Router</p>
                  <p className="text-xs mt-1">{error}</p>
                </div>
              </div>
            )}

            {preview && !loading && (
              <>
                {preview.mode?.description && (
                  <div className="rounded-xl border border-slate-200 bg-slate-50/70 px-3.5 py-2.5 text-xs text-slate-600 flex items-start gap-2">
                    <Info size={14} className="text-slate-400 shrink-0 mt-0.5" />
                    <span>{preview.mode.description}</span>
                  </div>
                )}

                {/* Summary Badges */}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                  <div className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5">
                    <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">Total Queue Mode</p>
                    <p className="font-display font-bold text-xl text-slate-900 mt-0.5">{summary.total_items}</p>
                  </div>
                  <div className="rounded-xl border border-indigo-200 bg-indigo-50/70 px-3 py-2.5">
                    <p className="text-[10px] font-semibold uppercase tracking-wider text-indigo-600">Akan Diubah</p>
                    <p className="font-display font-bold text-xl text-indigo-700 mt-0.5">{summary.will_change}</p>
                  </div>
                  <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 px-3 py-2.5">
                    <p className="text-[10px] font-semibold uppercase tracking-wider text-emerald-600">Sudah Sesuai</p>
                    <p className="font-display font-bold text-xl text-emerald-700 mt-0.5">{summary.unchanged}</p>
                  </div>
                  <div className={`rounded-xl border px-3 py-2.5 ${
                    summary.missing_on_router > 0
                      ? 'border-amber-300 bg-amber-50'
                      : 'border-slate-200 bg-slate-50'
                  }`}>
                    <p className={`text-[10px] font-semibold uppercase tracking-wider ${
                      summary.missing_on_router > 0 ? 'text-amber-700' : 'text-slate-400'
                    }`}>Tidak Ada di Router</p>
                    <p className={`font-display font-bold text-xl mt-0.5 ${
                      summary.missing_on_router > 0 ? 'text-amber-700' : 'text-slate-700'
                    }`}>{summary.missing_on_router}</p>
                  </div>
                </div>

                {summary.missing_on_router > 0 && (
                  <div className="rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-800 flex items-start gap-2">
                    <AlertTriangle size={15} className="shrink-0 mt-0.5 text-amber-600" />
                    <span>
                      Terdapat <strong>{summary.missing_on_router} queue</strong> pada mode ini yang tidak ditemukan di router MikroTik (mungkin sudah diganti nama/dihapus). Queue tersebut akan otomatis dilewati saat penerapan.
                    </span>
                  </div>
                )}

                {/* Search & Filter */}
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="relative w-full sm:w-64">
                    <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                    <input
                      type="text"
                      value={search}
                      onChange={e => setSearch(e.target.value)}
                      placeholder="Cari nama queue..."
                      className="w-full pl-9 pr-3 py-2 text-sm rounded-xl border border-slate-200 bg-white outline-none focus:border-indigo-400"
                    />
                  </div>
                  <label className="inline-flex items-center gap-2 text-sm font-medium text-slate-600 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={onlyChanged}
                      onChange={e => setOnlyChanged(e.target.checked)}
                      className="w-4 h-4 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
                    />
                    Tampilkan hanya yang berubah / hilang ({summary.will_change + summary.missing_on_router})
                  </label>
                </div>

                {/* Before -> After Diff Table */}
                <div className="border border-slate-200 rounded-xl overflow-hidden">
                  <div className="overflow-x-auto max-h-[340px]">
                    <table className="w-full text-left text-xs">
                      <thead className="bg-slate-50 border-b border-slate-200 text-[10px] font-bold uppercase tracking-wider text-slate-500 sticky top-0 z-10">
                        <tr>
                          <th className="py-2.5 px-3">Queue</th>
                          <th className="py-2.5 px-3">Priority</th>
                          <th className="py-2.5 px-3">Limit-At</th>
                          <th className="py-2.5 px-3">Max-Limit</th>
                          <th className="py-2.5 px-3 text-right">Status</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {filteredDiffs.length === 0 ? (
                          <tr>
                            <td colSpan="5" className="py-8 text-center text-slate-400">
                              Tidak ada queue yang cocok dengan filter.
                            </td>
                          </tr>
                        ) : (
                          filteredDiffs.map(({ row, depth, hasChildren }) => (
                            <tr
                              key={`${row.queue_type}:${row.queue_name}`}
                              className={
                                row.status === 'missing'
                                  ? 'bg-amber-50/50'
                                  : row.status === 'changed'
                                  ? 'bg-indigo-50/30'
                                  : hasChildren
                                  ? 'bg-slate-50/70'
                                  : ''
                              }
                            >
                              <td className="py-2.5 px-3">
                                <div
                                  className="flex items-center gap-1.5"
                                  style={{ paddingLeft: `${depth * 18}px` }}
                                >
                                  {depth > 0 && (
                                    <span className="text-slate-300 font-mono text-xs select-none shrink-0">└─</span>
                                  )}
                                  <div className="min-w-0">
                                    <div className="flex items-center gap-1.5 flex-wrap">
                                      <span className={`font-mono ${hasChildren ? 'font-bold text-slate-900' : 'font-semibold text-slate-800'}`}>
                                        {row.queue_name}
                                      </span>
                                      {hasChildren && (
                                        <span className="text-[9px] font-semibold px-1.5 py-0.5 rounded-full bg-indigo-100 text-indigo-700">
                                          Parent
                                        </span>
                                      )}
                                      {row.queue_type === 'simple' && (
                                        <span className="text-[9px] font-mono uppercase px-1.5 py-0.5 rounded bg-violet-50 text-violet-700">
                                          simple
                                        </span>
                                      )}
                                    </div>
                                    {depth === 0 && row.parent_or_target && (
                                      <p className="text-[10px] text-slate-400 font-mono mt-0.5">{row.parent_or_target}</p>
                                    )}
                                  </div>
                                </div>
                              </td>

                              <td className="py-2.5 px-3 font-mono">
                                <DiffCell
                                  before={row.before?.priority}
                                  after={row.after.priority}
                                  changed={row.changes.priority}
                                  missing={row.status === 'missing'}
                                />
                              </td>

                              <td className="py-2.5 px-3 font-mono">
                                <DiffCell
                                  before={row.before?.limit_at}
                                  after={row.after.limit_at}
                                  changed={row.changes.limit_at}
                                  missing={row.status === 'missing'}
                                />
                              </td>

                              <td className="py-2.5 px-3 font-mono">
                                <DiffCell
                                  before={row.before?.max_limit}
                                  after={row.after.max_limit}
                                  changed={row.changes.max_limit}
                                  missing={row.status === 'missing'}
                                />
                              </td>

                              <td className="py-2.5 px-3 text-right">
                                {row.status === 'missing' ? (
                                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-amber-100 text-amber-800">
                                    Skip (Hilang)
                                  </span>
                                ) : row.status === 'changed' ? (
                                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-indigo-100 text-indigo-700">
                                    Berubah
                                  </span>
                                ) : (
                                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-medium bg-emerald-50 text-emerald-700">
                                    <CheckCircle2 size={10} /> Sama
                                  </span>
                                )}
                              </td>
                            </tr>
                          ))
                        )}
                      </tbody>
                    </table>
                  </div>
                </div>
              </>
            )}
          </div>

          {/* Footer */}
          <div className="px-6 py-4 border-t border-slate-100 bg-slate-50/70 flex flex-wrap items-center justify-between gap-3 shrink-0">
            <p className="text-xs text-slate-400">
              Perubahan diterapkan langsung ke MikroTik, dicatat ke log audit, dan dikirim notifikasi ke Telegram.
            </p>
            <div className="flex items-center gap-2.5 ml-auto">
              <button
                type="button"
                disabled={applying}
                onClick={() => onOpenChange(false)}
                className="px-4 py-2.5 text-sm font-medium rounded-xl border border-slate-200 bg-white text-slate-600 hover:bg-slate-100 disabled:opacity-50 transition cursor-pointer"
              >
                Batal
              </button>
              <button
                type="button"
                disabled={loading || !!error || applying || !preview}
                onClick={handleConfirmApply}
                className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-bold rounded-xl bg-zinc-900 text-white hover:bg-zinc-800 disabled:opacity-50 transition shadow-sm shadow-zinc-200 cursor-pointer"
              >
                {applying ? (
                  <>
                    <Loader2 size={16} className="animate-spin" />
                    Menerapkan ke Router...
                  </>
                ) : (
                  <>
                    <CheckCircle2 size={16} />
                    Konfirmasi & Terapkan Mode
                  </>
                )}
              </button>
            </div>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  )
}

function DiffCell({ before, after, changed, missing }) {
  if (missing) {
    return <span className="text-amber-700">{after}</span>
  }
  if (!changed) {
    return <span className="text-slate-500">{after}</span>
  }
  return (
    <span className="inline-flex items-center gap-1.5 flex-wrap">
      <span className="text-slate-400 line-through">{before}</span>
      <ArrowRight size={11} className="text-indigo-500 shrink-0" />
      <span className="px-1.5 py-0.5 rounded bg-indigo-100 text-indigo-800 font-bold">{after}</span>
    </span>
  )
}

