import api from './api'

export const ROLE_COLOR_MAP = {
  zinc:    { label: 'Hitam / Abu', dot: 'bg-zinc-800',    badge: 'bg-zinc-100 text-zinc-800 border-zinc-300' },
  indigo:  { label: 'Indigo',      dot: 'bg-indigo-500',  badge: 'bg-indigo-50 text-indigo-700 border-indigo-200' },
  sky:     { label: 'Biru',        dot: 'bg-sky-500',     badge: 'bg-sky-50 text-sky-700 border-sky-200' },
  emerald: { label: 'Hijau',       dot: 'bg-emerald-500', badge: 'bg-emerald-50 text-emerald-700 border-emerald-200' },
  amber:   { label: 'Kuning',      dot: 'bg-amber-500',   badge: 'bg-amber-50 text-amber-800 border-amber-200' },
  rose:    { label: 'Merah',       dot: 'bg-rose-500',    badge: 'bg-rose-50 text-rose-700 border-rose-200' },
  purple:  { label: 'Ungu',        dot: 'bg-purple-500',  badge: 'bg-purple-50 text-purple-700 border-purple-200' },
}

export function getRoleColor(color) {
  return ROLE_COLOR_MAP[color] || ROLE_COLOR_MAP.zinc
}

export const rbacService = {
  // Users
  async listUsers() {
    const { data } = await api.get('/api/users')
    return data.users ?? []
  },
  async createUser(payload) {
    const { data } = await api.post('/api/users', payload)
    return data
  },
  async updateUser(id, payload) {
    const { data } = await api.put(`/api/users/${id}`, payload)
    return data
  },
  async toggleUserActive(id) {
    const { data } = await api.patch(`/api/users/${id}/toggle-active`)
    return data
  },
  async deleteUser(id) {
    const { data } = await api.delete(`/api/users/${id}`)
    return data
  },

  // Roles & Permissions
  async listRoles() {
    const { data } = await api.get('/api/roles')
    return data
  },
  async createRole(payload) {
    const { data } = await api.post('/api/roles', payload)
    return data
  },
  async updateRole(id, payload) {
    const { data } = await api.put(`/api/roles/${id}`, payload)
    return data
  },
  async deleteRole(id) {
    const { data } = await api.delete(`/api/roles/${id}`)
    return data
  },
}

