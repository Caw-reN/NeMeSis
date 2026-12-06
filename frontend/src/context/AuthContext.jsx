import { createContext, useContext, useState, useCallback, useEffect, useMemo } from 'react'
import { authService } from '../services/auth.service'

const AuthContext = createContext(null)

export function AuthProvider({ children }) {
  const [user, setUser] = useState(() => authService.getUser())
  const [isAuthenticated, setIsAuthenticated] = useState(() => authService.isAuthenticated())

  const refreshUser = useCallback(async () => {
    if (!authService.isAuthenticated()) return null
    try {
      const fresh = await authService.me()
      setUser(fresh)
      setIsAuthenticated(true)
      return fresh
    } catch (err) {
      if (err?.response?.status === 401) {
        authService.clearSession()
        setUser(null)
        setIsAuthenticated(false)
      }
      return null
    }
  }, [])

  // Sync latest role & permissions from server on app boot
  useEffect(() => {
    if (isAuthenticated) {
      refreshUser()
    }
  }, [isAuthenticated, refreshUser])

  const login = useCallback(async (username, password) => {
    const data = await authService.login(username, password)
    setUser(data.user)
    setIsAuthenticated(true)
    return data
  }, [])

  const logout = useCallback(async () => {
    await authService.logout()
    setUser(null)
    setIsAuthenticated(false)
  }, [])

  const isAdmin = !!user?.role?.is_system
  const permissions = useMemo(() => {
    return Array.isArray(user?.permissions) ? user.permissions : []
  }, [user])

  const can = useCallback((permission) => {
    if (!user) return false
    if (user.role?.is_system) return true
    return permissions.includes(permission)
  }, [user, permissions])

  const canAny = useCallback((permList = []) => {
    if (!user) return false
    if (user.role?.is_system) return true
    return permList.some(p => permissions.includes(p))
  }, [user, permissions])

  return (
    <AuthContext.Provider value={{
      user,
      isAuthenticated,
      isAdmin,
      permissions,
      can,
      canAny,
      login,
      logout,
      refreshUser,
    }}>
      {children}
    </AuthContext.Provider>
  )
}

export const useAuth = () => {
  const ctx = useContext(AuthContext)
  if (!ctx) throw new Error('useAuth must be used within AuthProvider')
  return ctx
}
