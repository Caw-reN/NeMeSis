import api from './api'

export const logsService = {
  /**
   * Fetch unified paginated logs with filters.
   */
  getAll: (params = {}) =>
    api.get('/api/logs', { params }).then(r => r.data),

  /**
   * Export filtered logs as CSV and trigger browser download.
   */
  exportCsv: async (params = {}) => {
    const response = await api.get('/api/logs/export', {
      params,
      responseType: 'blob',
    })

    const blob = new Blob([response.data], { type: 'text/csv;charset=utf-8;' })
    const url = window.URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url

    const disposition = response.headers?.['content-disposition'] || ''
    const match = disposition.match(/filename="?([^"]+)"?/)
    link.download = match ? match[1] : `nemesis-logs-${new Date().toISOString().slice(0, 10)}.csv`

    document.body.appendChild(link)
    link.click()
    link.remove()
    window.URL.revokeObjectURL(url)
  },
}
