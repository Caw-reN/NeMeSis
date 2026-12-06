import { useEffect, useState, useMemo } from 'react'
import { motion } from 'framer-motion'
import {
  Plus,
  Pencil,
  Trash2,
  RefreshCw,
  Server,
  Wifi,
  AlertCircle,
  CheckCircle2,
  Search,
  X,
  LayoutGrid,
  List,
  MapPin,
  Radio,
  ArrowUpRight,
} from 'lucide-react'
import { useNavigate } from 'react-router-dom'
import StatCard       from '../components/ui/StatCard'
import StatusBadge    from '../components/ui/StatusBadge'
import DeviceTypeIcon from '../components/ui/DeviceTypeIcon'
import Modal          from '../components/ui/Modal'
import DeviceModal    from '../components/ui/DeviceModal'
import { devicesService } from '../services/devices.service'
import { useAuth }        from '../context/AuthContext'
import { toast }          from '../utils/toast'
import { formatLatency, timeAgo, vendorLabel, typeLabel } from '../utils/helpers'

const TYPE_ORDER = ['router', 'switch', 'firewall', 'server', 'ap', 'other']

function getLatencyBadge(status, ms) {
  if (status === 'down') {
    return { text: 'DOWN', cls: 'bg-rose-600 text-white border-rose-600' }
  }
  if (status === 'unknown' || ms === null || ms === undefined) {
    return { text: status === 'up' ? 'UP' : 'Unknown', cls: 'bg-slate-100 text-slate-500 border-slate-200' }
  }
  const val = Number(ms)
  if (val >= 150) return { text: `${val.toFixed(1)} ms`, cls: 'bg-rose-50 text-rose-700 border-rose-200' }
  if (val >= 50)  return { text: `${val.toFixed(1)} ms`, cls: 'bg-amber-50 text-amber-700 border-amber-200' }
  return { text: `${val.toFixed(1)} ms`, cls: 'bg-emerald-50 text-emerald-700 border-emerald-200' }
}

function getStatusDot(status) {
  if (status === 'up')   return 'bg-emerald-500'
  if (status === 'down') return 'bg-rose-500'
  return 'bg-slate-300'
}

function formatGroupTitle(type, sampleDevice) {
  if (sampleDevice?.device_type?.label) return sampleDevice.device_type.label
  const base = typeLabel(type)
  return base.replace(/_/g, ' ')
}

export default function DevicesPage() {
  const navigate = useNavigate()
  const { can }  = useAuth()
  const canManageDevices = can('devices.manage')

  const [devices, setDevices]           = useState([])
  const [loading, setLoading]           = useState(true)
  const [refreshing, setRefreshing]     = useState(false)
  const [modalOpen, setModalOpen]       = useState(false)
  const [deleteTarget, setDeleteTarget] = useState(null)
  const [editTarget, setEditTarget]     = useState(null)

  const [roleFilter, setRoleFilter]     = useState('all')     // 'all' | 'infrastructure' | 'access_points'
  const [statusFilter, setStatusFilter] = useState('all')     // 'all' | 'up' | 'down'
  const [viewMode, setViewMode]         = useState('grouped') // 'grouped' | 'table'
  const [search, setSearch]             = useState('')

  const fetchDevices = (isManual = false) => {
    if (isManual) setRefreshing(true)
    else setLoading(true)
    devicesService.getAll({ per_page: 500 })
      .then(d => setDevices(d.data ?? []))
      .finally(() => {
        setLoading(false)
        setRefreshing(false)
      })
  }

  useEffect(() => {
    fetchDevices(false)
  }, [])

  // Metrics summary
  const metrics = useMemo(() => {
    const total          = devices.length
    const up             = devices.filter(d => d.status === 'up').length
    const down           = devices.filter(d => d.status === 'down').length
    const infrastructure = devices.filter(d => d.device_role === 'infrastructure').length
    const accessPoints   = devices.filter(d => d.device_role === 'end_user' || d.type === 'ap').length
    const snmp           = devices.filter(d => d.snmp_enabled).length
    return { total, up, down, infrastructure, accessPoints, snmp }
  }, [devices])

  // Filtered devices
  const filteredDevices = useMemo(() => {
    let result = devices

    if (roleFilter === 'infrastructure') {
      result = result.filter(d => d.device_role === 'infrastructure')
    } else if (roleFilter === 'access_points') {
      result = result.filter(d => d.device_role === 'end_user' || d.type === 'ap')
    }

    if (statusFilter === 'up') {
      result = result.filter(d => d.status === 'up')
    } else if (statusFilter === 'down') {
      result = result.filter(d => d.status === 'down')
    }

    if (search.trim()) {
      const s = search.trim().toLowerCase()
      result = result.filter(d =>
        (d.name && d.name.toLowerCase().includes(s)) ||
        (d.ip_address && d.ip_address.toLowerCase().includes(s)) ||
        (d.type && d.type.toLowerCase().includes(s)) ||
        (d.vendor && d.vendor.toLowerCase().includes(s)) ||
        (d.location && d.location.toLowerCase().includes(s))
      )
    }

    // Put DOWN devices first within results for instant NOC visibility
    return [...result].sort((a, b) => {
      const rank = (st) => (st === 'down' ? 0 : st === 'up' ? 1 : 2)
      const diff = rank(a.status) - rank(b.status)
      if (diff !== 0) return diff
      return (a.name || '').localeCompare(b.name || '', undefined, { numeric: true, sensitivity: 'base' })
    })
  }, [devices, roleFilter, statusFilter, search])

  // Group filtered devices by type
  const groupedDevices = useMemo(() => {
    const groups = {}
    filteredDevices.forEach(d => {
      const t = d.type || 'other'
      if (!groups[t]) groups[t] = []
      groups[t].push(d)
    })

    return Object.keys(groups)
      .sort((a, b) => {
        const idxA = TYPE_ORDER.indexOf(a)
        const idxB = TYPE_ORDER.indexOf(b)
        if (idxA !== -1 && idxB !== -1) return idxA - idxB
        if (idxA !== -1) return -1
        if (idxB !== -1) return 1
        return a.localeCompare(b)
      })
      .reduce((acc, key) => {
        acc[key] = groups[key]
        return acc
      }, {})
  }, [filteredDevices])

  const openAdd = () => {
    setEditTarget(null)
    setModalOpen(true)
  }

  const openEdit = (device) => {
    setEditTarget(device)
    setModalOpen(true)
  }

  const handleDelete = async () => {
    if (!deleteTarget) return
    try {
      await devicesService.remove(deleteTarget.id)
      toast.success(`Perangkat "${deleteTarget.name}" berhasil dihapus.`)
      setDeleteTarget(null)
      fetchDevices(true)
    } catch {
      // handled by interceptor
    }
  }

  const hasActiveFilter = roleFilter !== 'all' || statusFilter !== 'all' || search.trim() !== ''
  const resetFilters = () => {
    setRoleFilter('all')
    setStatusFilter('all')
    setSearch('')
  }

  return (
    <motion.div
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.2 }}
      className="space-y-4"
    >
      {/* Compact Header */}
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <div className="min-w-0">
          <h1 className="font-display text-lg sm:text-xl font-extrabold text-slate-900 tracking-tight">
            Manajemen Perangkat
          </h1>
          <p className="text-xs text-slate-500">
            Pantau status, latency, dan kelola seluruh perangkat infrastruktur jaringan Anda.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => fetchDevices(true)}
            disabled={refreshing}
            className="h-9 inline-flex items-center gap-1.5 px-3.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs sm:text-sm font-medium shadow-sm transition cursor-pointer disabled:opacity-60"
          >
            <RefreshCw size={14} className={refreshing || loading ? 'animate-spin' : ''} />
            <span>Refresh</span>
          </button>
          {canManageDevices && (
            <button
              type="button"
              onClick={openAdd}
              className="h-9 inline-flex items-center gap-1.5 px-3.5 sm:px-4 rounded-xl bg-zinc-900 hover:bg-zinc-800 text-white text-xs sm:text-sm font-medium shadow-sm transition cursor-pointer"
            >
              <Plus size={15} />
              <span>Tambah<span className="hidden sm:inline"> Perangkat</span></span>
            </button>
          )}
        </div>
      </div>

      {/* Row 1: 4 Compact Clickable KPI Cards (matches Dashboard StatCard style) */}
      <section className="grid grid-cols-2 lg:grid-cols-4 gap-2.5 sm:gap-3">
        <StatCard
          compact
          index={0}
          label="Total Perangkat"
          value={metrics.total}
          icon={<Server size={19} />}
          accent="bg-indigo-50"
          iconColor="text-indigo-500"
          sub={metrics.snmp > 0 ? `${metrics.snmp} SNMP aktif` : 'Terdaftar di Nemesis'}
          loading={loading}
          onClick={resetFilters}
          className={!hasActiveFilter ? 'border-slate-300' : ''}
        />
        <StatCard
          compact
          index={1}
          label="Online (UP)"
          value={metrics.up}
          icon={<CheckCircle2 size={19} />}
          accent="bg-emerald-50"
          iconColor="text-emerald-500"
          sub="Klik untuk filter UP"
          loading={loading}
          onClick={() => setStatusFilter(s => (s === 'up' ? 'all' : 'up'))}
          className={statusFilter === 'up' ? 'border-emerald-400 ring-1 ring-emerald-200' : ''}
        />
        <StatCard
          compact
          index={2}
          label="Offline (DOWN)"
          value={metrics.down}
          icon={<AlertCircle size={19} />}
          accent="bg-rose-50"
          iconColor="text-rose-500"
          sub={metrics.down > 0 ? 'Klik untuk filter DOWN' : 'Semua perangkat normal'}
          loading={loading}
          onClick={() => setStatusFilter(s => (s === 'down' ? 'all' : 'down'))}
          className={
            statusFilter === 'down'
              ? 'border-rose-500 ring-1 ring-rose-200'
              : !loading && metrics.down > 0
              ? 'border-rose-300 ring-1 ring-rose-100'
              : ''
          }
        />
        <StatCard
          compact
          index={3}
          label="Infra & Access Point"
          value={`${metrics.infrastructure} / ${metrics.accessPoints}`}
          icon={<Wifi size={19} />}
          accent="bg-sky-50"
          iconColor="text-sky-500"
          sub={`${metrics.infrastructure} infra · ${metrics.accessPoints} AP`}
          loading={loading}
          onClick={() => setRoleFilter(r => (r === 'infrastructure' ? 'access_points' : r === 'access_points' ? 'all' : 'infrastructure'))}
        />
      </section>

      {/* Row 2: Unified Compact Filter & View Toolbar (all h-9) */}
      <section className="bg-white rounded-2xl border border-slate-200 shadow-sm p-2.5 sm:p-3 flex flex-col lg:flex-row lg:items-center justify-between gap-2.5">
        <div className="flex flex-wrap items-center gap-2 min-w-0">
          {/* Role Segmented Pills */}
          <div className="inline-flex items-center h-9 bg-slate-100 p-1 rounded-xl border border-slate-200/80 gap-0.5 max-w-full overflow-x-auto no-scrollbar">
            {[
              { id: 'all',            label: 'Semua',          count: metrics.total },
              { id: 'infrastructure', label: 'Infrastructure', count: metrics.infrastructure },
              { id: 'access_points',  label: 'Access Points',  count: metrics.accessPoints },
            ].map(tab => {
              const active = roleFilter === tab.id
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setRoleFilter(tab.id)}
                  className={`h-7 inline-flex items-center gap-1.5 px-2.5 sm:px-3 rounded-lg text-xs font-semibold transition-all cursor-pointer whitespace-nowrap shrink-0 ${
                    active
                      ? 'bg-zinc-900 text-white shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <span>{tab.label}</span>
                  <span className={`text-[10px] font-bold px-1.5 py-0.5 rounded-full leading-none tabular-nums ${
                    active ? 'bg-white/20 text-white' : 'bg-slate-200/90 text-slate-600'
                  }`}>
                    {tab.count}
                  </span>
                </button>
              )
            })}
          </div>

          {/* Status Segmented Pills */}
          <div className="inline-flex items-center h-9 bg-slate-100 p-1 rounded-xl border border-slate-200/80 gap-0.5 max-w-full overflow-x-auto no-scrollbar">
            {[
              { id: 'all',  label: 'Semua' },
              { id: 'up',   label: 'UP',   dot: 'bg-emerald-500' },
              { id: 'down', label: 'DOWN', dot: 'bg-rose-500' },
            ].map(st => {
              const active = statusFilter === st.id
              return (
                <button
                  key={st.id}
                  type="button"
                  onClick={() => setStatusFilter(st.id)}
                  className={`h-7 inline-flex items-center gap-1.5 px-2.5 rounded-lg text-xs font-semibold transition-all cursor-pointer whitespace-nowrap shrink-0 ${
                    active
                      ? 'bg-zinc-900 text-white shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {st.dot && <span className={`w-1.5 h-1.5 rounded-full ${st.dot}`} />}
                  <span>{st.label}</span>
                </button>
              )
            })}
          </div>
        </div>

        <div className="flex items-center gap-2 w-full lg:w-auto justify-end">
          {/* Search Input */}
          <div className="relative flex-1 lg:w-60 min-w-0">
            <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              placeholder="Cari nama, IP, vendor, lokasi..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="w-full h-9 pl-8 pr-8 text-xs bg-slate-50 border border-slate-200 rounded-xl text-slate-800 placeholder:text-slate-400 focus:outline-none focus:border-zinc-400 focus:bg-white transition"
            />
            {search && (
              <button
                type="button"
                onClick={() => setSearch('')}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
              >
                <X size={13} />
              </button>
            )}
          </div>

          {/* View Mode Toggle (Grouped vs Table) */}
          <div className="inline-flex items-center h-9 bg-slate-100 p-1 rounded-xl border border-slate-200/80 gap-0.5 shrink-0">
            <button
              type="button"
              onClick={() => setViewMode('grouped')}
              title="Tampilan per Tipe Perangkat"
              className={`h-7 px-2.5 rounded-lg inline-flex items-center gap-1 text-xs font-semibold transition cursor-pointer ${
                viewMode === 'grouped'
                  ? 'bg-zinc-900 text-white shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <LayoutGrid size={13} />
              <span className="hidden md:inline">Per Tipe</span>
            </button>
            <button
              type="button"
              onClick={() => setViewMode('table')}
              title="Tampilan Tabel Ringkas"
              className={`h-7 px-2.5 rounded-lg inline-flex items-center gap-1 text-xs font-semibold transition cursor-pointer ${
                viewMode === 'table'
                  ? 'bg-zinc-900 text-white shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <List size={13} />
              <span className="hidden md:inline">Tabel</span>
            </button>
          </div>
        </div>
      </section>

      {/* Row 3: Devices List (3-Col Compact Masonry OR Unified Compact Table) */}
      {loading ? (
        <div className="columns-1 md:columns-2 xl:columns-3 gap-3.5 space-y-3.5">
          {[1, 2, 3, 4, 5, 6].map(i => (
            <div key={i} className="break-inside-avoid bg-white rounded-2xl border border-slate-200 p-3.5 space-y-2 animate-pulse">
              <div className="h-4 w-32 bg-slate-100 rounded" />
              <div className="h-10 bg-slate-50 rounded-xl" />
              <div className="h-10 bg-slate-50 rounded-xl" />
            </div>
          ))}
        </div>
      ) : filteredDevices.length === 0 ? (
        <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-12 text-center">
          <Server size={28} className="mx-auto text-slate-300 mb-2" />
          <p className="text-sm font-semibold text-slate-700">Tidak ada perangkat yang cocok</p>
          <p className="text-xs text-slate-400 mt-0.5">
            {hasActiveFilter ? 'Coba ubah kata kunci atau reset filter yang aktif.' : 'Mulai dengan menambahkan perangkat pertama Anda.'}
          </p>
          {hasActiveFilter && (
            <button
              type="button"
              onClick={resetFilters}
              className="mt-3 h-9 px-4 rounded-xl bg-zinc-900 hover:bg-zinc-800 text-white text-xs font-medium transition cursor-pointer"
            >
              Reset Filter
            </button>
          )}
        </div>
      ) : viewMode === 'grouped' ? (
        /* 3-COLUMN COMPACT MASONRY VIEW — zero dead horizontal/vertical whitespace */
        <div className="columns-1 md:columns-2 xl:columns-3 gap-3.5 space-y-3.5">
          {Object.entries(groupedDevices).map(([type, groupList]) => {
            const upCount   = groupList.filter(d => d.status === 'up').length
            const downCount = groupList.filter(d => d.status === 'down').length
            const groupTitle = formatGroupTitle(type, groupList[0])

            return (
              <section
                key={type}
                className="break-inside-avoid bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden"
              >
                {/* Compact Group Header */}
                <div className="px-3.5 py-2.5 border-b border-slate-200 bg-slate-100/90 flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <div className="w-6 h-6 rounded-lg bg-white border border-slate-200 flex items-center justify-center shrink-0">
                      <DeviceTypeIcon type={type} size={13} className="text-slate-700" />
                    </div>
                    <h3 className="font-display font-bold text-slate-900 text-xs sm:text-sm capitalize truncate">
                      {groupTitle}
                    </h3>
                    <span className="text-[10px] font-bold px-1.5 py-0.5 rounded-full bg-zinc-900 text-white tabular-nums leading-none">
                      {groupList.length}
                    </span>
                  </div>

                  <div className="flex items-center gap-1 text-[10px] shrink-0">
                    {upCount > 0 && (
                      <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200 font-semibold tabular-nums leading-none">
                        <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
                        {upCount} UP
                      </span>
                    )}
                    {downCount > 0 && (
                      <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full bg-rose-50 text-rose-700 border border-rose-200 font-bold tabular-nums leading-none">
                        <span className="w-1.5 h-1.5 rounded-full bg-rose-500" />
                        {downCount} DOWN
                      </span>
                    )}
                  </div>
                </div>

                {/* Dense Device Rows */}
                <div className="divide-y divide-slate-100">
                  {groupList.map(dev => {
                    const lat = getLatencyBadge(dev.status, dev.latency_ms)
                    const isDown = dev.status === 'down'

                    return (
                      <div
                        key={dev.id}
                        onClick={() => navigate(`/devices/${dev.id}`)}
                        className={`group px-3 py-2 flex items-center justify-between gap-2 transition-colors cursor-pointer ${
                          isDown ? 'bg-rose-50/45 hover:bg-rose-50/85' : 'hover:bg-slate-50/90'
                        }`}
                      >
                        {/* Left: Status dot + Name + Vendor/SNMP + IP/Location */}
                        <div className="flex items-center gap-2 min-w-0 flex-1">
                          <span className={`w-2 h-2 rounded-full shrink-0 ${getStatusDot(dev.status)}`} />
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-1.5">
                              <span className="text-xs font-bold text-slate-900 truncate" title={dev.name}>
                                {dev.name}
                              </span>
                              {dev.vendor && dev.vendor !== 'generic' && (
                                <span className="text-[9px] font-semibold px-1.5 py-0.5 rounded bg-slate-100 text-slate-600 border border-slate-200/70 leading-none shrink-0">
                                  {vendorLabel(dev.vendor)}
                                </span>
                              )}
                              {dev.snmp_enabled && (
                                <span
                                  title="SNMP Monitoring Aktif"
                                  className="inline-flex items-center gap-0.5 text-[9px] font-semibold px-1 py-0.5 rounded bg-sky-50 text-sky-700 border border-sky-200/70 leading-none shrink-0"
                                >
                                  <Radio size={8} />
                                  SNMP
                                </span>
                              )}
                            </div>

                            <div className="flex items-center gap-1.5 text-[10px] text-slate-400 mt-0.5 truncate">
                              <span className="font-mono text-slate-500">{dev.ip_address || 'No IP'}</span>
                              {dev.location && (
                                <span className="inline-flex items-center gap-0.5 truncate">
                                  <span>·</span>
                                  <MapPin size={9} className="shrink-0" />
                                  <span className="truncate">{dev.location}</span>
                                </span>
                              )}
                            </div>
                          </div>
                        </div>

                        {/* Right: Latency pill + Last Seen + Compact Actions */}
                        <div className="flex items-center gap-1.5 shrink-0">
                          <div className="text-right">
                            <span className={`inline-block text-[10px] font-bold px-2 py-0.5 rounded-full border tabular-nums leading-tight ${lat.cls}`}>
                              {lat.text}
                            </span>
                            <p className="text-[9px] text-slate-400 mt-0.5 tabular-nums leading-none">
                              {timeAgo(dev.last_seen_at)}
                            </p>
                          </div>

                          {canManageDevices ? (
                            <div className="flex items-center gap-0.5 pl-1 border-l border-slate-100">
                              <button
                                type="button"
                                onClick={(e) => { e.stopPropagation(); openEdit(dev) }}
                                title="Edit Perangkat"
                                className="p-1 rounded-md text-slate-400 hover:bg-slate-200/70 hover:text-zinc-900 transition cursor-pointer"
                              >
                                <Pencil size={12} />
                              </button>
                              <button
                                type="button"
                                onClick={(e) => { e.stopPropagation(); setDeleteTarget(dev) }}
                                title="Hapus Perangkat"
                                className="p-1 rounded-md text-slate-400 hover:bg-rose-100 hover:text-rose-600 transition cursor-pointer"
                              >
                                <Trash2 size={12} />
                              </button>
                            </div>
                          ) : (
                            <ArrowUpRight size={13} className="text-slate-300 group-hover:text-slate-600 transition" />
                          )}
                        </div>
                      </div>
                    )
                  })}
                </div>
              </section>
            )
          })}
        </div>
      ) : (
        /* UNIFIED COMPACT TABLE VIEW */
        <section className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-100/90 text-[11px] font-bold uppercase tracking-wider text-slate-600">
                  <th className="py-2.5 px-4">Perangkat</th>
                  <th className="py-2.5 px-3">Tipe & Vendor</th>
                  <th className="py-2.5 px-3">Lokasi</th>
                  <th className="py-2.5 px-3">Status</th>
                  <th className="py-2.5 px-3">Latency</th>
                  <th className="py-2.5 px-3">Last Seen</th>
                  {canManageDevices && <th className="py-2.5 px-4 text-right w-20">Aksi</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                {filteredDevices.map(dev => {
                  const isDown = dev.status === 'down'
                  return (
                    <tr
                      key={dev.id}
                      onClick={() => navigate(`/devices/${dev.id}`)}
                      className={`transition-colors cursor-pointer ${
                        isDown ? 'bg-rose-50/40 hover:bg-rose-50/80' : 'hover:bg-slate-50/80'
                      }`}
                    >
                      <td className="py-2.5 px-4">
                        <div className="flex items-center gap-2.5">
                          <div className="w-7 h-7 rounded-lg bg-slate-100 flex items-center justify-center shrink-0">
                            <DeviceTypeIcon type={dev.type} size={14} className="text-slate-600" />
                          </div>
                          <div className="min-w-0">
                            <p className="font-bold text-slate-900 truncate">{dev.name}</p>
                            <p className="text-[11px] font-mono text-slate-400">{dev.ip_address || 'No IP'}</p>
                          </div>
                        </div>
                      </td>
                      <td className="py-2.5 px-3">
                        <p className="font-semibold text-slate-700 capitalize">{typeLabel(dev.type)}</p>
                        <p className="text-[11px] text-slate-400">{vendorLabel(dev.vendor)}</p>
                      </td>
                      <td className="py-2.5 px-3 text-slate-500">
                        {dev.location || <span className="text-slate-300">—</span>}
                      </td>
                      <td className="py-2.5 px-3">
                        <StatusBadge status={dev.status} />
                      </td>
                      <td className="py-2.5 px-3 font-mono font-semibold text-slate-700 tabular-nums">
                        {formatLatency(dev.latency_ms)}
                      </td>
                      <td className="py-2.5 px-3 text-slate-500 tabular-nums">
                        {timeAgo(dev.last_seen_at)}
                      </td>
                      {canManageDevices && (
                        <td className="py-2.5 px-4 text-right">
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              onClick={(e) => { e.stopPropagation(); openEdit(dev) }}
                              className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-100 hover:text-zinc-900 transition cursor-pointer"
                              title="Edit"
                            >
                              <Pencil size={13} />
                            </button>
                            <button
                              type="button"
                              onClick={(e) => { e.stopPropagation(); setDeleteTarget(dev) }}
                              className="p-1.5 rounded-lg text-slate-400 hover:bg-rose-50 hover:text-rose-600 transition cursor-pointer"
                              title="Hapus"
                            >
                              <Trash2 size={13} />
                            </button>
                          </div>
                        </td>
                      )}
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* Add / Edit Modal */}
      <DeviceModal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        editTarget={editTarget}
        onSuccess={() => fetchDevices(true)}
      />

      {/* Delete Confirm Modal */}
      <Modal open={!!deleteTarget} onOpenChange={() => setDeleteTarget(null)} title="Hapus Perangkat?" maxWidth="max-w-sm">
        <p className="text-sm text-slate-500 mb-5">
          Yakin ingin menghapus <strong className="text-slate-900">{deleteTarget?.name}</strong>?
          Riwayat log dan link topologi perangkat ini juga akan terhapus.
        </p>
        <div className="flex gap-2.5">
          <button
            type="button"
            onClick={() => setDeleteTarget(null)}
            className="flex-1 py-2 rounded-xl border border-slate-200 bg-white text-sm font-medium text-slate-600 hover:bg-slate-50 transition cursor-pointer"
          >
            Batal
          </button>
          <button
            type="button"
            onClick={handleDelete}
            className="flex-1 py-2 rounded-xl bg-rose-600 text-white text-sm font-semibold hover:bg-rose-700 shadow-sm transition cursor-pointer"
          >
            Hapus
          </button>
        </div>
      </Modal>
    </motion.div>
  )
}
