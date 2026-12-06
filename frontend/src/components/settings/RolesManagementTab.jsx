import { useState, useEffect, useCallback, useMemo } from 'react'
import { Plus, Edit2, Trash2, Shield, Lock, Users, Check } from 'lucide-react'
import { rbacService, ROLE_COLOR_MAP, getRoleColor } from '../../services/rbac.service'
import Modal from '../ui/Modal'
import Spinner from '../ui/Spinner'
import { toast } from '../../utils/toast'

export default function RolesManagementTab({ onRolesChanged }) {
  const [roles, setRoles]                 = useState([])
  const [allPermissions, setAllPermissions] = useState([])
  const [loading, setLoading]             = useState(true)

  const [modalOpen, setModalOpen]   = useState(false)
  const [editTarget, setEditTarget] = useState(null)
  const [saving, setSaving]         = useState(false)

  const [form, setForm] = useState({
    name: '',
    description: '',
    color: 'indigo',
    permissions: ['monitoring.view'],
  })

  const fetchRoles = useCallback(async () => {
    setLoading(true)
    try {
      const res = await rbacService.listRoles()
      setRoles(res.roles ?? [])
      setAllPermissions(res.permissions ?? [])
    } catch {
      toast.error('Gagal memuat daftar role & izin.')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    fetchRoles()
  }, [fetchRoles])

  const permLabelMap = useMemo(() => {
    const map = {}
    allPermissions.forEach(p => { map[p.key] = p })
    return map
  }, [allPermissions])

  const groupedPermissions = useMemo(() => {
    const groups = {}
    allPermissions.forEach(p => {
      if (!groups[p.group]) groups[p.group] = []
      groups[p.group].push(p)
    })
    return Object.entries(groups)
  }, [allPermissions])

  const openCreate = () => {
    setEditTarget(null)
    setForm({
      name: '',
      description: '',
      color: 'indigo',
      permissions: ['monitoring.view'],
    })
    setModalOpen(true)
  }

  const openEdit = (role) => {
    if (role.is_system) return
    setEditTarget(role)
    setForm({
      name: role.name,
      description: role.description || '',
      color: role.color || 'indigo',
      permissions: Array.isArray(role.permissions) ? [...role.permissions] : [],
    })
    setModalOpen(true)
  }

  const togglePermission = (key) => {
    setForm(f => {
      const exists = f.permissions.includes(key)
      return {
        ...f,
        permissions: exists
          ? f.permissions.filter(k => k !== key)
          : [...f.permissions, key],
      }
    })
  }

  const handleSubmit = async (e) => {
    e.preventDefault()
    if (!form.name.trim()) return
    if (form.permissions.length === 0) {
      toast.error('Pilih minimal 1 izin untuk role ini.')
      return
    }

    setSaving(true)
    try {
      const payload = {
        name: form.name.trim(),
        description: form.description.trim() || null,
        color: form.color,
        permissions: form.permissions,
      }

      if (editTarget) {
        const res = await rbacService.updateRole(editTarget.id, payload)
        toast.success(res.message || 'Role berhasil diperbarui.')
      } else {
        const res = await rbacService.createRole(payload)
        toast.success(res.message || 'Custom role berhasil dibuat.')
      }

      setModalOpen(false)
      fetchRoles()
      onRolesChanged?.()
    } catch (err) {
      toast.error(err?.response?.data?.message || 'Gagal menyimpan role.')
    } finally {
      setSaving(false)
    }
  }

  const handleDelete = async (role) => {
    if (role.is_system) return
    if (!window.confirm(`Hapus role "${role.name}"?`)) return

    try {
      const res = await rbacService.deleteRole(role.id)
      toast.success(res.message || 'Role berhasil dihapus.')
      fetchRoles()
      onRolesChanged?.()
    } catch (err) {
      toast.error(err?.response?.data?.message || 'Gagal menghapus role.')
    }
  }

  return (
    <div className="space-y-4">
      <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-bold text-slate-900">Custom Role & Matrix Izin</h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Buat role khusus (misal &quot;Guru CBT&quot; yang hanya boleh Switch Mode Queue) dengan mencentang izin per fitur.
          </p>
        </div>
        <button
          type="button"
          onClick={openCreate}
          className="h-9 inline-flex items-center gap-1.5 px-4 rounded-xl bg-zinc-900 hover:bg-zinc-800 text-white text-sm font-medium shadow-sm transition cursor-pointer"
        >
          <Plus size={15} />
          <span>Tambah Role</span>
        </button>
      </div>

      {loading ? (
        <div className="bg-white rounded-2xl border border-slate-200 p-12 flex justify-center">
          <Spinner />
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {roles.map((role) => {
            const rc = getRoleColor(role.color)
            return (
              <div
                key={role.id}
                className="bg-white rounded-2xl border border-slate-200 shadow-sm p-5 flex flex-col justify-between gap-4"
              >
                <div>
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-bold border ${rc.badge}`}>
                          <span className={`w-2 h-2 rounded-full ${rc.dot}`} />
                          {role.name}
                        </span>
                        {role.is_system && (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-slate-100 text-slate-600 border border-slate-200">
                            <Lock size={10} />
                            System
                          </span>
                        )}
                      </div>
                      {role.description && (
                        <p className="text-xs text-slate-500 mt-2 leading-relaxed">{role.description}</p>
                      )}
                    </div>

                    {!role.is_system && (
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={() => openEdit(role)}
                          title="Edit Role & Izin"
                          className="p-2 rounded-lg text-slate-500 hover:bg-slate-100 hover:text-zinc-900 transition cursor-pointer"
                        >
                          <Edit2 size={15} />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDelete(role)}
                          title="Hapus Role"
                          className="p-2 rounded-lg text-rose-500 hover:bg-rose-50 transition cursor-pointer"
                        >
                          <Trash2 size={15} />
                        </button>
                      </div>
                    )}
                  </div>

                  {/* Permission Chips */}
                  <div className="mt-3.5 pt-3 border-t border-slate-100">
                    <p className="text-[11px] font-bold uppercase tracking-wider text-slate-400 mb-2">
                      Izin Aktif ({role.permissions?.length ?? 0}/{allPermissions.length})
                    </p>
                    <div className="flex flex-wrap gap-1.5">
                      {(role.permissions ?? []).map((key) => (
                        <span
                          key={key}
                          className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-slate-50 border border-slate-200/80 text-[11px] font-medium text-slate-700"
                        >
                          <Check size={11} className="text-emerald-500 shrink-0" />
                          <span>{permLabelMap[key]?.label || key}</span>
                        </span>
                      ))}
                    </div>
                  </div>
                </div>

                {/* Footer */}
                <div className="flex items-center justify-between text-xs text-slate-400 pt-2 border-t border-slate-100">
                  <span className="inline-flex items-center gap-1.5">
                    <Users size={13} />
                    <span><strong className="text-slate-700">{role.users_count}</strong> user menggunakan role ini</span>
                  </span>
                  <span className="font-mono text-[11px]">{role.slug}</span>
                </div>
              </div>
            )
          })}
        </div>
      )}

      {/* Create / Edit Custom Role Modal */}
      <Modal
        open={modalOpen}
        onOpenChange={setModalOpen}
        title={editTarget ? `Edit Role: ${editTarget.name}` : 'Buat Custom Role Baru'}
        description="Tentukan nama role, warna badge, dan centang fitur apa saja yang boleh diakses."
        size="lg"
      >
        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1">Nama Role</label>
              <input
                type="text"
                required
                value={form.name}
                onChange={(e) => setForm(f => ({ ...f, name: e.target.value }))}
                placeholder="e.g., Guru CBT / Teknisi Lab"
                className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm focus:outline-none focus:border-zinc-400 focus:bg-white"
              />
            </div>

            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1">Warna Badge</label>
              <div className="flex items-center gap-2 flex-wrap pt-1.5">
                {Object.entries(ROLE_COLOR_MAP).map(([colorKey, meta]) => {
                  const active = form.color === colorKey
                  return (
                    <button
                      key={colorKey}
                      type="button"
                      onClick={() => setForm(f => ({ ...f, color: colorKey }))}
                      title={meta.label}
                      className={`w-7 h-7 rounded-full flex items-center justify-center border-2 transition cursor-pointer ${
                        active ? 'border-zinc-900 scale-110' : 'border-transparent hover:scale-105'
                      }`}
                    >
                      <span className={`w-5 h-5 rounded-full ${meta.dot}`} />
                    </button>
                  )
                })}
              </div>
            </div>
          </div>

          <div>
            <label className="block text-sm font-medium text-slate-700 mb-1">Deskripsi Singkat (Opsional)</label>
            <input
              type="text"
              value={form.description}
              onChange={(e) => setForm(f => ({ ...f, description: e.target.value }))}
              placeholder="e.g., Hanya boleh memantau Dashboard dan mengganti Mode Queue saat ujian"
              className="w-full px-3.5 py-2 bg-slate-50 border border-slate-200 rounded-xl text-sm focus:outline-none focus:border-zinc-400 focus:bg-white"
            />
          </div>

          {/* Permission Matrix */}
          <div>
            <div className="flex items-center justify-between gap-2 mb-2">
              <label className="text-sm font-semibold text-slate-800 flex items-center gap-1.5">
                <Shield size={15} className="text-slate-600" />
                <span>Matrix Izin ({form.permissions.length}/{allPermissions.length} dipilih)</span>
              </label>
              <div className="flex items-center gap-2 text-xs">
                <button
                  type="button"
                  onClick={() => setForm(f => ({ ...f, permissions: allPermissions.map(p => p.key) }))}
                  className="text-zinc-900 font-semibold hover:underline cursor-pointer"
                >
                  Pilih Semua
                </button>
                <span className="text-slate-300">·</span>
                <button
                  type="button"
                  onClick={() => setForm(f => ({ ...f, permissions: ['monitoring.view'] }))}
                  className="text-slate-500 hover:text-slate-800 cursor-pointer"
                >
                  Reset (Read-Only)
                </button>
              </div>
            </div>

            <div className="max-h-72 overflow-y-auto pr-1 space-y-3 border border-slate-200 rounded-xl p-3 bg-slate-50/50">
              {groupedPermissions.map(([groupName, perms]) => (
                <div key={groupName}>
                  <p className="text-[11px] font-bold uppercase tracking-wider text-slate-400 mb-1.5 px-1">
                    {groupName}
                  </p>
                  <div className="space-y-1.5">
                    {perms.map((p) => {
                      const checked = form.permissions.includes(p.key)
                      return (
                        <label
                          key={p.key}
                          className={`flex items-start gap-3 p-2.5 rounded-xl border transition cursor-pointer ${
                            checked
                              ? 'bg-white border-zinc-900/40 shadow-sm'
                              : 'bg-white/70 border-slate-200/80 hover:border-slate-300'
                          }`}
                        >
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => togglePermission(p.key)}
                            className="mt-0.5 w-4 h-4 accent-zinc-900 rounded cursor-pointer shrink-0"
                          />
                          <div className="min-w-0">
                            <p className="text-xs font-bold text-slate-900">{p.label}</p>
                            <p className="text-[11px] text-slate-500 mt-0.5 leading-snug">{p.description}</p>
                          </div>
                        </label>
                      )
                    })}
                  </div>
                </div>
              ))}
            </div>
          </div>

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
              <span>{editTarget ? 'Simpan Perubahan' : 'Buat Role'}</span>
            </button>
          </div>
        </form>
      </Modal>
    </div>
  )
}

