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
  Layers,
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
const MAX_MULTI_IFACES = 6

const TIME_RANGES = [
  { id: 'live', label: 'Live (3s)' },
  { id: '1h',   label: '1 Jam' },
  { id: '6h',   label: '6 Jam' },
  { id: '24h',  label: '24 Jam' },
  { id: '7d',   label: '7 Hari' },
]

const DIRECTION_MODES = [
  { id: 'total', label: 'Total (Rx+Tx)' },
  { id: 'rx',    label: 'Rx (Download)' },
  { id: 'tx',    label: 'Tx (Upload)' },
]

// Distinct color palette for multi-interface comparison lines
const SERIES_COLORS = [
  { stroke: '#0ea5e9', fill: '#0ea5e9', badge: 'bg-sky-500',     soft: 'bg-sky-50 text-sky-700 border-sky-200' },
  { stroke: '#8b5cf6', fill: '#8b5cf6', badge: 'bg-violet-500',  soft: 'bg-violet-50 text-violet-700 border-violet-200' },
  { stroke: '#10b981', fill: '#10b981', badge: 'bg-emerald-500', soft: 'bg-emerald-50 text-emerald-700 border-emerald-200' },
  { stroke: '#f59e0b', fill: '#f59e0b', badge: 'bg-amber-500',   soft: 'bg-amber-50 text-amber-700 border-amber-200' },
  { stroke: '#f43f5e', fill: '#f43f5e', badge: 'bg-rose-500',    soft: 'bg-rose-50 text-rose-700 border-rose-200' },
  { stroke: '#06b6d4', fill: '#06b6d4', badge: 'bg-cyan-500',    soft: 'bg-cyan-50 text-cyan-700 border-cyan-200' },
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

function sanitizeKey(name) {
  return `if_${name.replace(/[^a-zA-Z0-9_]/g, '_')}`
}

/**
 * MikrotikTrafficPanel
 *
 * Hybrid real-time (3s live polling, 60-point window) + historical (1h / 6h / 24h / 7d)
 * interface traffic monitor with multi-interface selection.
 */
export default function MikrotikTrafficPanel({
  deviceId,
  interfaces = [],
  initialLiveSample = null,
  selectedInterfaces = [],
  onSelectedInterfacesChange,
}) {
  const [range, setRange]           = useState('live') // live | 1h | 6h | 24h | 7d
  const [direction, setDirection]   = useState('total') // total | rx | tx (used when >1 interface selected)
  const [isPaused, setIsPaused]     = useState(false)
  const [showAllIfaces, setShowAllIfaces] = useState(false)

  const [liveSeries, setLiveSeries]       = useState([])
  const [historyData, setHistoryData]     = useState(null)
  const [historyLoading, setHistoryLoading] = useState(false)
  const [liveError, setLiveError]         = useState(null)
  const [lastUpdated, setLastUpdated]     = useState(null)

  const seededRef = useRef(false)

  // Categorize interfaces: running first, then inactive
  const { runningInterfaces, inactiveInterfaces, allInterfaceNames } = useMemo(() => {
    const running = []
    const inactive = []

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
      if (isRunning) running.push(item)
      else inactive.push(item)
    }

    // Merge any historical-only interface names that might exist in DB
    const known = new Set([...running.map(i => i.name), ...inactive.map(i => i.name)])
    if (historyData?.available_interfaces) {
      for (const name of historyData.available_interfaces) {
        if (!known.has(name)) {
          inactive.push({ name, type: 'history', running: false, rx_bps: 0, tx_bps: 0 })
          known.add(name)
        }
      }
    }

    return {
      runningInterfaces: running,
      inactiveInterfaces: inactive,
      allInterfaceNames: [...running, ...inactive].map(i => i.name),
    }
  }, [interfaces, historyData])

  // Seed initial live point + default selected interface once interfaces arrive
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
  }, [deviceId])

  // Auto-select default interface if none selected yet
  useEffect(() => {
    if (selectedInterfaces.length > 0 || !onSelectedInterfacesChange) return
    if (runningInterfaces.length === 0 && inactiveInterfaces.length === 0) return

    const pool = runningInterfaces.length > 0 ? runningInterfaces : inactiveInterfaces
    // Prefer busiest running interface, otherwise ether1, otherwise first running interface
    const sorted = [...pool].sort((a, b) => (b.rx_bps + b.tx_bps) - (a.rx_bps + a.tx_bps))
    const busiest = sorted[0]
    if (busiest && (busiest.rx_bps + busiest.tx_bps) > 0) {
      onSelectedInterfacesChange([busiest.name])
      return
    }
    const ether1 = pool.find(i => i.name.toLowerCase().includes('ether1') || i.name.toLowerCase().includes('wan'))
    onSelectedInterfacesChange([ether1 ? ether1.name : pool[0].name])
  }, [runningInterfaces, inactiveInterfaces, selectedInterfaces.length, onSelectedInterfacesChange])

  // Live 3-second polling loop (sequential setTimeout to prevent request pile-up)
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

  // Fetch historical series when switching to 1h / 6h / 24h / 7d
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

  // Interface chip toggle handler
  const toggleInterface = (name) => {
    if (!onSelectedInterfacesChange) return
    if (selectedInterfaces.includes(name)) {
      if (selectedInterfaces.length === 1) return // Keep at least 1 selected
      onSelectedInterfacesChange(selectedInterfaces.filter(i => i !== name))
    } else {
      if (selectedInterfaces.length >= MAX_MULTI_IFACES) return
      onSelectedInterfacesChange([...selectedInterfaces, name])
    }
  }

  const selectSingleInterface = (name) => {
    if (!onSelectedInterfacesChange) return
    onSelectedInterfacesChange([name])
  }

  const selectTopRunning = () => {
    if (!onSelectedInterfacesChange) return
    const top = runningInterfaces.slice(0, MAX_MULTI_IFACES).map(i => i.name)
    if (top.length > 0) onSelectedInterfacesChange(top)
  }

  const isMulti = selectedInterfaces.length > 1
  const singleIface = selectedInterfaces[0] || ''

  // Build Recharts dataset & summary stats for the active mode
  const { chartData, singleStats, multiStats } = useMemo(() => {
    const rawSeries = range === 'live' ? liveSeries : (historyData?.series ?? [])

    if (!isMulti && singleIface) {
      let sumRx = 0, sumTx = 0, peakRx = 0, peakTx = 0
      let curRx = 0, curTx = 0, curRxPps = 0, curTxPps = 0

      const points = rawSeries.map(pt => {
        const d = pt.interfaces?.[singleIface]
        const rx = Number(d?.rx_bps) || 0
        const tx = Number(d?.tx_bps) || 0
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
      // For history mode, prefer server-computed exact peak (MAX before averaging buckets) if available
      const serverStat = range !== 'live' ? historyData?.stats?.[singleIface] : null

      return {
        chartData: points,
        singleStats: {
          currentRx: curRx,
          currentTx: curTx,
          peakRx: serverStat ? Math.max(peakRx, serverStat.peak_rx_bps) : peakRx,
          peakTx: serverStat ? Math.max(peakTx, serverStat.peak_tx_bps) : peakTx,
          avgRx: Math.round(sumRx / cnt),
          avgTx: Math.round(sumTx / cnt),
          rxPps: curRxPps,
          txPps: curTxPps,
        },
        multiStats: [],
      }
    }

    // Multi-interface mode
    const acc = {}
    for (const name of selectedInterfaces) {
      acc[name] = { sum: 0, peak: 0, current: 0, count: 0 }
    }

    const points = rawSeries.map(pt => {
      const row = {
        label: pt.label,
        full_time: pt.full_time || pt.label,
      }
      for (const name of selectedInterfaces) {
        const d = pt.interfaces?.[name]
        const rx = Number(d?.rx_bps) || 0
        const tx = Number(d?.tx_bps) || 0
        const val = direction === 'rx' ? rx : direction === 'tx' ? tx : (rx + tx)
        const key = sanitizeKey(name)
        row[key] = val
        row[`${key}_rx`] = rx
        row[`${key}_tx`] = tx

        acc[name].sum += val
        acc[name].count += 1
        if (val > acc[name].peak) acc[name].peak = val
        acc[name].current = val
      }
      return row
    })

    const mStats = selectedInterfaces.map((name, idx) => {
      const a = acc[name]
      return {
        name,
        color: SERIES_COLORS[idx % SERIES_COLORS.length],
        current: a.current,
        peak: a.peak,
        avg: a.count > 0 ? Math.round(a.sum / a.count) : 0,
      }
    })

    return { chartData: points, singleStats: null, multiStats: mStats }
  }, [range, liveSeries, historyData, selectedInterfaces, isMulti, singleIface, direction])

  const visibleInterfaceList = showAllIfaces
    ? [...runningInterfaces, ...inactiveInterfaces]
    : runningInterfaces

  return (
    <div className="rounded-2xl border border-slate-200 bg-white shadow-sm overflow-hidden">
      {/* Header bar */}
      <div className="px-5 py-4 border-b border-slate-100 flex flex-wrap items-center gap-3 justify-between bg-gradient-to-r from-slate-50/80 to-white">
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

        {/* Time range & live controls */}
        <div className="flex flex-wrap items-center gap-2">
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

      {/* Interface Multi-Selector Bar */}
      <div className="px-5 py-3 bg-slate-50/60 border-b border-slate-100 space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-600">
            <Layers size={13} className="text-slate-400" />
            <span>Pilih Interface ({selectedInterfaces.length}/{Math.min(MAX_MULTI_IFACES, Math.max(1, allInterfaceNames.length))})</span>
            <span className="text-[11px] font-normal text-slate-400 hidden sm:inline">
              — klik untuk memilih 1 atau beberapa interface sekaligus
            </span>
          </div>

          <div className="flex items-center gap-2">
            {runningInterfaces.length > 1 && selectedInterfaces.length === 1 && (
              <button
                type="button"
                onClick={selectTopRunning}
                className="text-[11px] font-semibold text-sky-600 hover:text-sky-700 transition"
              >
                Bandingkan Semua Running
              </button>
            )}
            {selectedInterfaces.length > 1 && (
              <button
                type="button"
                onClick={() => selectSingleInterface(selectedInterfaces[0])}
                className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-500 hover:text-slate-800 transition"
              >
                <X size={11} />
                Reset ke 1 Interface
              </button>
            )}
            {inactiveInterfaces.length > 0 && (
              <button
                type="button"
                onClick={() => setShowAllIfaces(v => !v)}
                className="text-[11px] font-medium text-slate-400 hover:text-slate-700 transition"
              >
                {showAllIfaces
                  ? 'Sembunyikan non-aktif'
                  : `+${inactiveInterfaces.length} non-aktif`}
              </button>
            )}
          </div>
        </div>

        {/* Chips */}
        <div className="flex flex-wrap gap-1.5">
          {visibleInterfaceList.map(iface => {
            const selectedIdx = selectedInterfaces.indexOf(iface.name)
            const isSelected  = selectedIdx !== -1
            const color       = isSelected ? SERIES_COLORS[selectedIdx % SERIES_COLORS.length] : null
            const disabledAdd = !isSelected && selectedInterfaces.length >= MAX_MULTI_IFACES

            return (
              <button
                key={iface.name}
                type="button"
                onClick={() => toggleInterface(iface.name)}
                disabled={disabledAdd}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-mono font-semibold border transition ${
                  isSelected
                    ? isMulti
                      ? `${color.soft} shadow-xs`
                      : 'bg-slate-900 text-white border-slate-900 shadow-xs'
                    : 'bg-white text-slate-600 border-slate-200 hover:border-slate-300 hover:bg-slate-50 disabled:opacity-40'
                }`}
                title={`${iface.name} (${iface.type}) — ${iface.running ? 'RUNNING' : 'DOWN/INACTIVE'}`}
              >
                {isSelected && isMulti ? (
                  <span className={`w-2 h-2 rounded-full ${color.badge}`} />
                ) : (
                  <span
                    className={`w-1.5 h-1.5 rounded-full ${
                      iface.running ? 'bg-emerald-500' : 'bg-slate-300'
                    }`}
                  />
                )}
                <span>{iface.name}</span>
                {isSelected && <Check size={11} className="opacity-80" />}
              </button>
            )
          })}
          {visibleInterfaceList.length === 0 && (
            <span className="text-xs text-slate-400">Tidak ada interface aktif ditemukan.</span>
          )}
        </div>

        {/* Multi-interface direction toggle */}
        {isMulti && (
          <div className="flex flex-wrap items-center gap-2 pt-1">
            <span className="text-[11px] font-semibold text-slate-500 uppercase tracking-wider">
              Arah Grafik:
            </span>
            <div className="inline-flex bg-white border border-slate-200 rounded-lg p-0.5 gap-0.5">
              {DIRECTION_MODES.map(m => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => setDirection(m.id)}
                  className={`px-2.5 py-0.5 text-[11px] font-semibold rounded-md transition ${
                    direction === m.id
                      ? 'bg-slate-900 text-white'
                      : 'text-slate-500 hover:text-slate-800'
                  }`}
                >
                  {m.label}
                </button>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* Body: Stats + Chart */}
      <div className="p-5 space-y-4">
        {liveError && (
          <div className="rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2 text-xs text-amber-800">
            {liveError}
          </div>
        )}

        {/* Single-Interface Stats Row */}
        {!isMulti && singleStats && (
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <TrafficKpiCard
              icon={<Gauge size={15} className="text-sky-600" />}
              accent="bg-sky-50"
              label={`Current (${singleIface})`}
              rxValue={formatBps(singleStats.currentRx)}
              txValue={formatBps(singleStats.currentTx)}
            />
            <TrafficKpiCard
              icon={<TrendingUp size={15} className="text-rose-600" />}
              accent="bg-rose-50"
              label="Peak"
              rxValue={formatBps(singleStats.peakRx)}
              txValue={formatBps(singleStats.peakTx)}
            />
            <TrafficKpiCard
              icon={<Activity size={15} className="text-indigo-600" />}
              accent="bg-indigo-50"
              label="Average"
              rxValue={formatBps(singleStats.avgRx)}
              txValue={formatBps(singleStats.avgTx)}
            />
            <TrafficKpiCard
              icon={<Zap size={15} className="text-amber-600" />}
              accent="bg-amber-50"
              label="Packets / sec"
              rxValue={formatPps(singleStats.rxPps)}
              txValue={formatPps(singleStats.txPps)}
            />
          </div>
        )}

        {/* Multi-Interface Comparison Summary Strip */}
        {isMulti && multiStats.length > 0 && (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
            {multiStats.map(item => (
              <div
                key={item.name}
                className="rounded-xl border border-slate-200/80 bg-slate-50/60 px-3.5 py-2.5 flex items-center justify-between gap-3"
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span className={`w-2.5 h-2.5 rounded-full shrink-0 ${item.color.badge}`} />
                    <span className="font-mono font-bold text-xs text-slate-800 truncate">
                      {item.name}
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-400 mt-0.5 font-mono">
                    Peak: {formatBps(item.peak)} · Avg: {formatBps(item.avg)}
                  </p>
                </div>
                <div className="text-right shrink-0">
                  <p className="font-mono font-bold text-sm text-slate-900">
                    {formatBps(item.current)}
                  </p>
                  <p className="text-[10px] text-slate-400 uppercase">Current</p>
                </div>
              </div>
            ))}
          </div>
        )}

        {/* Chart Area */}
        <div className="h-[270px] w-full">
          {historyLoading ? (
            <div className="h-full rounded-xl bg-slate-100 animate-pulse flex items-center justify-center text-xs text-slate-400">
              Memuat riwayat trafik...
            </div>
          ) : chartData.length === 0 ? (
            <div className="h-full rounded-xl border border-dashed border-slate-200 bg-slate-50/50 flex flex-col items-center justify-center text-center px-4">
              <History size={28} className="text-slate-300 mb-2" />
              <p className="text-sm font-semibold text-slate-600">
                {range === 'live'
                  ? 'Mengumpulkan sampel trafik real-time...'
                  : 'Belum ada data historis pada rentang waktu ini'}
              </p>
              <p className="text-xs text-slate-400 mt-1 max-w-md">
                {range === 'live'
                  ? 'Grafik akan mulai bergerak otomatis setiap 3 detik.'
                  : 'Worker NMS mencatat snapshot trafik seluruh interface RUNNING secara otomatis setiap 1 menit. Tunggu beberapa menit untuk melihat grafik historis.'}
              </p>
            </div>
          ) : (
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={chartData} margin={{ top: 8, right: 12, left: 0, bottom: 0 }}>
                <defs>
                  {!isMulti ? (
                    <>
                      <linearGradient id="mkGradRx" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="5%"  stopColor="#10b981" stopOpacity={0.28} />
                        <stop offset="95%" stopColor="#10b981" stopOpacity={0.02} />
                      </linearGradient>
                      <linearGradient id="mkGradTx" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="5%"  stopColor="#6366f1" stopOpacity={0.26} />
                        <stop offset="95%" stopColor="#6366f1" stopOpacity={0.02} />
                      </linearGradient>
                    </>
                  ) : (
                    selectedInterfaces.map((name, idx) => {
                      const c = SERIES_COLORS[idx % SERIES_COLORS.length]
                      const gid = `mkGrad_${sanitizeKey(name)}`
                      return (
                        <linearGradient key={gid} id={gid} x1="0" y1="0" x2="0" y2="1">
                          <stop offset="5%"  stopColor={c.fill} stopOpacity={0.22} />
                          <stop offset="95%" stopColor={c.fill} stopOpacity={0.01} />
                        </linearGradient>
                      )
                    })
                  )}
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
                  width={54}
                />
                <Tooltip
                  content={
                    <TrafficTooltip
                      isMulti={isMulti}
                      selectedInterfaces={selectedInterfaces}
                      direction={direction}
                    />
                  }
                />

                {!isMulti ? (
                  <>
                    <Area
                      type="monotone"
                      dataKey="rx_bps"
                      name="Rx (Download)"
                      stroke="#10b981"
                      strokeWidth={2}
                      fill="url(#mkGradRx)"
                      isAnimationActive={false}
                    />
                    <Area
                      type="monotone"
                      dataKey="tx_bps"
                      name="Tx (Upload)"
                      stroke="#6366f1"
                      strokeWidth={2}
                      fill="url(#mkGradTx)"
                      isAnimationActive={false}
                    />
                  </>
                ) : (
                  selectedInterfaces.map((name, idx) => {
                    const c = SERIES_COLORS[idx % SERIES_COLORS.length]
                    const key = sanitizeKey(name)
                    return (
                      <Area
                        key={name}
                        type="monotone"
                        dataKey={key}
                        name={name}
                        stroke={c.stroke}
                        strokeWidth={2}
                        fill={`url(#mkGrad_${key})`}
                        isAnimationActive={false}
                      />
                    )
                  })
                )}
              </AreaChart>
            </ResponsiveContainer>
          )}
        </div>

        {/* Legend Footer (Single mode) */}
        {!isMulti && (
          <div className="flex items-center justify-end gap-5 text-xs text-slate-500 pt-1">
            <span className="inline-flex items-center gap-1.5 font-medium">
              <span className="w-2.5 h-2.5 rounded-full bg-emerald-500" />
              Rx (Download)
            </span>
            <span className="inline-flex items-center gap-1.5 font-medium">
              <span className="w-2.5 h-2.5 rounded-full bg-indigo-500" />
              Tx (Upload)
            </span>
          </div>
        )}
      </div>
    </div>
  )
}

function TrafficKpiCard({ icon, accent, label, rxValue, txValue }) {
  return (
    <div className="rounded-xl border border-slate-200/80 bg-slate-50/50 p-3">
      <div className="flex items-center gap-2 mb-2">
        <div className={`w-6 h-6 rounded-lg flex items-center justify-center ${accent}`}>
          {icon}
        </div>
        <span className="text-[11px] font-semibold text-slate-500 uppercase tracking-wide truncate">
          {label}
        </span>
      </div>
      <div className="space-y-1 font-mono text-xs">
        <div className="flex items-center justify-between">
          <span className="inline-flex items-center gap-1 text-emerald-600 font-semibold">
            <ArrowDown size={11} /> Rx
          </span>
          <span className="font-bold text-slate-900">{rxValue}</span>
        </div>
        <div className="flex items-center justify-between">
          <span className="inline-flex items-center gap-1 text-indigo-600 font-semibold">
            <ArrowUp size={11} /> Tx
          </span>
          <span className="font-bold text-slate-900">{txValue}</span>
        </div>
      </div>
    </div>
  )
}

function TrafficTooltip({ active, payload, isMulti, selectedInterfaces, direction }) {
  if (!active || !payload || !payload.length) return null
  const row = payload[0]?.payload

  return (
    <div className="rounded-xl bg-slate-900/95 text-white px-3.5 py-2.5 shadow-xl border border-slate-700/80 text-xs min-w-[190px]">
      <p className="text-[11px] text-slate-300 font-mono mb-2 border-b border-slate-700/80 pb-1.5">
        {row?.full_time || row?.label}
      </p>

      {!isMulti ? (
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
      ) : (
        <div className="space-y-1.5 font-mono">
          {selectedInterfaces.map((name, idx) => {
            const c = SERIES_COLORS[idx % SERIES_COLORS.length]
            const key = sanitizeKey(name)
            const val = row?.[key] ?? 0
            return (
              <div key={name} className="flex items-center justify-between gap-4">
                <span className="inline-flex items-center gap-1.5 truncate max-w-[120px]">
                  <span className="w-2 h-2 rounded-full shrink-0" style={{ backgroundColor: c.stroke }} />
                  <span className="truncate">{name}</span>
                </span>
                <span className="font-bold">
                  {formatBps(val)}
                  {direction === 'total' && (
                    <span className="text-[10px] text-slate-400 font-normal ml-1">
                      (↓{formatAxisBps(row?.[`${key}_rx`])} ↑{formatAxisBps(row?.[`${key}_tx`])})
                    </span>
                  )}
                </span>
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}
