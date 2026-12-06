import { useState, useEffect, useCallback, useMemo } from 'react'
import {
  Plus,
  Search,
  Edit2,
  Trash2,
  Power,
  Shield,
  UserCheck,
  UserX,
  Clock,
  Eye,
  EyeOff,
} from 'lucide-react'
import { rbacService, getRoleColor } from '../../services/rbac.service'
import { useAuth } from '../../context/AuthContext'
import Modal from '../ui/Modal'
import Spinner from '../ui/Spinner'
import { toast } from '../../utils/toast'

export default function UsersManagementTab({ rolesVersion = 0 }) {
  const { user: currentUser, refreshUser } = useAuth()

  const [users, setUsers]       = useState([])
  const [roles, setRoles]       = useState([])
  const [loading, setLoading]   = useState(true)
  const [search, setSearch]     = useState('')

  const [modalOpen, setModalOpen]   = useState(false)
  const [editTarget, setEditTarget] = useState(null)
  const [saving, setSaving]         = useState(false)
  const [showPwd, setShowPwd]       = useState(false)

  const [form, setForm] = useState({
    name: '',
    username: '',
    password: '',
    role_id: '',
    is_active: true,
  })

  const fetchAll = useCallback(async () => {
    setLoading(true)
    try {
      const [userList, roleRes] = await Promise.all([
        rbacService.listUsers(),
        rbacService.listRoles(),
      ])
      setUsers(userList)
      setRoles(roleRes.roles ?? [])
    } catch {
      toast.error('Gagal memuat daftar user & role.')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    fetchAll()
  }, [fetchAll, rolesVersion])

  const filteredUsers = useMemo(() => {
    const q = search.trim().toLowerCase()
    if (!q) return users
    return users.filter(u =>
      u.name.toLowerCase().includes(q) ||
      u.username.toLowerCase().includes(q) ||
      (u.role?.name || '').toLowerCase().includes(q)
    )
  }, [users, search])

  const openCreate = () => {
    const defaultRole = roles.find(r => r.slug === 'viewer') || roles[0]
    setEditTarget(null)
    setShowPwd(false)
    setForm({
      name: '',
      username: '',
      password: '',
      role_id: defaultRole ? String(defaultRole.id) : '',
      is_active: true,
    })
    setModalOpen(true)
  }

  const openEdit = (u) => {
    setEditTarget(u)
    setShowPwd(false)
    setForm({
      name: u.name,
      username: u.username,
      password: '',
      role_id: u.role_id ? String(u.role_id) : (roles[0] ? String(roles[0].id) : ''),
      is_active: !!u.is_active,
    })
    setModalOpen(true)
  }

  const handleSubmit = async (e) => {
    e.preventDefault()
    if (!form.name.trim() || !form.username.trim() || !form.role_id) return
    if (!editTarget && form.password.length < 6) {
      toast.error('Password minimal 6 karakter.')
      return
    }
    if (editTarget && form.password && form.password.length < 6) {
      toast.error('Password baru minimal 6 karakter.')
      return
    }

    setSaving(true)
    try {
      const payload = {
        name: form.name.trim(),
        username: form.username.trim().toLowerCase(),
        role_id: Number(form.role_id),
        is_active: !!form.is_active,
      }
      if (form.password) payload.password = form.password

      if (editTarget) {
        const res = await rbacService.updateUser(editTarget.id, payload)
        toast.success(res.message || 'User berhasil diperbarui.')
        if (editTarget.id === currentUser?.id) {
          refreshUser()
        }
      } else {
        const res = await rbacService.createUser(payload)
        toast.success(res.message || 'User baru berhasil dibuat.')
      }

      setModalOpen(false)
      fetchAll()
    } catch (err) {
      const msg = err?.response?.data?.message || 'Gagal menyimpan data user.'
      toast.error(msg)
    } finally {
      setSaving(false)
    }
  }

  const handleToggleActive = async (u) => {
    if (u.id === currentUser?.id) return
    const actionWord = u.is_active ? 'nonaktifkan' : 'aktifkan'
    if (!window.confirm(`Yakin ingin me-${actionWord} akun @${u.username}?`)) return

    try {
      const res = await rbacService.toggleUserActive(u.id)
      toast.success(res.message)
      fetchAll()
    } catch (err) {
      toast.error(err?.response?.data?.message || 'Gagal mengubah status akun.')
    }
  }

  const handleDelete = async (u) => {
    if (u.id === currentUser?.id) return
    if (!window.confirm(`Hapus permanen user "${u.name}" (@${u.username})? Riwayat log tetap tersimpan, namun akun tidak bisa dikembalikan.`)) return

    try {
      const res = await rbacService.deleteUser(u.id)
      toast.success(res.message || 'User berhasil dihapus.')
      fetchAll()
    } catch (err) {
      toast.error(err?.response?.data?.message || 'Gagal menghapus user.')
    }
  }

  return (
    <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden shadow-sm">
      {/* Header Bar */}
      <div className="p-4 sm:p-5 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-slate-50/70">
        <div>
          <h2 className="text-base font-bold text-slate-900">Daftar Akun User</h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Kelola akun login, atur role, reset password, atau nonaktifkan akses sementara.
          </p>
        </div>

        <div className="flex items-center gap-2 w-full sm:w-auto">
          <div className="relative flex-1 sm:w-52">
            <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Cari nama / username..."
              className="w-full h-9 pl-8 pr-3 rounded-xl border border-slate-200 bg-white text-xs text-slate-800 placeholder:text-slate-400 focus:outline-none focus:border-zinc-400"
            />
          </div>

          <button
            type="button"
            onClick={openCreate}
            className="h-9 inline-flex items-center gap-1.5 px-3.5 sm:px-4 rounded-xl bg-zinc-900 hover:bg-zinc-800 text-white text-xs sm:text-sm font-medium shadow-sm transition cursor-pointer shrink-0"
          >
            <Plus size={15} />
            <span>Tambah<span className="hidden sm:inline"> User</span></span>
          </button>
        </div>
      </div>

      {/* Table (Desktop) + Card List (Mobile) */}
      {loading ? (
        <div className="p-12 flex justify-center"><Spinner /></div>
      ) : filteredUsers.length === 0 ? (
        <div className="p-10 text-center text-sm text-slate-400">
          {search ? 'Tidak ada user yang cocok dengan pencarian.' : 'Belum ada akun user.'}
        </div>
      ) : (
        <>
          {/* Mobile Card List */}
          <div className="md:hidden divide-y divide-slate-100">
            {filteredUsers.map((u) => {
              const isSelf = u.id === currentUser?.id
              const rc = getRoleColor(u.role?.color)
              return (
                <div key={u.id} className={`p-3.5 space-y-2.5 ${!u.is_active ? 'opacity-65 bg-slate-50/50' : ''}`}>
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <div className={`w-9 h-9 rounded-xl flex items-center justify-center font-display font-bold text-xs shrink-0 ${
                        u.is_active ? 'bg-zinc-900 text-white' : 'bg-slate-200 text-slate-500'
                      }`}>
                        {(u.name || u.username || 'U').slice(0, 2).toUpperCase()}
                      </div>
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <span className="font-semibold text-sm text-slate-900 truncate">{u.name}</span>
                          {isSelf && (
                            <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-zinc-100 text-zinc-700 border border-zinc-200 shrink-0">
                              Anda
                            </span>
                          )}
                        </div>
                        <p className="text-xs font-mono text-slate-400 truncate">@{u.username}</p>
                      </div>
                    </div>

                    <div className="inline-flex items-center gap-0.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => openEdit(u)}
                        className="p-2 rounded-lg text-slate-600 hover:bg-slate-100 cursor-pointer"
                        title="Edit User"
                      >
                        <Edit2 size={15} />
                      </button>
                      {!isSelf && (
                        <>
                          <button
                            type="button"
                            onClick={() => handleToggleActive(u)}
                            className={`p-2 rounded-lg cursor-pointer ${u.is_active ? 'text-amber-600 hover:bg-amber-50' : 'text-emerald-600 hover:bg-emerald-50'}`}
                            title={u.is_active ? 'Nonaktifkan' : 'Aktifkan'}
                          >
                            <Power size={15} />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDelete(u)}
                            className="p-2 rounded-lg text-rose-500 hover:bg-rose-50 cursor-pointer"
                            title="Hapus User"
                          >
                            <Trash2 size={15} />
                          </button>
                        </>
                      )}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    {u.role && (
                      <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold border ${rc.badge}`}>
                        <span className={`w-1.5 h-1.5 rounded-full ${rc.dot}`} />
                        {u.role.name}
                      </span>
                    )}
                    {u.is_active ? (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200">
                        <UserCheck size={11} /> Aktif
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-rose-50 text-rose-700 border border-rose-200">
                        <UserX size={11} /> Nonaktif
                      </span>
                    )}
                    {u.last_login_at && (
                      <span className="text-[11px] text-slate-400 ml-auto tabular-nums">
                        {u.last_login_at}
                      </span>
                    )}
                  </div>
                </div>
              )
            })}
          </div>

          {/* Desktop Table */}
          <div className="hidden md:block overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 text-[11px] font-bold uppercase tracking-wider text-slate-600 bg-slate-100/90">
                <th className="py-3 px-5">User</th>
                <th className="py-3 px-4">Role</th>
                <th className="py-3 px-4">Status</th>
                <th className="py-3 px-4">Login Terakhir</th>
                <th className="py-3 px-5 text-right">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-sm">
              {filteredUsers.map((u) => {
                const isSelf = u.id === currentUser?.id
                const rc = getRoleColor(u.role?.color)
                return (
                  <tr key={u.id} className={`hover:bg-slate-50/70 transition ${!u.is_active ? 'opacity-65' : ''}`}>
                    <td className="py-3.5 px-5">
                      <div className="flex items-center gap-3">
                        <div className={`w-9 h-9 rounded-xl flex items-center justify-center font-display font-bold text-xs shrink-0 ${
                          u.is_active ? 'bg-zinc-900 text-white' : 'bg-slate-200 text-slate-500'
                        }`}>
                          {(u.name || u.username || 'U').slice(0, 2).toUpperCase()}
                        </div>
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <span className="font-semibold text-slate-900 truncate">{u.name}</span>
                            {isSelf && (
                              <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-zinc-100 text-zinc-700 border border-zinc-200">
                                Anda
                              </span>
                            )}
                          </div>
                          <p className="text-xs font-mono text-slate-400">@{u.username}</p>
                        </div>
                      </div>
                    </td>

                    <td className="py-3.5 px-4">
                      {u.role ? (
                        <span className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold border ${rc.badge}`}>
                          <span className={`w-1.5 h-1.5 rounded-full ${rc.dot}`} />
                          {u.role.name}
                        </span>
                      ) : (
                        <span className="text-xs text-slate-400 italic">Tanpa role</span>
                      )}
                    </td>

                    <td className="py-3.5 px-4">
                      {u.is_active ? (
                        <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200">
                          <UserCheck size={12} />
                          Aktif
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold bg-rose-50 text-rose-700 border border-rose-200">
                          <UserX size={12} />
                          Nonaktif
                        </span>
                      )}
                    </td>

                    <td className="py-3.5 px-4 text-xs text-slate-500">
                      {u.last_login_at ? (
                        <span className="inline-flex items-center gap-1.5" title={u.last_login_human}>
                          <Clock size={12} className="text-slate-400" />
                          <span className="tabular-nums">{u.last_login_at} WIB</span>
                        </span>
                      ) : (
                        <span className="text-slate-400 italic">Belum pernah login</span>
                      )}
                    </td>

                    <td className="py-3.5 px-5 text-right">
                      <div className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => openEdit(u)}
                          title="Edit User / Reset Password"
                          className="p-2 rounded-lg text-slate-600 hover:bg-slate-100 hover:text-zinc-900 transition cursor-pointer"
                        >
                          <Edit2 size={15} />
                        </button>
                        {!isSelf && (
                          <>
                            <button
                              type="button"
                              onClick={() => handleToggleActive(u)}
                              title={u.is_active ? 'Nonaktifkan Akun' : 'Aktifkan Akun'}
                              className={`p-2 rounded-lg transition cursor-pointer ${
                                u.is_active
                                  ? 'text-amber-600 hover:bg-amber-50'
                                  : 'text-emerald-600 hover:bg-emerald-50'
                              }`}
                            >
                              <Power size={15} />
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDelete(u)}
                              title="Hapus User"
                              className="p-2 rounded-lg text-rose-500 hover:bg-rose-50 transition cursor-pointer"
                            >
                              <Trash2 size={15} />
                            </button>
                          </>
                        )}
                      </div>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
          </div>
        </>
      )}

      {/* Create / Edit User Modal */}
      <Modal
        open={modalOpen}
        onOpenChange={setModalOpen}
        title={editTarget ? `Edit User @${editTarget.username}` : 'Tambah User Baru'}
        description={editTarget ? 'Ubah nama, role, status akun, atau reset password.' : 'Buat akun baru untuk login menggunakan username & password.'}
      >
        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1">Nama Lengkap</label>
              <input
                type="text"
                required
                value={form.name}
                onChange={(e) => setForm(f => ({ ...f, name: e.target.value }))}
                placeholder="e.g., Budi Santoso"
                className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm focus:outline-none focus:border-zinc-400 focus:bg-white"
              />
            </div>

            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1">Username (Login)</label>
              <input
                type="text"
                required
                minLength={3}
                value={form.username}
                onChange={(e) => setForm(f => ({ ...f, username: e.target.value.toLowerCase().replace(/[^a-z0-9._-]/g, '') }))}
                placeholder="e.g., budi_tkj"
                className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm font-mono focus:outline-none focus:border-zinc-400 focus:bg-white"
              />
            </div>
          </div>

          <div>
            <label className="block text-sm font-medium text-slate-700 mb-1">
              {editTarget ? 'Reset Password (Opsional)' : 'Password'}
            </label>
            <div className="relative">
              <input
                type={showPwd ? 'text' : 'password'}
                required={!editTarget}
                minLength={editTarget ? undefined : 6}
                value={form.password}
                onChange={(e) => setForm(f => ({ ...f, password: e.target.value }))}
                placeholder={editTarget ? 'Kosongkan jika tidak ingin mengubah password' : 'Minimal 6 karakter'}
                className="w-full px-3.5 py-2.5 pr-10 bg-slate-50 border border-slate-200 rounded-xl text-sm focus:outline-none focus:border-zinc-400 focus:bg-white"
              />
              <button
                type="button"
                onClick={() => setShowPwd(v => !v)}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
              >
                {showPwd ? <EyeOff size={15} /> : <Eye size={15} />}
              </button>
            </div>
          </div>

          {/* Role Selector Cards */}
          <div>
            <label className="block text-sm font-medium text-slate-700 mb-1.5">Pilih Role</label>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-48 overflow-y-auto pr-0.5">
              {roles.map((r) => {
                const selected = String(form.role_id) === String(r.id)
                const rc = getRoleColor(r.color)
                const disableSelfDemote = editTarget?.id === currentUser?.id && currentUser?.role?.is_system && !r.is_system

                return (
                  <button
                    key={r.id}
                    type="button"
                    disabled={disableSelfDemote}
                    onClick={() => setForm(f => ({ ...f, role_id: String(r.id) }))}
                    className={`text-left p-2.5 rounded-xl border transition-all cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${
                      selected
                        ? 'border-zinc-900 bg-zinc-50 ring-1 ring-zinc-900'
                        : 'border-slate-200 bg-white hover:border-slate-300'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-900 truncate">
                        <span className={`w-2 h-2 rounded-full shrink-0 ${rc.dot}`} />
                        <span className="truncate">{r.name}</span>
                      </span>
                      <span className="text-[10px] font-semibold text-slate-400 shrink-0">
                        {r.permissions?.length ?? 0} izin
                      </span>
                    </div>
                    {r.description && (
                      <p className="text-[11px] text-slate-500 mt-1 line-clamp-1">{r.description}</p>
                    )}
                  </button>
                )
              })}
            </div>
          </div>

          {/* Active toggle */}
          {editTarget?.id !== currentUser?.id && (
            <label className="flex items-center justify-between p-3 rounded-xl border border-slate-200 bg-slate-50/60 cursor-pointer">
              <div className="flex items-center gap-2.5">
                <Shield size={15} className="text-slate-500" />
                <div>
                  <p className="text-sm font-medium text-slate-800">Status Akun Aktif</p>
                  <p className="text-xs text-slate-400">User nonaktif tidak dapat login & sesi aktif langsung dicabut.</p>
                </div>
              </div>
              <input
                type="checkbox"
                checked={form.is_active}
                onChange={(e) => setForm(f => ({ ...f, is_active: e.target.checked }))}
                className="w-4 h-4 accent-zinc-900 rounded cursor-pointer"
              />
            </label>
          )}

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setModalOpen(false)}
              className="px-4 py-2 text-sm font-medium text-slate-600 bg-white border border-slate-200 hover:bg-slate-50 rounded-xl transition cursor-pointer"
            >
              Batal
            </button>
            <button
              type="submit"
              disabled={saving}
              className="px-4 py-2 text-sm font-medium text-white bg-zinc-900 hover:bg-zinc-800 rounded-xl transition disabled:opacity-60 flex items-center gap-2 cursor-pointer"
            >
              {saving && <Spinner size="sm" />}
              <span>{editTarget ? 'Simpan Perubahan' : 'Buat User'}</span>
            </button>
          </div>
        </form>
      </Modal>
    </div>
  )
}

