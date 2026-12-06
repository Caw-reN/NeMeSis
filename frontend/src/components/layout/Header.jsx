import { useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { KeyRound, LogOut, Shield, User, Zap } from 'lucide-react'
import * as DropdownMenu from '@radix-ui/react-dropdown-menu'
import { useAuth } from '../../context/AuthContext'
import { authService } from '../../services/auth.service'
import { getRoleColor } from '../../services/rbac.service'
import Modal from '../ui/Modal'
import { toast } from '../../utils/toast'

const PAGE_TITLES = {
  '/dashboard': 'Dashboard',
  '/devices':   'Devices',
  '/topology':  'Topology Map',
  '/settings':  'Settings',
}

/**
 * Header - Clean top bar with brand badge, current page title, user role badge,
 * self-service Change Password modal, and Sign out.
 */
export default function Header() {
  const { pathname }     = useLocation()
  const { user, logout } = useAuth()
  const navigate         = useNavigate()

  const [pwdModalOpen, setPwdModalOpen] = useState(false)
  const [pwdSaving, setPwdSaving]       = useState(false)
  const [pwdForm, setPwdForm]           = useState({
    current_password: '',
    new_password: '',
    new_password_confirmation: '',
  })

  const title = PAGE_TITLES[pathname] ?? 'Nemesis'
  const roleColor = getRoleColor(user?.role?.color)

  const handleLogout = async () => {
    try {
      await logout()
      navigate('/login')
    } catch {
      toast.error('Logout failed. Please try again.')
    }
  }

  const handleChangePassword = async (e) => {
    e.preventDefault()
    if (pwdForm.new_password.length < 6) {
      toast.error('Password baru minimal 6 karakter.')
      return
    }
    if (pwdForm.new_password !== pwdForm.new_password_confirmation) {
      toast.error('Konfirmasi password baru tidak cocok.')
      return
    }

    setPwdSaving(true)
    try {
      const res = await authService.changePassword(pwdForm)
      toast.success(res.message || 'Password berhasil diperbarui.')
      setPwdModalOpen(false)
      setPwdForm({ current_password: '', new_password: '', new_password_confirmation: '' })
    } catch (err) {
      const msg = err?.response?.data?.message || 'Gagal mengganti password.'
      toast.error(msg)
    } finally {
      setPwdSaving(false)
    }
  }

  return (
    <>
      <header className="absolute top-0 w-full z-30 px-3 py-3 sm:px-4 lg:px-6 sm:py-4 flex items-center justify-between gap-2 pointer-events-none transition-all">
        {/* Left: Brand + Page Title */}
        <div className="flex items-center gap-2.5 sm:gap-3 bg-white/95 backdrop-blur-md shadow-sm border border-slate-200/80 rounded-2xl pr-3 sm:pr-4 p-1.5 pointer-events-auto min-w-0">
          <div className="w-7 h-7 sm:w-8 sm:h-8 rounded-xl bg-zinc-900 flex items-center justify-center shadow-sm shrink-0">
            <Zap size={15} className="text-white" />
          </div>
          <div className="min-w-0">
            <h1 className="font-display font-bold text-slate-900 text-xs sm:text-sm leading-tight truncate">
              {title}
            </h1>
            <p className="text-[10px] text-slate-400 font-medium hidden sm:block leading-none mt-0.5 truncate">
              Nemesis Command Center
            </p>
          </div>
        </div>

        {/* Right: user dropdown */}
        <div className="pointer-events-auto shrink-0">
          <DropdownMenu.Root>
            <DropdownMenu.Trigger asChild>
              <button className="flex items-center gap-1.5 sm:gap-2 bg-white/95 backdrop-blur-md shadow-sm rounded-full pl-1.5 pr-2.5 sm:pr-3 py-1.5 text-xs text-slate-700 hover:bg-slate-50 border border-slate-200/80 transition outline-none cursor-pointer">
                <div className="w-6 h-6 sm:w-7 sm:h-7 rounded-full bg-zinc-900 flex items-center justify-center shadow-sm shrink-0">
                  <User size={12} className="text-white" />
                </div>
                <span className="font-semibold text-xs max-w-[85px] sm:max-w-[120px] truncate">
                  {user?.name ?? 'User'}
                </span>
                {user?.role?.name && (
                  <span className={`hidden sm:inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold border ${roleColor.badge}`}>
                    <span className={`w-1.5 h-1.5 rounded-full ${roleColor.dot}`} />
                    {user.role.name}
                  </span>
                )}
              </button>
            </DropdownMenu.Trigger>

            <DropdownMenu.Portal>
              <DropdownMenu.Content
                align="end"
                sideOffset={8}
                className="z-50 min-w-[220px] bg-white rounded-2xl border border-slate-200 shadow-xl p-1.5 text-sm animate-in fade-in zoom-in-95"
              >
                <div className="px-3 py-2.5 border-b border-slate-100 mb-1">
                  <p className="font-semibold text-slate-900 text-xs truncate">{user?.name}</p>
                  <p className="text-[11px] font-mono text-slate-400 truncate mt-0.5">
                    @{user?.username || 'user'}
                  </p>
                  {user?.role?.name && (
                    <span className={`mt-2 inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[10px] font-semibold border ${roleColor.badge}`}>
                      <Shield size={10} />
                      {user.role.name}
                    </span>
                  )}
                </div>

                <DropdownMenu.Item
                  onClick={() => setPwdModalOpen(true)}
                  className="flex items-center gap-2 px-3 py-2 rounded-xl text-slate-700 hover:bg-slate-100 cursor-pointer outline-none transition text-xs font-medium"
                >
                  <KeyRound size={14} className="text-slate-500" />
                  Ganti Password
                </DropdownMenu.Item>

                <DropdownMenu.Item
                  onClick={handleLogout}
                  className="flex items-center gap-2 px-3 py-2 rounded-xl text-rose-600 hover:bg-rose-50 cursor-pointer outline-none transition text-xs font-semibold mt-0.5"
                >
                  <LogOut size={14} />
                  Sign out
                </DropdownMenu.Item>
              </DropdownMenu.Content>
            </DropdownMenu.Portal>
          </DropdownMenu.Root>
        </div>
      </header>

      {/* Self-service Change Password Modal */}
      <Modal
        open={pwdModalOpen}
        onOpenChange={(open) => {
          setPwdModalOpen(open)
          if (!open) setPwdForm({ current_password: '', new_password: '', new_password_confirmation: '' })
        }}
        title="Ganti Password"
        description={`Perbarui password untuk akun @${user?.username || 'user'}`}
      >
        <form onSubmit={handleChangePassword} className="space-y-4">
          <div>
            <label className="block text-sm font-medium text-slate-700 mb-1">Password Saat Ini</label>
            <input
              type="password"
              required
              value={pwdForm.current_password}
              onChange={(e) => setPwdForm(f => ({ ...f, current_password: e.target.value }))}
              placeholder="Masukkan password sekarang"
              className="w-full px-4 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-zinc-900/15 focus:border-zinc-400 focus:bg-white"
            />
          </div>

          <div>
            <label className="block text-sm font-medium text-slate-700 mb-1">Password Baru</label>
            <input
              type="password"
              required
              minLength={6}
              value={pwdForm.new_password}
              onChange={(e) => setPwdForm(f => ({ ...f, new_password: e.target.value }))}
              placeholder="Minimal 6 karakter"
              className="w-full px-4 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-zinc-900/15 focus:border-zinc-400 focus:bg-white"
            />
          </div>

          <div>
            <label className="block text-sm font-medium text-slate-700 mb-1">Konfirmasi Password Baru</label>
            <input
              type="password"
              required
              minLength={6}
              value={pwdForm.new_password_confirmation}
              onChange={(e) => setPwdForm(f => ({ ...f, new_password_confirmation: e.target.value }))}
              placeholder="Ulangi password baru"
              className="w-full px-4 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-zinc-900/15 focus:border-zinc-400 focus:bg-white"
            />
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setPwdModalOpen(false)}
              className="px-4 py-2 text-sm font-medium text-slate-600 bg-white border border-slate-200 hover:bg-slate-50 rounded-xl transition cursor-pointer"
            >
              Batal
            </button>
            <button
              type="submit"
              disabled={pwdSaving}
              className="px-4 py-2 text-sm font-medium text-white bg-zinc-900 hover:bg-zinc-800 rounded-xl transition disabled:opacity-60 cursor-pointer"
            >
              {pwdSaving ? 'Menyimpan...' : 'Simpan Password'}
            </button>
          </div>
        </form>
      </Modal>
    </>
  )
}
