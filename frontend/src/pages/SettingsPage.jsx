import { useState, useEffect, useMemo } from 'react'
import { Plus, Trash2, Upload, Edit2, Settings as SettingsIcon, Users, Shield, Lock } from 'lucide-react'
import api from '../services/api'
import { toast } from '../utils/toast'
import { useAuth } from '../context/AuthContext'
import Spinner from '../components/ui/Spinner'
import Modal from '../components/ui/Modal'
import UsersManagementTab from '../components/settings/UsersManagementTab'
import RolesManagementTab from '../components/settings/RolesManagementTab'

export default function SettingsPage() {
  const { can } = useAuth()
  const canManageSettings = can('settings.manage')
  const canManageUsers    = can('users.manage')

  const availableTabs = useMemo(() => {
    const list = []
    if (canManageSettings) {
      list.push({ id: 'general', label: 'Pengaturan Umum', icon: SettingsIcon })
    }
    if (canManageUsers) {
      list.push({ id: 'users', label: 'Manajemen User', icon: Users })
      list.push({ id: 'roles', label: 'Role & Izin', icon: Shield })
    }
    return list
  }, [canManageSettings, canManageUsers])

  const [activeTab, setActiveTab] = useState(() =>
    canManageSettings ? 'general' : (canManageUsers ? 'users' : 'none')
  )
  const [rolesVersion, setRolesVersion] = useState(0)

  // Keep activeTab valid when permissions finish loading
  useEffect(() => {
    if (availableTabs.length > 0 && !availableTabs.some(t => t.id === activeTab)) {
      setActiveTab(availableTabs[0].id)
    }
  }, [availableTabs, activeTab])

  // General Settings State
  const [types, setTypes] = useState([])
  const [loading, setLoading] = useState(true)
  const [isModalOpen, setIsModalOpen] = useState(false)
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [editTarget, setEditTarget] = useState(null)

  const [name, setName] = useState('')
  const [label, setLabel] = useState('')
  const [file, setFile] = useState(null)

  const [telegramToken, setTelegramToken] = useState('')
  const [telegramChatId, setTelegramChatId] = useState('')
  const [queueThreshold, setQueueThreshold] = useState('90')
  const [internetTargets, setInternetTargets] = useState('8.8.8.8, 1.1.1.1')
  const [isSavingTelegram, setIsSavingTelegram] = useState(false)

  useEffect(() => {
    if (!canManageSettings) return
    fetchTypes()
    fetchSettings()
  }, [canManageSettings])

  const fetchSettings = async () => {
    try {
      const res = await api.get('/api/settings')
      setTelegramToken(res.data.telegram_bot_token || '')
      setTelegramChatId(res.data.telegram_chat_id || '')
      setQueueThreshold(res.data.mikrotik_queue_threshold_percent || '90')
      setInternetTargets(res.data.internet_ping_targets || '8.8.8.8, 1.1.1.1')
    } catch {
      toast.error('Gagal mengambil pengaturan.')
    }
  }

  const saveTelegramSettings = async (e) => {
    e.preventDefault()
    setIsSavingTelegram(true)
    try {
      await api.post('/api/settings', {
        telegram_bot_token: telegramToken,
        telegram_chat_id: telegramChatId,
        mikrotik_queue_threshold_percent: queueThreshold,
        internet_ping_targets: internetTargets,
      })
      toast.success('Pengaturan berhasil disimpan')
    } catch {
      toast.error('Gagal menyimpan pengaturan')
    } finally {
      setIsSavingTelegram(false)
    }
  }

  const fetchTypes = async () => {
    try {
      setLoading(true)
      const res = await api.get('/api/device_types')
      setTypes(res.data)
    } catch {
      toast.error('Gagal mengambil tipe perangkat.')
    } finally {
      setLoading(false)
    }
  }

  const handleDelete = async (type) => {
    if (!type.is_custom) return
    if (!window.confirm(`Hapus tipe perangkat ${type.label}?`)) return

    try {
      await api.delete(`/api/device_types/${type.name}`)
      toast.success('Tipe perangkat berhasil dihapus.')
      fetchTypes()
    } catch (err) {
      const msg = err.response?.data?.error || 'Gagal menghapus tipe perangkat.'
      toast.error(msg)
    }
  }

  const openEditModal = (type) => {
    setEditTarget(type)
    setName(type.name)
    setLabel(type.label)
    setFile(null)
    setIsModalOpen(true)
  }

  const openAddModal = () => {
    setEditTarget(null)
    setName('')
    setLabel('')
    setFile(null)
    setIsModalOpen(true)
  }

  const handleSubmit = async (e) => {
    e.preventDefault()
    if (!name || !label) return
    setIsSubmitting(true)

    try {
      const formData = new FormData()
      formData.append('name', name)
      formData.append('label', label)
      if (file) {
        formData.append('icon_file', file)
      }

      if (editTarget) {
        formData.append('_method', 'PUT')
        await api.post(`/api/device_types/${editTarget.name}`, formData, {
          headers: { 'Content-Type': 'multipart/form-data' },
        })
        toast.success('Tipe perangkat berhasil diperbarui.')
      } else {
        await api.post('/api/device_types', formData, {
          headers: { 'Content-Type': 'multipart/form-data' },
        })
        toast.success('Tipe perangkat berhasil ditambahkan.')
      }

      setIsModalOpen(false)
      fetchTypes()
    } catch (err) {
      const msg = err.response?.data?.message || err.response?.data?.error || 'Gagal menyimpan tipe perangkat.'
      toast.error(msg)
    } finally {
      setIsSubmitting(false)
    }
  }

  if (availableTabs.length === 0) {
    return (
      <div className="p-6 max-w-2xl mx-auto">
        <div className="bg-white rounded-2xl border border-slate-200 p-10 text-center shadow-sm">
          <div className="w-12 h-12 rounded-2xl bg-slate-100 text-slate-500 flex items-center justify-center mx-auto mb-3">
            <Lock size={22} />
          </div>
          <h2 className="text-lg font-bold text-slate-900">Akses Terbatas</h2>
          <p className="text-sm text-slate-500 mt-1">
            Role akun Anda tidak memiliki izin untuk membuka halaman Settings.
          </p>
        </div>
      </div>
    )
  }

  return (
    <div className="max-w-5xl mx-auto space-y-5">
      {/* Header + Segmented Tabs */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-xl sm:text-2xl font-extrabold text-slate-900 tracking-tight">
            Settings
          </h1>
          <p className="text-xs sm:text-sm text-slate-500 mt-0.5">
            Konfigurasi sistem, tipe perangkat, manajemen user, dan custom role.
          </p>
        </div>

        <div className="inline-flex items-center h-10 bg-white p-1 rounded-xl border border-slate-200 shadow-sm gap-1 w-full sm:w-auto overflow-x-auto no-scrollbar">
          {availableTabs.map((t) => {
            const Icon = t.icon
            const isActive = activeTab === t.id
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setActiveTab(t.id)}
                className={`h-8 inline-flex items-center justify-center gap-1.5 px-3 sm:px-3.5 rounded-lg text-xs font-semibold transition-all cursor-pointer whitespace-nowrap flex-1 sm:flex-initial ${
                  isActive
                    ? 'bg-zinc-900 text-white shadow-sm'
                    : 'text-slate-600 hover:text-slate-900 hover:bg-slate-50'
                }`}
              >
                <Icon size={14} className="shrink-0" />
                <span>{t.label}</span>
              </button>
            )
          })}
        </div>
      </div>

      {/* TAB 1: General Settings */}
      {activeTab === 'general' && canManageSettings && (
        <div className="space-y-5">
          {/* Telegram & Alert Settings */}
          <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-4 sm:p-6">
            <h2 className="text-base font-bold text-slate-900 mb-1">
              Notifikasi Telegram & Parameter Monitoring
            </h2>
            <p className="text-xs text-slate-500 mb-5">
              Mengatur bot Telegram untuk alert gangguan & audit aktivitas user, ambang overload queue, dan target ping internet.
            </p>
            <form onSubmit={saveTelegramSettings} className="space-y-4 max-w-lg">
              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1">Bot Token</label>
                <input
                  type="text"
                  className="w-full bg-slate-50 border border-slate-200 rounded-xl px-4 py-2.5 text-sm outline-none focus:border-zinc-400 focus:bg-white transition"
                  placeholder="e.g., 123456789:AA... (dari @BotFather)"
                  value={telegramToken}
                  onChange={e => setTelegramToken(e.target.value)}
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1">Chat ID</label>
                <input
                  type="text"
                  className="w-full bg-slate-50 border border-slate-200 rounded-xl px-4 py-2.5 text-sm outline-none focus:border-zinc-400 focus:bg-white transition"
                  placeholder="e.g., -100123456789"
                  value={telegramChatId}
                  onChange={e => setTelegramChatId(e.target.value)}
                />
                <p className="text-xs text-slate-500 mt-1">Chat ID grup atau akun Anda yang akan menerima notifikasi & audit aktivitas.</p>
              </div>
              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1">Ambang Batas Overload Queue MikroTik (%)</label>
                <div className="flex items-center gap-2">
                  <input
                    type="number"
                    min="50"
                    max="100"
                    step="1"
                    className="w-32 bg-slate-50 border border-slate-200 rounded-xl px-4 py-2.5 text-sm outline-none focus:border-zinc-400 focus:bg-white transition font-mono"
                    placeholder="90"
                    value={queueThreshold}
                    onChange={e => setQueueThreshold(e.target.value)}
                  />
                  <span className="text-sm text-slate-500 font-medium">%</span>
                </div>
                <p className="text-xs text-slate-500 mt-1">
                  Pemicu alert otomatis ke Telegram jika trafik antrean MikroTik ≥ persentase ini dari Max Limit (default: 90%).
                </p>
              </div>
              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1">Target Ping Internet / WAN</label>
                <input
                  type="text"
                  className="w-full bg-slate-50 border border-slate-200 rounded-xl px-4 py-2.5 text-sm outline-none focus:border-zinc-400 focus:bg-white transition font-mono"
                  placeholder="8.8.8.8, 1.1.1.1"
                  value={internetTargets}
                  onChange={e => setInternetTargets(e.target.value)}
                />
                <p className="text-xs text-slate-500 mt-1">
                  IP publik untuk pengujian berkala koneksi internet server (pisahkan dengan koma, default: 8.8.8.8, 1.1.1.1).
                </p>
              </div>
              <button
                type="submit"
                disabled={isSavingTelegram}
                className="px-4 py-2 text-sm font-medium bg-zinc-900 text-white rounded-xl hover:bg-zinc-800 disabled:opacity-50 transition flex items-center gap-2 cursor-pointer"
              >
                {isSavingTelegram && <Spinner size="sm" />} Simpan Pengaturan
              </button>
            </form>
          </div>

          {/* Device Types */}
          <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden shadow-sm">
            <div className="p-5 border-b border-slate-200 flex justify-between items-center bg-slate-50/70">
              <div>
                <h2 className="text-base font-bold text-slate-900">Tipe Perangkat</h2>
                <p className="text-xs text-slate-500 mt-0.5">Kelola ikon dan kategori perangkat kustom Anda.</p>
              </div>
              <button
                onClick={openAddModal}
                className="h-9 flex items-center gap-1.5 bg-zinc-900 hover:bg-zinc-800 text-white px-4 rounded-xl text-sm font-medium transition cursor-pointer"
              >
                <Plus size={15} /> Tambah Tipe
              </button>
            </div>

            {loading ? (
              <div className="p-12 flex justify-center"><Spinner /></div>
            ) : (
              <div className="divide-y divide-slate-100">
                {types.map((type) => (
                  <div key={type.id} className="p-4 flex items-center justify-between hover:bg-slate-50/50 transition">
                    <div className="flex items-center gap-4">
                      <div className="w-11 h-11 bg-slate-100 rounded-xl flex items-center justify-center border border-slate-200">
                        <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="text-slate-600">
                          <g dangerouslySetInnerHTML={{ __html: type.icon_svg }} />
                        </svg>
                      </div>
                      <div>
                        <h3 className="font-semibold text-sm text-slate-900">{type.label}</h3>
                        <p className="text-xs text-slate-500 font-mono mt-0.5">{type.name}</p>
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      {!type.is_custom && (
                        <span className="px-2 py-0.5 bg-slate-100 text-slate-500 text-xs font-medium rounded-lg mr-1">Default</span>
                      )}
                      <button
                        onClick={() => openEditModal(type)}
                        className="p-2 text-slate-600 hover:bg-slate-100 rounded-lg transition cursor-pointer"
                        title="Edit Tipe"
                      >
                        <Edit2 size={15} />
                      </button>
                      {type.is_custom && (
                        <button
                          onClick={() => handleDelete(type)}
                          className="p-2 text-rose-500 hover:bg-rose-50 rounded-lg transition cursor-pointer"
                          title="Hapus Tipe"
                        >
                          <Trash2 size={15} />
                        </button>
                      )}
                    </div>
                  </div>
                ))}
                {types.length === 0 && (
                  <div className="p-8 text-center text-sm text-slate-500">Belum ada tipe perangkat.</div>
                )}
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 2: Users Management */}
      {activeTab === 'users' && canManageUsers && (
        <UsersManagementTab rolesVersion={rolesVersion} />
      )}

      {/* TAB 3: Roles & Permissions Matrix */}
      {activeTab === 'roles' && canManageUsers && (
        <RolesManagementTab onRolesChanged={() => setRolesVersion(v => v + 1)} />
      )}

      {/* Add / Edit Device Type Modal */}
      <Modal open={isModalOpen} onOpenChange={setIsModalOpen} title={editTarget ? 'Edit Tipe Perangkat' : 'Tambah Tipe Perangkat'}>
        <form onSubmit={handleSubmit} className="space-y-5 mt-4">
          <div>
            <label className="block text-sm font-medium text-slate-700 mb-1">Nama Internal (Tanpa Spasi)</label>
            <input
              required
              disabled={!!editTarget}
              type="text"
              className="w-full bg-slate-50 border border-slate-200 rounded-xl px-4 py-2.5 text-sm outline-none focus:border-zinc-400 focus:bg-white transition disabled:opacity-60 disabled:cursor-not-allowed"
              placeholder="e.g., custom_sensor"
              value={name}
              onChange={e => setName(e.target.value.toLowerCase().replace(/[^a-z0-9_]/g, ''))}
            />
          </div>
          <div>
            <label className="block text-sm font-medium text-slate-700 mb-1">Label Tampilan</label>
            <input
              required
              type="text"
              className="w-full bg-slate-50 border border-slate-200 rounded-xl px-4 py-2.5 text-sm outline-none focus:border-zinc-400 focus:bg-white transition"
              placeholder="e.g., Sensor Suhu"
              value={label}
              onChange={e => setLabel(e.target.value)}
            />
          </div>
          <div>
            <label className="block text-sm font-medium text-slate-700 mb-1">Ikon Tipe Perangkat (Opsional)</label>
            <div className="flex items-center gap-4 mt-1">
              <div className="flex-1">
                <label className="flex flex-col items-center justify-center w-full h-32 border-2 border-slate-300 border-dashed rounded-xl cursor-pointer bg-slate-50 hover:bg-slate-100 transition">
                  <div className="flex flex-col items-center justify-center pt-5 pb-6">
                    <Upload className="w-8 h-8 mb-3 text-slate-400" />
                    <p className="mb-2 text-sm text-slate-500 font-medium">
                      {file ? file.name : 'Klik untuk upload gambar'}
                    </p>
                    <p className="text-xs text-slate-400">SVG, PNG, JPG (Disarankan PNG dengan latar transparan)</p>
                  </div>
                  <input type="file" className="hidden" accept=".svg,.png,.jpg,.jpeg" onChange={(e) => setFile(e.target.files[0])} />
                </label>
              </div>
            </div>
          </div>

          <div className="pt-4 flex justify-end gap-3">
            <button
              type="button"
              onClick={() => setIsModalOpen(false)}
              className="px-4 py-2 text-sm font-medium text-slate-600 bg-white border border-slate-200 hover:bg-slate-50 rounded-xl transition cursor-pointer"
            >
              Batal
            </button>
            <button
              type="submit"
              disabled={isSubmitting || !name || !label}
              className="px-4 py-2 text-sm font-medium bg-zinc-900 text-white rounded-xl hover:bg-zinc-800 disabled:opacity-50 transition flex items-center gap-2 cursor-pointer"
            >
              {isSubmitting && <Spinner size="sm" />} Simpan
            </button>
          </div>
        </form>
      </Modal>
    </div>
  )
}
