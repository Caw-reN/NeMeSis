import api from './api'

const TOKEN_KEY = 'nms_token'
const USER_KEY  = 'nms_user'

export const authService = {
  async login(username, password) {
    const { data } = await api.post('/api/auth/login', { username, password })
    localStorage.setItem(TOKEN_KEY, data.token)
    localStorage.setItem(USER_KEY, JSON.stringify(data.user))
    return data
  },

  async logout() {
    try {
      await api.post('/api/auth/logout')
    } catch {
      // Ignore network/401 errors during logout
    } finally {
      localStorage.removeItem(TOKEN_KEY)
      localStorage.removeItem(USER_KEY)
    }
  },

  async me() {
    const { data } = await api.get('/api/auth/me', { _skipGlobalError: true })
    localStorage.setItem(USER_KEY, JSON.stringify(data))
    return data
  },

  async changePassword(payload) {
    const { data } = await api.post('/api/auth/change-password', payload)
    return data
  },

  getToken: () => localStorage.getItem(TOKEN_KEY),
  getUser:  () => {
    try {
      return JSON.parse(localStorage.getItem(USER_KEY) ?? 'null')
    } catch {
      return null
    }
  },
  isAuthenticated: () => !!localStorage.getItem(TOKEN_KEY),

  clearSession() {
    localStorage.removeItem(TOKEN_KEY)
    localStorage.removeItem(USER_KEY)
  },
}
