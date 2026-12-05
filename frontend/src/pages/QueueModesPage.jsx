import { useState, useEffect, useMemo, useCallback } from 'react'
import { useSearchParams, Link } from 'react-router-dom'
import { motion } from 'framer-motion'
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
  Router,
  ExternalLink,
  Layers,
  Clock,
  Check,
} from 'lucide-react'
import { devicesService } from '../services/devices.service'
import { queueModeService, MODE_COLORS, getModeColor } from '../services/queueMode.service'
import QueueModeConfirmModal from '../components/metrics/QueueModeConfirmModal'
import { toast } from '../utils/toast'
import { timeAgo } from '../utils/helpers'

const COLOR_KEYS = Object.keys(MODE_COLORS)

export default function QueueModesPage() {
  const [searchParams, setSearchParams] = useSearchParams()

  const [mikrotikDevices, setMikrotikDevices] = useState([])
  const [selectedDeviceId, setSelectedDeviceId] = useState(() => searchParams.get('device') || '')
  const [devicesLoading, setDevicesLoading] = useState(true)

  const [modes, setModes] = useState([])
  const [modesLoading, setModesLoading] = useState(false)

  // Editor state (null = list view, 'create' or mode object = editor view)
  const [editorMode, setEditorMode] = useState(null)
  const [formName, setFormName] = useState('')
  const [formDesc, setFormDesc] = useState('')
  const [formColor, setFormColor] = useState('indigo')
  const [editorRows, setEditorRows] = useState([]) // [{ key, checked, queue_type, queue_name, parent_or_target, priority, limit_at, max_limit, disabled }]
  const [syncingLive, setSyncingLive] = useState(false)
  const [saving, setSaving] = useState(false)

  // Editor filters
  const [rowSearch, setRowSearch] = useState('')
  const [rowTypeFilter, setRowTypeFilter] = useState('all') // all | tree | simple
  const [onlyChecked, setOnlyChecked] = useState(false)

  // Apply confirmation modal state
  const [confirmState, setConfirmState] = useState({ open: false, modeId: null })

  // Load MikroTik devices
  useEffect(() => {
    setDevicesLoading(true)
    devicesService.getAll({ per_page: 200 })
      .then((res) => {
        const list = Array.isArray(res) ? res : (res?.data ?? [])
        const mks = list.filter(d => d.vendor === 'mikrotik')
        setMikrotikDevices(mks)

        const paramId = searchParams.get('device')
        if (paramId && mks.some(d => String(d.id) === String(paramId))) {
          setSelectedDeviceId(String(paramId))
        } else if (mks.length > 0 && !selectedDeviceId) {
          setSelectedDeviceId(String(mks[0].id))
        }
      })
      .catch(() => toast.error('Gagal memuat daftar perangkat MikroTik.'))
      .finally(() => setDevicesLoading(false))
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  const selectedDevice = useMemo(
    () => mikrotikDevices.find(d => String(d.id) === String(selectedDeviceId)) || null,
    [mikrotikDevices, selectedDeviceId]
  )

  const fetchModes = useCallback(async (devId) => {
    if (!devId) {
      setModes([])
      return
    }
    setModesLoading(true)
    try {
      const list = await queueModeService.list(devId)
      setModes(list)
    } catch {
      toast.error('Gagal mengambil daftar mode queue.')
    } finally {
      setModesLoading(false)
    }
  }, [])

  useEffect(() => {
    if (selectedDeviceId) {
      fetchModes(selectedDeviceId)
    }
  }, [selectedDeviceId, fetchModes])

  const handleSelectDevice = (id) => {
    setSelectedDeviceId(id)
    setEditorMode(null)
    if (id) setSearchParams({ device: id })
    else setSearchParams({})
  }

  // Pull live queues from router MikroTik into editor rows
  const handleSyncFromRouter = useCallback(async (devId, preserveExistingMap = null) => {
    if (!devId) return
    setSyncingLive(true)
    try {
      const res = await queueModeService.syncLive(devId)
      const liveItems = res.items ?? []

      if (preserveExistingMap) {
        // Merge live queues with saved mode items: keep saved values & checked status, add newly discovered queues unchecked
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

        // Keep any saved items not found on router so user can see/uncheck them
        for (const [key, saved] of preserveExistingMap.entries()) {
          if (!seen.has(key)) {
            merged.push({ ...saved, missingOnRouter: true })
          }
        }

        setEditorRows(merged)
        toast.success(`Berhasil sinkronisasi ${liveItems.length} queue dari router.`)
      } else {
        // Fresh pull for new mode: all live queues checked by default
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
  }, [])

  const openCreateEditor = () => {
    if (!selectedDeviceId) {
      toast.warning('Pilih perangkat MikroTik terlebih dahulu.')
      return
    }
    setEditorMode('create')
    setFormName('')
    setFormDesc('')
    setFormColor('indigo')
    setEditorRows([])
    setRowSearch('')
    setRowTypeFilter('all')
    setOnlyChecked(false)
    handleSyncFromRouter(selectedDeviceId, null)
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

      const savedMap = new Map()
      const initialRows = (full.items ?? []).map(item => {
        const key = `${item.queue_type}:${item.queue_name}`
        const row = {
          key,
          checked: true,
          queue_type: item.queue_type,
          queue_name: item.queue_name,
          parent_or_target: item.parent_or_target || '',
          priority: item.priority,
          limit_at: item.limit_at,
          max_limit: item.max_limit,
          disabled: false,
        }
        savedMap.set(key, row)
        return row
      })
      setEditorRows(initialRows)
    } catch {
      toast.error('Gagal memuat detail mode.')
    }
  }

  const handleDuplicate = async (mode) => {
    try {
      const res = await queueModeService.duplicate(mode.id)
      toast.success(res.message || 'Mode berhasil diduplikat.')
      fetchModes(selectedDeviceId)
    } catch {
      toast.error('Gagal menduplikat mode.')
    }
  }

  const handleDelete = async (mode) => {
    if (!window.confirm(`Hapus mode "${mode.name}"? Pengaturan queue di router tidak akan berubah.`)) return
    try {
      const res = await queueModeService.remove(mode.id)
      toast.success(res.message || 'Mode berhasil dihapus.')
      fetchModes(selectedDeviceId)
    } catch {
      toast.error('Gagal menghapus mode.')
    }
  }

  const updateRowField = (key, field, value) => {
    setEditorRows(prev => prev.map(r => (r.key === key ? { ...r, [field]: value } : r)))
  }

  const filteredEditorRows = useMemo(() => {
    const q = rowSearch.trim().toLowerCase()
    return editorRows.filter(r => {
      if (rowTypeFilter !== 'all' && r.queue_type !== rowTypeFilter) return false
      if (onlyChecked && !r.checked) return false
      if (!q) return true
      return (
        r.queue_name.toLowerCase().includes(q) ||
        (r.parent_or_target && r.parent_or_target.toLowerCase().includes(q))
      )
    })
  }, [editorRows, rowSearch, rowTypeFilter, onlyChecked])

  const checkedCount = useMemo(() => editorRows.filter(r => r.checked).length, [editorRows])

  const setFilteredChecked = (checkedVal) => {
    const visibleKeys = new Set(filteredEditorRows.map(r => r.key))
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
      device_id: Number(selectedDeviceId),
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
      fetchModes(selectedDeviceId)
    } catch (err) {
      const msg = err?.response?.data?.message || 'Gagal menyimpan mode queue.'
      toast.error(msg)
    } finally {
      setSaving(false)
    }
  }

  return (
    <motion.div
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      className="max-w-7xl mx-auto space-y-6"
    >
      {/* Top Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="w-11 h-11 rounded-2xl bg-indigo-50 text-indigo-600 flex items-center justify-center shadow-xs">
            <SlidersHorizontal size={21} />
          </div>
          <div>
            <h1 className="font-display font-bold text-xl text-slate-900">Queue Modes</h1>
            <p className="text-xs text-slate-500">
              Kelola profil bandwidth & prioritas antrean MikroTik (Hari Normal, Ujian Kampus A/B, dsb.)
            </p>
          </div>
        </div>

        {/* Device Filter + Create Button */}
        {!editorMode && (
          <div className="flex flex-wrap items-center gap-2.5">
            <div className="flex items-center gap-2 bg-white border border-slate-200 rounded-xl px-3 py-1.5 shadow-2xs">
              <Router size={14} className="text-slate-400 shrink-0" />
              <select
                value={selectedDeviceId}
                onChange={e => handleSelectDevice(e.target.value)}
                disabled={devicesLoading}
                className="text-xs font-semibold text-slate-800 bg-transparent outline-none pr-2 cursor-pointer"
              >
                {mikrotikDevices.length === 0 ? (
                  <option value="">Tidak ada router MikroTik</option>
                ) : (
                  mikrotikDevices.map(d => (
                    <option key={d.id} value={d.id}>
                      {d.name} ({d.ip_address})
                    </option>
                  ))
                )}
              </select>
            </div>

            {selectedDevice && (
              <Link
                to={`/devices/${selectedDevice.id}`}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-xl border border-slate-200 bg-white text-slate-600 hover:bg-slate-50 transition"
              >
                <ExternalLink size={13} />
                Halaman Router
              </Link>
            )}

            <button
              type="button"
              onClick={openCreateEditor}
              disabled={!selectedDeviceId}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-xl bg-slate-900 text-white hover:bg-slate-800 disabled:opacity-50 transition shadow-sm"
            >
              <Plus size={14} />
              Buat Mode Baru
            </button>
          </div>
        )}
      </div>

      {/* LIST VIEW */}
      {!editorMode && (
        <>
          {modesLoading || devicesLoading ? (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {[1, 2, 3].map(i => (
                <div key={i} className="h-44 rounded-2xl bg-white border border-slate-200 animate-pulse" />
              ))}
            </div>
          ) : mikrotikDevices.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-12 text-center">
              <Router size={34} className="mx-auto text-slate-300 mb-3" />
              <p className="font-semibold text-slate-700">Belum ada perangkat MikroTik aktif</p>
              <p className="text-xs text-slate-400 mt-1">Tambahkan perangkat dengan vendor MikroTik terlebih dahulu di halaman Devices.</p>
            </div>
          ) : modes.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-12 text-center space-y-3">
              <SlidersHorizontal size={34} className="mx-auto text-slate-300" />
              <div>
                <p className="font-semibold text-slate-700">
                  Belum ada Mode Queue untuk {selectedDevice?.name}
                </p>
                <p className="text-xs text-slate-400 mt-1 max-w-md mx-auto">
                  Buat mode pertama (misalnya &ldquo;Hari Normal&rdquo;) — sistem akan otomatis menarik seluruh daftar queue dari router sebagai template awal.
                </p>
              </div>
              <button
                type="button"
                onClick={openCreateEditor}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-xl bg-slate-900 text-white hover:bg-slate-800 transition"
              >
                <Plus size={14} />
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
                    className={`rounded-2xl border bg-white p-5 shadow-xs flex flex-col justify-between gap-4 transition hover:shadow-md ${
                      mode.is_active ? 'border-emerald-300 ring-2 ring-emerald-100' : 'border-slate-200'
                    }`}
                  >
                    <div className="space-y-3">
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex items-center gap-2 min-w-0">
                          <span className={`w-3 h-3 rounded-full shrink-0 ${c.dot}`} />
                          <h2 className="font-display font-bold text-base text-slate-900 truncate">
                            {mode.name}
                          </h2>
                        </div>
                        {mode.is_active && (
                          <span className="inline-flex items-center gap-1 text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-700 shrink-0">
                            <CheckCircle2 size={11} /> Aktif
                          </span>
                        )}
                      </div>

                      {mode.description ? (
                        <p className="text-xs text-slate-500 line-clamp-2">{mode.description}</p>
                      ) : (
                        <p className="text-xs text-slate-300 italic">Tidak ada deskripsi</p>
                      )}

                      <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-500 pt-1">
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-slate-100 text-slate-700 font-semibold">
                          <Layers size={11} /> {mode.items_count ?? 0} Queue
                        </span>
                        {mode.last_applied_at && (
                          <span className="inline-flex items-center gap-1 text-slate-400">
                            <Clock size={11} />
                            Dipakai {timeAgo(mode.last_applied_at)}
                            {mode.applied_by?.name ? ` · ${mode.applied_by.name}` : ''}
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5 pt-3 border-t border-slate-100">
                      <button
                        type="button"
                        onClick={() => setConfirmState({ open: true, modeId: mode.id })}
                        className={`flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-xl transition ${
                          mode.is_active
                            ? 'bg-emerald-50 text-emerald-700 border border-emerald-200 hover:bg-emerald-100'
                            : 'bg-slate-900 text-white hover:bg-slate-800'
                        }`}
                      >
                        <Play size={12} />
                        {mode.is_active ? 'Terapkan Ulang' : 'Terapkan Mode'}
                      </button>

                      <button
                        type="button"
                        onClick={() => openEditEditor(mode)}
                        className="p-2 rounded-xl border border-slate-200 text-slate-600 hover:bg-slate-50 hover:text-slate-900 transition"
                        title="Edit Mode"
                      >
                        <Edit2 size={13} />
                      </button>

                      <button
                        type="button"
                        onClick={() => handleDuplicate(mode)}
                        className="p-2 rounded-xl border border-slate-200 text-slate-600 hover:bg-slate-50 hover:text-indigo-600 transition"
                        title="Duplikat Mode"
                      >
                        <Copy size={13} />
                      </button>

                      <button
                        type="button"
                        onClick={() => handleDelete(mode)}
                        className="p-2 rounded-xl border border-slate-200 text-slate-400 hover:bg-rose-50 hover:text-rose-600 hover:border-rose-200 transition"
                        title="Hapus Mode"
                      >
                        <Trash2 size={13} />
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
          {/* Editor Header */}
          <div className="px-6 py-4 border-b border-slate-100 flex flex-wrap items-center justify-between gap-3 bg-slate-50/70">
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={() => setEditorMode(null)}
                className="p-1.5 rounded-xl border border-slate-200 bg-white text-slate-600 hover:bg-slate-100 transition"
              >
                <ArrowLeft size={16} />
              </button>
              <div>
                <h2 className="font-display font-bold text-base text-slate-900">
                  {editorMode === 'create' ? 'Buat Mode Queue Baru' : `Edit Mode: ${editorMode.name}`}
                </h2>
                <p className="text-xs text-slate-500">
                  Router: <strong className="text-slate-700">{selectedDevice?.name}</strong> ({selectedDevice?.ip_address})
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setEditorMode(null)}
                className="px-3.5 py-2 text-xs font-semibold rounded-xl border border-slate-200 bg-white text-slate-600 hover:bg-slate-50 transition"
              >
                Batal
              </button>
              <button
                type="submit"
                disabled={saving || syncingLive}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-xl bg-slate-900 text-white hover:bg-slate-800 disabled:opacity-50 transition shadow-sm"
              >
                {saving ? <Loader2 size={14} className="animate-spin" /> : <Save size={14} />}
                Simpan Mode ({checkedCount} Queue)
              </button>
            </div>
          </div>

          <div className="p-6 space-y-6">
            {/* Mode Metadata */}
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Nama Mode <span className="text-rose-500">*</span>
                </label>
                <input
                  type="text"
                  required
                  value={formName}
                  onChange={e => setFormName(e.target.value)}
                  placeholder="cth: Hari Normal, Ujian Kampus A..."
                  className="w-full px-3.5 py-2 text-xs rounded-xl border border-slate-200 bg-slate-50/70 focus:bg-white outline-none focus:border-indigo-500 transition"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Deskripsi Singkat
                </label>
                <input
                  type="text"
                  value={formDesc}
                  onChange={e => setFormDesc(e.target.value)}
                  placeholder="cth: Prioritas penuh untuk lab ujian kampus A"
                  className="w-full px-3.5 py-2 text-xs rounded-xl border border-slate-200 bg-slate-50/70 focus:bg-white outline-none focus:border-indigo-500 transition"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Warna Badge Mode
                </label>
                <div className="flex items-center gap-2 pt-1">
                  {COLOR_KEYS.map(key => {
                    const c = MODE_COLORS[key]
                    const active = formColor === key
                    return (
                      <button
                        key={key}
                        type="button"
                        onClick={() => setFormColor(key)}
                        className={`w-7 h-7 rounded-full flex items-center justify-center transition ${c.dot} ${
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
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={syncingLive}
                  onClick={() => {
                    const map = editorRows.length > 0
                      ? new Map(editorRows.map(r => [r.key, r]))
                      : null
                    handleSyncFromRouter(selectedDeviceId, map)
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg border border-indigo-200 bg-indigo-50 text-indigo-700 hover:bg-indigo-100 disabled:opacity-50 transition"
                >
                  <RefreshCw size={13} className={syncingLive ? 'animate-spin' : ''} />
                  {syncingLive ? 'Menarik dari Router...' : 'Tarik / Sync Queue dari Router'}
                </button>

                <div className="inline-flex bg-white border border-slate-200 rounded-lg p-0.5 text-[11px] font-semibold">
                  {[
                    { id: 'all', label: 'Semua' },
                    { id: 'tree', label: 'Queue Tree' },
                    { id: 'simple', label: 'Simple Queue' },
                  ].map(t => (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => setRowTypeFilter(t.id)}
                      className={`px-2.5 py-1 rounded-md transition ${
                        rowTypeFilter === t.id ? 'bg-slate-900 text-white' : 'text-slate-500 hover:text-slate-800'
                      }`}
                    >
                      {t.label}
                    </button>
                  ))}
                </div>

                <label className="inline-flex items-center gap-1.5 text-xs text-slate-600 font-medium cursor-pointer select-none ml-1">
                  <input
                    type="checkbox"
                    checked={onlyChecked}
                    onChange={e => setOnlyChecked(e.target.checked)}
                    className="rounded border-slate-300 text-indigo-600"
                  />
                  Hanya tercentang ({checkedCount})
                </label>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <div className="relative w-56">
                  <Search size={13} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" />
                  <input
                    type="text"
                    value={rowSearch}
                    onChange={e => setRowSearch(e.target.value)}
                    placeholder="Cari nama queue / parent..."
                    className="w-full pl-8 pr-3 py-1.5 text-xs rounded-lg border border-slate-200 bg-white outline-none focus:border-indigo-400"
                  />
                </div>
                <button
                  type="button"
                  onClick={() => setFilteredChecked(true)}
                  className="text-[11px] font-semibold text-indigo-600 hover:text-indigo-700 px-1.5"
                >
                  Centang Semua
                </button>
                <button
                  type="button"
                  onClick={() => setFilteredChecked(false)}
                  className="text-[11px] font-semibold text-slate-500 hover:text-slate-800 px-1.5"
                >
                  Kosongkan
                </button>
              </div>
            </div>

            <p className="text-[11px] text-slate-400 -mt-3">
              Format bandwidth RouterOS: <code className="font-mono bg-slate-100 px-1 rounded">0</code> (unlimited), <code className="font-mono bg-slate-100 px-1 rounded">512k</code>, <code className="font-mono bg-slate-100 px-1 rounded">10M</code>, <code className="font-mono bg-slate-100 px-1 rounded">100M</code>, <code className="font-mono bg-slate-100 px-1 rounded">1G</code>. Khusus Simple Queue gunakan format <code className="font-mono bg-slate-100 px-1 rounded">upload/download</code> (cth: <code className="font-mono bg-slate-100 px-1 rounded">10M/20M</code>). Priority: <code className="font-mono bg-slate-100 px-1 rounded">1</code> tertinggi — <code className="font-mono bg-slate-100 px-1 rounded">8</code> terendah.
            </p>

            {/* Editable Queue Table */}
            <div className="border border-slate-200 rounded-xl overflow-hidden">
              <div className="overflow-x-auto max-h-[500px]">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 border-b border-slate-200 text-[10px] font-bold uppercase tracking-wider text-slate-500 sticky top-0 z-10">
                    <tr>
                      <th className="py-2.5 px-3 w-10 text-center">Pilih</th>
                      <th className="py-2.5 px-3">Nama Queue</th>
                      <th className="py-2.5 px-3 w-28">Priority (1-8)</th>
                      <th className="py-2.5 px-3 w-40">Limit-At</th>
                      <th className="py-2.5 px-3 w-40">Max-Limit</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {syncingLive && editorRows.length === 0 ? (
                      <tr>
                        <td colSpan="5" className="py-12 text-center text-slate-400">
                          <RefreshCw size={20} className="animate-spin mx-auto mb-2 text-indigo-500" />
                          Menarik daftar queue dari router MikroTik...
                        </td>
                      </tr>
                    ) : filteredEditorRows.length === 0 ? (
                      <tr>
                        <td colSpan="5" className="py-10 text-center text-slate-400">
                          Tidak ada queue ditampilkan. Klik &ldquo;Tarik / Sync Queue dari Router&rdquo; di atas.
                        </td>
                      </tr>
                    ) : (
                      filteredEditorRows.map(row => (
                        <tr
                          key={row.key}
                          className={`transition-colors ${
                            row.checked ? 'bg-white hover:bg-slate-50/70' : 'bg-slate-50/60 opacity-60'
                          }`}
                        >
                          <td className="py-2 px-3 text-center">
                            <input
                              type="checkbox"
                              checked={row.checked}
                              onChange={e => updateRowField(row.key, 'checked', e.target.checked)}
                              className="rounded border-slate-300 text-indigo-600 focus:ring-indigo-500 cursor-pointer"
                            />
                          </td>

                          <td className="py-2 px-3">
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <span className="font-mono font-semibold text-slate-800">{row.queue_name}</span>
                              <span className={`text-[9px] font-mono uppercase px-1.5 py-0.5 rounded ${
                                row.queue_type === 'tree'
                                  ? 'bg-sky-50 text-sky-700'
                                  : 'bg-violet-50 text-violet-700'
                              }`}>
                                {row.queue_type}
                              </span>
                              {row.missingOnRouter && (
                                <span className="text-[9px] font-semibold px-1.5 py-0.5 rounded bg-amber-100 text-amber-800">
                                  Tidak ada di router
                                </span>
                              )}
                            </div>
                            {row.parent_or_target && (
                              <p className="text-[10px] text-slate-400 font-mono mt-0.5">
                                {row.queue_type === 'tree' ? `parent: ${row.parent_or_target}` : row.parent_or_target}
                              </p>
                            )}
                          </td>

                          <td className="py-2 px-3">
                            {row.queue_type === 'tree' ? (
                              <select
                                value={String(row.priority)}
                                disabled={!row.checked}
                                onChange={e => updateRowField(row.key, 'priority', e.target.value)}
                                className="w-full px-2.5 py-1.5 text-xs font-mono font-semibold rounded-lg border border-slate-200 bg-white outline-none focus:border-indigo-500 disabled:bg-slate-100"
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
                                value={row.priority}
                                disabled={!row.checked}
                                onChange={e => updateRowField(row.key, 'priority', e.target.value)}
                                placeholder="8/8"
                                className="w-full px-2.5 py-1.5 text-xs font-mono rounded-lg border border-slate-200 bg-white outline-none focus:border-indigo-500 disabled:bg-slate-100"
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
                              className="w-full px-2.5 py-1.5 text-xs font-mono rounded-lg border border-slate-200 bg-white outline-none focus:border-indigo-500 disabled:bg-slate-100"
                            />
                          </td>

                          <td className="py-2 px-3">
                            <input
                              type="text"
                              value={row.max_limit}
                              disabled={!row.checked}
                              onChange={e => updateRowField(row.key, 'max_limit', e.target.value)}
                              placeholder={row.queue_type === 'simple' ? '50M/100M' : '100M'}
                              className="w-full px-2.5 py-1.5 text-xs font-mono font-semibold rounded-lg border border-slate-200 bg-white outline-none focus:border-indigo-500 disabled:bg-slate-100"
                            />
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        </form>
      )}

      {/* Apply Mode Confirmation Modal */}
      <QueueModeConfirmModal
        open={confirmState.open}
        onOpenChange={(open) => setConfirmState(prev => ({ ...prev, open }))}
        deviceId={selectedDeviceId}
        modeId={confirmState.modeId}
        onApplied={() => fetchModes(selectedDeviceId)}
      />
    </motion.div>
  )
}

