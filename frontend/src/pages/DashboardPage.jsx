import { useEffect, useState, useCallback } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { motion } from 'framer-motion'
import {
  Monitor,
  CheckCircle2,
  XCircle,
  TrendingUp,
  AlertTriangle,
  Clock,
  Server,
  Globe,
  RefreshCw,
  Cpu,
  HardDrive,
  MemoryStick,
  Gauge,
  History,
  Bell,
  Sliders,
  ArrowUpRight,
  WifiOff,
  Activity,
} from 'lucide-react'
import StatCard from '../components/ui/StatCard'
import DashboardTrafficWidget from '../components/dashboard/DashboardTrafficWidget'
import DashboardQueueModesCard from '../components/dashboard/DashboardQueueModesCard'
import { dashboardService } from '../services/dashboard.service'
import { timeAgo } from '../utils/helpers'

const SUMMARY_REFRESH_MS = 30_000

const pageVariants = {
  initial: { opacity: 0, y: 10 },
  animate: { opacity: 1, y: 0 },
}

function getUsageBarColor(pct) {
  if (pct >= 90) return 'bg-rose-500'
  if (pct >= 75) return 'bg-amber-500'
  return 'bg-emerald-500'
}

function getUsageTextColor(pct) {
  if (pct >= 90) return 'text-rose-600'
  if (pct >= 75) return 'text-amber-600'
  return 'text-slate-800'
}

function getLatencyBadge(ms) {
  if (ms === null || ms === undefined) return 'bg-slate-100 text-slate-600 border-slate-200'
  if (ms >= 150) return 'bg-rose-50 text-rose-700 border-rose-200'
  if (ms >= 50)  return 'bg-amber-50 text-amber-700 border-amber-200'
  return 'bg-emerald-50 text-emerald-700 border-emerald-200'
}

function getActivityTag(action) {
  switch (action) {
    case 'queue_mode_switch':
      return { label: 'Switch Mode', cls: 'bg-zinc-900 text-white' }
    case 'queue_single_edit':
      return { label: 'Edit Queue', cls: 'bg-sky-100 text-sky-800' }
    case 'port_toggle':
      return { label: 'Port Toggle', cls: 'bg-amber-100 text-amber-800' }
    case 'reboot':
      return { label: 'Reboot', cls: 'bg-rose-100 text-rose-800' }
    default:
      return { label: 'Config', cls: 'bg-slate-200 text-slate-700' }
  }
}

function formatMemShort(usedMb, totalMb) {
  if (!totalMb) return ''
  if (totalMb >= 1024) {
    return `${(usedMb / 1024).toFixed(1)}/${(totalMb / 1024).toFixed(0)}G`
  }
  return `${usedMb}/${totalMb}M`
}

function CompactGauge({ icon, label, pct, detail }) {
  const safePct = Math.max(0, Math.min(100, Number(pct) || 0))
  return (
    <div className="bg-white rounded-lg border border-slate-200/70 px-2 sm:px-2.5 py-1.5 min-w-0">
      <div className="flex items-center justify-between gap-1 text-[10px] sm:text-[11px] mb-1">
        <span className="inline-flex items-center gap-1 text-slate-500 font-medium truncate">
          {icon}
          <span>{label}</span>
        </span>
        <span className={`font-bold tabular-nums shrink-0 ${getUsageTextColor(safePct)}`}>
          {safePct}%
        </span>
      </div>
      <div className="h-1 w-full rounded-full bg-slate-100 overflow-hidden">
        <div
          className={`h-full rounded-full transition-all duration-300 ${getUsageBarColor(safePct)}`}
          style={{ width: `${safePct}%` }}
        />
      </div>
      {detail && (
        <p className="text-[9px] sm:text-[10px] text-slate-400 mt-1 tabular-nums truncate">{detail}</p>
      )}
    </div>
  )
}

export default function DashboardPage() {
  const navigate = useNavigate()
  const [data, setData]               = useState(null)
  const [loading, setLoading]         = useState(true)
  const [refreshing, setRefreshing]   = useState(false)
  const [feedTab, setFeedTab]         = useState('alerts') // 'alerts' | 'activities'
  const [lastFetched, setLastFetched] = useState(null)

  const fetchSummary = useCallback(async (isManual = false) => {
    if (isManual) setRefreshing(true)
    try {
      const res = await dashboardService.getSummary()
      setData(res)
      setLastFetched(new Date().toLocaleTimeString('id-ID', { hour12: false }))
    } catch {
      // Keep previous data on transient error
    } finally {
      setLoading(false)
      if (isManual) setRefreshing(false)
    }
  }, [])

  useEffect(() => {
    fetchSummary(false)
    const id = setInterval(() => fetchSummary(false), SUMMARY_REFRESH_MS)
    return () => clearInterval(id)
  }, [fetchSummary])

  const s = data?.summary
  const routers = data?.mikrotik_routers ?? []
  const topInterfacesMap = data?.top_interfaces ?? {}
  const serverHealth = data?.server_health ?? []
  const watchlist = data?.watchlist ?? []
  const recentAlerts = data?.recent_alerts ?? []
  const recentActivities = data?.recent_activities ?? []
  const devicesByType = data?.devices_by_type ?? []

  return (
    <motion.div
      variants={pageVariants}
      initial="initial"
      animate="animate"
      transition={{ duration: 0.2 }}
      className="space-y-4"
    >
      {/* Compact Header */}
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <div className="min-w-0">
          <h1 className="font-display text-lg sm:text-xl font-extrabold text-slate-900 tracking-tight">
            Nemesis Command Center
          </h1>
          <p className="text-xs text-slate-500">
            Monitoring jaringan, trafik MikroTik, mode queue, dan kesehatan server secara real-time.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <div className="hidden sm:inline-flex items-center gap-1.5 h-9 px-3 rounded-xl bg-white border border-slate-200 text-xs text-slate-500 shadow-sm">
            <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
            <span>Auto 30s</span>
            {lastFetched && (
              <span className="text-slate-400 border-l border-slate-200 pl-1.5 tabular-nums">
                {lastFetched}
              </span>
            )}
          </div>
          <button
            type="button"
            onClick={() => fetchSummary(true)}
            disabled={refreshing}
            className="h-9 inline-flex items-center gap-1.5 px-3.5 rounded-xl bg-zinc-900 hover:bg-zinc-800 text-white text-xs sm:text-sm font-medium shadow-sm transition-colors disabled:opacity-60 cursor-pointer"
          >
            <RefreshCw size={14} className={refreshing ? 'animate-spin' : ''} />
            <span>Refresh</span>
          </button>
        </div>
      </div>

      {/* Internet Down Alert Banner */}
      {s?.internet?.status === 'down' && (
        <div className="bg-rose-50 border border-rose-300 rounded-2xl px-4 py-3 flex items-center gap-3 shadow-sm">
          <div className="p-2 bg-rose-100 rounded-xl text-rose-600 shrink-0">
            <AlertTriangle size={18} />
          </div>
          <div className="min-w-0 flex-1">
            <h3 className="text-sm font-bold text-rose-900">Koneksi Internet / Uplink Terputus!</h3>
            <p className="text-xs text-rose-700">
              100% packet loss ke target publik ({s.internet.target || '8.8.8.8'}). Periksa uplink ISP atau modem gateway.
            </p>
          </div>
        </div>
      )}

      {/* ROW 1: 5 Compact KPI Cards */}
      <section className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2.5 sm:gap-3">
        <StatCard
          compact
          index={0}
          label="Total Devices"
          value={s?.total_devices ?? 0}
          icon={<Monitor size={19} />}
          accent="bg-indigo-50"
          iconColor="text-indigo-500"
          sub={s?.snmp_devices ? `${s.snmp_devices} SNMP aktif` : undefined}
          loading={loading}
          onClick={() => navigate('/devices')}
        />
        <StatCard
          compact
          index={1}
          label="Devices UP"
          value={s?.up_devices ?? 0}
          icon={<CheckCircle2 size={19} />}
          accent="bg-emerald-50"
          iconColor="text-emerald-500"
          sub="Reachable & aktif"
          loading={loading}
          onClick={() => navigate('/devices')}
        />
        <StatCard
          compact
          index={2}
          label="Devices DOWN"
          value={s?.down_devices ?? 0}
          icon={<XCircle size={19} />}
          accent="bg-rose-50"
          iconColor="text-rose-500"
          sub={s?.down_devices > 0 ? 'Butuh pemeriksaan' : 'Semua normal'}
          loading={loading}
          onClick={() => navigate('/devices')}
          className={!loading && (s?.down_devices ?? 0) > 0 ? 'border-rose-300 ring-1 ring-rose-100' : ''}
        />
        <StatCard
          compact
          index={3}
          label="Uptime (24 Jam)"
          value={`${s?.uptime_24h_percent ?? s?.uptime_percent ?? 0}%`}
          icon={<TrendingUp size={19} />}
          accent="bg-amber-50"
          iconColor="text-amber-500"
          sub={
            s?.scannable_devices
              ? `${s.up_devices}/${s.scannable_devices} online sekarang${s.unknown_devices ? ` · ${s.unknown_devices} unknown` : ''}`
              : 'Ketersediaan jaringan'
          }
          loading={loading}
        />
        <StatCard
          compact
          index={4}
          label="Internet / WAN"
          value={
            s?.internet?.status === 'up'
              ? 'ONLINE'
              : s?.internet?.status === 'down'
              ? 'OFFLINE'
              : 'CHECKING'
          }
          icon={<Globe size={19} />}
          accent={
            s?.internet?.status === 'up'
              ? 'bg-sky-50'
              : s?.internet?.status === 'down'
              ? 'bg-rose-50'
              : 'bg-slate-50'
          }
          iconColor={
            s?.internet?.status === 'up'
              ? 'text-sky-500'
              : s?.internet?.status === 'down'
              ? 'text-rose-500'
              : 'text-slate-400'
          }
          sub={
            s?.internet?.status === 'up'
              ? `${s.internet.latency_ms} ms (${s.internet.target})`
              : s?.internet?.status === 'down'
              ? '100% loss / RTO'
              : 'Menunggu scan'
          }
          loading={loading}
          className="col-span-2 sm:col-span-1"
        />
      </section>

      {/* ROW 2: Sleek Horizontal Queue Modes Quick-Switch Strip (zero empty vertical space) */}
      <DashboardQueueModesCard
        routers={routers}
        loading={loading}
        onModeApplied={() => fetchSummary(false)}
      />

      {/* ROW 3: MikroTik Traffic Chart (8 col) + Top 5 Busy Interfaces (4 col) */}
      <DashboardTrafficWidget
        routers={routers}
        topInterfacesMap={topInterfacesMap}
        loading={loading}
      />

      {/* ROW 4: Full-Width Kesehatan Server / VPS (2–3 columns per row, zero stretched whitespace) */}
      <section className="bg-white rounded-2xl border border-slate-200 shadow-sm p-4">
        <div className="flex items-center justify-between gap-2 mb-3">
          <div className="flex items-center gap-2 min-w-0">
            <div className="p-1.5 rounded-lg bg-sky-50 text-sky-600 shrink-0">
              <Server size={15} />
            </div>
            <div className="min-w-0">
              <h2 className="font-display font-bold text-slate-900 text-sm truncate">Kesehatan Server / VPS</h2>
              <p className="text-[11px] text-slate-400 truncate">CPU, RAM & Disk via SNMP</p>
            </div>
          </div>
          <span className="text-[11px] font-semibold text-slate-500 bg-slate-100 px-2 py-0.5 rounded-full shrink-0">
            {serverHealth.length} server
          </span>
        </div>

        {loading ? (
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
            {[1, 2, 3].map(i => <div key={i} className="h-24 bg-slate-100 rounded-xl animate-pulse" />)}
          </div>
        ) : serverHealth.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-6 text-center text-slate-400">
            <Server size={24} className="mb-1.5 text-slate-300" />
            <p className="text-xs font-medium text-slate-500">Belum ada perangkat Server / VPS</p>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
            {serverHealth.map(srv => {
              const cpuDetail = srv.cpu_cores
                ? `${srv.cpu_cores} Core`
                : (srv.status === 'up' ? 'Normal' : 'Offline')

              return (
                <Link
                  key={srv.device_id}
                  to={`/devices/${srv.device_id}`}
                  className="flex flex-col justify-between rounded-xl border border-slate-200 bg-slate-50/50 hover:bg-slate-50 hover:border-slate-300 p-3 transition-all"
                >
                  <div className="flex items-center justify-between gap-2 mb-2.5">
                    <div className="flex items-center gap-2 min-w-0">
                      <span className={`w-2 h-2 rounded-full shrink-0 ${
                        srv.status === 'up' ? 'bg-emerald-500' : 'bg-rose-500'
                      }`} />
                      <span className="text-xs font-bold text-slate-900 truncate" title={srv.name}>{srv.name}</span>
                      <span className="text-[11px] font-mono text-slate-400 truncate">
                        {srv.ip_address}
                      </span>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      {srv.uptime_human && (
                        <span className="text-[10px] text-slate-400 hidden sm:inline">
                          Up {srv.uptime_human}
                        </span>
                      )}
                      {srv.polled_at && (
                        <span className="text-[10px] text-slate-400 tabular-nums" title={`Update SNMP ${srv.polled_at} WIB (${srv.polled_human})`}>
                          {srv.polled_at} WIB
                        </span>
                      )}
                      <ArrowUpRight size={13} className="text-slate-400" />
                    </div>
                  </div>

                  {srv.has_metrics ? (
                    <div className="grid grid-cols-3 gap-1.5 sm:gap-2">
                      <CompactGauge
                        icon={<Cpu size={11} />}
                        label="CPU"
                        pct={srv.cpu_used_pct}
                        detail={cpuDetail}
                      />
                      <CompactGauge
                        icon={<MemoryStick size={11} />}
                        label="RAM"
                        pct={srv.mem_used_pct}
                        detail={formatMemShort(srv.mem_used_mb, srv.mem_total_mb)}
                      />
                      <CompactGauge
                        icon={<HardDrive size={11} />}
                        label="Disk"
                        pct={srv.disk_used_pct}
                        detail={srv.disk_total_gb ? `${srv.disk_used_gb}/${srv.disk_total_gb}G` : ''}
                      />
                    </div>
                  ) : (
                    <div className="flex items-center h-[52px] px-2.5 rounded-lg bg-white/70 border border-dashed border-slate-200 text-[11px] text-slate-400 italic">
                      Belum ada data SNMP untuk server ini.
                    </div>
                  )}
                </Link>
              )
            })}
          </div>
        )}
      </section>

      {/* ROW 5: Full-Width Watchlist & Top Latency (3 columns on desktop, zero dead space) */}
      <section className="bg-white rounded-2xl border border-slate-200 shadow-sm p-4">
        <div className="flex items-center justify-between gap-2 mb-3">
          <div className="flex items-center gap-2 min-w-0">
            <div className="p-1.5 rounded-lg bg-rose-50 text-rose-600 shrink-0">
              <Gauge size={15} />
            </div>
            <div className="min-w-0">
              <h2 className="font-display font-bold text-slate-900 text-sm truncate">Watchlist & Top Latency</h2>
              <p className="text-[11px] text-slate-400 truncate">Perangkat DOWN & ping tertinggi</p>
            </div>
          </div>
          {(s?.down_devices ?? 0) > 0 ? (
            <span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-rose-100 text-rose-700 shrink-0">
              {s.down_devices} DOWN
            </span>
          ) : (
            <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 shrink-0">
              Semua UP
            </span>
          )}
        </div>

        {loading ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
            {[1, 2, 3, 4, 5, 6].map(i => <div key={i} className="h-12 bg-slate-100 rounded-xl animate-pulse" />)}
          </div>
        ) : watchlist.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-6 text-center text-slate-400">
            <CheckCircle2 size={26} className="mb-1.5 text-emerald-400" />
            <p className="text-xs font-medium text-slate-600">Semua perangkat berjalan mulus</p>
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
            {watchlist.map(dev => {
              const isDown = dev.status === 'down'
              return (
                <Link
                  key={dev.id}
                  to={`/devices/${dev.id}`}
                  className={`flex items-center justify-between gap-2 px-3 py-2 rounded-xl border transition-all ${
                    isDown
                      ? 'bg-rose-50/80 border-rose-200 hover:bg-rose-50'
                      : 'bg-slate-50/60 border-slate-200/80 hover:bg-slate-50 hover:border-slate-300'
                  }`}
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <div className={`w-6 h-6 rounded-lg flex items-center justify-center shrink-0 ${
                      isDown ? 'bg-rose-100 text-rose-600' : 'bg-white border border-slate-200 text-slate-500'
                    }`}>
                      {isDown ? <WifiOff size={12} /> : <Activity size={12} />}
                    </div>
                    <div className="min-w-0">
                      <p className="text-xs font-bold text-slate-900 truncate" title={dev.name}>{dev.name}</p>
                      <p className="text-[10px] font-mono text-slate-400 truncate">
                        {dev.ip_address}
                        {isDown && dev.last_seen_human ? ` · ${dev.last_seen_human}` : ''}
                      </p>
                    </div>
                  </div>

                  {isDown ? (
                    <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-rose-600 text-white shrink-0">
                      DOWN
                    </span>
                  ) : (
                    <span className={`text-[11px] font-bold px-2 py-0.5 rounded-full border tabular-nums shrink-0 ${getLatencyBadge(dev.latency_ms)}`}>
                      {dev.latency_ms} ms
                    </span>
                  )}
                </Link>
              )
            })}
          </div>
        )}
      </section>

      {/* ROW 5: Unified Alerts & Config Activities (7 col) + Devices by Type & System Status (5 col) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-stretch">
        {/* LEFT (7 cols): Tabbed Alerts & Config Activity Feed */}
        <section className="lg:col-span-7 bg-white rounded-2xl border border-slate-200 shadow-sm p-4 flex flex-col">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
            <div className="inline-flex items-center h-9 bg-slate-100 p-1 rounded-xl border border-slate-200/80 gap-0.5 max-w-full overflow-x-auto no-scrollbar">
              <button
                type="button"
                onClick={() => setFeedTab('alerts')}
                className={`h-7 inline-flex items-center gap-1.5 px-3 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                  feedTab === 'alerts'
                    ? 'bg-zinc-900 text-white shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <Bell size={13} />
                <span>Alerts (24 Jam)</span>
                {recentAlerts.length > 0 && (
                  <span className={`text-[10px] font-bold px-1.5 py-0.5 rounded-full leading-none ${
                    feedTab === 'alerts' ? 'bg-rose-500 text-white' : 'bg-rose-100 text-rose-700'
                  }`}>
                    {recentAlerts.length}
                  </span>
                )}
              </button>
              <button
                type="button"
                onClick={() => setFeedTab('activities')}
                className={`h-7 inline-flex items-center gap-1.5 px-3 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                  feedTab === 'activities'
                    ? 'bg-zinc-900 text-white shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <History size={13} />
                <span>Aktivitas Config</span>
                {recentActivities.length > 0 && (
                  <span className={`text-[10px] font-bold px-1.5 py-0.5 rounded-full leading-none ${
                    feedTab === 'activities' ? 'bg-white/20 text-white' : 'bg-slate-200 text-slate-700'
                  }`}>
                    {recentActivities.length}
                  </span>
                )}
              </button>
            </div>
            <span className="text-[11px] text-slate-400">
              {feedTab === 'alerts' ? 'DOWN & Queue Overload' : 'Switch Mode & Edit Konfigurasi'}
            </span>
          </div>

          {loading ? (
            <div className="space-y-2">
              {[1, 2, 3, 4].map(i => <div key={i} className="h-11 bg-slate-100 rounded-xl animate-pulse" />)}
            </div>
          ) : feedTab === 'alerts' ? (
            recentAlerts.length === 0 ? (
              <div className="flex-1 flex flex-col items-center justify-center py-8 text-slate-400">
                <CheckCircle2 size={28} className="mb-1.5 text-emerald-400" />
                <p className="text-xs font-semibold text-slate-600">Semua aman — tidak ada alert dalam 24 jam terakhir.</p>
              </div>
            ) : (
              <ul className="space-y-1.5 max-h-[270px] overflow-y-auto pr-1">
                {recentAlerts.map((alert, i) => {
                  const content = (
                    <div className={`flex items-start gap-2.5 px-3 py-2 rounded-xl border transition-colors ${
                      alert.is_queue
                        ? 'bg-amber-50/70 border-amber-200 hover:bg-amber-50'
                        : 'bg-rose-50/80 border-rose-100 hover:bg-rose-50'
                    }`}>
                      {alert.is_queue ? (
                        <AlertTriangle size={14} className="text-amber-600 shrink-0 mt-0.5" />
                      ) : (
                        <XCircle size={14} className="text-rose-500 shrink-0 mt-0.5" />
                      )}
                      <div className="min-w-0 flex-1">
                        <p className="text-xs font-semibold text-slate-900 truncate flex items-center gap-1.5">
                          <span>{alert.device_name}</span>
                          {alert.ip_address && (
                            <span className="font-mono font-normal text-slate-500 text-[11px]">({alert.ip_address})</span>
                          )}
                          {alert.is_queue && (
                            <span className="text-[9px] font-bold px-1.5 py-0.5 rounded bg-amber-200 text-amber-800">
                              QUEUE
                            </span>
                          )}
                        </p>
                        <p className="text-[11px] text-slate-600 mt-0.5 line-clamp-1">{alert.message}</p>
                      </div>
                      <span className="text-[11px] text-slate-400 shrink-0 tabular-nums">{alert.time}</span>
                    </div>
                  )

                  return (
                    <li key={alert.id ?? i}>
                      {alert.device_id ? (
                        <Link to={`/devices/${alert.device_id}`} className="block">{content}</Link>
                      ) : content}
                    </li>
                  )
                })}
              </ul>
            )
          ) : recentActivities.length === 0 ? (
            <div className="flex-1 flex flex-col items-center justify-center py-8 text-slate-400">
              <Sliders size={24} className="mb-1.5 text-slate-300" />
              <p className="text-xs font-semibold text-slate-600">Belum ada riwayat perubahan konfigurasi.</p>
            </div>
          ) : (
            <ul className="space-y-1.5 max-h-[270px] overflow-y-auto pr-1">
              {recentActivities.map(act => {
                const tag = getActivityTag(act.action)
                const content = (
                  <div className="flex items-start gap-2.5 px-3 py-2 rounded-xl border border-slate-200/80 bg-slate-50/50 hover:bg-slate-50 hover:border-slate-300 transition-colors">
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span className={`text-[10px] font-bold px-1.5 py-0.5 rounded ${tag.cls}`}>
                          {tag.label}
                        </span>
                        <span className="text-xs font-semibold text-slate-900 truncate">{act.device_name}</span>
                        <span className="text-[11px] text-slate-400">· {act.user_name}</span>
                      </div>
                      <p className="text-[11px] text-slate-600 mt-0.5 line-clamp-1">{act.message}</p>
                    </div>
                    <span className="text-[11px] text-slate-400 shrink-0 tabular-nums">{act.time}</span>
                  </div>
                )

                return (
                  <li key={act.id}>
                    {act.device_id ? (
                      <Link to={`/devices/${act.device_id}`} className="block">{content}</Link>
                    ) : content}
                  </li>
                )
              })}
            </ul>
          )}
        </section>

        {/* RIGHT (5 cols): Compact Devices by Type + System Status */}
        <section className="lg:col-span-5 bg-white rounded-2xl border border-slate-200 shadow-sm p-4 flex flex-col justify-between gap-3">
          <div>
            <div className="flex items-center justify-between gap-2 mb-3">
              <div className="flex items-center gap-2">
                <div className="p-1.5 rounded-lg bg-blue-50 text-blue-600">
                  <Server size={15} />
                </div>
                <h2 className="font-display font-bold text-slate-900 text-sm">Devices by Type</h2>
              </div>
              <Link
                to="/devices"
                className="text-xs font-medium text-slate-500 hover:text-zinc-900 inline-flex items-center gap-0.5"
              >
                <span>Semua</span>
                <ArrowUpRight size={13} />
              </Link>
            </div>

            {loading ? (
              <div className="grid grid-cols-2 gap-2">
                {[1, 2, 3, 4].map(i => <div key={i} className="h-12 bg-slate-100 rounded-xl animate-pulse" />)}
              </div>
            ) : devicesByType.length === 0 ? (
              <p className="text-xs text-slate-400 py-4 text-center">Belum ada perangkat terdaftar.</p>
            ) : (
              <div className="grid grid-cols-2 gap-2 max-h-[200px] overflow-y-auto pr-0.5">
                {devicesByType.map((item, idx) => {
                  const colors = [
                    { bg: 'bg-blue-50', text: 'text-blue-600' },
                    { bg: 'bg-emerald-50', text: 'text-emerald-600' },
                    { bg: 'bg-purple-50', text: 'text-purple-600' },
                    { bg: 'bg-amber-50', text: 'text-amber-600' },
                    { bg: 'bg-rose-50', text: 'text-rose-600' },
                    { bg: 'bg-cyan-50', text: 'text-cyan-600' },
                  ]
                  const color = colors[idx % colors.length]

                  return (
                    <Link
                      key={item.type}
                      to="/devices"
                      className="group flex items-center gap-2.5 px-2.5 py-2 rounded-xl border border-slate-200 bg-slate-50/40 hover:bg-white hover:border-slate-300 transition-all"
                    >
                      <div className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-lg ${color.bg}`}>
                        {item.icon_svg ? (
                          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className={color.text}>
                            <g dangerouslySetInnerHTML={{ __html: item.icon_svg }} />
                          </svg>
                        ) : (
                          <Server size={14} className={color.text} />
                        )}
                      </div>
                      <div className="min-w-0 flex-1">
                        <p className="text-xs font-bold text-slate-700 truncate group-hover:text-zinc-900" title={item.label}>
                          {item.label}
                        </p>
                        {item.down_count > 0 && (
                          <span className="text-[10px] font-semibold text-rose-600">
                            {item.down_count} down
                          </span>
                        )}
                      </div>
                      <span className="font-display text-base font-black text-slate-800 tabular-nums shrink-0">
                        {item.count}
                      </span>
                    </Link>
                  )
                })}
              </div>
            )}
          </div>

          {/* Sleek 1-row System Status Strip */}
          <div className="border-t border-slate-100 pt-2.5 flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-[11px] text-slate-500">
            <span className="inline-flex items-center gap-1.5">
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
              <strong className="text-slate-700">Go Worker</strong> Active
            </span>
            <span className="inline-flex items-center gap-1">
              <Clock size={11} className="text-slate-400" />
              <span>Scan: <strong className="text-slate-700">{s?.last_scan_at ? timeAgo(s.last_scan_at) : 'Never'}</strong></span>
            </span>
            <span>
              SNMP: <strong className="text-slate-700">{loading ? '…' : s?.snmp_devices ?? 0}</strong>
            </span>
          </div>
        </section>
      </div>
    </motion.div>
  )
}
