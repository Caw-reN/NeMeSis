import { metricsService } from './metrics.service'

export const LIVE_INTERVAL_MS       = 3_000
export const LIVE_WINDOW_MS         = 5 * 60 * 1000 // Last 5 minutes
export const MAX_LIVE_POINTS        = 150
const BG_POLL_IDLE_STOP_MS          = 5 * 60 * 1000 // Keep polling up to 5m after leaving page

const STORAGE_PREFIX = 'nms_mk_traffic_v2_'

/**
 * In-memory + sessionStorage store for MikroTik live 5-minute traffic.
 *
 * - Preserves live traffic samples, checked interfaces, and selected timeframe
 *   when navigating between pages (and across page reloads via sessionStorage).
 * - Continues polling smoothly in the background for up to 5 minutes after
 *   leaving the MikroTik page so returning shows a continuous, gap-free 5-minute graph.
 */
const devicesMap = new Map()

function storageKey(deviceId) {
  return `${STORAGE_PREFIX}${deviceId}`
}

function pruneSeries(series, refMs = Date.now()) {
  const cutoff = refMs - LIVE_WINDOW_MS
  const filtered = series.filter(pt => {
    const t = typeof pt._tsMs === 'number' ? pt._tsMs : 0
    return t >= cutoff && t <= refMs + 60_000
  })
  return filtered.length > MAX_LIVE_POINTS
    ? filtered.slice(filtered.length - MAX_LIVE_POINTS)
    : filtered
}

function loadFromStorage(deviceId) {
  try {
    const raw = sessionStorage.getItem(storageKey(deviceId))
    if (!raw) return null
    const parsed = JSON.parse(raw)
    if (!parsed || typeof parsed !== 'object') return null

    const series = Array.isArray(parsed.series) ? pruneSeries(parsed.series) : []
    return {
      series,
      selectedInterfaces: Array.isArray(parsed.selectedInterfaces) ? parsed.selectedInterfaces : [],
      range: typeof parsed.range === 'string' ? parsed.range : 'live',
      cardSizes: parsed.cardSizes && typeof parsed.cardSizes === 'object' ? parsed.cardSizes : {},
    }
  } catch {
    return null
  }
}

function saveToStorage(deviceId, entry) {
  try {
    const payload = {
      series: entry.series,
      selectedInterfaces: entry.selectedInterfaces,
      range: entry.range,
      cardSizes: entry.cardSizes,
    }
    sessionStorage.setItem(storageKey(deviceId), JSON.stringify(payload))
  } catch {
    // Ignore storage quota / privacy mode errors
  }
}

function getOrCreateEntry(deviceId) {
  const key = String(deviceId)
  let entry = devicesMap.get(key)
  if (!entry) {
    const saved = loadFromStorage(key)
    const initialSeries = saved?.series ?? []
    const lastPt = initialSeries[initialSeries.length - 1]
    entry = {
      deviceId: key,
      series: initialSeries,
      selectedInterfaces: saved?.selectedInterfaces ?? [],
      range: saved?.range ?? 'live',
      cardSizes: saved?.cardSizes ?? {},
      isPaused: false,
      liveError: null,
      lastUpdated: lastPt?.label ?? null,
      listeners: new Set(),
      pollTimer: null,
      idleStopTimer: null,
      pollingInFlight: false,
      activePolling: false,
    }
    devicesMap.set(key, entry)
  } else {
    // Prune stale samples before returning
    const pruned = pruneSeries(entry.series)
    if (pruned.length !== entry.series.length) {
      entry.series = pruned
    }
  }
  return entry
}

function notify(entry) {
  const snapshot = getSnapshot(entry)
  for (const fn of entry.listeners) {
    try {
      fn(snapshot)
    } catch {
      // ignore subscriber errors
    }
  }
}

function getSnapshot(entry) {
  return {
    series: entry.series,
    selectedInterfaces: entry.selectedInterfaces,
    range: entry.range,
    cardSizes: entry.cardSizes,
    isPaused: entry.isPaused,
    liveError: entry.liveError,
    lastUpdated: entry.lastUpdated,
  }
}

function stopPoller(entry) {
  entry.activePolling = false
  if (entry.pollTimer) {
    clearTimeout(entry.pollTimer)
    entry.pollTimer = null
  }
  if (entry.idleStopTimer) {
    clearTimeout(entry.idleStopTimer)
    entry.idleStopTimer = null
  }
}

function scheduleNextPoll(entry) {
  if (!entry.activePolling || entry.isPaused) return
  if (entry.pollTimer) clearTimeout(entry.pollTimer)

  entry.pollTimer = setTimeout(async () => {
    if (!entry.activePolling || entry.isPaused) return
    if (entry.pollingInFlight) {
      scheduleNextPoll(entry)
      return
    }

    // Stop polling if user logged out
    if (!localStorage.getItem('nms_token')) {
      stopPoller(entry)
      return
    }

    entry.pollingInFlight = true
    try {
      const sample = await metricsService.getMikrotikTrafficLive(entry.deviceId)
      // Always use local browser receive clock for _tsMs so clock skew between
      // VPS server and user device NEVER falsely prunes the 5-minute rolling buffer.
      const nowMs = Date.now()
      const last = entry.series[entry.series.length - 1]
      const lastMs = last?._tsMs ?? 0
      const tsMs = nowMs > lastMs ? nowMs : lastMs + 1

      entry.series = pruneSeries([...entry.series, { ...sample, _tsMs: tsMs }], tsMs)

      entry.liveError = null
      entry.lastUpdated = sample.label || new Date().toLocaleTimeString()
      saveToStorage(entry.deviceId, entry)
      notify(entry)
    } catch (err) {
      const status = err?.response?.status
      if (status === 401 || status === 403 || status === 404) {
        stopPoller(entry)
        return
      }
      entry.liveError =
        err?.response?.data?.details ||
        err?.response?.data?.error ||
        'Gagal polling trafik live.'
      notify(entry)
    } finally {
      entry.pollingInFlight = false
      scheduleNextPoll(entry)
    }
  }, LIVE_INTERVAL_MS)
}

function startPoller(entry) {
  if (entry.idleStopTimer) {
    clearTimeout(entry.idleStopTimer)
    entry.idleStopTimer = null
  }
  if (entry.isPaused) return
  if (!entry.activePolling) {
    entry.activePolling = true
    scheduleNextPoll(entry)
  }
}

export const mikrotikTrafficStore = {
  getState(deviceId) {
    return getSnapshot(getOrCreateEntry(deviceId))
  },

  subscribe(deviceId, listener) {
    const entry = getOrCreateEntry(deviceId)
    entry.listeners.add(listener)

    // Cancel any pending idle stop because user is viewing this device again
    if (entry.idleStopTimer) {
      clearTimeout(entry.idleStopTimer)
      entry.idleStopTimer = null
    }

    // Start live polling when viewing in live mode (and not paused)
    if (entry.range === 'live' && !entry.isPaused) {
      startPoller(entry)
    }

    // Emit current cached state immediately
    listener(getSnapshot(entry))

    return () => {
      entry.listeners.delete(listener)
      // If no component is viewing this device anymore, keep background polling
      // alive for up to 5 minutes so returning has zero gap, then auto-stop.
      if (entry.listeners.size === 0 && entry.activePolling) {
        if (entry.idleStopTimer) clearTimeout(entry.idleStopTimer)
        entry.idleStopTimer = setTimeout(() => {
          if (entry.listeners.size === 0) {
            stopPoller(entry)
          }
        }, BG_POLL_IDLE_STOP_MS)
      }
    }
  },

  /**
   * Append an initial live sample from `/metrics/mikrotik` without resetting
   * previously collected 5-minute points.
   */
  seedSample(deviceId, sample) {
    if (!sample?.interfaces) return
    const entry = getOrCreateEntry(deviceId)
    const nowMs = Date.now()
    const last = entry.series[entry.series.length - 1]
    const lastMs = last?._tsMs ?? 0

    // Only append if newer than the most recent stored sample (by at least 1s)
    if (nowMs > lastMs + 1000) {
      entry.series = pruneSeries([...entry.series, { ...sample, _tsMs: nowMs }], nowMs)
      entry.lastUpdated = sample.label || new Date().toLocaleTimeString()
      saveToStorage(entry.deviceId, entry)
      notify(entry)
    }
  },

  setSelectedInterfaces(deviceId, interfaces) {
    const entry = getOrCreateEntry(deviceId)
    entry.selectedInterfaces = Array.isArray(interfaces) ? interfaces : []
    saveToStorage(entry.deviceId, entry)
    notify(entry)
  },

  setRange(deviceId, range) {
    const entry = getOrCreateEntry(deviceId)
    entry.range = range
    saveToStorage(entry.deviceId, entry)
    if (range === 'live' && !entry.isPaused) {
      startPoller(entry)
    } else if (range !== 'live') {
      stopPoller(entry)
    }
    notify(entry)
  },

  setPaused(deviceId, paused) {
    const entry = getOrCreateEntry(deviceId)
    entry.isPaused = !!paused
    if (entry.isPaused) {
      stopPoller(entry)
    } else if (entry.range === 'live') {
      startPoller(entry)
    }
    notify(entry)
  },

  setCardSize(deviceId, ifaceName, sizePatch) {
    const entry = getOrCreateEntry(deviceId)
    const prev = entry.cardSizes[ifaceName] || {}
    entry.cardSizes = {
      ...entry.cardSizes,
      [ifaceName]: { ...prev, ...sizePatch },
    }
    saveToStorage(entry.deviceId, entry)
    notify(entry)
  },
}

