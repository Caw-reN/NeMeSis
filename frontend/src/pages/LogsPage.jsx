import { useState, useEffect, useCallback, useRef } from 'react'
import { Link } from 'react-router-dom'
import { motion } from 'framer-motion'
import {
  ScrollText,
  Search,
  RefreshCw,
  Download,
  User as UserIcon,
  Cpu,
  Shield,
  Server,
  SlidersHorizontal,
  Network,
  Settings,
  AlertTriangle,
  Activity,
  CheckCircle2,
  Info,
  XCircle,
  Flame,
  Eye,
  ChevronLeft,
  ChevronRight,
  RotateCcw,
  ExternalLink,
  Calendar,
  Globe,
  Monitor,
  Terminal,
  Radio,
} from 'lucide-react'
import { logsService } from '../services/logs.service'
import Modal from '../components/ui/Modal'
import CustomSelect from '../components/ui/CustomSelect'
import { timeAgo } from '../utils/helpers'
import { toast } from '../utils/toast'

const CATEGORY_TABS = [
  { key: 'all',          label: 'Semua',         icon: ScrollText },
  { key: 'auth',         label: 'Autentikasi',   icon: Shield },
  { key: 'device',       label: 'Perangkat',     icon: Server },
  { key: 'config',       label: 'Konfigurasi',   icon: Terminal },
  { key: 'queue',        label: 'Queue & Mode',  icon: SlidersHorizontal },
  { key: 'topology',     label: 'Topologi',      icon: Network },
  { key: 'user_role',    label: 'User & Role',   icon: UserIcon },
  { key: 'setting',      label: 'Pengaturan',    icon: Settings },
  { key: 'device_alert', label: 'Status & Alert', icon: AlertTriangle },
  { key: 'device_scan',  label: 'Scan',          icon: Radio },
]

const LEVEL_OPTIONS = [
  { value: 'all',      label: 'Semua Level' },
  { value: 'issues',   label: 'Warning / Error / Critical' },
  { value: 'success',  label: 'Sukses' },
  { value: 'info',     label: 'Info' },
  { value: 'warning',  label: 'Warning' },
  { value: 'error',    label: 'Error' },
  { value: 'critical', label: 'Critical' },
]

const LEVEL_STYLES = {
  success: {
    label: 'Sukses',
    badge: 'bg-emerald-50 text-emerald-700 border-emerald-200/80',
    dot: 'bg-emerald-500',
    icon: CheckCircle2,
  },
  info: {
    label: 'Info',
    badge: 'bg-slate-100 text-slate-700 border-slate-200/80',
    dot: 'bg-slate-500',
    icon: Info,
  },
  warning: {
    label: 'Warning',
    badge: 'bg-amber-50 text-amber-700 border-amber-200/80',
    dot: 'bg-amber-500',
    icon: AlertTriangle,
  },
  error: {
    label: 'Error',
    badge: 'bg-rose-50 text-rose-700 border-rose-200/80',
    dot: 'bg-rose-500',
    icon: XCircle,
  },
  critical: {
    label: 'Critical',
    badge: 'bg-zinc-900 text-white border-zinc-900',
    dot: 'bg-rose-400',
    icon: Flame,
  },
}

const PER_PAGE_OPTIONS = [
  { value: '25',  label: '25 / hal' },
  { value: '50',  label: '50 / hal' },
  { value: '100', label: '100 / hal' },
]

function formatDateTimeWib(iso) {
  if (!iso) return { date: '-', time: '-' }
  try {
    const d = new Date(iso)
    const date = d.toLocaleDateString('id-ID', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      timeZone: 'Asia/Jakarta',
    })
    const time = d.toLocaleTimeString('id-ID', {
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false,
      timeZone: 'Asia/Jakarta',
    })
    return { date, time }
  } catch {
    return { date: '-', time: '-' }
  }
}

function getDateOffsetYmd(daysAgo) {
  const now = new Date()
  now.setDate(now.getDate() - daysAgo)
  const y = now.getFullYear()
  const m = String(now.getMonth() + 1).padStart(2, '0')
  const d = String(now.getDate()).padStart(2, '0')
  return `${y}-${m}-${d}`
}

function getInitials(name = '') {
  const parts = String(name).trim().split(/\s+/).filter(Boolean)
  if (parts.length === 0) return 'S'
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase()
  return (parts[0][0] + parts[1][0]).toUpperCase()
}

export default function LogsPage() {
  // Data & meta
  const [logs, setLogs] = useState([])
  const [meta, setMeta] = useState({ current_page: 1, last_page: 1, per_page: 25, total: 0, from: 0, to: 0 })
  const [summary, setSummary] = useState({
    total: 0,
    user_activities: 0,
    device_events: 0,
    warnings_errors: 0,
    auth_events: 0,
    today_count: 0,
  })
  const [filterOptions, setFilterOptions] = useState({ users: [], devices: [] })

  // UI state
  const [loading, setLoading] = useState(true)
  const [refreshing, setRefreshing] = useState(false)
  const [exporting, setExporting] = useState(false)
  const [autoRefresh, setAutoRefresh] = useState(true)
  const [selectedLog, setSelectedLog] = useState(null)

  // Filters
  const [source, setSource] = useState('all')       // all | activity | device_event
  const [category, setCategory] = useState('all')
  const [level, setLevel] = useState('all')
  const [userId, setUserId] = useState('all')
  const [deviceId, setDeviceId] = useState('all')
  const [dateFrom, setDateFrom] = useState('')
  const [dateTo, setDateTo] = useState('')
  const [searchInput, setSearchInput] = useState('')
  const [searchQuery, setSearchQuery] = useState('')
  const [page, setPage] = useState(1)
  const [perPage, setPerPage] = useState(25)

  const filtersLoadedRef = useRef(false)

  // Debounce search input
  useEffect(() => {
    const t = setTimeout(() => {
      setSearchQuery(searchInput.trim())
      setPage(1)
    }, 300)
    return () => clearTimeout(t)
  }, [searchInput])

  const buildParams = useCallback((overrides = {}) => {
    const params = {
      page,
      per_page: perPage,
      include_filters: filtersLoadedRef.current ? 0 : 1,
      ...overrides,
    }
    if (source !== 'all') params.source = source
    if (category !== 'all') params.category = category
    if (level !== 'all') params.level = level
    if (userId !== 'all') params.user_id = userId
    if (deviceId !== 'all') params.device_id = deviceId
    if (dateFrom) params.date_from = dateFrom
    if (dateTo) params.date_to = dateTo
    if (searchQuery) params.search = searchQuery
    return params
  }, [page, perPage, source, category, level, userId, deviceId, dateFrom, dateTo, searchQuery])

  const fetchLogs = useCallback(async (silent = false) => {
    if (silent) setRefreshing(true)
    else setLoading(true)

    try {
      const res = await logsService.getAll(buildParams())
      setLogs(res.data ?? [])
      if (res.meta) setMeta(res.meta)
      if (res.summary) setSummary(res.summary)
      if (res.filters) {
        setFilterOptions({
          users: res.filters.users ?? [],
          devices: res.filters.devices ?? [],
        })
        filtersLoadedRef.current = true
      }
    } catch (err) {
      if (!silent) {
        toast.error(err?.response?.data?.message || 'Gagal memuat data log.')
      }
    } finally {
      setLoading(false)
      setRefreshing(false)
    }
  }, [buildParams])

  useEffect(() => {
    fetchLogs(false)
  }, [fetchLogs])

  // Auto-refresh every 30s
  useEffect(() => {
    if (!autoRefresh) return
    const timer = setInterval(() => fetchLogs(true), 30_000)
    return () => clearInterval(timer)
  }, [autoRefresh, fetchLogs])

  const handleResetFilters = () => {
    setSource('all')
    setCategory('all')
    setLevel('all')
    setUserId('all')
    setDeviceId('all')
    setDateFrom('')
    setDateTo('')
    setSearchInput('')
    setSearchQuery('')
    setPage(1)
  }

  const applyDatePreset = (days) => {
    if (days === null) {
      setDateFrom('')
      setDateTo('')
    } else {
      setDateFrom(getDateOffsetYmd(days))
      setDateTo(getDateOffsetYmd(0))
    }
    setPage(1)
  }

  const handleExport = async () => {
    setExporting(true)
    try {
      const exportParams = buildParams()
      delete exportParams.page
      delete exportParams.per_page
      delete exportParams.include_filters
      await logsService.exportCsv(exportParams)
      toast.success('File CSV log berhasil diunduh.')
    } catch {
      toast.error('Gagal mengekspor log ke CSV.')
    } finally {
      setExporting(false)
    }
  }

  const hasActiveFilter =
    source !== 'all' ||
    category !== 'all' ||
    level !== 'all' ||
    userId !== 'all' ||
    deviceId !== 'all' ||
    dateFrom !== '' ||
    dateTo !== '' ||
    searchQuery !== ''

  const userSelectOptions = [
    { value: 'all', label: 'Semua Pelaku' },
    { value: 'system', label: 'System / Worker' },
    ...filterOptions.users.map(u => ({
      value: String(u.id),
      label: `${u.name}${u.username ? ` (@${u.username})` : ''}`,
    })),
  ]

  const deviceSelectOptions = [
    { value: 'all', label: 'Semua Perangkat' },
    ...filterOptions.devices.map(d => ({
      value: String(d.id),
      label: d.ip_address ? `${d.name} (${d.ip_address})` : d.name,
    })),
  ]

  return (
    <motion.div
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.22 }}
      className="space-y-5"
    >
      {/* Page Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="font-display font-extrabold text-2xl text-slate-900 tracking-tight flex items-center gap-2.5">
            <span className="w-9 h-9 rounded-xl bg-zinc-900 text-white flex items-center justify-center shadow-sm">
              <ScrollText size={18} />
            </span>
            Activity &amp; System Logs
          </h1>
          <p className="text-sm text-slate-500 mt-1">
            Catatan lengkap seluruh aktivitas autentikasi, konfigurasi, manajemen sistem, dan event perangkat.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setAutoRefresh(v => !v)}
            className={`inline-flex items-center gap-2 px-3 py-2 text-xs font-semibold rounded-xl border transition cursor-pointer ${
              autoRefresh
                ? 'bg-white border-slate-200 text-slate-800 shadow-2xs'
                : 'bg-slate-100 border-slate-200 text-slate-500'
            }`}
            title="Auto-refresh setiap 30 detik"
          >
            <span className="relative flex h-2 w-2">
              {autoRefresh && (
                <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75" />
              )}
              <span className={`relative inline-flex rounded-full h-2 w-2 ${autoRefresh ? 'bg-emerald-500' : 'bg-slate-400'}`} />
            </span>
            Live 30s
          </button>

          <button
            type="button"
            onClick={() => fetchLogs(true)}
            disabled={refreshing}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-xl border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 hover:text-zinc-900 transition shadow-2xs cursor-pointer disabled:opacity-60"
          >
            <RefreshCw size={14} className={refreshing ? 'animate-spin' : ''} />
            Refresh
          </button>

          <button
            type="button"
            onClick={handleExport}
            disabled={exporting}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-xl bg-zinc-900 text-white hover:bg-zinc-800 transition shadow-sm cursor-pointer disabled:opacity-60"
          >
            <Download size={14} />
            {exporting ? 'Mengekspor...' : 'Export CSV'}
          </button>
        </div>
      </div>

      {/* KPI Summary Cards (clickable quick-filter shortcuts) */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <button
          type="button"
          onClick={() => { setSource('all'); setLevel('all'); setCategory('all'); setPage(1) }}
          className={`text-left rounded-2xl border p-4 transition cursor-pointer ${
            source === 'all' && level === 'all' && category === 'all'
              ? 'bg-white border-zinc-900 ring-1 ring-zinc-900 shadow-sm'
              : 'bg-white border-slate-200 hover:border-slate-300 shadow-2xs'
          }`}
        >
          <div className="flex items-center justify-between text-xs font-semibold uppercase tracking-wider text-slate-500">
            <span>Total Log</span>
            <ScrollText size={15} className="text-slate-400" />
          </div>
          <p className="font-display font-extrabold text-2xl text-slate-900 mt-1.5">
            {summary.total.toLocaleString('id-ID')}
          </p>
          <p className="text-[11px] text-slate-500 mt-0.5">
            +{summary.today_count.toLocaleString('id-ID')} log hari ini
          </p>
        </button>

        <button
          type="button"
          onClick={() => { setSource(source === 'activity' ? 'all' : 'activity'); setPage(1) }}
          className={`text-left rounded-2xl border p-4 transition cursor-pointer ${
            source === 'activity'
              ? 'bg-white border-zinc-900 ring-1 ring-zinc-900 shadow-sm'
              : 'bg-white border-slate-200 hover:border-slate-300 shadow-2xs'
          }`}
        >
          <div className="flex items-center justify-between text-xs font-semibold uppercase tracking-wider text-slate-500">
            <span>Aktivitas User</span>
            <UserIcon size={15} className="text-slate-400" />
          </div>
          <p className="font-display font-extrabold text-2xl text-slate-900 mt-1.5">
            {summary.user_activities.toLocaleString('id-ID')}
          </p>
          <p className="text-[11px] text-slate-500 mt-0.5">
            {summary.auth_events.toLocaleString('id-ID')} log autentikasi &amp; login
          </p>
        </button>

        <button
          type="button"
          onClick={() => { setSource(source === 'device_event' ? 'all' : 'device_event'); setPage(1) }}
          className={`text-left rounded-2xl border p-4 transition cursor-pointer ${
            source === 'device_event'
              ? 'bg-white border-zinc-900 ring-1 ring-zinc-900 shadow-sm'
              : 'bg-white border-slate-200 hover:border-slate-300 shadow-2xs'
          }`}
        >
          <div className="flex items-center justify-between text-xs font-semibold uppercase tracking-wider text-slate-500">
            <span>Event Perangkat</span>
            <Activity size={15} className="text-slate-400" />
          </div>
          <p className="font-display font-extrabold text-2xl text-slate-900 mt-1.5">
            {summary.device_events.toLocaleString('id-ID')}
          </p>
          <p className="text-[11px] text-slate-500 mt-0.5">
            Status UP/DOWN, alert &amp; scan worker
          </p>
        </button>

        <button
          type="button"
          onClick={() => { setLevel(level === 'issues' ? 'all' : 'issues'); setPage(1) }}
          className={`text-left rounded-2xl border p-4 transition cursor-pointer ${
            level === 'issues'
              ? 'bg-rose-50/70 border-rose-500 ring-1 ring-rose-500 shadow-sm'
              : summary.warnings_errors > 0
              ? 'bg-white border-rose-200/80 hover:border-rose-300 shadow-2xs'
              : 'bg-white border-slate-200 hover:border-slate-300 shadow-2xs'
          }`}
        >
          <div className={`flex items-center justify-between text-xs font-semibold uppercase tracking-wider ${summary.warnings_errors > 0 ? 'text-rose-600' : 'text-slate-500'}`}>
            <span>Peringatan &amp; Error</span>
            <AlertTriangle size={15} className={summary.warnings_errors > 0 ? 'text-rose-500' : 'text-slate-400'} />
          </div>
          <p className={`font-display font-extrabold text-2xl mt-1.5 ${summary.warnings_errors > 0 ? 'text-rose-700' : 'text-slate-900'}`}>
            {summary.warnings_errors.toLocaleString('id-ID')}
          </p>
          <p className="text-[11px] text-slate-500 mt-0.5">
            Warning, error, down &amp; critical
          </p>
        </button>
      </div>

      {/* Category Pills */}
      <div className="flex items-center gap-1.5 overflow-x-auto pb-1 no-scrollbar">
        {CATEGORY_TABS.map(tab => {
          const Icon = tab.icon
          const active = category === tab.key
          return (
            <button
              key={tab.key}
              type="button"
              onClick={() => { setCategory(tab.key); setPage(1) }}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold border whitespace-nowrap transition cursor-pointer shrink-0 ${
                active
                  ? 'bg-zinc-900 text-white border-zinc-900 shadow-xs'
                  : 'bg-white text-slate-600 border-slate-200 hover:border-slate-300 hover:text-slate-900'
              }`}
            >
              <Icon size={13} />
              {tab.label}
            </button>
          )
        })}
      </div>

      {/* Search & Filter Toolbar */}
      <div className="rounded-2xl border border-slate-200 bg-white p-3.5 shadow-sm space-y-3">
        <div className="grid grid-cols-1 md:grid-cols-12 gap-2.5 items-center">
          {/* Search */}
          <div className="relative md:col-span-4">
            <Search size={14} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              placeholder="Cari aksi, detail, user, perangkat, IP..."
              className="w-full pl-9 pr-3 py-2 text-xs rounded-xl border border-slate-200 bg-slate-50 focus:bg-white outline-none focus:border-zinc-900 focus:ring-2 focus:ring-zinc-900/10 transition"
            />
          </div>

          {/* Level */}
          <div className="md:col-span-2">
            <CustomSelect
              value={level}
              onChange={(val) => { setLevel(val); setPage(1) }}
              options={LEVEL_OPTIONS}
              placeholder="Semua Level"
            />
          </div>

          {/* User */}
          <div className="md:col-span-3">
            <CustomSelect
              value={userId}
              onChange={(val) => { setUserId(val); setPage(1) }}
              options={userSelectOptions}
              placeholder="Semua Pelaku"
            />
          </div>

          {/* Device */}
          <div className="md:col-span-3">
            <CustomSelect
              value={deviceId}
              onChange={(val) => { setDeviceId(val); setPage(1) }}
              options={deviceSelectOptions}
              placeholder="Semua Perangkat"
            />
          </div>
        </div>

        {/* Second row: Date range + Quick presets + Reset */}
        <div className="flex flex-wrap items-center justify-between gap-2.5 pt-2 border-t border-slate-100">
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-slate-500">
              <Calendar size={13} /> Tanggal:
            </span>
            <input
              type="date"
              value={dateFrom}
              onChange={(e) => { setDateFrom(e.target.value); setPage(1) }}
              className="px-2.5 py-1.5 text-xs font-mono rounded-lg border border-slate-200 bg-slate-50 focus:bg-white outline-none focus:border-zinc-900"
            />
            <span className="text-xs text-slate-400">s/d</span>
            <input
              type="date"
              value={dateTo}
              onChange={(e) => { setDateTo(e.target.value); setPage(1) }}
              className="px-2.5 py-1.5 text-xs font-mono rounded-lg border border-slate-200 bg-slate-50 focus:bg-white outline-none focus:border-zinc-900"
            />

            <div className="inline-flex items-center gap-1 ml-1">
              {[
                { label: 'Hari Ini', days: 0 },
                { label: '7 Hari', days: 7 },
                { label: '30 Hari', days: 30 },
              ].map(p => (
                <button
                  key={p.label}
                  type="button"
                  onClick={() => applyDatePreset(p.days)}
                  className="px-2 py-1 text-[11px] font-medium rounded-lg border border-slate-200 bg-white text-slate-600 hover:bg-slate-100 hover:text-zinc-900 transition cursor-pointer"
                >
                  {p.label}
                </button>
              ))}
            </div>
          </div>

          <div className="flex items-center gap-2">
            {hasActiveFilter && (
              <button
                type="button"
                onClick={handleResetFilters}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-semibold rounded-lg text-rose-600 bg-rose-50 hover:bg-rose-100 transition cursor-pointer"
              >
                <RotateCcw size={12} />
                Reset Filter
              </button>
            )}
            <span className="text-xs text-slate-500 font-mono">
              {meta.total.toLocaleString('id-ID')} hasil
            </span>
          </div>
        </div>
      </div>

      {/* Unified Logs Table */}
      <div className="rounded-2xl border border-slate-200 bg-white shadow-sm overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50/90 border-b border-slate-200 text-[10px] font-semibold uppercase tracking-wider text-slate-500">
              <tr>
                <th className="py-2.5 pl-4 pr-3 w-36">Waktu (WIB)</th>
                <th className="py-2.5 px-3 w-40">Kategori &amp; Level</th>
                <th className="py-2.5 px-3 w-52">Pelaku / Sumber</th>
                <th className="py-2.5 px-3">Aktivitas &amp; Detail</th>
                <th className="py-2.5 pl-2 pr-4 text-right w-14">Detail</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loading ? (
                <tr>
                  <td colSpan="5" className="py-14 text-center text-slate-400">
                    <div className="w-6 h-6 border-2 border-slate-300 border-t-zinc-900 rounded-full animate-spin mx-auto mb-2" />
                    Memuat data log...
                  </td>
                </tr>
              ) : logs.length === 0 ? (
                <tr>
                  <td colSpan="5" className="py-14 text-center text-slate-400">
                    <ScrollText size={26} className="mx-auto mb-2 opacity-40" />
                    <p className="font-medium text-slate-600">Tidak ada log ditemukan</p>
                    <p className="text-xs text-slate-400 mt-0.5">
                      Coba ubah filter atau rentang tanggal pencarian.
                    </p>
                  </td>
                </tr>
              ) : (
                logs.map(log => {
                  const { date, time } = formatDateTimeWib(log.created_at)
                  const lvl = LEVEL_STYLES[log.level] || LEVEL_STYLES.info
                  const isSystem = !log.user_id

                  return (
                    <tr
                      key={log.uid}
                      onClick={() => setSelectedLog(log)}
                      className={`hover:bg-slate-50/90 transition-colors cursor-pointer ${
                        log.level === 'critical'
                          ? 'bg-rose-50/25'
                          : log.level === 'error'
                          ? 'bg-rose-50/15'
                          : ''
                      }`}
                    >
                      {/* Time */}
                      <td className="py-2.5 pl-4 pr-3 whitespace-nowrap align-top">
                        <div className="font-mono font-semibold text-slate-800 text-[11px]">
                          {time}
                        </div>
                        <div className="text-[10px] text-slate-400 font-mono">
                          {date} · {timeAgo(log.created_at)}
                        </div>
                      </td>

                      {/* Category & Level */}
                      <td className="py-2.5 px-3 align-top">
                        <div className="flex flex-col items-start gap-1">
                          <span className="inline-flex items-center px-2 py-0.5 rounded-md bg-slate-100 border border-slate-200/80 text-slate-700 font-semibold text-[10px]">
                            {log.category_label}
                          </span>
                          <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full border text-[10px] font-semibold ${lvl.badge}`}>
                            <span className={`w-1.5 h-1.5 rounded-full ${lvl.dot}`} />
                            {lvl.label}
                          </span>
                        </div>
                      </td>

                      {/* Actor */}
                      <td className="py-2.5 px-3 align-top">
                        <div className="flex items-start gap-2 min-w-0">
                          <div
                            className={`w-7 h-7 rounded-lg flex items-center justify-center text-[10px] font-bold shrink-0 mt-0.5 ${
                              isSystem
                                ? 'bg-slate-100 text-slate-600 border border-slate-200'
                                : 'bg-zinc-900 text-white'
                            }`}
                          >
                            {isSystem ? <Cpu size={13} /> : getInitials(log.actor_name)}
                          </div>
                          <div className="min-w-0">
                            <div className="font-semibold text-slate-800 truncate">
                              {log.actor_name}
                            </div>
                            <div className="text-[10px] text-slate-500 flex items-center gap-1 flex-wrap">
                              {log.actor_username && (
                                <span className="font-mono">@{log.actor_username}</span>
                              )}
                              {log.actor_role && (
                                <span className="px-1.5 py-0 rounded bg-slate-100 text-slate-600 font-medium">
                                  {log.actor_role}
                                </span>
                              )}
                            </div>
                            {log.ip_address && (
                              <div className="text-[10px] text-slate-400 font-mono mt-0.5 flex items-center gap-1">
                                <Globe size={10} /> {log.ip_address}
                              </div>
                            )}
                          </div>
                        </div>
                      </td>

                      {/* Activity & Detail */}
                      <td className="py-2.5 px-3 align-top">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span className="font-semibold text-slate-900">
                            {log.action}
                          </span>

                          {log.device_id ? (
                            <Link
                              to={`/devices/${log.device_id}`}
                              onClick={(e) => e.stopPropagation()}
                              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-slate-100 hover:bg-zinc-900 text-slate-700 hover:text-white font-mono text-[10px] font-medium transition"
                            >
                              <Server size={10} />
                              {log.device_name || log.target}
                              <ExternalLink size={9} />
                            </Link>
                          ) : log.target ? (
                            <span className="inline-flex items-center px-2 py-0.5 rounded-md bg-slate-100 text-slate-600 font-mono text-[10px]">
                              {log.target}
                            </span>
                          ) : null}
                        </div>

                        {log.detail && (
                          <p className="text-slate-600 mt-0.5 leading-relaxed line-clamp-2">
                            {log.detail}
                          </p>
                        )}

                        {(log.user_agent || log.endpoint) && (
                          <div className="flex items-center gap-2.5 mt-1 text-[10px] text-slate-400 font-mono flex-wrap">
                            {log.user_agent && (
                              <span className="inline-flex items-center gap-1">
                                <Monitor size={10} /> {log.user_agent}
                              </span>
                            )}
                            {log.endpoint && (
                              <span>
                                {log.http_method ? `${log.http_method} ` : ''}{log.endpoint}
                              </span>
                            )}
                          </div>
                        )}
                      </td>

                      {/* Inspect Action */}
                      <td className="py-2.5 pl-2 pr-4 text-right align-top">
                        <button
                          type="button"
                          onClick={(e) => { e.stopPropagation(); setSelectedLog(log) }}
                          className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-100 hover:text-zinc-900 transition cursor-pointer"
                          title="Lihat detail lengkap log"
                        >
                          <Eye size={14} />
                        </button>
                      </td>
                    </tr>
                  )
                })
              )}
            </tbody>
          </table>
        </div>

        {/* Pagination Footer */}
        <div className="px-4 py-3 border-t border-slate-100 bg-slate-50/60 flex flex-wrap items-center justify-between gap-3 text-xs">
          <div className="flex items-center gap-3 text-slate-500">
            <span>
              Menampilkan <strong className="text-slate-800">{meta.from}–{meta.to}</strong> dari{' '}
              <strong className="text-slate-800">{meta.total.toLocaleString('id-ID')}</strong> log
            </span>
            <div className="w-28">
              <CustomSelect
                value={String(perPage)}
                onChange={(val) => { setPerPage(Number(val)); setPage(1) }}
                options={PER_PAGE_OPTIONS}
                placement="top"
              />
            </div>
          </div>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              disabled={meta.current_page <= 1}
              onClick={() => setPage(p => Math.max(1, p - 1))}
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-slate-200 bg-white text-slate-700 font-semibold hover:bg-slate-100 disabled:opacity-40 disabled:cursor-not-allowed transition cursor-pointer"
            >
              <ChevronLeft size={14} /> Prev
            </button>
            <span className="px-3 py-1.5 font-mono text-slate-600">
              Hal {meta.current_page} / {meta.last_page}
            </span>
            <button
              type="button"
              disabled={meta.current_page >= meta.last_page}
              onClick={() => setPage(p => Math.min(meta.last_page, p + 1))}
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-slate-200 bg-white text-slate-700 font-semibold hover:bg-slate-100 disabled:opacity-40 disabled:cursor-not-allowed transition cursor-pointer"
            >
              Next <ChevronRight size={14} />
            </button>
          </div>
        </div>
      </div>

      {/* Log Detail Inspection Modal */}
      <Modal
        open={!!selectedLog}
        onOpenChange={(open) => { if (!open) setSelectedLog(null) }}
        title={selectedLog ? selectedLog.action : 'Detail Log'}
        description={
          selectedLog
            ? `${selectedLog.category_label} · ${formatDateTimeWib(selectedLog.created_at).date} ${formatDateTimeWib(selectedLog.created_at).time} WIB`
            : ''
        }
        maxWidth="max-w-xl"
      >
        {selectedLog && (() => {
          const lvl = LEVEL_STYLES[selectedLog.level] || LEVEL_STYLES.info
          return (
            <div className="space-y-4 text-xs">
              <div className="flex flex-wrap items-center gap-2">
                <span className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full border font-semibold ${lvl.badge}`}>
                  <span className={`w-1.5 h-1.5 rounded-full ${lvl.dot}`} />
                  {lvl.label}
                </span>
                <span className="px-2.5 py-1 rounded-full bg-slate-100 text-slate-700 font-semibold">
                  {selectedLog.category_label}
                </span>
                <span className="px-2.5 py-1 rounded-full bg-slate-100 text-slate-500 font-mono">
                  {selectedLog.source === 'activity' ? 'Aktivitas User / Audit' : 'Event Perangkat (Worker)'}
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 rounded-xl border border-slate-200 bg-slate-50/70 p-3.5">
                <div>
                  <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">Pelaku</p>
                  <p className="font-semibold text-slate-900 mt-0.5">
                    {selectedLog.actor_name}
                    {selectedLog.actor_username && (
                      <span className="font-mono font-normal text-slate-500"> (@{selectedLog.actor_username})</span>
                    )}
                  </p>
                  {selectedLog.actor_role && (
                    <p className="text-[11px] text-slate-500">{selectedLog.actor_role}</p>
                  )}
                </div>

                <div>
                  <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">Target</p>
                  <p className="font-mono font-semibold text-slate-800 mt-0.5 break-all">
                    {selectedLog.target || '-'}
                  </p>
                  {selectedLog.device_id && (
                    <Link
                      to={`/devices/${selectedLog.device_id}`}
                      onClick={() => setSelectedLog(null)}
                      className="inline-flex items-center gap-1 text-[11px] font-semibold text-zinc-900 hover:underline mt-1"
                    >
                      Buka halaman perangkat <ExternalLink size={11} />
                    </Link>
                  )}
                </div>

                {selectedLog.ip_address && (
                  <div>
                    <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">Client IP</p>
                    <p className="font-mono text-slate-800 mt-0.5">{selectedLog.ip_address}</p>
                  </div>
                )}

                {selectedLog.user_agent && (
                  <div>
                    <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">Perangkat / Browser</p>
                    <p className="font-mono text-slate-800 mt-0.5">{selectedLog.user_agent}</p>
                  </div>
                )}

                {selectedLog.endpoint && (
                  <div className="sm:col-span-2">
                    <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">Request Endpoint</p>
                    <p className="font-mono text-slate-800 mt-0.5 break-all">
                      {selectedLog.http_method ? `${selectedLog.http_method} ` : ''}{selectedLog.endpoint}
                    </p>
                  </div>
                )}
              </div>

              {selectedLog.detail && (
                <div>
                  <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-400 mb-1">
                    Pesan / Detail Aktivitas
                  </p>
                  <div className="rounded-xl border border-slate-200 bg-white p-3 text-slate-800 leading-relaxed whitespace-pre-wrap">
                    {selectedLog.detail}
                  </div>
                </div>
              )}

              {selectedLog.metadata && Object.keys(selectedLog.metadata).length > 0 && (
                <div>
                  <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-400 mb-1">
                    Metadata Teknis (JSON)
                  </p>
                  <pre className="rounded-xl border border-slate-200 bg-zinc-950 text-slate-100 p-3 text-[11px] font-mono overflow-x-auto max-h-60">
                    {JSON.stringify(selectedLog.metadata, null, 2)}
                  </pre>
                </div>
              )}
            </div>
          )
        })()}
      </Modal>
    </motion.div>
  )
}
