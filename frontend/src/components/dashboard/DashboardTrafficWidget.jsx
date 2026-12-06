import { useState, useEffect, useMemo, useCallback, useRef } from 'react'
import { Link } from 'react-router-dom'
import { motion, AnimatePresence } from 'framer-motion'
import {
  AreaChart,
  Area,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
  CartesianGrid,
} from 'recharts'
import {
  Activity,
  ArrowDown,
  ArrowUp,
  ArrowLeftRight,
  Check,
  ChevronDown,
  ExternalLink,
  Flame,
  Pause,
  Play,
  RefreshCw,
  Router,
  Search,
  X,
} from 'lucide-react'
import { mikrotikTrafficStore } from '../../services/mikrotikTrafficStore'
import { metricsService } from '../../services/metrics.service'
import { formatBps } from '../metrics/MikrotikTrafficPanel'

const RANGES = [
  { id: 'live', label: 'Live (5m)' },
  { id: '1h',   label: '1 Jam' },
  { id: '24h',  label: '24 Jam' },
]

function formatAxisBps(bps) {
  const n = Number(bps) || 0
  if (n >= 1_000_000_000) return `${(n / 1_000_000_000).toFixed(1)}G`
  if (n >= 1_000_000)     return `${(n / 1_000_000).toFixed(1)}M`
  if (n >= 1_000)         return `${(n / 1_000).toFixed(0)}K`
  return `${Math.round(n)}`
}

function pickDefaultInterface(availableList, topList, preferredSaved) {
  if (preferredSaved && availableList.includes(preferredSaved)) return preferredSaved
  if (topList.length > 0 && topList[0].total_bps > 0) return topList[0].name
  const wanLike = availableList.find(n => {
    const l = n.toLowerCase()
    return l.includes('mainlink') || l.includes('wan') || l.includes('isp') || l.includes('eth1') || l.includes('ether1')
  })
  return wanLike || availableList[0] || ''
}

function CustomDropdown({
  value,
  options = [], // [{ value, label, sub? }]
  onChange,
  placeholder = 'Pilih...',
  searchable = false,
  searchPlaceholder = 'Cari...',
  mono = false,
  disabled = false,
  buttonClassName = '',
  menuWidthClass = 'w-64',
}) {
  const [open, setOpen]       = useState(false)
  const [align, setAlign]     = useState('left') // 'left' | 'right'
  const [query, setQuery]     = useState('')
  const containerRef          = useRef(null)
  const searchInputRef        = useRef(null)

  const toggleOpen = () => {
    setOpen(prev => {
      const next = !prev
      if (next && containerRef.current) {
        const rect = containerRef.current.getBoundingClientRect()
        const estimatedWidth = 264 // w-64 + small margin
        const fitsLeft = rect.left + estimatedWidth <= window.innerWidth - 12
        const fitsRight = rect.right - estimatedWidth >= 12
        if (fitsLeft) {
          setAlign('left')
        } else if (fitsRight) {
          setAlign('right')
        } else {
          setAlign('left')
        }
      }
      return next
    })
  }

  useEffect(() => {
    if (!open) return
    const handleClickOutside = (e) => {
      if (containerRef.current && !containerRef.current.contains(e.target)) {
        setOpen(false)
      }
    }
    const handleKeyDown = (e) => {
      if (e.key === 'Escape') setOpen(false)
    }
    document.addEventListener('mousedown', handleClickOutside)
    document.addEventListener('keydown', handleKeyDown)
    return () => {
      document.removeEventListener('mousedown', handleClickOutside)
      document.removeEventListener('keydown', handleKeyDown)
    }
  }, [open])

  useEffect(() => {
    if (open && searchable) {
      setTimeout(() => searchInputRef.current?.focus(), 30)
    }
    if (!open) setQuery('')
  }, [open, searchable])

  const selectedOption = options.find(o => String(o.value) === String(value))
  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    if (!q) return options
    return options.filter(o => o.label.toLowerCase().includes(q))
  }, [options, query])

  return (
    <div ref={containerRef} className="relative">
      <button
        type="button"
        disabled={disabled}
        onClick={toggleOpen}
        className={`h-9 inline-flex items-center justify-between gap-2 px-3 rounded-xl border text-xs transition-all cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed ${
          open
            ? 'border-zinc-900 bg-white ring-2 ring-zinc-900/10'
            : 'border-slate-200 bg-white hover:border-slate-300 hover:bg-slate-50/70'
        } ${mono ? 'font-mono font-semibold text-slate-800' : 'font-medium text-slate-700'} ${buttonClassName}`}
      >
        <span className="truncate">{selectedOption?.label || placeholder}</span>
        <ChevronDown
          size={14}
          className={`text-slate-400 shrink-0 transition-transform duration-150 ${open ? 'rotate-180 text-zinc-900' : ''}`}
        />
      </button>

      <AnimatePresence>
        {open && (
          <motion.div
            initial={{ opacity: 0, y: -4, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -4, scale: 0.98 }}
            transition={{ duration: 0.14, ease: 'easeOut' }}
            className={`absolute ${align === 'right' ? 'right-0' : 'left-0'} mt-1.5 ${menuWidthClass} max-w-[calc(100vw-2rem)] rounded-2xl bg-white border border-slate-200 shadow-xl z-40 overflow-hidden`}
          >
          {searchable && (
            <div className="p-2 border-b border-slate-100">
              <div className="relative">
                <Search size={13} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" />
                <input
                  ref={searchInputRef}
                  type="text"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder={searchPlaceholder}
                  className="w-full h-8 pl-8 pr-7 rounded-xl bg-slate-50 border border-slate-200 text-xs text-slate-800 placeholder:text-slate-400 focus:outline-none focus:border-zinc-400 focus:bg-white transition-colors"
                />
                {query && (
                  <button
                    type="button"
                    onClick={() => setQuery('')}
                    className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
                  >
                    <X size={12} />
                  </button>
                )}
              </div>
            </div>
          )}

          <div className="max-h-60 overflow-y-auto p-1.5 space-y-0.5">
            {filtered.length === 0 ? (
              <p className="text-xs text-slate-400 text-center py-4">Tidak ditemukan</p>
            ) : (
              filtered.map(opt => {
                const isActive = String(opt.value) === String(value)
                return (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() => {
                      onChange(opt.value)
                      setOpen(false)
                    }}
                    className={`w-full flex items-center justify-between gap-2 px-2.5 py-2 rounded-xl text-left text-xs transition-colors cursor-pointer ${
                      isActive
                        ? 'bg-zinc-900 text-white font-semibold'
                        : 'text-slate-700 hover:bg-slate-100 font-medium'
                    }`}
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <Check
                        size={13}
                        className={`shrink-0 ${isActive ? 'text-emerald-400 opacity-100' : 'opacity-0'}`}
                      />
                      <span className={`truncate ${mono ? 'font-mono' : ''}`} title={opt.label}>
                        {opt.label}
                      </span>
                    </div>
                    {opt.sub && (
                      <span className={`text-[10px] tabular-nums shrink-0 ${isActive ? 'text-zinc-300' : 'text-slate-400'}`}>
                        {opt.sub}
                      </span>
                    )}
                  </button>
                )
              })
            )}
          </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  )
}

const DASH_PREFS_KEY = 'nms_dash_traffic_prefs_v1'

function readDashPrefs() {
  try {
    return JSON.parse(sessionStorage.getItem(DASH_PREFS_KEY) || '{}') || {}
  } catch {
    return {}
  }
}

function writeDashPrefs(patch) {
  try {
    const next = { ...readDashPrefs(), ...patch }
    sessionStorage.setItem(DASH_PREFS_KEY, JSON.stringify(next))
  } catch {
    // ignore storage errors
  }
}

export default function DashboardTrafficWidget({
  routers = [],
  topInterfacesMap = {},
  loading = false,
}) {
  const initialPrefs = useMemo(() => readDashPrefs(), [])
  const [selectedRouterId, setSelectedRouterId] = useState(initialPrefs.routerId || '')
  const [selectedIface, setSelectedIfaceState]  = useState('')
  const [range, setRange]                       = useState(initialPrefs.range || 'live')
  const [isPaused, setIsPaused]                 = useState(false)
  const [liveSeries, setLiveSeries]             = useState([])
  const [cardSizes, setCardSizes]               = useState({})
  const [liveError, setLiveError]               = useState(null)
  const [lastUpdated, setLastUpdated]           = useState(null)
  const [historyData, setHistoryData]           = useState(null)
  const [historyLoading, setHistoryLoading]     = useState(false)
  const [historyError, setHistoryError]         = useState(null)
  const [seeding, setSeeding]                   = useState(false)

  // Pick initial router when routers load
  useEffect(() => {
    if (!routers.length) {
      setSelectedRouterId('')
      return
    }
    setSelectedRouterId(prev => {
      if (prev && routers.some(r => String(r.id) === String(prev))) return prev
      return String(routers[0].id)
    })
  }, [routers])

  const activeRouter = useMemo(
    () => routers.find(r => String(r.id) === String(selectedRouterId)) || routers[0] || null,
    [routers, selectedRouterId]
  )
  const deviceId = activeRouter ? String(activeRouter.id) : null

  // Subscribe to persistent mikrotikTrafficStore so Live (5m) stays continuous across pages
  useEffect(() => {
    if (!deviceId) return
    setHistoryData(null)
    setHistoryError(null)

    const current = mikrotikTrafficStore.getState(deviceId)
    if (range === 'live' && current.range !== 'live') {
      mikrotikTrafficStore.setRange(deviceId, 'live')
    }

    const unsubscribe = mikrotikTrafficStore.subscribe(deviceId, (snap) => {
      setLiveSeries(snap.series)
      setCardSizes(snap.cardSizes || {})
      setIsPaused(snap.isPaused)
      setLiveError(snap.liveError)
      if (range === 'live') {
        setLastUpdated(snap.lastUpdated)
      }
    })

    // Immediately fetch 1 live sample if store has no points yet so chart doesn't wait 3s
    let cancelled = false
    if (current.series.length === 0 && activeRouter?.status !== 'down') {
      setSeeding(true)
      metricsService.getMikrotikTrafficLive(deviceId)
        .then((sample) => {
          if (!cancelled && sample?.interfaces) {
            mikrotikTrafficStore.seedSample(deviceId, sample)
          }
        })
        .catch(() => {
          // Live poller will surface error if persistent
        })
        .finally(() => {
          if (!cancelled) setSeeding(false)
        })
    }

    return () => {
      cancelled = true
      unsubscribe()
    }
  }, [deviceId, activeRouter?.status]) // eslint-disable-line react-hooks/exhaustive-deps

  const setSelectedIface = useCallback((ifaceOrUpdater) => {
    setSelectedIfaceState(prev => {
      const next = typeof ifaceOrUpdater === 'function' ? ifaceOrUpdater(prev) : ifaceOrUpdater
      if (deviceId && next) {
        const cur = readDashPrefs()
        const ifaceByRouter = { ...(cur.ifaceByRouter || {}), [deviceId]: next }
        writeDashPrefs({ ifaceByRouter })
      }
      return next
    })
  }, [deviceId])

  // Handle timeframe switch
  const handleRangeChange = useCallback((nextRange) => {
    setRange(nextRange)
    writeDashPrefs({ range: nextRange })
    if (deviceId && nextRange === 'live') {
      mikrotikTrafficStore.setRange(deviceId, 'live')
    }
  }, [deviceId])

  // Fetch historical data when 1h or 24h selected
  const fetchHistory = useCallback(async (silent = false) => {
    if (!deviceId || range === 'live') return
    if (!silent) setHistoryLoading(true)
    setHistoryError(null)
    try {
      const res = await metricsService.getMikrotikTrafficHistory(deviceId, range)
      setHistoryData(res)
      setLastUpdated(new Date().toLocaleTimeString('id-ID', { hour12: false }))
    } catch (err) {
      setHistoryError(err?.response?.data?.error || 'Gagal mengambil riwayat trafik.')
    } finally {
      if (!silent) setHistoryLoading(false)
    }
  }, [deviceId, range])

  useEffect(() => {
    if (range === 'live' || !deviceId) return
    fetchHistory(false)
    const id = setInterval(() => fetchHistory(true), 60_000)
    return () => clearInterval(id)
  }, [range, deviceId, fetchHistory])

  // Build real-time Top 5 Busy Interfaces (prefer latest live sample; fallback to DB snapshot)
  const { topInterfaces, availableInterfaces, ifaceBpsMap, isTopLive } = useMemo(() => {
    const dbTop = (deviceId && topInterfacesMap?.[deviceId]) || []
    const lastLive = liveSeries[liveSeries.length - 1]
    const bpsMap = {}

    if (lastLive?.interfaces && Object.keys(lastLive.interfaces).length > 0) {
      const list = Object.entries(lastLive.interfaces).map(([name, val]) => {
        const rx = Number(val?.rx_bps) || 0
        const tx = Number(val?.tx_bps) || 0
        const total = rx + tx
        bpsMap[name] = total
        return { name, rx_bps: rx, tx_bps: tx, total_bps: total }
      })
      list.sort((a, b) => b.total_bps - a.total_bps)

      const allNames = new Set(list.map(i => i.name))
      if (historyData?.available_interfaces) {
        historyData.available_interfaces.forEach(n => allNames.add(n))
      }
      dbTop.forEach(i => allNames.add(i.name))

      const sortedNames = Array.from(allNames).sort((a, b) =>
        a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' })
      )

      return {
        topInterfaces: list.slice(0, 5),
        availableInterfaces: sortedNames,
        ifaceBpsMap: bpsMap,
        isTopLive: true,
      }
    }

    const allNames = new Set(dbTop.map(i => {
      bpsMap[i.name] = i.total_bps
      return i.name
    }))
    if (historyData?.available_interfaces) {
      historyData.available_interfaces.forEach(n => allNames.add(n))
    }

    const sortedNames = Array.from(allNames).sort((a, b) =>
      a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' })
    )

    return {
      topInterfaces: dbTop.slice(0, 5),
      availableInterfaces: sortedNames,
      ifaceBpsMap: bpsMap,
      isTopLive: false,
    }
  }, [deviceId, topInterfacesMap, liveSeries, historyData])

  // Keep selected interface valid whenever router or available list changes
  useEffect(() => {
    if (!deviceId) {
      setSelectedIfaceState('')
      return
    }
    setSelectedIfaceState(prev => {
      if (prev && availableInterfaces.includes(prev)) return prev
      const savedDash = readDashPrefs().ifaceByRouter?.[deviceId]
      const savedStore = mikrotikTrafficStore.getState(deviceId).selectedInterfaces?.[0]
      return pickDefaultInterface(availableInterfaces, topInterfaces, savedDash || savedStore)
    })
  }, [deviceId, availableInterfaces, topInterfaces])

  const isInverted = !!(selectedIface && cardSizes?.[selectedIface]?.inverted)
  const toggleInvert = () => {
    if (!deviceId || !selectedIface) return
    mikrotikTrafficStore.setCardSize(deviceId, selectedIface, { inverted: !isInverted })
  }

  const togglePause = () => {
    if (!deviceId) return
    mikrotikTrafficStore.setPaused(deviceId, !isPaused)
  }

  // Build chart points & KPI stats for selected interface
  const chartStats = useMemo(() => {
    const rawSeries = range === 'live' ? liveSeries : (historyData?.series ?? [])
    let peakRx = 0
    let peakTx = 0
    let curRx = 0
    let curTx = 0

    const points = rawSeries.map((pt) => {
      const d = selectedIface ? pt.interfaces?.[selectedIface] : null
      const rawRx = Number(d?.rx_bps) || 0
      const rawTx = Number(d?.tx_bps) || 0
      const rx = isInverted ? rawTx : rawRx
      const tx = isInverted ? rawRx : rawTx

      if (rx > peakRx) peakRx = rx
      if (tx > peakTx) peakTx = tx
      curRx = rx
      curTx = tx

      return {
        label: pt.label || '',
        rx,
        tx,
      }
    })

    return {
      points,
      curRx,
      curTx,
      peakRx,
      peakTx,
      totalCur: curRx + curTx,
    }
  }, [range, liveSeries, historyData, selectedIface, isInverted])

  const rxLabel = isInverted ? 'Download (Client)' : 'Rx (In)'
  const txLabel = isInverted ? 'Upload (Client)' : 'Tx (Out)'
  const maxTopTotal = Math.max(1, ...(topInterfaces.map(i => i.total_bps)))

  if (loading) {
    return (
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <div className="lg:col-span-8 bg-white rounded-2xl border border-slate-200 shadow-sm p-5 h-[370px] animate-pulse">
          <div className="h-5 w-48 bg-slate-100 rounded mb-4" />
          <div className="h-64 bg-slate-50 rounded-xl" />
        </div>
        <div className="lg:col-span-4 bg-white rounded-2xl border border-slate-200 shadow-sm p-5 h-[370px] animate-pulse">
          <div className="h-5 w-40 bg-slate-100 rounded mb-4" />
          <div className="space-y-3">
            {[1, 2, 3, 4, 5].map(i => <div key={i} className="h-12 bg-slate-50 rounded-xl" />)}
          </div>
        </div>
      </div>
    )
  }

  if (!routers.length) {
    return (
      <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-6 flex items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="p-2.5 rounded-xl bg-slate-100 text-slate-500">
            <Activity size={20} />
          </div>
          <div>
            <h2 className="font-display font-bold text-slate-900 text-base">Grafik Trafik MikroTik</h2>
            <p className="text-sm text-slate-500">Belum ada router MikroTik aktif yang terdaftar untuk monitoring trafik.</p>
          </div>
        </div>
        <Link
          to="/devices"
          className="px-4 py-2 rounded-xl bg-zinc-900 hover:bg-zinc-800 text-white text-sm font-medium transition-colors shrink-0"
        >
          Tambah Perangkat
        </Link>
      </div>
    )
  }

  const activeError = range === 'live' ? liveError : historyError

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
      {/* LEFT (8 cols): Main Traffic Chart */}
      <section className="lg:col-span-8 bg-white rounded-2xl border border-slate-200 shadow-sm p-4 flex flex-col">
        {/* Top Controls */}
        <div className="flex flex-wrap items-center justify-between gap-2.5 mb-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="p-2 rounded-xl bg-emerald-50 text-emerald-600 shrink-0">
              <Activity size={18} />
            </div>
            <div className="min-w-0">
              <h2 className="font-display font-bold text-slate-900 text-base">Trafik MikroTik</h2>
              <p className="text-xs text-slate-400 truncate">
                {activeRouter?.name} ({activeRouter?.ip_address})
                {lastUpdated ? ` · Update ${lastUpdated}` : ''}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 sm:gap-2 flex-wrap w-full sm:w-auto">
            {/* Router selector (shown if multiple MikroTik routers exist) */}
            {routers.length > 1 && (
              <CustomDropdown
                value={selectedRouterId}
                options={routers.map(r => ({ value: String(r.id), label: r.name, sub: r.ip_address }))}
                onChange={(val) => {
                  setSelectedRouterId(val)
                  writeDashPrefs({ routerId: val })
                  setSelectedIfaceState('')
                }}
                placeholder="Pilih router..."
                buttonClassName="w-full sm:w-auto sm:max-w-[160px]"
                menuWidthClass="w-56"
              />
            )}

            {/* Interface selector (custom NMS searchable dropdown) */}
            <CustomDropdown
              value={selectedIface}
              options={availableInterfaces.map(iface => ({
                value: iface,
                label: iface,
                sub: ifaceBpsMap[iface] > 0 ? formatBps(ifaceBpsMap[iface]) : undefined,
              }))}
              onChange={(val) => setSelectedIface(val)}
              disabled={availableInterfaces.length === 0}
              placeholder="Memuat interface..."
              searchable
              searchPlaceholder="Cari interface..."
              mono
              buttonClassName="min-w-[130px] max-w-[180px] flex-1 sm:flex-initial"
              menuWidthClass="w-64"
            />

            {/* Range pills */}
            <div className="inline-flex items-center h-9 bg-slate-100 p-1 rounded-xl border border-slate-200/80 gap-0.5">
              {RANGES.map(r => (
                <button
                  key={r.id}
                  type="button"
                  onClick={() => handleRangeChange(r.id)}
                  className={`h-7 px-2.5 sm:px-3 rounded-lg text-[11px] sm:text-xs font-medium inline-flex items-center justify-center transition-all cursor-pointer whitespace-nowrap ${
                    range === r.id
                      ? 'bg-zinc-900 text-white shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {r.label}
                </button>
              ))}
            </div>

            {/* Live Pause/Play or History Refresh */}
            {range === 'live' ? (
              <button
                type="button"
                onClick={togglePause}
                title={isPaused ? 'Lanjutkan Live' : 'Jeda Live'}
                className="h-9 w-9 inline-flex items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-600 hover:bg-slate-50 transition-colors cursor-pointer"
              >
                {isPaused ? <Play size={14} /> : <Pause size={14} />}
              </button>
            ) : (
              <button
                type="button"
                onClick={() => fetchHistory(false)}
                disabled={historyLoading}
                title="Refresh Riwayat"
                className="h-9 w-9 inline-flex items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-600 hover:bg-slate-50 transition-colors disabled:opacity-50 cursor-pointer"
              >
                <RefreshCw size={14} className={historyLoading ? 'animate-spin' : ''} />
              </button>
            )}

            {/* Invert Rx/Tx toggle */}
            <button
              type="button"
              onClick={toggleInvert}
              title={isInverted ? 'Mode Client/LAN (Rx/Tx dibalik) — klik untuk kembali ke Router (WAN)' : 'Balik perspektif Rx/Tx (untuk port LAN / Client)'}
              className={`h-9 w-9 inline-flex items-center justify-center rounded-xl border transition-colors cursor-pointer ${
                isInverted
                  ? 'border-zinc-900 bg-zinc-900 text-white'
                  : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
              }`}
            >
              <ArrowLeftRight size={14} />
            </button>

            {/* Link to full traffic view */}
            {activeRouter && (
              <Link
                to={`/devices/${activeRouter.id}?tab=traffic`}
                className="h-9 inline-flex items-center gap-1.5 px-3 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-xs font-medium text-slate-700 transition-colors"
              >
                <span>Detail</span>
                <ExternalLink size={12} />
              </Link>
            )}
          </div>
        </div>

        {/* Compact KPI Strip */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 mb-3">
          <div className="rounded-xl bg-emerald-50/70 border border-emerald-100 px-3 py-1.5">
            <div className="flex items-center gap-1 text-[11px] font-medium text-emerald-700">
              <ArrowDown size={11} />
              <span className="truncate">{rxLabel}</span>
            </div>
            <p className="font-display text-sm font-extrabold text-emerald-900 mt-0.5 tabular-nums">
              {formatBps(chartStats.curRx)}
            </p>
          </div>
          <div className="rounded-xl bg-sky-50/70 border border-sky-100 px-3 py-1.5">
            <div className="flex items-center gap-1 text-[11px] font-medium text-sky-700">
              <ArrowUp size={11} />
              <span className="truncate">{txLabel}</span>
            </div>
            <p className="font-display text-sm font-extrabold text-sky-900 mt-0.5 tabular-nums">
              {formatBps(chartStats.curTx)}
            </p>
          </div>
          <div className="rounded-xl bg-slate-50 border border-slate-200/70 px-3 py-1.5">
            <div className="text-[11px] font-medium text-slate-500 truncate">Peak ({range === 'live' ? '5m' : range})</div>
            <p className="text-xs font-bold text-slate-800 mt-0.5 tabular-nums truncate">
              ↓ {formatBps(chartStats.peakRx)} · ↑ {formatBps(chartStats.peakTx)}
            </p>
          </div>
          <div className="rounded-xl bg-zinc-900 text-white px-3 py-1.5">
            <div className="text-[11px] font-medium text-zinc-400">Total Throughput</div>
            <p className="font-display text-sm font-extrabold text-white mt-0.5 tabular-nums">
              {formatBps(chartStats.totalCur)}
            </p>
          </div>
        </div>

        {/* Chart Area */}
        <div className="relative flex-1 min-h-[200px] w-full">
          {activeError && chartStats.points.length === 0 ? (
            <div className="h-[200px] flex flex-col items-center justify-center text-center bg-rose-50/50 border border-rose-100 rounded-xl px-4">
              <p className="text-sm font-semibold text-rose-700">{activeError}</p>
              <p className="text-xs text-rose-500 mt-1">Pastikan router MikroTik dapat diakses via API/SNMP.</p>
            </div>
          ) : (historyLoading || seeding) && chartStats.points.length === 0 ? (
            <div className="h-[200px] flex items-center justify-center bg-slate-50 rounded-xl text-slate-400 gap-2 text-sm">
              <RefreshCw size={16} className="animate-spin" />
              <span>Memuat data trafik {selectedIface || activeRouter?.name}...</span>
            </div>
          ) : chartStats.points.length === 0 ? (
            <div className="h-[200px] flex flex-col items-center justify-center bg-slate-50 rounded-xl text-slate-400 text-sm">
              <Activity size={24} className="mb-1.5 text-slate-300" />
              <span>Belum ada data trafik untuk rentang ini.</span>
            </div>
          ) : (
            <ResponsiveContainer width="100%" height={200}>
              <AreaChart data={chartStats.points} margin={{ top: 6, right: 8, left: -12, bottom: 0 }}>
                <defs>
                  <linearGradient id="dashRxGrad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%"  stopColor="#10b981" stopOpacity={0.28} />
                    <stop offset="95%" stopColor="#10b981" stopOpacity={0.02} />
                  </linearGradient>
                  <linearGradient id="dashTxGrad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%"  stopColor="#0ea5e9" stopOpacity={0.25} />
                    <stop offset="95%" stopColor="#0ea5e9" stopOpacity={0.02} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke="#f1f5f9" vertical={false} />
                <XAxis
                  dataKey="label"
                  tick={{ fontSize: 11, fill: '#94a3b8' }}
                  axisLine={false}
                  tickLine={false}
                  minTickGap={28}
                />
                <YAxis
                  tickFormatter={formatAxisBps}
                  tick={{ fontSize: 11, fill: '#94a3b8' }}
                  axisLine={false}
                  tickLine={false}
                  width={54}
                />
                <Tooltip
                  content={({ active, payload, label }) => {
                    if (!active || !payload?.length) return null
                    const rxVal = payload.find(p => p.dataKey === 'rx')?.value ?? 0
                    const txVal = payload.find(p => p.dataKey === 'tx')?.value ?? 0
                    return (
                      <div className="bg-zinc-900 text-white rounded-xl px-3 py-2 shadow-lg border border-zinc-800 text-xs">
                        <p className="text-zinc-400 font-medium mb-1">
                          {selectedIface} · {label}
                        </p>
                        <div className="flex items-center justify-between gap-4 text-emerald-400 font-semibold">
                          <span>{rxLabel}</span>
                          <span className="tabular-nums">{formatBps(rxVal)}</span>
                        </div>
                        <div className="flex items-center justify-between gap-4 text-sky-400 font-semibold mt-0.5">
                          <span>{txLabel}</span>
                          <span className="tabular-nums">{formatBps(txVal)}</span>
                        </div>
                      </div>
                    )
                  }}
                />
                <Area
                  type="monotone"
                  dataKey="rx"
                  stroke="#10b981"
                  strokeWidth={2}
                  fill="url(#dashRxGrad)"
                  isAnimationActive={range !== 'live'}
                  animationDuration={350}
                  animationEasing="ease-out"
                />
                <Area
                  type="monotone"
                  dataKey="tx"
                  stroke="#0ea5e9"
                  strokeWidth={2}
                  fill="url(#dashTxGrad)"
                  isAnimationActive={range !== 'live'}
                  animationDuration={350}
                  animationEasing="ease-out"
                />
              </AreaChart>
            </ResponsiveContainer>
          )}
        </div>
      </section>

      {/* RIGHT (4 cols): Top 5 Busy Interfaces */}
      <section className="lg:col-span-4 bg-white rounded-2xl border border-slate-200 shadow-sm p-4 flex flex-col">
        <div className="flex items-center gap-2 min-w-0 mb-2.5">
          <div className="p-1.5 rounded-lg bg-amber-50 text-amber-600 shrink-0">
            <Flame size={15} />
          </div>
          <div className="min-w-0">
            <h2 className="font-display font-bold text-slate-900 text-sm truncate">Top 5 Tersibuk</h2>
            <p className="text-[11px] text-slate-400 truncate">Klik untuk fokuskan grafik</p>
          </div>
        </div>

        {topInterfaces.length === 0 ? (
          <div className="flex-1 flex flex-col items-center justify-center py-8 text-center text-slate-400">
            <Router size={24} className="mb-1.5 text-slate-300" />
            <p className="text-xs font-medium text-slate-500">Menunggu data interface</p>
          </div>
        ) : (
          <div className="space-y-1.5 flex-1 overflow-hidden">
            {topInterfaces.map((iface, idx) => {
              const isSelected = iface.name === selectedIface
              const totalPct = Math.min(100, Math.round((iface.total_bps / maxTopTotal) * 100))
              const rxShare = iface.total_bps > 0 ? Math.round((iface.rx_bps / iface.total_bps) * 100) : 50

              return (
                <motion.button
                  key={iface.name}
                  layout="position"
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  transition={{
                    layout: { duration: 0.38, ease: [0.22, 1, 0.36, 1] },
                    opacity: { duration: 0.25 },
                  }}
                  type="button"
                  onClick={() => setSelectedIface(iface.name)}
                  className={`w-full text-left px-2.5 py-2 rounded-xl border transition-colors duration-200 cursor-pointer ${
                    isSelected
                      ? 'border-zinc-900 bg-zinc-50/90 shadow-sm'
                      : 'border-slate-200/80 bg-slate-50/50 hover:bg-slate-50 hover:border-slate-300'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2 mb-1">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <span className={`w-4 h-4 rounded text-[10px] font-bold flex items-center justify-center shrink-0 transition-colors duration-200 ${
                        isSelected
                          ? 'bg-zinc-900 text-white'
                          : idx === 0
                          ? 'bg-amber-100 text-amber-800'
                          : 'bg-slate-200/80 text-slate-600'
                      }`}>
                        {idx + 1}
                      </span>
                      <span className="text-xs font-bold font-mono text-slate-800 truncate" title={iface.name}>
                        {iface.name}
                      </span>
                    </div>
                    <span className="text-xs font-extrabold text-slate-900 tabular-nums shrink-0">
                      {formatBps(iface.total_bps)}
                    </span>
                  </div>

                  {/* Proportional Rx/Tx bar */}
                  <div className="h-1 w-full rounded-full bg-slate-200/70 overflow-hidden mb-1">
                    <div
                      className="h-full flex rounded-full overflow-hidden transition-all duration-700 ease-out"
                      style={{ width: `${Math.max(4, totalPct)}%` }}
                    >
                      <div
                        className="bg-emerald-500 h-full transition-all duration-700 ease-out"
                        style={{ width: `${rxShare}%` }}
                      />
                      <div
                        className="bg-sky-500 h-full transition-all duration-700 ease-out"
                        style={{ width: `${100 - rxShare}%` }}
                      />
                    </div>
                  </div>

                  <div className="flex items-center justify-between text-[10px] tabular-nums">
                    <span className="text-emerald-700 font-medium">↓ {formatBps(iface.rx_bps)}</span>
                    <span className="text-sky-700 font-medium">↑ {formatBps(iface.tx_bps)}</span>
                  </div>
                </motion.button>
              )
            })}
          </div>
        )}
      </section>
    </div>
  )
}

