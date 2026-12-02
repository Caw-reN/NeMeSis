import { useState, useEffect, useMemo, useRef, useCallback } from 'react'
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
  Pause,
  Play,
  RefreshCw,
  ChevronDown,
  Search,
  Gauge,
  TrendingUp,
  Zap,
  History,
  Check,
  X,
} from 'lucide-react'
import { metricsService } from '../../services/metrics.service'

const LIVE_INTERVAL_MS = 3_000
const MAX_LIVE_POINTS  = 60

const TIME_RANGES = [
  { id: 'live', label: 'Live (3s)' },
  { id: '1h',   label: '1 Jam' },
  { id: '6h',   label: '6 Jam' },
  { id: '24h',  label: '24 Jam' },
  { id: '7d',   label: '7 Hari' },
]

export function formatBps(bps) {
  const n = Number(bps) || 0
  if (n >= 1_000_000_000) return `${(n / 1_000_000_000).toFixed(2)} Gbps`
  if (n >= 1_000_000)     return `${(n / 1_000_000).toFixed(2)} Mbps`
  if (n >= 1_000)         return `${(n / 1_000).toFixed(1)} Kbps`
  return `${Math.round(n)} bps`
}

function formatAxisBps(bps) {
  const n = Number(bps) || 0
  if (n >= 1_000_000_000) return `${(n / 1_000_000_000).toFixed(1)}G`
  if (n >= 1_000_000)     return `${(n / 1_000_000).toFixed(1)}M`
  if (n >= 1_000)         return `${(n / 1_000).toFixed(0)}K`
  return `${Math.round(n)}`
}

function formatPps(pps) {
  const n = Number(pps) || 0
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M pps`
  if (n >= 1_000)     return `${(n / 1_000).toFixed(1)}K pps`
  return `${Math.round(n)} pps`
}

function sanitizeId(name) {
  return name.replace(/[^a-zA-Z0-9_]/g, '_')
}

/**
 * MikrotikTrafficPanel
 *
 * Hybrid real-time (3s live polling, 60-point window) + historical (1h / 6h / 24h / 7d)
 * interface traffic monitor with searchable checkbox dropdown and individual per-interface charts.
 */
export default function MikrotikTrafficPanel({
  deviceId,
  interfaces = [],
  initialLiveSample = null,
  selectedInterfaces = [],
  onSelectedInterfacesChange,
}) {
  const [range, setRange]               = useState('live') // live | 1h | 6h | 24h | 7d
  const [isPaused, setIsPaused]         = useState(false)
  const [dropdownOpen, setDropdownOpen] = useState(false)
  const [searchQuery, setSearchQuery]   = useState('')
  const [showInactive, setShowInactive] = useState(false)

  const [liveSeries, setLiveSeries]         = useState([])
  const [historyData, setHistoryData]       = useState(null)
  const [historyLoading, setHistoryLoading] = useState(false)
  const [liveError, setLiveError]           = useState(null)
  const [lastUpdated, setLastUpdated]       = useState(null)

  const seededRef   = useRef(false)
  const dropdownRef = useRef(null)

  // Close dropdown when clicking outside
  useEffect(() => {
    if (!dropdownOpen) return
    const handleClickOutside = (e) => {
      if (dropdownRef.current && !dropdownRef.current.contains(e.target)) {
        setDropdownOpen(false)
      }
    }
    document.addEventListener('mousedown', handleClickOutside)
    return () => document.removeEventListener('mousedown', handleClickOutside)
  }, [dropdownOpen])

  // Categorize interfaces: running first, then inactive
  const { runningInterfaces, inactiveInterfaces, ifaceMetaMap } = useMemo(() => {
    const running = []
    const inactive = []
    const metaMap = {}

    for (const iface of interfaces) {
      if (!iface?.name) continue
      const isRunning = iface.running === 'true' && iface.disabled !== 'true'
      const item = {
        name: iface.name,
        type: iface.type || 'ether',
        running: isRunning,
        rx_bps: Number(iface['rx-bits-per-second']) || 0,
        tx_bps: Number(iface['tx-bits-per-second']) || 0,
      }
      metaMap[item.name] = item
      if (isRunning) running.push(item)
      else inactive.push(item)
    }

    // Include any historical-only interfaces present in DB
    if (historyData?.available_interfaces) {
      for (const name of historyData.available_interfaces) {
        if (!metaMap[name]) {
          const item = { name, type: 'history', running: false, rx_bps: 0, tx_bps: 0 }
          metaMap[name] = item
          inactive.push(item)
        }
      }
    }

    return { runningInterfaces: running, inactiveInterfaces: inactive, ifaceMetaMap: metaMap }
  }, [interfaces, historyData])

  // Seed initial live point once available
  useEffect(() => {
    if (!seededRef.current && initialLiveSample?.interfaces) {
      seededRef.current = true
      setLiveSeries([initialLiveSample])
      setLastUpdated(initialLiveSample.label || new Date().toLocaleTimeString())
    }
  }, [initialLiveSample])

  // Reset state when switching device
  useEffect(() => {
    seededRef.current = false
    setLiveSeries([])
    setHistoryData(null)
    setLiveError(null)
    setDropdownOpen(false)
    setSearchQuery('')
  }, [deviceId])

  // Auto-select default interface if none selected yet
  useEffect(() => {
    if (selectedInterfaces.length > 0 || !onSelectedInterfacesChange) return
    if (runningInterfaces.length === 0 && inactiveInterfaces.length === 0) return

    const pool = runningInterfaces.length > 0 ? runningInterfaces : inactiveInterfaces
    const sorted = [...pool].sort((a, b) => (b.rx_bps + b.tx_bps) - (a.rx_bps + a.tx_bps))
    const busiest = sorted[0]
    if (busiest && (busiest.rx_bps + busiest.tx_bps) > 0) {
      onSelectedInterfacesChange([busiest.name])
      return
    }
    const primary = pool.find(i =>
      i.name.toLowerCase().includes('eth1') ||
      i.name.toLowerCase().includes('ether1') ||
      i.name.toLowerCase().includes('wan')
    )
    onSelectedInterfacesChange([primary ? primary.name : pool[0].name])
  }, [runningInterfaces, inactiveInterfaces, selectedInterfaces.length, onSelectedInterfacesChange])

  // Live 3-second polling loop (sequential setTimeout to avoid overlap)
  useEffect(() => {
    if (range !== 'live' || isPaused || !deviceId) return

    let cancelled = false
    let timerId = null

    const poll = async () => {
      try {
        const sample = await metricsService.getMikrotikTrafficLive(deviceId)
        if (cancelled) return
        setLiveError(null)
        setLastUpdated(sample.label || new Date().toLocaleTimeString())
        setLiveSeries(prev => {
          const next = [...prev, sample]
          return next.length > MAX_LIVE_POINTS ? next.slice(next.length - MAX_LIVE_POINTS) : next
        })
      } catch (err) {
        if (cancelled) return
        setLiveError(err?.response?.data?.details || err?.response?.data?.error || 'Gagal polling trafik live.')
      } finally {
        if (!cancelled) {
          timerId = setTimeout(poll, LIVE_INTERVAL_MS)
        }
      }
    }

    timerId = setTimeout(poll, LIVE_INTERVAL_MS)
    return () => {
      cancelled = true
      if (timerId) clearTimeout(timerId)
    }
  }, [deviceId, range, isPaused])

  // Historical data fetch for 1h / 6h / 24h / 7d
  const fetchHistory = useCallback(async (silent = false) => {
    if (range === 'live' || !deviceId) return
    if (!silent) setHistoryLoading(true)
    setLiveError(null)
    try {
      const data = await metricsService.getMikrotikTrafficHistory(deviceId, range)
      setHistoryData(data)
      setLastUpdated(new Date().toLocaleTimeString())
    } catch (err) {
      setLiveError(err?.response?.data?.error || 'Gagal mengambil riwayat trafik.')
    } finally {
      if (!silent) setHistoryLoading(false)
    }
  }, [deviceId, range])

  useEffect(() => {
    if (range === 'live') return
    fetchHistory(false)
    const id = setInterval(() => fetchHistory(true), 60_000)
    return () => clearInterval(id)
  }, [range, fetchHistory])

  // Checkbox toggle handler
  const toggleInterface = (name) => {
    if (!onSelectedInterfacesChange) return
    if (selectedInterfaces.includes(name)) {
      if (selectedInterfaces.length === 1) return // Keep at least 1 checked
      onSelectedInterfacesChange(selectedInterfaces.filter(i => i !== name))
    } else {
      onSelectedInterfacesChange([...selectedInterfaces, name])
    }
  }

  const removeInterface = (name) => {
    if (!onSelectedInterfacesChange || selectedInterfaces.length <= 1) return
    onSelectedInterfacesChange(selectedInterfaces.filter(i => i !== name))
  }

  // Filtered interface list inside dropdown
  const filteredDropdownList = useMemo(() => {
    const base = showInactive ? [...runningInterfaces, ...inactiveInterfaces] : runningInterfaces
    const q = searchQuery.trim().toLowerCase()
    if (!q) return base
    return base.filter(i =>
      i.name.toLowerCase().includes(q) || (i.type && i.type.toLowerCase().includes(q))
    )
  }, [runningInterfaces, inactiveInterfaces, showInactive, searchQuery])

  // Build individual chart series & stats per selected interface
  const interfaceCharts = useMemo(() => {
    const rawSeries = range === 'live' ? liveSeries : (historyData?.series ?? [])

    return selectedInterfaces.map(ifaceName => {
      let sumRx = 0, sumTx = 0, peakRx = 0, peakTx = 0
      let curRx = 0, curTx = 0, curRxPps = 0, curTxPps = 0

      const points = rawSeries.map(pt => {
        const d = pt.interfaces?.[ifaceName]
        const rx    = Number(d?.rx_bps) || 0
        const tx    = Number(d?.tx_bps) || 0
        const rxPps = Number(d?.rx_pps) || 0
        const txPps = Number(d?.tx_pps) || 0

        sumRx += rx
        sumTx += tx
        if (rx > peakRx) peakRx = rx
        if (tx > peakTx) peakTx = tx
        curRx = rx
        curTx = tx
        curRxPps = rxPps
        curTxPps = txPps

        return {
          label: pt.label,
          full_time: pt.full_time || pt.label,
          rx_bps: rx,
          tx_bps: tx,
          rx_pps: rxPps,
          tx_pps: txPps,
        }
      })

      const cnt = Math.max(1, points.length)
      const serverStat = range !== 'live' ? historyData?.stats?.[ifaceName] : null

      return {
        name: ifaceName,
        meta: ifaceMetaMap[ifaceName] || { name: ifaceName, type: 'ether', running: true },
        points,
        stats: {
          currentRx: curRx,
          currentTx: curTx,
          peakRx: serverStat ? Math.max(peakRx, serverStat.peak_rx_bps) : peakRx,
          peakTx: serverStat ? Math.max(peakTx, serverStat.peak_tx_bps) : peakTx,
          avgRx: Math.round(sumRx / cnt),
          avgTx: Math.round(sumTx / cnt),
          rxPps: curRxPps,
          txPps: curTxPps,
        },
      }
    })
  }, [range, liveSeries, historyData, selectedInterfaces, ifaceMetaMap])

  const isMultiple = selectedInterfaces.length > 1

  return (
    <div className="rounded-2xl border border-slate-200 bg-white shadow-sm">
      {/* Header & Controls Bar */}
      <div className="px-5 py-4 border-b border-slate-100 flex flex-wrap items-center gap-3 justify-between bg-gradient-to-r from-slate-50/80 to-white rounded-t-2xl">
        <div className="flex items-center gap-2.5">
          <div className="w-9 h-9 rounded-xl bg-sky-50 text-sky-600 flex items-center justify-center shrink-0">
            <Activity size={18} />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h3 className="font-display font-bold text-slate-900 text-sm">
                Interface Traffic Monitor
              </h3>
              {range === 'live' && !isPaused && (
                <span className="inline-flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200">
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-ping" />
                  LIVE
                </span>
              )}
              {range === 'live' && isPaused && (
                <span className="inline-flex items-center gap-1 text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-full bg-amber-50 text-amber-700 border border-amber-200">
                  PAUSED
                </span>
              )}
            </div>
            <p className="text-[11px] text-slate-400">
              {range === 'live'
                ? `Real-time RouterOS monitor-traffic · ${liveSeries.length}/${MAX_LIVE_POINTS} sampel${lastUpdated ? ` · ${lastUpdated}` : ''}`
                : `Riwayat database (auto-prune 7 hari)${lastUpdated ? ` · diperbarui ${lastUpdated}` : ''}`}
            </p>
          </div>
        </div>

        {/* Right controls: Interface Dropdown + Time Range + Pause/Refresh */}
        <div className="flex flex-wrap items-center gap-2">
          {/* Searchable Multi-Select Checkbox Dropdown */}
          <div className="relative" ref={dropdownRef}>
            <button
              type="button"
              onClick={() => setDropdownOpen(o => !o)}
              className={`inline-flex items-center gap-2 px-3 py-1.5 text-xs font-semibold rounded-xl border transition ${
                dropdownOpen
                  ? 'border-sky-400 bg-sky-50/60 text-sky-800 ring-2 ring-sky-100'
                  : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
              }`}
            >
              <span className="w-2 h-2 rounded-full bg-emerald-500 shrink-0" />
              <span className="max-w-[160px] truncate font-mono">
                {selectedInterfaces.length === 1
                  ? selectedInterfaces[0]
                  : `${selectedInterfaces.length} Interface dipilih`}
              </span>
              <ChevronDown
                size={14}
                className={`text-slate-400 transition-transform ${dropdownOpen ? 'rotate-180' : ''}`}
              />
            </button>

            {dropdownOpen && (
              <div className="absolute right-0 sm:left-0 mt-2 w-72 sm:w-80 rounded-2xl border border-slate-200 bg-white shadow-xl z-40 overflow-hidden">
                {/* Search input */}
                <div className="p-2.5 border-b border-slate-100 bg-slate-50/70">
                  <div className="relative">
                    <Search size={13} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" />
                    <input
                      type="text"
                      value={searchQuery}
                      onChange={e => setSearchQuery(e.target.value)}
                      placeholder="Cari interface (cth: eth1, vlan...)"
                      className="w-full pl-8 pr-3 py-1.5 text-xs rounded-lg border border-slate-200 bg-white outline-none focus:border-sky-400"
                      autoFocus
                    />
                  </div>
                  <div className="flex items-center justify-between mt-2 px-0.5 text-[11px]">
                    <span className="text-slate-500 font-medium">
                      {selectedInterfaces.length} dicentang · {runningInterfaces.length} running
                    </span>
                    <div className="flex items-center gap-2">
                      {inactiveInterfaces.length > 0 && (
                        <button
                          type="button"
                          onClick={() => setShowInactive(v => !v)}
                          className="text-slate-500 hover:text-slate-800 font-medium"
                        >
                          {showInactive ? 'Hanya running' : `+${inactiveInterfaces.length} non-aktif`}
                        </button>
                      )}
                      {selectedInterfaces.length > 1 && (
                        <button
                          type="button"
                          onClick={() => onSelectedInterfacesChange?.([selectedInterfaces[0]])}
                          className="text-sky-600 hover:text-sky-700 font-semibold"
                        >
                          Reset
                        </button>
                      )}
                    </div>
                  </div>
                </div>

                {/* Scrollable checkbox list */}
                <div className="max-h-64 overflow-y-auto divide-y divide-slate-50 p-1.5">
                  {filteredDropdownList.length === 0 ? (
                    <p className="text-xs text-slate-400 text-center py-6">
                      Interface tidak ditemukan.
                    </p>
                  ) : (
                    filteredDropdownList.map(iface => {
                      const checked = selectedInterfaces.includes(iface.name)
                      const isOnlySelected = checked && selectedInterfaces.length === 1
                      return (
                        <label
                          key={iface.name}
                          onClick={(e) => {
                            e.preventDefault()
                            toggleInterface(iface.name)
                          }}
                          className={`flex items-center gap-2.5 px-2.5 py-2 rounded-lg cursor-pointer transition select-none ${
                            checked ? 'bg-sky-50/70' : 'hover:bg-slate-50'
                          } ${isOnlySelected ? 'opacity-80' : ''}`}
                        >
                          <span
                            className={`w-4 h-4 rounded flex items-center justify-center border shrink-0 transition ${
                              checked
                                ? 'bg-slate-900 border-slate-900 text-white'
                                : 'bg-white border-slate-300'
                            }`}
                          >
                            {checked && <Check size={11} strokeWidth={3} />}
                          </span>

                          <span
                            className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                              iface.running ? 'bg-emerald-500' : 'bg-slate-300'
                            }`}
                          />

                          <span className="font-mono text-xs font-semibold text-slate-800 truncate flex-1">
                            {iface.name}
                          </span>

                          <span className="text-[10px] text-slate-400 font-mono shrink-0">
                            {iface.type}
                          </span>
                        </label>
                      )
                    })
                  )}
                </div>
              </div>
            )}
          </div>

          {/* Time range switcher */}
          <div className="inline-flex bg-slate-100 rounded-xl p-1 gap-0.5">
            {TIME_RANGES.map(r => (
              <button
                key={r.id}
                type="button"
                onClick={() => setRange(r.id)}
                className={`px-2.5 py-1 text-xs font-semibold rounded-lg transition whitespace-nowrap ${
                  range === r.id
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-500 hover:text-slate-800'
                }`}
              >
                {r.label}
              </button>
            ))}
          </div>

          {range === 'live' ? (
            <button
              type="button"
              onClick={() => setIsPaused(p => !p)}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-semibold rounded-lg border transition ${
                isPaused
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-700 hover:bg-emerald-100'
                  : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50'
              }`}
              title={isPaused ? 'Lanjutkan polling live' : 'Jeda polling live'}
            >
              {isPaused ? <Play size={12} /> : <Pause size={12} />}
              {isPaused ? 'Resume' : 'Pause'}
            </button>
          ) : (
            <button
              type="button"
              onClick={() => fetchHistory(false)}
              disabled={historyLoading}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-semibold rounded-lg border border-slate-200 bg-white text-slate-600 hover:bg-slate-50 disabled:opacity-50 transition"
            >
              <RefreshCw size={12} className={historyLoading ? 'animate-spin' : ''} />
              Refresh
            </button>
          )}
        </div>
      </div>

      {/* Compact Selected Chips Bar (only shown when >1 selected so user can quickly see/uncheck active ones) */}
      {isMultiple && (
        <div className="px-5 py-2.5 bg-slate-50/70 border-b border-slate-100 flex flex-wrap items-center gap-1.5">
          <span className="text-[11px] font-semibold text-slate-500 mr-1">Ditampilkan:</span>
          {selectedInterfaces.map(name => (
            <span
              key={name}
              className="inline-flex items-center gap-1.5 pl-2.5 pr-1.5 py-0.5 rounded-lg bg-white border border-slate-200 text-xs font-mono font-semibold text-slate-700 shadow-2xs"
            >
              <span
                className={`w-1.5 h-1.5 rounded-full ${
                  ifaceMetaMap[name]?.running ? 'bg-emerald-500' : 'bg-slate-300'
                }`}
              />
              {name}
              <button
                type="button"
                onClick={() => removeInterface(name)}
                className="p-0.5 rounded hover:bg-slate-100 text-slate-400 hover:text-slate-700 transition"
                title={`Hapus ${name}`}
              >
                <X size={11} />
              </button>
            </span>
          ))}
        </div>
      )}

      {/* Body: Individual Per-Interface Charts */}
      <div className="p-5 space-y-4">
        {liveError && (
          <div className="rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2 text-xs text-amber-800">
            {liveError}
          </div>
        )}

        <div className={`grid gap-4 ${isMultiple ? 'grid-cols-1 xl:grid-cols-2' : 'grid-cols-1'}`}>
          {interfaceCharts.map(item => (
            <SingleInterfaceTrafficCard
              key={item.name}
              item={item}
              range={range}
              compact={isMultiple}
              historyLoading={historyLoading}
              canRemove={isMultiple}
              onRemove={() => removeInterface(item.name)}
            />
          ))}
        </div>
      </div>
    </div>
  )
}

function SingleInterfaceTrafficCard({
  item,
  range,
  compact,
  historyLoading,
  canRemove,
  onRemove,
}) {
  const { name, meta, points, stats } = item
  const uid = sanitizeId(name)

  return (
    <div
      className={
        compact
          ? 'rounded-2xl border border-slate-200/90 bg-slate-50/30 p-4 space-y-3'
          : 'space-y-4'
      }
    >
      {/* Card title row when displaying multiple separate interface charts */}
      {compact && (
        <div className="flex items-center justify-between gap-2 pb-2 border-b border-slate-200/70">
          <div className="flex items-center gap-2 min-w-0">
            <span
              className={`w-2 h-2 rounded-full shrink-0 ${
                meta.running ? 'bg-emerald-500' : 'bg-slate-300'
              }`}
            />
            <span className="font-mono font-bold text-sm text-slate-900 truncate">{name}</span>
            <span className="text-[10px] font-mono uppercase px-1.5 py-0.5 rounded bg-slate-100 text-slate-500">
              {meta.type}
            </span>
          </div>
          {canRemove && (
            <button
              type="button"
              onClick={onRemove}
              className="p-1 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition"
              title={`Tutup grafik ${name}`}
            >
              <X size={14} />
            </button>
          )}
        </div>
      )}

      {/* KPI Row (Current, Peak, Average, pps) */}
      <div className={`grid gap-2.5 ${compact ? 'grid-cols-2 sm:grid-cols-4' : 'grid-cols-2 lg:grid-cols-4'}`}>
        <TrafficKpiCard
          icon={<Gauge size={14} className="text-sky-600" />}
          accent="bg-sky-50"
          label={compact ? 'Current' : `Current (${name})`}
          rxValue={formatBps(stats.currentRx)}
          txValue={formatBps(stats.currentTx)}
          compact={compact}
        />
        <TrafficKpiCard
          icon={<TrendingUp size={14} className="text-rose-600" />}
          accent="bg-rose-50"
          label="Peak"
          rxValue={formatBps(stats.peakRx)}
          txValue={formatBps(stats.peakTx)}
          compact={compact}
        />
        <TrafficKpiCard
          icon={<Activity size={14} className="text-indigo-600" />}
          accent="bg-indigo-50"
          label="Average"
          rxValue={formatBps(stats.avgRx)}
          txValue={formatBps(stats.avgTx)}
          compact={compact}
        />
        <TrafficKpiCard
          icon={<Zap size={14} className="text-amber-600" />}
          accent="bg-amber-50"
          label="Packets / s"
          rxValue={formatPps(stats.rxPps)}
          txValue={formatPps(stats.txPps)}
          compact={compact}
        />
      </div>

      {/* Rx vs Tx AreaChart */}
      <div className={`${compact ? 'h-[210px]' : 'h-[270px]'} w-full`}>
        {historyLoading ? (
          <div className="h-full rounded-xl bg-slate-100 animate-pulse flex items-center justify-center text-xs text-slate-400">
            Memuat riwayat trafik...
          </div>
        ) : points.length === 0 ? (
          <div className="h-full rounded-xl border border-dashed border-slate-200 bg-slate-50/50 flex flex-col items-center justify-center text-center px-4">
            <History size={24} className="text-slate-300 mb-2" />
            <p className="text-xs font-semibold text-slate-600">
              {range === 'live'
                ? 'Mengumpulkan sampel trafik real-time...'
                : 'Belum ada data historis pada rentang waktu ini'}
            </p>
            <p className="text-[11px] text-slate-400 mt-1 max-w-sm">
              {range === 'live'
                ? 'Grafik akan mulai bergerak otomatis setiap 3 detik.'
                : 'Worker NMS mencatat snapshot trafik otomatis setiap 1 menit.'}
            </p>
          </div>
        ) : (
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart data={points} margin={{ top: 8, right: 10, left: 0, bottom: 0 }}>
              <defs>
                <linearGradient id={`mkGradRx_${uid}`} x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%"  stopColor="#10b981" stopOpacity={0.28} />
                  <stop offset="95%" stopColor="#10b981" stopOpacity={0.02} />
                </linearGradient>
                <linearGradient id={`mkGradTx_${uid}`} x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%"  stopColor="#6366f1" stopOpacity={0.26} />
                  <stop offset="95%" stopColor="#6366f1" stopOpacity={0.02} />
                </linearGradient>
              </defs>

              <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
              <XAxis
                dataKey="label"
                tick={{ fontSize: 11, fill: '#94a3b8' }}
                tickLine={false}
                axisLine={{ stroke: '#e2e8f0' }}
                minTickGap={24}
              />
              <YAxis
                tickFormatter={formatAxisBps}
                tick={{ fontSize: 11, fill: '#94a3b8' }}
                tickLine={false}
                axisLine={false}
                width={50}
              />
              <Tooltip content={<SingleTrafficTooltip ifaceName={name} />} />

              <Area
                type="monotone"
                dataKey="rx_bps"
                name="Rx (Download)"
                stroke="#10b981"
                strokeWidth={2}
                fill={`url(#mkGradRx_${uid})`}
                isAnimationActive={false}
              />
              <Area
                type="monotone"
                dataKey="tx_bps"
                name="Tx (Upload)"
                stroke="#6366f1"
                strokeWidth={2}
                fill={`url(#mkGradTx_${uid})`}
                isAnimationActive={false}
              />
            </AreaChart>
          </ResponsiveContainer>
        )}
      </div>

      {/* Legend footer */}
      <div className="flex items-center justify-end gap-4 text-[11px] text-slate-500">
        <span className="inline-flex items-center gap-1.5 font-medium">
          <span className="w-2.5 h-2.5 rounded-full bg-emerald-500" />
          Rx (Download)
        </span>
        <span className="inline-flex items-center gap-1.5 font-medium">
          <span className="w-2.5 h-2.5 rounded-full bg-indigo-500" />
          Tx (Upload)
        </span>
      </div>
    </div>
  )
}

function TrafficKpiCard({ icon, accent, label, rxValue, txValue, compact }) {
  return (
    <div className={`rounded-xl border border-slate-200/80 bg-white ${compact ? 'p-2.5' : 'p-3'}`}>
      <div className="flex items-center gap-1.5 mb-1.5">
        <div className={`w-5 h-5 rounded-md flex items-center justify-center shrink-0 ${accent}`}>
          {icon}
        </div>
        <span className="text-[10px] font-semibold text-slate-500 uppercase tracking-wide truncate">
          {label}
        </span>
      </div>
      <div className="space-y-0.5 font-mono text-[11px]">
        <div className="flex items-center justify-between gap-1">
          <span className="inline-flex items-center gap-0.5 text-emerald-600 font-semibold">
            <ArrowDown size={10} /> Rx
          </span>
          <span className="font-bold text-slate-900 truncate">{rxValue}</span>
        </div>
        <div className="flex items-center justify-between gap-1">
          <span className="inline-flex items-center gap-0.5 text-indigo-600 font-semibold">
            <ArrowUp size={10} /> Tx
          </span>
          <span className="font-bold text-slate-900 truncate">{txValue}</span>
        </div>
      </div>
    </div>
  )
}

function SingleTrafficTooltip({ active, payload, ifaceName }) {
  if (!active || !payload || !payload.length) return null
  const row = payload[0]?.payload

  return (
    <div className="rounded-xl bg-slate-900/95 text-white px-3.5 py-2.5 shadow-xl border border-slate-700/80 text-xs min-w-[190px]">
      <div className="flex items-center justify-between gap-3 mb-2 border-b border-slate-700/80 pb-1.5">
        <span className="font-mono font-bold text-sky-300">{ifaceName}</span>
        <span className="text-[11px] text-slate-300 font-mono">{row?.full_time || row?.label}</span>
      </div>
      <div className="space-y-1 font-mono">
        <div className="flex items-center justify-between gap-4">
          <span className="text-emerald-400">↓ Rx (Download)</span>
          <span className="font-bold">{formatBps(row?.rx_bps)}</span>
        </div>
        <div className="flex items-center justify-between gap-4">
          <span className="text-indigo-400">↑ Tx (Upload)</span>
          <span className="font-bold">{formatBps(row?.tx_bps)}</span>
        </div>
        <div className="flex items-center justify-between gap-4 pt-1 mt-1 border-t border-slate-800 text-[11px] text-slate-400">
          <span>Packets/s</span>
          <span>{formatPps(row?.rx_pps)} / {formatPps(row?.tx_pps)}</span>
        </div>
      </div>
    </div>
  )
}
