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
  GripVertical,
  Maximize2,
  Minimize2,
  ArrowLeftRight,
} from 'lucide-react'
import { metricsService } from '../../services/metrics.service'
import { mikrotikTrafficStore } from '../../services/mikrotikTrafficStore'

const TIME_RANGES = [
  { id: 'live', label: 'Live (5m)' },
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
  const initialStore = mikrotikTrafficStore.getState(deviceId)

  const [range, setRangeState]          = useState(initialStore.range)
  const [isPaused, setIsPausedState]    = useState(initialStore.isPaused)
  const [dropdownOpen, setDropdownOpen] = useState(false)
  const [searchQuery, setSearchQuery]   = useState('')
  const [showInactive, setShowInactive] = useState(false)

  const [liveSeries, setLiveSeries]         = useState(initialStore.series)
  const [cardSizes, setCardSizes]           = useState(initialStore.cardSizes || {})
  const [historyData, setHistoryData]       = useState(null)
  const [historyLoading, setHistoryLoading] = useState(false)
  const [liveError, setLiveError]           = useState(initialStore.liveError)
  const [historyError, setHistoryError]     = useState(null)
  const [lastUpdated, setLastUpdated]       = useState(initialStore.lastUpdated)
  const [draggedIface, setDraggedIface]     = useState(null)
  const [dragOverIface, setDragOverIface]   = useState(null)

  const dropdownRef  = useRef(null)
  const containerRef = useRef(null)
  const [containerWidth, setContainerWidth] = useState(1100)

  useEffect(() => {
    const el = containerRef.current
    if (!el) return
    setContainerWidth(el.clientWidth || 1100)
    if (typeof ResizeObserver === 'undefined') return
    const ro = new ResizeObserver((entries) => {
      for (const entry of entries) {
        if (entry.contentRect.width > 0) {
          setContainerWidth(Math.round(entry.contentRect.width))
        }
      }
    })
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  const setRange = useCallback((nextRange) => {
    mikrotikTrafficStore.setRange(deviceId, nextRange)
  }, [deviceId])

  const togglePaused = useCallback(() => {
    const cur = mikrotikTrafficStore.getState(deviceId).isPaused
    mikrotikTrafficStore.setPaused(deviceId, !cur)
  }, [deviceId])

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

  // Subscribe to persistent store (keeps 5-min data & background polling alive across page navigation)
  useEffect(() => {
    if (!deviceId) return
    setHistoryData(null)
    setHistoryError(null)
    setDropdownOpen(false)
    setSearchQuery('')

    const unsubscribe = mikrotikTrafficStore.subscribe(deviceId, (snap) => {
      setLiveSeries(snap.series)
      setCardSizes(snap.cardSizes || {})
      setRangeState(snap.range)
      setIsPausedState(snap.isPaused)
      setLiveError(snap.liveError)
      if (snap.range === 'live') {
        setLastUpdated(snap.lastUpdated)
      }
    })

    return unsubscribe
  }, [deviceId])

  // Merge initial live sample from parent metrics into persistent store without overwriting history
  useEffect(() => {
    if (deviceId && initialLiveSample?.interfaces) {
      mikrotikTrafficStore.seedSample(deviceId, initialLiveSample)
    }
  }, [deviceId, initialLiveSample])

  // Auto-select default interface ONLY if store has no saved selection yet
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

  // Historical data fetch for 1h / 6h / 24h / 7d
  const fetchHistory = useCallback(async (silent = false) => {
    if (range === 'live' || !deviceId) return
    if (!silent) setHistoryLoading(true)
    setHistoryError(null)
    try {
      const data = await metricsService.getMikrotikTrafficHistory(deviceId, range)
      setHistoryData(data)
      setLastUpdated(new Date().toLocaleTimeString())
    } catch (err) {
      setHistoryError(err?.response?.data?.error || 'Gagal mengambil riwayat trafik.')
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

  const reorderInterfaces = useCallback((fromName, toName) => {
    if (!onSelectedInterfacesChange || !fromName || !toName || fromName === toName) return
    const fromIdx = selectedInterfaces.indexOf(fromName)
    const toIdx   = selectedInterfaces.indexOf(toName)
    if (fromIdx === -1 || toIdx === -1) return

    const next = [...selectedInterfaces]
    const [moved] = next.splice(fromIdx, 1)
    next.splice(toIdx, 0, moved)
    onSelectedInterfacesChange(next)
  }, [selectedInterfaces, onSelectedInterfacesChange])

  const handleDragStart = (e, name) => {
    setDraggedIface(name)
    e.dataTransfer.effectAllowed = 'move'
    e.dataTransfer.setData('text/plain', name)
  }

  const handleDragOver = (e, name) => {
    e.preventDefault()
    e.dataTransfer.dropEffect = 'move'
    if (draggedIface && draggedIface !== name && dragOverIface !== name) {
      setDragOverIface(name)
    }
  }

  const handleDrop = (e, targetName) => {
    e.preventDefault()
    const sourceName = draggedIface || e.dataTransfer.getData('text/plain')
    if (sourceName && sourceName !== targetName) {
      reorderInterfaces(sourceName, targetName)
    }
    setDraggedIface(null)
    setDragOverIface(null)
  }

  const handleDragEnd = () => {
    setDraggedIface(null)
    setDragOverIface(null)
  }

  const handleCardSizeChange = useCallback((ifaceName, sizePatch) => {
    mikrotikTrafficStore.setCardSize(deviceId, ifaceName, sizePatch)
  }, [deviceId])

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
              <h3 className="font-display font-bold text-slate-900 text-base tracking-tight">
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
            <p className="text-xs text-slate-400">
              {range === 'live'
                ? `Real-time 5 menit terakhir (tiap 3d) · ${liveSeries.length} sampel${lastUpdated ? ` · ${lastUpdated}` : ''}`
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
              onClick={togglePaused}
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

      {/* Compact Selected Chips Bar (only shown when >1 selected so user can quickly see/uncheck/reorder) */}
      {isMultiple && (
        <div className="px-5 py-2.5 bg-slate-50/70 border-b border-slate-100 flex flex-wrap items-center gap-1.5">
          <span className="text-[11px] font-semibold text-slate-500 mr-1">Ditampilkan:</span>
          {selectedInterfaces.map(name => (
            <span
              key={name}
              draggable
              onDragStart={(e) => handleDragStart(e, name)}
              onDragOver={(e) => handleDragOver(e, name)}
              onDrop={(e) => handleDrop(e, name)}
              onDragEnd={handleDragEnd}
              className={`inline-flex items-center gap-1.5 pl-1.5 pr-1.5 py-0.5 rounded-lg bg-white border text-xs font-mono font-semibold text-slate-700 shadow-2xs cursor-grab active:cursor-grabbing select-none transition ${
                draggedIface === name
                  ? 'opacity-40 border-sky-300'
                  : dragOverIface === name
                  ? 'border-sky-500 ring-2 ring-sky-200 bg-sky-50'
                  : 'border-slate-200 hover:border-slate-300'
              }`}
              title="Tarik untuk memindahkan urutan"
            >
              <GripVertical size={11} className="text-slate-300 shrink-0" />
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
          <span className="ml-auto text-[11px] text-slate-400 hidden md:inline">
            Tarik kartu atau chip untuk ubah urutan
          </span>
        </div>
      )}

      {/* Body: Individual Per-Interface Charts */}
      <div className="p-5 space-y-4">
        {(range === 'live' ? liveError : historyError) && (
          <div className="rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2 text-xs text-amber-800">
            {range === 'live' ? liveError : historyError}
          </div>
        )}

        <div
          ref={containerRef}
          style={
            containerWidth >= 640
              ? {
                  display: 'grid',
                  gridTemplateColumns: `repeat(${GRID_COLS}, minmax(0, 1fr))`,
                  gridAutoRows: `${GRID_ROW_UNIT}px`,
                  gridAutoFlow: 'dense',
                  gap: `${GRID_GAP}px`,
                }
              : {
                  display: 'flex',
                  flexDirection: 'column',
                  gap: `${GRID_GAP}px`,
                }
          }
        >
          {interfaceCharts.map(item => {
            const savedSize = cardSizes[item.name] || {}
            const defaultColSpan = isMultiple ? 12 : 24
            const defaultRowSpan = isMultiple ? 13 : 14

            // Migrate legacy 12-col saved sizes seamlessly to 24-col grid
            const rawCols = savedSize.v === 2
              ? savedSize.colSpan
              : savedSize.colSpan != null
              ? savedSize.colSpan * 2
              : null
            const rawRows = savedSize.v === 2
              ? savedSize.rowSpan
              : savedSize.rowSpan != null
              ? Math.round((savedSize.rowSpan * 36) / ROW_STEP_PX)
              : null

            const colSpan = clampInt(rawCols ?? defaultColSpan, MIN_COL_SPAN, MAX_COL_SPAN)
            const rowSpan = clampInt(rawRows ?? defaultRowSpan, MIN_ROW_SPAN, MAX_ROW_SPAN)

            return (
              <SingleInterfaceTrafficCard
                key={item.name}
                item={item}
                range={range}
                colSpan={colSpan}
                rowSpan={rowSpan}
                isInverted={!!savedSize.invert}
                isDesktopGrid={containerWidth >= 640}
                containerWidth={containerWidth}
                onSizeChange={(patch) => handleCardSizeChange(item.name, { ...patch, v: 2 })}
                onResetSize={() => handleCardSizeChange(item.name, { colSpan: null, rowSpan: null, v: 2 })}
                historyLoading={historyLoading}
                canRemove={isMultiple}
                onRemove={() => removeInterface(item.name)}
                draggable={isMultiple}
                isDragging={draggedIface === item.name}
                isDragOver={dragOverIface === item.name && draggedIface !== item.name}
                onDragStart={(e) => handleDragStart(e, item.name)}
                onDragOver={(e) => handleDragOver(e, item.name)}
                onDragLeave={() => {
                  if (dragOverIface === item.name) setDragOverIface(null)
                }}
                onDrop={(e) => handleDrop(e, item.name)}
                onDragEnd={handleDragEnd}
              />
            )
          })}
        </div>
      </div>
    </div>
  )
}

const GRID_COLS     = 24
const GRID_ROW_UNIT = 16
const GRID_GAP      = 10
const ROW_STEP_PX   = GRID_ROW_UNIT + GRID_GAP // 26px per row span
const MIN_COL_SPAN  = 4  // 1/6 width (6 mini cards per row!)
const MAX_COL_SPAN  = 24 // 100% width
const MIN_ROW_SPAN  = 6  // 146px total card height (ultra-compact mini card)
const MAX_ROW_SPAN  = 28 // 718px total card height

function clampInt(val, min, max) {
  return Math.min(max, Math.max(min, Math.round(val)))
}

function SingleInterfaceTrafficCard({
  item,
  range,
  colSpan,
  rowSpan,
  isInverted,
  isDesktopGrid,
  containerWidth,
  onSizeChange,
  onResetSize,
  historyLoading,
  canRemove,
  onRemove,
  draggable,
  isDragging,
  isDragOver,
  onDragStart,
  onDragOver,
  onDragLeave,
  onDrop,
  onDragEnd,
}) {
  const { name, meta, points, stats } = item
  const uid = sanitizeId(name)
  const cardRef       = useRef(null)
  const ghostRef      = useRef(null)
  const ghostLabelRef = useRef(null)

  const [isResizing, setIsResizing] = useState(false)
  const [measuredWidth, setMeasuredWidth] = useState(520)

  // Track rendered pixel width cleanly with rAF throttling (no layout jitter)
  useEffect(() => {
    const el = cardRef.current
    if (!el) return
    setMeasuredWidth(el.offsetWidth)
    if (typeof ResizeObserver === 'undefined') return
    let rafId = null
    const ro = new ResizeObserver((entries) => {
      const w = entries[0]?.contentRect?.width
      if (!w) return
      if (rafId) cancelAnimationFrame(rafId)
      rafId = requestAnimationFrame(() => {
        setMeasuredWidth(prev => (Math.abs(prev - w) >= 4 ? Math.round(w) : prev))
      })
    })
    ro.observe(el)
    return () => {
      if (rafId) cancelAnimationFrame(rafId)
      ro.disconnect()
    }
  }, [])

  const totalHeightPx = rowSpan * GRID_ROW_UNIT + (rowSpan - 1) * GRID_GAP
  const isFullWidth   = colSpan >= MAX_COL_SPAN
  const isMicro       = measuredWidth < 340 || rowSpan <= 8
  const isNarrow      = !isMicro && measuredWidth < 520

  // Perspective mapping:
  // - Default (Router View): Rx = In (masuk ke router), Tx = Out (keluar dari router)
  // - Inverted (Client / LAN View): Download = Tx (router kirim ke klien), Upload = Rx (klien kirim ke router)
  const viewStats = isInverted
    ? {
        downCur: stats.currentTx, upCur: stats.currentRx,
        downPeak: stats.peakTx,   upPeak: stats.peakRx,
        downAvg: stats.avgTx,     upAvg: stats.avgRx,
        downPps: stats.txPps,     upPps: stats.rxPps,
      }
    : {
        downCur: stats.currentRx, upCur: stats.currentTx,
        downPeak: stats.peakRx,   upPeak: stats.peakTx,
        downAvg: stats.avgRx,     upAvg: stats.avgTx,
        downPps: stats.rxPps,     upPps: stats.txPps,
      }

  const downShortLabel  = isInverted ? 'DL' : 'Rx'
  const upShortLabel    = isInverted ? 'UL' : 'Tx'
  const downLegendLabel = isInverted ? 'Download (Tx)' : 'Rx (In)'
  const upLegendLabel   = isInverted ? 'Upload (Rx)'   : 'Tx (Out)'

  // 60fps direct-DOM rAF resize (zero React/Recharts re-renders mid-drag; snaps cleanly on release)
  const startResize = (e, axis = 'both') => {
    e.preventDefault()
    e.stopPropagation()

    const cardEl = cardRef.current
    if (!cardEl) return

    const startX      = e.clientX
    const startY      = e.clientY
    const startW      = cardEl.offsetWidth
    const startH      = cardEl.offsetHeight
    const colStepPx   = Math.max(24, (containerWidth + GRID_GAP) / GRID_COLS)
    const minPxW      = Math.round(MIN_COL_SPAN * colStepPx - GRID_GAP)
    const maxPxW      = Math.max(startW, containerWidth)
    const minPxH      = MIN_ROW_SPAN * GRID_ROW_UNIT + (MIN_ROW_SPAN - 1) * GRID_GAP
    const maxPxH      = MAX_ROW_SPAN * GRID_ROW_UNIT + (MAX_ROW_SPAN - 1) * GRID_GAP

    let targetW    = startW
    let targetH    = startH
    let latestCols = colSpan
    let latestRows = rowSpan
    let rafId      = null

    setIsResizing(true)
    document.body.style.cursor =
      axis === 'x' ? 'ew-resize' : axis === 'y' ? 'ns-resize' : 'nwse-resize'
    document.body.style.userSelect = 'none'

    // Paint initial ghost dimensions right after mount
    requestAnimationFrame(() => {
      if (ghostRef.current) {
        ghostRef.current.style.width = `${startW}px`
        ghostRef.current.style.height = `${startH}px`
      }
      if (ghostLabelRef.current) {
        ghostLabelRef.current.textContent = `${startW} × ${startH} px`
      }
    })

    const paintGhost = () => {
      rafId = null
      if (ghostRef.current) {
        ghostRef.current.style.width = `${targetW}px`
        ghostRef.current.style.height = `${targetH}px`
      }
      if (ghostLabelRef.current) {
        ghostLabelRef.current.textContent = `${targetW} × ${targetH} px`
      }
    }

    const onPointerMove = (ev) => {
      const dx = ev.clientX - startX
      const dy = ev.clientY - startY

      if (axis === 'both' || axis === 'x') {
        targetW = clampInt(startW + dx, minPxW, maxPxW)
        latestCols = clampInt((targetW + GRID_GAP) / colStepPx, MIN_COL_SPAN, MAX_COL_SPAN)
      }
      if (axis === 'both' || axis === 'y') {
        targetH = clampInt(startH + dy, minPxH, maxPxH)
        latestRows = clampInt((targetH + GRID_GAP) / ROW_STEP_PX, MIN_ROW_SPAN, MAX_ROW_SPAN)
      }

      if (!rafId) {
        rafId = requestAnimationFrame(paintGhost)
      }
    }

    const onPointerUp = () => {
      if (rafId) cancelAnimationFrame(rafId)
      window.removeEventListener('pointermove', onPointerMove)
      window.removeEventListener('pointerup', onPointerUp)
      document.body.style.cursor = ''
      document.body.style.userSelect = ''
      setIsResizing(false)

      const patch = {}
      if (axis === 'both' || axis === 'x') patch.colSpan = latestCols
      if (axis === 'both' || axis === 'y') patch.rowSpan = latestRows
      onSizeChange(patch)
    }

    window.addEventListener('pointermove', onPointerMove)
    window.addEventListener('pointerup', onPointerUp)
  }

  const gridStyle = isDesktopGrid
    ? {
        gridColumn: `span ${colSpan} / span ${colSpan}`,
        gridRow: `span ${rowSpan} / span ${rowSpan}`,
      }
    : {
        height: `${totalHeightPx}px`,
      }

  return (
    <div
      ref={cardRef}
      draggable={draggable && !isResizing}
      onDragStart={draggable && !isResizing ? onDragStart : undefined}
      onDragOver={draggable ? onDragOver : undefined}
      onDragLeave={draggable ? onDragLeave : undefined}
      onDrop={draggable ? onDrop : undefined}
      onDragEnd={draggable ? onDragEnd : undefined}
      style={gridStyle}
      className={`relative rounded-2xl border flex flex-col ${
        isResizing ? 'overflow-visible z-30' : 'overflow-hidden'
      } ${
        isMicro ? 'p-2.5 gap-1.5' : 'p-4 gap-2.5'
      } ${
        isResizing
          ? 'border-sky-300 bg-white/80 select-none'
          : isDragging
          ? 'opacity-45 scale-[0.985] border-sky-300 bg-sky-50/30 shadow-inner transition-all duration-150'
          : isDragOver
          ? 'border-sky-500 border-dashed bg-sky-50/50 ring-2 ring-sky-200 shadow-md transition-all duration-150'
          : 'border-slate-200/90 bg-slate-50/30 hover:border-slate-300 transition-colors duration-150'
      }`}
    >
      {/* 60fps Smooth Floating Resize Preview Ghost (zero React re-renders while dragging) */}
      {isResizing && (
        <div
          ref={ghostRef}
          className="pointer-events-none absolute top-0 left-0 rounded-2xl border-2 border-sky-500 bg-sky-500/8 shadow-xl z-40"
          style={{ willChange: 'width, height' }}
        >
          <span
            ref={ghostLabelRef}
            className="absolute bottom-2 right-2.5 px-2 py-0.5 rounded-md bg-slate-900/90 text-white font-mono text-[10px] font-semibold shadow"
          />
        </div>
      )}

      {/* Card Header: Drag Handle + Interface Info + Quick Size/Close Controls */}
      <div
        className={`flex items-center justify-between gap-1.5 border-b border-slate-200/70 select-none shrink-0 ${
          isMicro ? 'pb-1.5' : 'pb-2'
        } ${draggable ? 'cursor-grab active:cursor-grabbing' : ''}`}
        title={draggable ? 'Tarik untuk memindahkan posisi kartu' : undefined}
      >
        <div className="flex items-center gap-1.5 min-w-0">
          {draggable && (
            <GripVertical size={isMicro ? 13 : 15} className="text-slate-400 hover:text-slate-600 shrink-0 -ml-0.5" />
          )}
          <span
            className={`w-2 h-2 rounded-full shrink-0 ${
              meta.running ? 'bg-emerald-500' : 'bg-slate-300'
            }`}
          />
          <span
            className={`font-mono font-bold text-slate-900 truncate tracking-tight ${
              isMicro ? 'text-xs' : isNarrow ? 'text-[13px]' : 'text-[15px]'
            }`}
          >
            {name}
          </span>
          {!isMicro && (
            <span className="text-[9px] font-mono font-semibold uppercase tracking-wider px-1.5 py-0.5 rounded bg-slate-100 text-slate-400 shrink-0">
              {meta.type}
            </span>
          )}
          {isInverted && (
            <span
              className="text-[9px] font-semibold uppercase tracking-wider px-1.5 py-0.5 rounded bg-emerald-50 text-emerald-700 border border-emerald-200/80 shrink-0"
              title="Mode Client/LAN aktif: Download = Tx, Upload = Rx"
            >
              Client
            </span>
          )}
        </div>

        <div className="flex items-center gap-0.5 shrink-0">
          {isDragOver && (
            <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded-full bg-sky-100 text-sky-700 mr-0.5">
              Lepas
            </span>
          )}
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation()
              onSizeChange({ invert: !isInverted })
            }}
            className={`p-1 rounded-lg transition cursor-pointer ${
              isInverted
                ? 'bg-emerald-50 text-emerald-700 hover:bg-emerald-100'
                : 'text-slate-400 hover:text-slate-700 hover:bg-slate-100'
            }`}
            title={
              isInverted
                ? 'Mode Client/LAN (Download = Tx, Upload = Rx) — klik untuk kembali ke mode Router (Rx/Tx)'
                : 'Mode Router (Rx = In, Tx = Out) — klik untuk balik ke sudut pandang Client/LAN (cocok untuk port LAN/VLAN)'
            }
          >
            <ArrowLeftRight size={13} />
          </button>
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation()
              if (isFullWidth) {
                onSizeChange({ colSpan: 6, rowSpan: 6 })
              } else {
                onSizeChange({ colSpan: 24, rowSpan: 14 })
              }
            }}
            className="p-1 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition cursor-pointer"
            title={isFullWidth ? 'Perkecil kartu (mode mini)' : 'Perbesar kartu (lebar penuh)'}
          >
            {isFullWidth ? <Minimize2 size={13} /> : <Maximize2 size={13} />}
          </button>
          {canRemove && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation()
                onRemove()
              }}
              className="p-1 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition cursor-pointer"
              title={`Tutup grafik ${name}`}
            >
              <X size={13} />
            </button>
          )}
        </div>
      </div>

      {/* Adaptive KPI Row: 1-line micro bar when tiny, 4x1 slim rows when narrow, 1x4 cards when wide */}
      {isMicro ? (
        <div className="flex items-center justify-between gap-2 px-2 py-1 rounded-lg bg-white border border-slate-200/80 font-mono tabular-nums text-[11px] shrink-0">
          <span className="inline-flex items-center gap-1 text-emerald-700 font-bold truncate">
            <ArrowDown size={10} className="text-emerald-500 shrink-0" /> {formatBps(viewStats.downCur)}
          </span>
          <span className="inline-flex items-center gap-1 text-indigo-700 font-bold truncate">
            <ArrowUp size={10} className="text-indigo-500 shrink-0" /> {formatBps(viewStats.upCur)}
          </span>
        </div>
      ) : isNarrow ? (
        <div className="grid grid-cols-1 gap-1 shrink-0">
          <TrafficKpiRow
            icon={<Gauge size={12} className="text-sky-600" />}
            accent="bg-sky-50"
            label="Current"
            rxValue={formatBps(viewStats.downCur)}
            txValue={formatBps(viewStats.upCur)}
          />
          <TrafficKpiRow
            icon={<TrendingUp size={12} className="text-rose-600" />}
            accent="bg-rose-50"
            label="Peak"
            rxValue={formatBps(viewStats.downPeak)}
            txValue={formatBps(viewStats.upPeak)}
          />
          <TrafficKpiRow
            icon={<Activity size={12} className="text-indigo-600" />}
            accent="bg-indigo-50"
            label="Average"
            rxValue={formatBps(viewStats.downAvg)}
            txValue={formatBps(viewStats.upAvg)}
          />
          <TrafficKpiRow
            icon={<Zap size={12} className="text-amber-600" />}
            accent="bg-amber-50"
            label="Packets/s"
            rxValue={formatPps(viewStats.downPps)}
            txValue={formatPps(viewStats.upPps)}
          />
        </div>
      ) : (
        <div className="grid grid-cols-4 gap-2 shrink-0">
          <TrafficKpiCard
            icon={<Gauge size={13} className="text-sky-600" />}
            accent="bg-sky-50"
            label="Current"
            rxLabel={downShortLabel}
            txLabel={upShortLabel}
            rxValue={formatBps(viewStats.downCur)}
            txValue={formatBps(viewStats.upCur)}
          />
          <TrafficKpiCard
            icon={<TrendingUp size={13} className="text-rose-600" />}
            accent="bg-rose-50"
            label="Peak"
            rxLabel={downShortLabel}
            txLabel={upShortLabel}
            rxValue={formatBps(viewStats.downPeak)}
            txValue={formatBps(viewStats.upPeak)}
          />
          <TrafficKpiCard
            icon={<Activity size={13} className="text-indigo-600" />}
            accent="bg-indigo-50"
            label="Average"
            rxLabel={downShortLabel}
            txLabel={upShortLabel}
            rxValue={formatBps(viewStats.downAvg)}
            txValue={formatBps(viewStats.upAvg)}
          />
          <TrafficKpiCard
            icon={<Zap size={13} className="text-amber-600" />}
            accent="bg-amber-50"
            label="Packets / s"
            rxLabel={downShortLabel}
            txLabel={upShortLabel}
            rxValue={formatPps(viewStats.downPps)}
            txValue={formatPps(viewStats.upPps)}
          />
        </div>
      )}

      {/* Rx vs Tx AreaChart (fills remaining vertical space cleanly inside dense grid cell) */}
      <div className="flex-1 min-h-[60px] w-full">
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
          <ResponsiveContainer width="100%" height="100%" debounce={60}>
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
                tick={{ fontSize: isMicro ? 9.5 : 10.5, fill: '#94a3b8' }}
                tickLine={false}
                axisLine={{ stroke: '#e2e8f0' }}
                minTickGap={isMicro ? 28 : 24}
              />
              <YAxis
                tickFormatter={formatAxisBps}
                tick={{ fontSize: isMicro ? 9.5 : 10.5, fill: '#94a3b8' }}
                tickLine={false}
                axisLine={false}
                tickCount={rowSpan <= 8 ? 3 : 4}
                width={isMicro ? 38 : 48}
              />
              <Tooltip content={<SingleTrafficTooltip ifaceName={name} isInverted={isInverted} />} />

              <Area
                type="monotone"
                dataKey={isInverted ? 'tx_bps' : 'rx_bps'}
                name={downLegendLabel}
                stroke="#10b981"
                strokeWidth={2}
                fill={`url(#mkGradRx_${uid})`}
                isAnimationActive={false}
              />
              <Area
                type="monotone"
                dataKey={isInverted ? 'rx_bps' : 'tx_bps'}
                name={upLegendLabel}
                stroke="#6366f1"
                strokeWidth={2}
                fill={`url(#mkGradTx_${uid})`}
                isAnimationActive={false}
              />
            </AreaChart>
          </ResponsiveContainer>
        )}
      </div>

      {/* Legend footer (hidden in ultra-micro mode to keep tiny cards super clean) */}
      {!isMicro && (
        <div className="flex items-center justify-end gap-4 text-[11px] text-slate-500 pr-5">
          <span className="inline-flex items-center gap-1.5 font-medium">
            <span className="w-2.5 h-2.5 rounded-full bg-emerald-500" />
            {downLegendLabel}
          </span>
          <span className="inline-flex items-center gap-1.5 font-medium">
            <span className="w-2.5 h-2.5 rounded-full bg-indigo-500" />
            {upLegendLabel}
          </span>
        </div>
      )}

      {/* Right-edge horizontal resize strip */}
      <div
        onPointerDown={(e) => startResize(e, 'x')}
        onMouseDown={(e) => e.stopPropagation()}
        className="absolute top-3 bottom-5 right-0 w-2 cursor-ew-resize touch-none hover:bg-sky-400/20 rounded-r transition"
        title="Tarik tepi kanan untuk ubah lebar kartu secara bebas"
      />

      {/* Bottom-edge vertical resize strip */}
      <div
        onPointerDown={(e) => startResize(e, 'y')}
        onMouseDown={(e) => e.stopPropagation()}
        className="absolute bottom-0 left-3 right-5 h-2 cursor-ns-resize touch-none hover:bg-sky-400/20 rounded-b transition"
        title="Tarik tepi bawah untuk ubah tinggi grafik secara bebas"
      />

      {/* Bottom-right corner free resize handle (double-click to reset) */}
      <div
        onPointerDown={(e) => startResize(e, 'both')}
        onDoubleClick={(e) => {
          e.stopPropagation()
          onResetSize?.()
        }}
        onMouseDown={(e) => e.stopPropagation()}
        className={`absolute bottom-1 right-1 w-5 h-5 flex items-end justify-end p-0.5 rounded cursor-nwse-resize transition touch-none ${
          isResizing
            ? 'text-sky-600'
            : 'text-slate-300 hover:text-sky-500'
        }`}
        title="Tarik bebas untuk kecil/besarkan lebar & tinggi (klik 2× untuk reset ukuran)"
      >
        <svg width="12" height="12" viewBox="0 0 12 12" fill="none">
          <path d="M11 3L3 11M11 7L7 11M11 11L11 11" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
        </svg>
      </div>
    </div>
  )
}

function TrafficKpiRow({ icon, accent, label, rxValue, txValue }) {
  return (
    <div className="flex items-center justify-between gap-2 rounded-lg border border-slate-200/80 bg-white px-2.5 py-1.5 min-w-0">
      <div className="flex items-center gap-1.5 min-w-0">
        <div className={`w-4 h-4 rounded flex items-center justify-center shrink-0 ${accent}`}>
          {icon}
        </div>
        <span className="text-[10px] font-semibold text-slate-400 uppercase tracking-wider truncate">
          {label}
        </span>
      </div>
      <div className="flex items-center gap-3 font-mono tabular-nums text-xs shrink-0">
        <span className="inline-flex items-center gap-0.5 text-slate-900 font-bold">
          <ArrowDown size={10} className="text-emerald-500" /> {rxValue}
        </span>
        <span className="inline-flex items-center gap-0.5 text-slate-900 font-bold">
          <ArrowUp size={10} className="text-indigo-500" /> {txValue}
        </span>
      </div>
    </div>
  )
}

function TrafficKpiCard({ icon, accent, label, rxLabel = 'Rx', txLabel = 'Tx', rxValue, txValue }) {
  return (
    <div className="rounded-xl border border-slate-200/80 bg-white min-w-0 px-3 py-2.5">
      <div className="flex items-center gap-1.5 mb-2">
        <div className={`w-5 h-5 rounded-md flex items-center justify-center shrink-0 ${accent}`}>
          {icon}
        </div>
        <span className="font-semibold text-slate-400 uppercase tracking-wider truncate text-[10px]">
          {label}
        </span>
      </div>
      <div className="space-y-1 font-mono tabular-nums">
        <div className="flex items-baseline justify-between gap-1.5 min-w-0">
          <span className="inline-flex items-center gap-0.5 text-emerald-600 font-semibold text-[10px] shrink-0">
            <ArrowDown size={10} /> {rxLabel}
          </span>
          <span className="font-bold text-slate-900 text-[13px] leading-tight truncate">{rxValue}</span>
        </div>
        <div className="flex items-baseline justify-between gap-1.5 min-w-0">
          <span className="inline-flex items-center gap-0.5 text-indigo-600 font-semibold text-[10px] shrink-0">
            <ArrowUp size={10} /> {txLabel}
          </span>
          <span className="font-bold text-slate-900 text-[13px] leading-tight truncate">{txValue}</span>
        </div>
      </div>
    </div>
  )
}

function SingleTrafficTooltip({ active, payload, ifaceName, isInverted }) {
  if (!active || !payload || !payload.length) return null
  const row = payload[0]?.payload

  const primaryVal   = isInverted ? row?.tx_bps : row?.rx_bps
  const secondaryVal = isInverted ? row?.rx_bps : row?.tx_bps
  const primaryPps   = isInverted ? row?.tx_pps : row?.rx_pps
  const secondaryPps = isInverted ? row?.rx_pps : row?.tx_pps

  return (
    <div className="rounded-xl bg-slate-900/95 text-white px-3.5 py-2.5 shadow-xl border border-slate-700/80 text-xs min-w-[190px]">
      <div className="flex items-center justify-between gap-3 mb-2 border-b border-slate-700/80 pb-1.5">
        <span className="font-mono font-bold text-sky-300">{ifaceName}</span>
        <span className="text-[11px] text-slate-300 font-mono">{row?.full_time || row?.label}</span>
      </div>
      <div className="space-y-1 font-mono">
        <div className="flex items-center justify-between gap-4">
          <span className="text-emerald-400">
            {isInverted ? '↓ Download (Tx)' : '↓ Rx (In)'}
          </span>
          <span className="font-bold">{formatBps(primaryVal)}</span>
        </div>
        <div className="flex items-center justify-between gap-4">
          <span className="text-indigo-400">
            {isInverted ? '↑ Upload (Rx)' : '↑ Tx (Out)'}
          </span>
          <span className="font-bold">{formatBps(secondaryVal)}</span>
        </div>
        <div className="flex items-center justify-between gap-4 pt-1 mt-1 border-t border-slate-800 text-[11px] text-slate-400">
          <span>Packets/s</span>
          <span>{formatPps(primaryPps)} / {formatPps(secondaryPps)}</span>
        </div>
      </div>
    </div>
  )
}
