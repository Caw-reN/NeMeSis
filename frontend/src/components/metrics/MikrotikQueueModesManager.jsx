import { useState, useEffect, useMemo, useCallback } from 'react'
import {
  SlidersHorizontal,
  Plus,
  RefreshCw,
  Edit2,
  Copy,
  Trash2,
  Play,
  CheckCircle2,
  Search,
  ArrowLeft,
  Save,
  Loader2,
  Layers,
  Clock,
  Check,
  ChevronDown,
  ChevronRight,
  FolderTree,
  ArrowDown,
  ArrowUp,
  Columns2,
  List,
} from 'lucide-react'
import { queueModeService, MODE_COLORS, getModeColor } from '../../services/queueMode.service'
import QueueModeConfirmModal from './QueueModeConfirmModal'
import PrioritySelect from './PrioritySelect'
import { buildQueueHierarchy, getDescendantNames, groupQueueHierarchy } from '../../utils/queueTree'
import { toast } from '../../utils/toast'
import { timeAgo } from '../../utils/helpers'

const COLOR_KEYS = Object.keys(MODE_COLORS)

/**
 * MikrotikQueueModesManager
 *
 * Embedded CRUD manager for a single MikroTik router's queue modes.
 * Rendered inside the "Queue Modes" tab of MikrotikMetricsPanel.
 */
export default function MikrotikQueueModesManager({
  deviceId,
  deviceName,
  deviceIp,
  onModeApplied,
}) {
  const [modes, setModes]               = useState([])
  const [modesLoading, setModesLoading] = useState(true)

  // Editor state (null = list view, 'create' or mode object = editor view)
  const [editorMode, setEditorMode]     = useState(null)
  const [formName, setFormName]         = useState('')
  const [formDesc, setFormDesc]         = useState('')
  const [formColor, setFormColor]       = useState('indigo')
  const [editorRows, setEditorRows]     = useState([])
  const [syncingLive, setSyncingLive]   = useState(false)
  const [saving, setSaving]             = useState(false)

  // Editor filters
  const [rowSearch, setRowSearch]         = useState('')
  const [rowTypeFilter, setRowTypeFilter] = useState('all') // all | tree | simple
  const [onlyChecked, setOnlyChecked]     = useState(false)
  const [collapsedNodes, setCollapsedNodes] = useState(() => new Set())
  const [editorLayout, setEditorLayout]   = useState('split') // 'split' | 'table'

  // Apply confirmation modal state
  const [confirmState, setConfirmState]   = useState({ open: false, modeId: null })

  const fetchModes = useCallback(async () => {
    if (!deviceId) return
    setModesLoading(true)
    try {
      const list = await queueModeService.list(deviceId)
      setModes(list)
    } catch {
      toast.error('Gagal mengambil daftar mode queue.')
    } finally {
      setModesLoading(false)
    }
  }, [deviceId])

  useEffect(() => {
    setEditorMode(null)
    fetchModes()
  }, [deviceId, fetchModes])

  // Pull live queues from router MikroTik into editor rows
  const handleSyncFromRouter = useCallback(async (preserveExistingMap = null) => {
    if (!deviceId) return
    setSyncingLive(true)
    try {
      const res = await queueModeService.syncLive(deviceId)
      const liveItems = res.items ?? []

      if (preserveExistingMap) {
        const merged = []
        const seen = new Set()

        for (const live of liveItems) {
          const key = `${live.queue_type}:${live.queue_name}`
          seen.add(key)
          const saved = preserveExistingMap.get(key)
          if (saved) {
            merged.push({
              ...saved,
              parent_or_target: live.parent_or_target || saved.parent_or_target,
              disabled: live.disabled ?? false,
            })
          } else {
            merged.push({
              key,
              checked: false,
              queue_type: live.queue_type,
              queue_name: live.queue_name,
              parent_or_target: live.parent_or_target || '',
              priority: live.priority || (live.queue_type === 'simple' ? '8/8' : '8'),
              limit_at: live.limit_at || (live.queue_type === 'simple' ? '0/0' : '0'),
              max_limit: live.max_limit || (live.queue_type === 'simple' ? '0/0' : '0'),
              disabled: live.disabled ?? false,
            })
          }
        }

        for (const [key, saved] of preserveExistingMap.entries()) {
          if (!seen.has(key)) {
            merged.push({ ...saved, missingOnRouter: true })
          }
        }

        setEditorRows(merged)
        toast.success(`Berhasil sinkronisasi ${liveItems.length} queue dari router.`)
      } else {
        const rows = liveItems.map(live => ({
          key: `${live.queue_type}:${live.queue_name}`,
          checked: true,
          queue_type: live.queue_type,
          queue_name: live.queue_name,
          parent_or_target: live.parent_or_target || '',
          priority: live.priority || (live.queue_type === 'simple' ? '8/8' : '8'),
          limit_at: live.limit_at || (live.queue_type === 'simple' ? '0/0' : '0'),
          max_limit: live.max_limit || (live.queue_type === 'simple' ? '0/0' : '0'),
          disabled: live.disabled ?? false,
        }))
        setEditorRows(rows)
        if (rows.length === 0) {
          toast.warning('Router tidak memiliki Queue Tree maupun Simple Queue.')
        } else {
          toast.success(`Berhasil menarik ${rows.length} queue dari router (${res.tree_count} Tree, ${res.simple_count} Simple).`)
        }
      }
    } catch (err) {
      const msg = err?.response?.data?.details || err?.response?.data?.error || 'Gagal menarik queue dari router MikroTik.'
      toast.error(msg)
    } finally {
      setSyncingLive(false)
    }
  }, [deviceId])

  const openCreateEditor = () => {
    setEditorMode('create')
    setFormName('')
    setFormDesc('')
    setFormColor('indigo')
    setEditorRows([])
    setRowSearch('')
    setRowTypeFilter('all')
    setOnlyChecked(false)
    handleSyncFromRouter(null)
  }

  const openEditEditor = async (mode) => {
    try {
      const full = await queueModeService.get(mode.id)
      setEditorMode(full)
      setFormName(full.name)
      setFormDesc(full.description || '')
      setFormColor(full.color || 'indigo')
      setRowSearch('')
      setRowTypeFilter('all')
      setOnlyChecked(false)

      const initialRows = (full.items ?? []).map(item => ({
        key: `${item.queue_type}:${item.queue_name}`,
        checked: true,
        queue_type: item.queue_type,
        queue_name: item.queue_name,
        parent_or_target: item.parent_or_target || '',
        priority: item.priority,
        limit_at: item.limit_at,
        max_limit: item.max_limit,
        disabled: false,
      }))
      setEditorRows(initialRows)
    } catch {
      toast.error('Gagal memuat detail mode.')
    }
  }

  const handleDuplicate = async (mode) => {
    try {
      const res = await queueModeService.duplicate(mode.id)
      toast.success(res.message || 'Mode berhasil diduplikat.')
      fetchModes()
    } catch {
      toast.error('Gagal menduplikat mode.')
    }
  }

  const handleDelete = async (mode) => {
    if (!window.confirm(`Hapus mode "${mode.name}"? Pengaturan queue di router tidak akan berubah.`)) return
    try {
      const res = await queueModeService.remove(mode.id)
      toast.success(res.message || 'Mode berhasil dihapus.')
      fetchModes()
    } catch {
      toast.error('Gagal menghapus mode.')
    }
  }

  const updateRowField = (key, field, value) => {
    setEditorRows(prev => prev.map(r => (r.key === key ? { ...r, [field]: value } : r)))
  }

  const toggleCollapseNode = (name) => {
    setCollapsedNodes(prev => {
      const next = new Set(prev)
      if (next.has(name)) next.delete(name)
      else next.add(name)
      return next
    })
  }

  const toggleBranchChecked = (parentName, checkedVal) => {
    const treeRows = editorRows.filter(r => r.queue_type === 'tree')
    const descendants = getDescendantNames(treeRows, parentName, {
      getName: r => r.queue_name,
      getParent: r => r.parent_or_target,
    })
    const keysToUpdate = new Set([`tree:${parentName}`, ...descendants.map(n => `tree:${n}`)])
    setEditorRows(prev =>
      prev.map(r => (keysToUpdate.has(r.key) ? { ...r, checked: checkedVal } : r))
    )
  }

  // Build hierarchical display rows: Queue Trees nested by Parent -> Child, followed by Simple Queues
  const {
    displayRows,
    allParentNames,
    treeParentGroups,
    standaloneTreeRows,
    simpleDisplayRows,
  } = useMemo(() => {
    const treeItems = editorRows.filter(r => r.queue_type === 'tree')
    const simpleItems = editorRows.filter(r => r.queue_type === 'simple')
    const out = []
    const parentNames = []
    let groups = []
    let standalone = []
    const simpleOut = []

    if (rowTypeFilter === 'all' || rowTypeFilter === 'tree') {
      const treeFiltered = onlyChecked ? treeItems.filter(r => r.checked) : treeItems
      const hierarchy = buildQueueHierarchy(treeFiltered, {
        getName: r => r.queue_name,
        getParent: r => r.parent_or_target,
        collapsedSet: collapsedNodes,
        search: rowSearch,
      })
      const grouped = groupQueueHierarchy(hierarchy)
      groups = grouped.parentGroups
      standalone = grouped.standaloneRows

      for (const node of hierarchy) {
        if (node.hasChildren) parentNames.push(node.name)
        out.push({
          row: node.item,
          depth: node.depth,
          hasChildren: node.hasChildren,
          descendantCount: node.descendantCount,
        })
      }
    }

    if (rowTypeFilter === 'all' || rowTypeFilter === 'simple') {
      const q = rowSearch.trim().toLowerCase()
      for (const r of simpleItems) {
        if (onlyChecked && !r.checked) continue
        if (
          q &&
          !r.queue_name.toLowerCase().includes(q) &&
          !(r.parent_or_target && r.parent_or_target.toLowerCase().includes(q))
        ) {
          continue
        }
        const entry = { row: r, depth: 0, hasChildren: false, descendantCount: 0 }
        out.push(entry)
        simpleOut.push(entry)
      }
    }

    return {
      displayRows: out,
      allParentNames: parentNames,
      treeParentGroups: groups,
      standaloneTreeRows: standalone,
      simpleDisplayRows: simpleOut,
    }
  }, [editorRows, rowSearch, rowTypeFilter, onlyChecked, collapsedNodes])

  const checkedCount = useMemo(() => editorRows.filter(r => r.checked).length, [editorRows])

  const setFilteredChecked = (checkedVal) => {
    const visibleKeys = new Set(displayRows.map(d => d.row.key))
    setEditorRows(prev => prev.map(r => (visibleKeys.has(r.key) ? { ...r, checked: checkedVal } : r)))
  }

  const handleSaveEditor = async (e) => {
    e.preventDefault()
    if (!formName.trim()) {
      toast.warning('Nama mode wajib diisi.')
      return
    }
    const chosen = editorRows.filter(r => r.checked)
    if (chosen.length === 0) {
      toast.warning('Centang minimal 1 queue untuk disimpan dalam mode ini.')
      return
    }

    const payload = {
      device_id: Number(deviceId),
      name: formName.trim(),
      description: formDesc.trim() || null,
      color: formColor,
      items: chosen.map(r => ({
        queue_type: r.queue_type,
        queue_name: r.queue_name,
        parent_or_target: r.parent_or_target || null,
        priority: String(r.priority).trim() || (r.queue_type === 'simple' ? '8/8' : '8'),
        limit_at: String(r.limit_at).trim() || (r.queue_type === 'simple' ? '0/0' : '0'),
        max_limit: String(r.max_limit).trim() || (r.queue_type === 'simple' ? '0/0' : '0'),
      })),
    }

    setSaving(true)
    try {
      if (editorMode === 'create') {
        const res = await queueModeService.create(payload)
        toast.success(res.message || 'Mode baru berhasil disimpan.')
      } else {
        const res = await queueModeService.update(editorMode.id, payload)
        toast.success(res.message || 'Mode berhasil diperbarui.')
      }
      setEditorMode(null)
      fetchModes()
    } catch (err) {
      const msg = err?.response?.data?.message || 'Gagal menyimpan mode queue.'
      toast.error(msg)
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="space-y-4">
      {/* LIST VIEW */}
      {!editorMode && (
        <>
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div>
              <h3 className="font-display font-bold text-lg text-slate-900">
                Manajemen Mode Queue
              </h3>
              <p className="text-sm text-slate-500 mt-0.5">
                Buat profil bandwidth (misal: Hari Normal, Ujian Kampus A, Ujian Kampus B) untuk {deviceName || 'router ini'}.
              </p>
            </div>
            <button
              type="button"
              onClick={openCreateEditor}
              className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium rounded-xl bg-zinc-900 text-white hover:bg-zinc-800 transition shadow-sm shadow-zinc-200 cursor-pointer"
            >
              <Plus size={16} />
              Buat Mode Baru
            </button>
          </div>

          {modesLoading ? (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {[1, 2, 3].map(i => (
                <div key={i} className="h-40 rounded-2xl bg-slate-100 animate-pulse" />
              ))}
            </div>
          ) : modes.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-slate-300 bg-slate-50/50 p-10 text-center space-y-3">
              <SlidersHorizontal size={32} className="mx-auto text-slate-300" />
              <div>
                <p className="font-semibold text-sm text-slate-700">
                  Belum ada Mode Queue untuk {deviceName || 'router ini'}
                </p>
                <p className="text-xs text-slate-400 mt-1 max-w-md mx-auto">
                  Klik tombol di bawah untuk membuat mode pertama — daftar queue & bandwidth saat ini akan otomatis ditarik dari router sebagai template.
                </p>
              </div>
              <button
                type="button"
                onClick={openCreateEditor}
                className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium rounded-xl bg-zinc-900 text-white hover:bg-zinc-800 transition shadow-sm shadow-zinc-200 cursor-pointer"
              >
                <Plus size={16} />
                Buat Mode Pertama
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {modes.map(mode => {
                const c = getModeColor(mode.color)
                return (
                  <div
                    key={mode.id}
                    className={`rounded-2xl border bg-white p-5 shadow-sm flex flex-col justify-between gap-4 transition hover:shadow-md ${
                      mode.is_active ? 'border-emerald-300 ring-2 ring-emerald-100' : 'border-slate-200'
                    }`}
                  >
                    <div className="space-y-2.5">
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex items-center gap-2.5 min-w-0">
                          <span className={`w-3 h-3 rounded-full shrink-0 ${c.dot}`} />
                          <h4 className="font-display font-bold text-base text-slate-900 truncate">
                            {mode.name}
                          </h4>
                        </div>
                        {mode.is_active && (
                          <span className="inline-flex items-center gap-1 text-xs font-semibold px-2.5 py-0.5 rounded-full bg-emerald-100 text-emerald-700 shrink-0">
                            <CheckCircle2 size={12} /> Aktif
                          </span>
                        )}
                      </div>

                      {mode.description ? (
                        <p className="text-sm text-slate-500 line-clamp-2">{mode.description}</p>
                      ) : (
                        <p className="text-sm text-slate-300 italic">Tidak ada deskripsi</p>
                      )}

                      <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 pt-1">
                        <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-slate-100 text-slate-700 font-medium">
                          <Layers size={13} /> {mode.items_count ?? 0} Queue
                        </span>
                        {mode.last_applied_at && (
                          <span className="inline-flex items-center gap-1 text-slate-400">
                            <Clock size={12} />
                            Dipakai {timeAgo(mode.last_applied_at)}
                            {mode.applied_by?.name ? ` · ${mode.applied_by.name}` : ''}
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="flex items-center gap-2 pt-3 border-t border-slate-100">
                      <button
                        type="button"
                        onClick={() => setConfirmState({ open: true, modeId: mode.id })}
                        className={`flex-1 inline-flex items-center justify-center gap-2 px-4 py-2 text-sm font-medium rounded-xl transition cursor-pointer ${
                          mode.is_active
                            ? 'bg-emerald-50 text-emerald-700 border border-emerald-200 hover:bg-emerald-100'
                            : 'bg-zinc-900 text-white hover:bg-zinc-800 shadow-sm shadow-zinc-200'
                        }`}
                      >
                        <Play size={14} />
                        {mode.is_active ? 'Terapkan Ulang' : 'Terapkan'}
                      </button>

                      <button
                        type="button"
                        onClick={() => openEditEditor(mode)}
                        className="p-2 rounded-lg border border-slate-200 text-slate-500 hover:bg-slate-100 hover:text-slate-800 transition cursor-pointer"
                        title="Edit Mode"
                      >
                        <Edit2 size={16} />
                      </button>

                      <button
                        type="button"
                        onClick={() => handleDuplicate(mode)}
                        className="p-2 rounded-lg border border-slate-200 text-slate-500 hover:bg-slate-100 hover:text-zinc-900 hover:border-slate-300 transition cursor-pointer"
                        title="Duplikat Mode"
                      >
                        <Copy size={16} />
                      </button>

                      <button
                        type="button"
                        onClick={() => handleDelete(mode)}
                        className="p-2 rounded-lg border border-slate-200 text-slate-400 hover:bg-rose-50 hover:text-rose-600 hover:border-rose-200 transition cursor-pointer"
                        title="Hapus Mode"
                      >
                        <Trash2 size={16} />
                      </button>
                    </div>
                  </div>
                )
              })}
            </div>
          )}
        </>
      )}

      {/* CREATE / EDIT EDITOR VIEW */}
      {editorMode && (
        <form onSubmit={handleSaveEditor} className="rounded-2xl border border-slate-200 bg-white shadow-sm overflow-hidden">
          <div className="px-6 py-4 border-b border-slate-100 flex flex-wrap items-center justify-between gap-3 bg-slate-50/70">
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={() => setEditorMode(null)}
                className="p-2 rounded-xl border border-slate-200 bg-white text-slate-600 hover:bg-slate-100 transition cursor-pointer"
              >
                <ArrowLeft size={16} />
              </button>
              <div>
                <h3 className="font-display font-bold text-lg text-slate-900">
                  {editorMode === 'create' ? 'Buat Mode Queue Baru' : `Edit Mode: ${editorMode.name}`}
                </h3>
                <p className="text-xs text-slate-500">
                  {deviceName}{deviceIp ? ` (${deviceIp})` : ''}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2.5">
              <button
                type="button"
                onClick={() => setEditorMode(null)}
                className="px-4 py-2 text-sm font-medium rounded-xl border border-slate-200 bg-white text-slate-600 hover:bg-slate-50 transition cursor-pointer"
              >
                Batal
              </button>
              <button
                type="submit"
                disabled={saving || syncingLive}
                className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium rounded-xl bg-zinc-900 text-white hover:bg-zinc-800 disabled:opacity-50 transition shadow-sm shadow-zinc-200 cursor-pointer"
              >
                {saving ? <Loader2 size={15} className="animate-spin" /> : <Save size={15} />}
                Simpan Mode ({checkedCount} Queue)
              </button>
            </div>
          </div>

          <div className="p-6 space-y-5">
            {/* Metadata */}
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1.5">
                  Nama Mode <span className="text-rose-500">*</span>
                </label>
                <input
                  type="text"
                  required
                  value={formName}
                  onChange={e => setFormName(e.target.value)}
                  placeholder="cth: Hari Normal, Ujian Kampus A..."
                  className="w-full px-4 py-2.5 text-sm rounded-xl border border-slate-200 bg-slate-50 focus:bg-white outline-none focus:border-zinc-900 focus:ring-2 focus:ring-zinc-900/10 transition"
                />
              </div>

              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1.5">
                  Deskripsi Singkat
                </label>
                <input
                  type="text"
                  value={formDesc}
                  onChange={e => setFormDesc(e.target.value)}
                  placeholder="cth: Prioritas penuh untuk lab ujian kampus A"
                  className="w-full px-4 py-2.5 text-sm rounded-xl border border-slate-200 bg-slate-50 focus:bg-white outline-none focus:border-zinc-900 focus:ring-2 focus:ring-zinc-900/10 transition"
                />
              </div>

              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1.5">
                  Warna Badge Mode
                </label>
                <div className="flex items-center gap-2.5 pt-1.5">
                  {COLOR_KEYS.map(key => {
                    const c = MODE_COLORS[key]
                    const active = formColor === key
                    return (
                      <button
                        key={key}
                        type="button"
                        onClick={() => setFormColor(key)}
                        className={`w-7 h-7 rounded-full flex items-center justify-center transition cursor-pointer ${c.dot} ${
                          active ? 'ring-2 ring-offset-2 ring-slate-900 scale-110' : 'opacity-70 hover:opacity-100'
                        }`}
                        title={c.label}
                      >
                        {active && <Check size={13} className="text-white" strokeWidth={3} />}
                      </button>
                    )
                  })}
                </div>
              </div>
            </div>

            {/* Queue List Toolbar */}
            <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2.5">
                <button
                  type="button"
                  disabled={syncingLive}
                  onClick={() => {
                    const map = editorRows.length > 0
                      ? new Map(editorRows.map(r => [r.key, r]))
                      : null
                    handleSyncFromRouter(map)
                  }}
                  className="inline-flex items-center gap-2 px-3.5 py-2 text-sm font-medium rounded-xl border border-slate-200 bg-white text-slate-800 hover:bg-slate-100 hover:border-slate-300 disabled:opacity-50 transition shadow-2xs cursor-pointer"
                >
                  <RefreshCw size={14} className={syncingLive ? 'animate-spin' : ''} />
                  {syncingLive ? 'Menarik dari Router...' : 'Sync dari Router'}
                </button>

                <div className="inline-flex bg-white border border-slate-200 rounded-xl p-1 text-xs font-medium">
                  {[
                    { id: 'all', label: 'Semua' },
                    { id: 'tree', label: 'Queue Tree' },
                    { id: 'simple', label: 'Simple' },
                  ].map(t => (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => setRowTypeFilter(t.id)}
                      className={`px-3 py-1 rounded-lg transition cursor-pointer ${
                        rowTypeFilter === t.id ? 'bg-zinc-900 text-white' : 'text-slate-500 hover:text-slate-800'
                      }`}
                    >
                      {t.label}
                    </button>
                  ))}
                </div>

                <label className="inline-flex items-center gap-2 text-sm text-slate-600 font-medium cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={onlyChecked}
                    onChange={e => setOnlyChecked(e.target.checked)}
                    className="w-4 h-4 rounded border-slate-300 accent-zinc-900 cursor-pointer"
                  />
                  Tercentang ({checkedCount})
                </label>
              </div>

              <div className="flex flex-wrap items-center gap-2.5">
                <div className="relative w-56">
                  <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                  <input
                    type="text"
                    value={rowSearch}
                    onChange={e => setRowSearch(e.target.value)}
                    placeholder="Cari nama queue..."
                    className="w-full pl-9 pr-3 py-2 text-sm rounded-xl border border-slate-200 bg-white outline-none focus:border-zinc-900 focus:ring-2 focus:ring-zinc-900/10"
                  />
                </div>
                <button
                  type="button"
                  onClick={() => setFilteredChecked(true)}
                  className="text-xs font-semibold text-zinc-900 hover:text-zinc-600 px-1.5 cursor-pointer"
                >
                  Centang Semua
                </button>
                <button
                  type="button"
                  onClick={() => setFilteredChecked(false)}
                  className="text-xs font-semibold text-slate-500 hover:text-slate-800 px-1.5 cursor-pointer"
                >
                  Kosongkan
                </button>
                {treeParentGroups.length > 0 && (
                  <div className="inline-flex items-center bg-white border border-slate-200 rounded-xl p-0.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => setEditorLayout('split')}
                      className={`inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold rounded-lg transition cursor-pointer ${
                        editorLayout === 'split'
                          ? 'bg-zinc-900 text-white'
                          : 'text-slate-500 hover:text-slate-800'
                      }`}
                      title="Tampilan 2 kolom berdampingan (Download & Upload)"
                    >
                      <Columns2 size={13} />
                      <span className="hidden md:inline">Split</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setEditorLayout('table')}
                      className={`inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold rounded-lg transition cursor-pointer ${
                        editorLayout === 'table'
                          ? 'bg-zinc-900 text-white'
                          : 'text-slate-500 hover:text-slate-800'
                      }`}
                      title="Tampilan tabel tunggal penuh"
                    >
                      <List size={13} />
                      <span className="hidden md:inline">Tabel</span>
                    </button>
                  </div>
                )}
                {allParentNames.length > 0 && (
                  <button
                    type="button"
                    onClick={() =>
                      setCollapsedNodes(prev =>
                        prev.size > 0 ? new Set() : new Set(allParentNames)
                      )
                    }
                    className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 hover:text-slate-900 px-3 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 cursor-pointer transition"
                  >
                    <FolderTree size={14} />
                    {collapsedNodes.size > 0 ? 'Buka Semua' : 'Lipat Semua'}
                  </button>
                )}
              </div>
            </div>

            <p className="text-xs text-slate-400 -mt-2">
              Format RouterOS: <code className="font-mono bg-slate-100 px-1.5 py-0.5 rounded text-slate-600">0</code> (unlimited), <code className="font-mono bg-slate-100 px-1.5 py-0.5 rounded text-slate-600">512k</code>, <code className="font-mono bg-slate-100 px-1.5 py-0.5 rounded text-slate-600">10M</code>, <code className="font-mono bg-slate-100 px-1.5 py-0.5 rounded text-slate-600">100M</code>, <code className="font-mono bg-slate-100 px-1.5 py-0.5 rounded text-slate-600">1G</code> (Simple Queue: <code className="font-mono bg-slate-100 px-1.5 py-0.5 rounded text-slate-600">up/down</code>). Priority: <code className="font-mono bg-slate-100 px-1.5 py-0.5 rounded text-slate-600">1</code> tertinggi — <code className="font-mono bg-slate-100 px-1.5 py-0.5 rounded text-slate-600">8</code> terendah.
            </p>

            {/* Editable Queue List (Split 2-Column Cards vs Full Table) */}
            {syncingLive && editorRows.length === 0 ? (
              <div className="border border-slate-200 rounded-xl py-12 text-center text-slate-400 text-sm bg-white">
                <RefreshCw size={22} className="animate-spin mx-auto mb-2 text-zinc-700" />
                Menarik daftar queue dari router MikroTik...
              </div>
            ) : displayRows.length === 0 ? (
              <div className="border border-slate-200 rounded-xl py-10 text-center text-slate-400 text-sm bg-white">
                Tidak ada queue ditampilkan. Klik &ldquo;Sync dari Router&rdquo; di atas.
              </div>
            ) : editorLayout === 'split' && treeParentGroups.length > 0 ? (
              <div className="space-y-4">
                {/* Side-by-Side Parent Tree Cards (Download Left · Upload Right) */}
                <div className={`grid grid-cols-1 ${treeParentGroups.length >= 2 ? 'xl:grid-cols-2' : ''} gap-4 items-start`}>
                  {treeParentGroups.map(({ root, children, direction }) => {
                    const parentRow = root.item
                    const isCollapsed = collapsedNodes.has(parentRow.queue_name)
                    const isDownload = direction === 'download'
                    const isUpload = direction === 'upload'

                    const headerTint = !parentRow.checked
                      ? 'bg-slate-50/90 border-slate-200/80'
                      : 'bg-slate-50/80 border-slate-200/80'

                    const iconWrap = isDownload
                      ? 'bg-zinc-900 text-white'
                      : isUpload
                      ? 'bg-white border border-slate-300 text-zinc-800'
                      : 'bg-slate-200 text-slate-700'

                    const subBadge = 'bg-white border border-slate-200 text-slate-600'

                    return (
                      <div
                        key={parentRow.key}
                        className="rounded-2xl border border-slate-200 bg-white shadow-sm overflow-hidden"
                      >
                        {/* Parent Editable Header */}
                        <div className={`px-4 py-3 border-b ${headerTint}`}>
                          <div className="flex items-center justify-between gap-2 flex-wrap">
                            <div className="flex items-center gap-2 min-w-0">
                              <button
                                type="button"
                                onClick={() => toggleCollapseNode(parentRow.queue_name)}
                                className="w-6 h-6 rounded-lg bg-white border border-slate-200 hover:border-zinc-400 flex items-center justify-center text-slate-500 hover:text-zinc-900 shrink-0 cursor-pointer transition"
                                title={isCollapsed ? 'Buka cabang' : 'Lipat cabang'}
                              >
                                {isCollapsed ? <ChevronRight size={13} /> : <ChevronDown size={13} />}
                              </button>

                              <input
                                type="checkbox"
                                checked={parentRow.checked}
                                onChange={e => updateRowField(parentRow.key, 'checked', e.target.checked)}
                                className="w-4 h-4 rounded border-slate-300 accent-zinc-900 cursor-pointer shrink-0"
                              />

                              <div className={`w-6 h-6 rounded-lg flex items-center justify-center shrink-0 ${iconWrap}`}>
                                {isDownload ? (
                                  <ArrowDown size={13} />
                                ) : isUpload ? (
                                  <ArrowUp size={13} />
                                ) : (
                                  <FolderTree size={13} />
                                )}
                              </div>

                              <div className="min-w-0">
                                <div className="flex items-center gap-1.5 flex-wrap">
                                  <span className={`font-mono font-bold text-sm text-slate-900 truncate ${!parentRow.checked ? 'opacity-60' : ''}`}>
                                    {parentRow.queue_name}
                                  </span>
                                  <span className={`text-[10px] font-semibold px-1.5 py-0.5 rounded-full shrink-0 ${subBadge}`}>
                                    {root.descendantCount} sub
                                  </span>
                                  {parentRow.missingOnRouter && (
                                    <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded-md bg-amber-100 text-amber-800">
                                      Tidak ada di router
                                    </span>
                                  )}
                                </div>
                                {parentRow.parent_or_target && (
                                  <p className="text-[11px] text-slate-400 font-mono">
                                    root: {parentRow.parent_or_target}
                                  </p>
                                )}
                              </div>
                            </div>

                            <button
                              type="button"
                              onClick={() => toggleBranchChecked(parentRow.queue_name, !parentRow.checked)}
                              className="text-[11px] font-semibold text-slate-600 hover:text-zinc-900 px-2 py-1 rounded-lg hover:bg-slate-200/60 shrink-0 cursor-pointer transition"
                              title="Centang / lepas centang seluruh cabang ini beserta anak-anaknya"
                            >
                              {parentRow.checked ? 'Lepas cabang' : 'Pilih cabang'}
                            </button>
                          </div>

                          {/* Parent Inline Config Inputs */}
                          <div className={`mt-2.5 grid grid-cols-3 gap-2 ${!parentRow.checked ? 'opacity-55' : ''}`}>
                            <div>
                              <label className="block text-[10px] font-semibold uppercase tracking-wider text-slate-500 mb-1">
                                Priority
                              </label>
                              <PrioritySelect
                                value={parentRow.priority}
                                disabled={!parentRow.checked}
                                onChange={val => updateRowField(parentRow.key, 'priority', val)}
                              />
                            </div>
                            <div>
                              <label className="block text-[10px] font-semibold uppercase tracking-wider text-slate-500 mb-1">
                                Limit-At
                              </label>
                              <input
                                type="text"
                                value={parentRow.limit_at}
                                disabled={!parentRow.checked}
                                onChange={e => updateRowField(parentRow.key, 'limit_at', e.target.value)}
                                placeholder="0"
                                className="w-full px-2.5 py-1.5 text-xs font-mono rounded-lg border border-slate-200 bg-white outline-none focus:border-zinc-900 focus:ring-2 focus:ring-zinc-900/10 disabled:bg-slate-100"
                              />
                            </div>
                            <div>
                              <label className="block text-[10px] font-semibold uppercase tracking-wider text-slate-500 mb-1">
                                Max-Limit
                              </label>
                              <input
                                type="text"
                                value={parentRow.max_limit}
                                disabled={!parentRow.checked}
                                onChange={e => updateRowField(parentRow.key, 'max_limit', e.target.value)}
                                placeholder="300M"
                                className="w-full px-2.5 py-1.5 text-xs font-mono font-semibold rounded-lg border border-slate-200 bg-white outline-none focus:border-zinc-900 focus:ring-2 focus:ring-zinc-900/10 disabled:bg-slate-100"
                              />
                            </div>
                          </div>
                        </div>

                        {/* Child Editable Rows */}
                        {!isCollapsed && children.length > 0 && (
                          <div className="overflow-x-auto max-h-[560px]">
                            <table className="w-full text-left text-xs">
                              <thead className="bg-slate-50/90 border-b border-slate-100 text-[10px] font-semibold uppercase tracking-wider text-slate-500 sticky top-0 z-10">
                                <tr>
                                  <th className="py-2 pl-4 pr-2">Pilih &amp; Nama Queue</th>
                                  <th className="py-2 px-1.5 w-32">Priority</th>
                                  <th className="py-2 px-1.5 w-24">Limit-At</th>
                                  <th className="py-2 pl-1.5 pr-3 w-24">Max-Limit</th>
                                </tr>
                              </thead>
                              <tbody className="divide-y divide-slate-100">
                                {children.map(({ item: childRow, depth, hasChildren: childHasKids, descendantCount: childDescCount }) => {
                                  const childCollapsed = collapsedNodes.has(childRow.queue_name)
                                  const nestedDepth = Math.max(0, depth - 1)
                                  return (
                                    <tr
                                      key={childRow.key}
                                      className={`transition-colors ${
                                        !childRow.checked
                                          ? 'bg-slate-50/70 opacity-60'
                                          : childHasKids
                                          ? 'bg-slate-50/70 hover:bg-slate-100/70'
                                          : 'bg-white hover:bg-slate-50/80'
                                      }`}
                                    >
                                      <td className="py-1.5 pl-4 pr-2">
                                        <div
                                          className="flex items-center gap-2"
                                          style={{ paddingLeft: `${nestedDepth * 16}px` }}
                                        >
                                          {nestedDepth > 0 && (
                                            <span className="text-slate-300 font-mono text-[11px] select-none shrink-0">└─</span>
                                          )}
                                          {childHasKids && (
                                            <button
                                              type="button"
                                              onClick={() => toggleCollapseNode(childRow.queue_name)}
                                              className="w-4 h-4 rounded bg-white border border-slate-200 hover:border-zinc-400 flex items-center justify-center text-slate-500 hover:text-zinc-900 shrink-0 cursor-pointer transition"
                                              title={childCollapsed ? 'Buka cabang' : 'Lipat cabang'}
                                            >
                                              {childCollapsed ? <ChevronRight size={10} /> : <ChevronDown size={10} />}
                                            </button>
                                          )}
                                          <input
                                            type="checkbox"
                                            checked={childRow.checked}
                                            onChange={e => updateRowField(childRow.key, 'checked', e.target.checked)}
                                            className="w-3.5 h-3.5 rounded border-slate-300 accent-zinc-900 cursor-pointer shrink-0"
                                          />
                                          <div className="min-w-0">
                                            <div className="flex items-center gap-1.5 flex-wrap">
                                              <span className={`font-mono text-xs truncate ${childHasKids ? 'font-bold text-slate-900' : 'font-semibold text-slate-700'}`}>
                                                {childRow.queue_name}
                                              </span>
                                              {childHasKids && (
                                                <span className="text-[9px] font-semibold px-1.5 py-0.5 rounded-full bg-slate-200/80 text-slate-700">
                                                  {childDescCount} sub
                                                </span>
                                              )}
                                              {childHasKids && (
                                                <button
                                                  type="button"
                                                  onClick={() => toggleBranchChecked(childRow.queue_name, !childRow.checked)}
                                                  className="text-[10px] font-medium text-slate-600 hover:text-zinc-900 hover:underline cursor-pointer"
                                                >
                                                  {childRow.checked ? '(lepas)' : '(pilih)'}
                                                </button>
                                              )}
                                              {childRow.missingOnRouter && (
                                                <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-amber-100 text-amber-800">
                                                  Tidak ada
                                                </span>
                                              )}
                                            </div>
                                          </div>
                                        </div>
                                      </td>

                                      <td className="py-1.5 px-1.5">
                                        <PrioritySelect
                                          value={childRow.priority}
                                          disabled={!childRow.checked}
                                          onChange={val => updateRowField(childRow.key, 'priority', val)}
                                        />
                                      </td>

                                      <td className="py-1.5 px-1.5">
                                        <input
                                          type="text"
                                          value={childRow.limit_at}
                                          disabled={!childRow.checked}
                                          onChange={e => updateRowField(childRow.key, 'limit_at', e.target.value)}
                                          placeholder="10M"
                                          className="w-full px-2.5 py-1.5 text-xs font-mono rounded-lg border border-slate-200 bg-white outline-none focus:border-zinc-900 focus:ring-2 focus:ring-zinc-900/10 disabled:bg-slate-100"
                                        />
                                      </td>

                                      <td className="py-1.5 pl-1.5 pr-3">
                                        <input
                                          type="text"
                                          value={childRow.max_limit}
                                          disabled={!childRow.checked}
                                          onChange={e => updateRowField(childRow.key, 'max_limit', e.target.value)}
                                          placeholder="100M"
                                          className="w-full px-2.5 py-1.5 text-xs font-mono font-semibold rounded-lg border border-slate-200 bg-white outline-none focus:border-zinc-900 focus:ring-2 focus:ring-zinc-900/10 disabled:bg-slate-100"
                                        />
                                      </td>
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

                {/* Standalone Queue Trees + Simple Queues (if any) */}
                {(standaloneTreeRows.length > 0 || simpleDisplayRows.length > 0) && (
                  <div className="border border-slate-200 rounded-2xl overflow-hidden bg-white shadow-sm">
                    <div className="px-4 py-2.5 bg-slate-50/80 border-b border-slate-200/80">
                      <span className="font-display font-bold text-xs text-slate-700 uppercase tracking-wider">
                        {standaloneTreeRows.length > 0 && simpleDisplayRows.length > 0
                          ? `Queue Tree Lainnya & Simple Queue (${standaloneTreeRows.length + simpleDisplayRows.length})`
                          : standaloneTreeRows.length > 0
                          ? `Queue Tree Lainnya (${standaloneTreeRows.length})`
                          : `Simple Queue (${simpleDisplayRows.length})`}
                      </span>
                    </div>
                    <div className="overflow-x-auto max-h-[360px]">
                      <table className="w-full text-left text-xs">
                        <thead className="bg-slate-50/70 border-b border-slate-100 text-[10px] font-semibold uppercase tracking-wider text-slate-500 sticky top-0 z-10">
                          <tr>
                            <th className="py-2 px-4">Pilih &amp; Nama Queue</th>
                            <th className="py-2 px-2 w-32">Priority</th>
                            <th className="py-2 px-2 w-32">Limit-At</th>
                            <th className="py-2 px-3 w-32">Max-Limit</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {[
                            ...standaloneTreeRows.map(n => n.item),
                            ...simpleDisplayRows.map(e => e.row),
                          ].map(row => (
                            <tr
                              key={row.key}
                              className={`transition-colors ${!row.checked ? 'bg-slate-50/70 opacity-60' : 'bg-white hover:bg-slate-50/70'}`}
                            >
                              <td className="py-2 px-4">
                                <div className="flex items-center gap-2">
                                  <input
                                    type="checkbox"
                                    checked={row.checked}
                                    onChange={e => updateRowField(row.key, 'checked', e.target.checked)}
                                    className="w-3.5 h-3.5 rounded border-slate-300 accent-zinc-900 cursor-pointer shrink-0"
                                  />
                                  <div className="min-w-0">
                                    <div className="flex items-center gap-1.5 flex-wrap">
                                      <span className="font-mono font-semibold text-slate-800">{row.queue_name}</span>
                                      {row.queue_type === 'simple' && (
                                        <span className="text-[10px] font-mono uppercase px-1.5 py-0.5 rounded bg-slate-100 text-slate-600 border border-slate-200">
                                          simple
                                        </span>
                                      )}
                                      {row.missingOnRouter && (
                                        <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-amber-100 text-amber-800">
                                          Tidak ada di router
                                        </span>
                                      )}
                                    </div>
                                    {row.parent_or_target && (
                                      <p className="text-[10px] text-slate-400 font-mono">
                                        {row.queue_type === 'tree' ? `root: ${row.parent_or_target}` : row.parent_or_target}
                                      </p>
                                    )}
                                  </div>
                                </div>
                              </td>
                              <td className="py-2 px-2">
                                {row.queue_type === 'tree' ? (
                                  <PrioritySelect
                                    value={row.priority}
                                    disabled={!row.checked}
                                    onChange={val => updateRowField(row.key, 'priority', val)}
                                  />
                                ) : (
                                  <input
                                    type="text"
                                    value={row.priority}
                                    disabled={!row.checked}
                                    onChange={e => updateRowField(row.key, 'priority', e.target.value)}
                                    placeholder="8/8"
                                    className="w-full px-2.5 py-1.5 text-xs font-mono rounded-lg border border-slate-200 bg-white outline-none focus:border-zinc-900 focus:ring-2 focus:ring-zinc-900/10 disabled:bg-slate-100"
                                  />
                                )}
                              </td>
                              <td className="py-2 px-2">
                                <input
                                  type="text"
                                  value={row.limit_at}
                                  disabled={!row.checked}
                                  onChange={e => updateRowField(row.key, 'limit_at', e.target.value)}
                                  placeholder={row.queue_type === 'simple' ? '10M/20M' : '10M'}
                                  className="w-full px-2.5 py-1.5 text-xs font-mono rounded-lg border border-slate-200 bg-white outline-none focus:border-zinc-900 focus:ring-2 focus:ring-zinc-900/10 disabled:bg-slate-100"
                                />
                              </td>
                              <td className="py-2 px-3">
                                <input
                                  type="text"
                                  value={row.max_limit}
                                  disabled={!row.checked}
                                  onChange={e => updateRowField(row.key, 'max_limit', e.target.value)}
                                  placeholder={row.queue_type === 'simple' ? '50M/100M' : '100M'}
                                  className="w-full px-2.5 py-1.5 text-xs font-mono font-semibold rounded-lg border border-slate-200 bg-white outline-none focus:border-zinc-900 focus:ring-2 focus:ring-zinc-900/10 disabled:bg-slate-100"
                                />
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                )}
              </div>
            ) : (
              <div className="border border-slate-200 rounded-xl overflow-hidden">
                <div className="overflow-x-auto max-h-[540px]">
                  <table className="w-full text-left text-sm">
                    <thead className="bg-slate-50 border-b border-slate-200 text-xs font-semibold uppercase tracking-wider text-slate-500 sticky top-0 z-10">
                      <tr>
                        <th className="py-2.5 px-4">Pilih &amp; Nama Queue</th>
                        <th className="py-2.5 px-3 w-36">Priority (1-8)</th>
                        <th className="py-2.5 px-3 w-36">Limit-At</th>
                        <th className="py-2.5 px-3 w-36">Max-Limit</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {displayRows.map(({ row, depth, hasChildren, descendantCount }) => {
                        const isCollapsed = collapsedNodes.has(row.queue_name)
                        return (
                          <tr
                            key={row.key}
                            className={`transition-colors ${
                              !row.checked
                                ? 'bg-slate-50/70 opacity-60'
                                : hasChildren
                                ? 'bg-slate-50/80 hover:bg-slate-100/70'
                                : 'bg-white hover:bg-slate-50/70'
                            }`}
                          >
                            <td className="py-2 px-4">
                              <div
                                className="flex items-center gap-2.5"
                                style={{ paddingLeft: `${depth * 24}px` }}
                              >
                                {depth > 0 && (
                                  <span className="text-slate-300 font-mono text-xs select-none shrink-0">└─</span>
                                )}

                                {hasChildren && (
                                  <button
                                    type="button"
                                    onClick={() => toggleCollapseNode(row.queue_name)}
                                    className="w-5 h-5 rounded-md bg-white border border-slate-200 hover:border-zinc-400 flex items-center justify-center text-slate-500 hover:text-zinc-900 shrink-0 cursor-pointer transition"
                                    title={isCollapsed ? 'Buka cabang' : 'Lipat cabang'}
                                  >
                                    {isCollapsed ? <ChevronRight size={13} /> : <ChevronDown size={13} />}
                                  </button>
                                )}

                                <input
                                  type="checkbox"
                                  checked={row.checked}
                                  onChange={e => updateRowField(row.key, 'checked', e.target.checked)}
                                  className="w-4 h-4 rounded border-slate-300 accent-zinc-900 cursor-pointer shrink-0"
                                />

                                <div className="min-w-0">
                                  <div className="flex items-center gap-2 flex-wrap">
                                    <span
                                      className={`font-mono text-xs ${
                                        hasChildren
                                          ? 'font-bold text-slate-900'
                                          : 'font-semibold text-slate-700'
                                      }`}
                                    >
                                      {row.queue_name}
                                    </span>
                                    {hasChildren && (
                                      <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-white border border-slate-200 text-slate-600">
                                        Parent · {descendantCount} sub
                                      </span>
                                    )}
                                    {row.queue_type === 'simple' && (
                                      <span className="text-[10px] font-mono uppercase px-1.5 py-0.5 rounded bg-slate-100 text-slate-600 border border-slate-200">
                                        simple
                                      </span>
                                    )}
                                    {hasChildren && (
                                      <button
                                        type="button"
                                        onClick={() => toggleBranchChecked(row.queue_name, !row.checked)}
                                        className="text-xs font-medium text-slate-600 hover:text-zinc-900 hover:underline cursor-pointer"
                                        title="Centang / lepas centang seluruh cabang ini beserta anak-anaknya"
                                      >
                                        {row.checked ? '(lepas cabang)' : '(pilih cabang)'}
                                      </button>
                                    )}
                                    {row.missingOnRouter && (
                                      <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-amber-100 text-amber-800">
                                        Tidak ada di router
                                      </span>
                                    )}
                                  </div>
                                  {depth === 0 && row.parent_or_target && (
                                    <p className="text-[11px] text-slate-400 font-mono mt-0.5">
                                      {row.queue_type === 'tree' ? `root: ${row.parent_or_target}` : row.parent_or_target}
                                    </p>
                                  )}
                                </div>
                              </div>
                            </td>

                            <td className="py-2 px-3">
                              {row.queue_type === 'tree' ? (
                                <PrioritySelect
                                  value={row.priority}
                                  disabled={!row.checked}
                                  onChange={val => updateRowField(row.key, 'priority', val)}
                                />
                              ) : (
                                <input
                                  type="text"
                                  value={row.priority}
                                  disabled={!row.checked}
                                  onChange={e => updateRowField(row.key, 'priority', e.target.value)}
                                  placeholder="8/8"
                                  className="w-full px-2.5 py-1.5 text-xs font-mono rounded-lg border border-slate-200 bg-white outline-none focus:border-zinc-900 focus:ring-2 focus:ring-zinc-900/10 disabled:bg-slate-100"
                                />
                              )}
                            </td>

                            <td className="py-2 px-3">
                              <input
                                type="text"
                                value={row.limit_at}
                                disabled={!row.checked}
                                onChange={e => updateRowField(row.key, 'limit_at', e.target.value)}
                                placeholder={row.queue_type === 'simple' ? '10M/20M' : '10M'}
                                className="w-full px-2.5 py-1.5 text-xs font-mono rounded-lg border border-slate-200 bg-white outline-none focus:border-zinc-900 focus:ring-2 focus:ring-zinc-900/10 disabled:bg-slate-100"
                              />
                            </td>

                            <td className="py-2 px-3">
                              <input
                                type="text"
                                value={row.max_limit}
                                disabled={!row.checked}
                                onChange={e => updateRowField(row.key, 'max_limit', e.target.value)}
                                placeholder={row.queue_type === 'simple' ? '50M/100M' : '100M'}
                                className="w-full px-2.5 py-1.5 text-xs font-mono font-semibold rounded-lg border border-slate-200 bg-white outline-none focus:border-zinc-900 focus:ring-2 focus:ring-zinc-900/10 disabled:bg-slate-100"
                              />
                            </td>
                          </tr>
                        )
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </div>
        </form>
      )}

      {/* Apply Mode Confirmation Modal */}
      <QueueModeConfirmModal
        open={confirmState.open}
        onOpenChange={(open) => setConfirmState(prev => ({ ...prev, open }))}
        deviceId={deviceId}
        modeId={confirmState.modeId}
        onApplied={() => {
          fetchModes()
          onModeApplied?.()
        }}
      />
    </div>
  )
}

