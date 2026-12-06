import api from './api'

export const MODE_COLORS = {
  indigo:  { label: 'Indigo',  dot: 'bg-indigo-500',  badge: 'bg-indigo-50 text-indigo-700 border-indigo-200',  solid: 'bg-indigo-600 text-white' },
  emerald: { label: 'Emerald', dot: 'bg-emerald-500', badge: 'bg-emerald-50 text-emerald-700 border-emerald-200', solid: 'bg-emerald-600 text-white' },
  amber:   { label: 'Amber',   dot: 'bg-amber-500',   badge: 'bg-amber-50 text-amber-700 border-amber-200',     solid: 'bg-amber-500 text-white' },
  rose:    { label: 'Rose',    dot: 'bg-rose-500',    badge: 'bg-rose-50 text-rose-700 border-rose-200',        solid: 'bg-rose-600 text-white' },
  sky:     { label: 'Sky',     dot: 'bg-sky-500',     badge: 'bg-sky-50 text-sky-700 border-sky-200',           solid: 'bg-sky-600 text-white' },
  violet:  { label: 'Violet',  dot: 'bg-violet-500',  badge: 'bg-violet-50 text-violet-700 border-violet-200',  solid: 'bg-violet-600 text-white' },
  slate:   { label: 'Slate',   dot: 'bg-slate-500',   badge: 'bg-slate-100 text-slate-700 border-slate-300',    solid: 'bg-slate-700 text-white' },
}

export function getModeColor(color) {
  return MODE_COLORS[color] || MODE_COLORS.indigo
}

export const queueModeService = {
  list: async (deviceId = null) => {
    const params = deviceId ? { device_id: deviceId } : {}
    const { data } = await api.get('/api/queue-modes', { params })
    return data.modes ?? []
  },

  get: async (modeId) => {
    const { data } = await api.get(`/api/queue-modes/${modeId}`)
    return data.mode
  },

  create: async (payload) => {
    const { data } = await api.post('/api/queue-modes', payload)
    return data
  },

  update: async (modeId, payload) => {
    const { data } = await api.put(`/api/queue-modes/${modeId}`, payload)
    return data
  },

  remove: async (modeId) => {
    const { data } = await api.delete(`/api/queue-modes/${modeId}`)
    return data
  },

  duplicate: async (modeId, name = undefined) => {
    const { data } = await api.post(`/api/queue-modes/${modeId}/duplicate`, name ? { name } : {})
    return data
  },

  syncLive: async (deviceId) => {
    const { data } = await api.get(`/api/devices/${deviceId}/queue-modes/sync-live`, {
      timeout: 15_000,
    })
    return data
  },

  preview: async (deviceId, modeId) => {
    const { data } = await api.get(`/api/devices/${deviceId}/queue-modes/${modeId}/preview`, {
      timeout: 15_000,
    })
    return data
  },

  apply: async (deviceId, modeId) => {
    const { data } = await api.post(`/api/devices/${deviceId}/queue-modes/${modeId}/apply`, {}, {
      timeout: 30_000,
    })
    return data
  },

  updateSingleQueue: async (deviceId, payload) => {
    const { data } = await api.post(`/api/devices/${deviceId}/queues/update`, payload, {
      timeout: 15_000,
    })
    return data
  },
}

