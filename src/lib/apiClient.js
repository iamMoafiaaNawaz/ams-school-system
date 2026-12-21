export const APPS_SCRIPT_URL_REGEX = /^https:\/\/script\.google\.com\/macros\/s\/[A-Za-z0-9_-]+\/exec$/
export const PENDING_WRITES_KEY = 'ams-pending-writes'
export const DEFAULT_TIMEOUT_MS = 90000
export const PING_TIMEOUT_MS = 20000

let sessionExpiredHandler = null

export function setSessionExpiredHandler(handler) {
  sessionExpiredHandler = typeof handler === 'function' ? handler : null
}

function createApiError(message, code = '', details = null) {
  const err = new Error(message || 'Request failed.')
  if (code) err.code = code
  if (details !== null && details !== undefined) err.details = details
  return err
}

export function formatFriendlyError(error, forceOffline) {
  const isOffline = typeof forceOffline === 'boolean'
    ? forceOffline
    : (typeof navigator !== 'undefined' && navigator.onLine === false)
  const code = String(error?.code || '').toUpperCase()
  const msg = String(error?.message ?? error ?? '').trim()

  if (isOffline) {
    return 'No internet connection. Please check your Wi-Fi or mobile data and try again.'
  }
  if (/^Signed in, but could not load school data from Google Sheet:/i.test(msg)) {
    return msg
  }
  if (code === 'TIMEOUT' || /timed out|timeout|took too long/i.test(msg)) {
    return 'Connection took too long. Please check your internet and try again.'
  }
  if (
    code === 'NETWORK_ERROR'
    || code === 'JSONP_LOAD_ERROR'
    || /failed to fetch|networkerror|load failed|err_internet_disconnected|cannot reach google apps script|jsonp read failed|network error|responded to read test \(get\)|responded to write test \(post\)|browser write test \(post\) failed|read test \(get\/jsonp\) failed/i.test(msg)
  ) {
    return 'Unable to reach the school server. Please check your internet connection and try again.'
  }
  if (code === 'REDIRECT_ERROR' || /include a jsonp callback/i.test(msg)) {
    return 'The server redirected the save request. Please try again.'
  }
  if (
    code === 'ACCESS_DENIED'
    || code === 'HTML_RESPONSE'
    || code === 'HTTP_ERROR'
    || code === 'INVALID_JSON'
    || code === 'INVALID_RESPONSE'
    || code === 'READ_ERROR'
    || /redirected to google sign-in|html page instead of json|invalid json|invalid jsonp|who has access|apps script returned|google sheets request failed/i.test(msg)
  ) {
    return 'Could not connect to the school server. Please check your internet or contact your school admin.'
  }
  if (code === 'INVALID_URL' || /VITE_APPS_SCRIPT_URL/i.test(msg)) {
    return 'School server link is not configured. Please contact your school admin.'
  }
  if (code === 'SESSION_EXPIRED' || /session expired/i.test(msg)) {
    return 'Your session expired. Please sign in again.'
  }
  if (/quotaexceeded|storage.*full/i.test(msg)) {
    return 'Device storage is full. Please free up space and try again.'
  }
  if (/^(typeerror|syntaxerror|referenceerror|rangeerror|urierror):/i.test(msg) || (msg.length > 160 && /->|https?:\/\//i.test(msg))) {
    return 'Something went wrong. Please refresh the page and try again.'
  }
  return msg || 'Something went wrong. Please try again.'
}

function notifyIfSessionExpired(err, result) {
  const code = result?.code || err?.code || ''
  const msg = String(result?.error || err?.message || '')
  if (code === 'SESSION_EXPIRED' || /session expired/i.test(msg)) {
    const sessionErr = createApiError(msg || 'Your session expired. Please sign in again.', 'SESSION_EXPIRED')
    if (sessionExpiredHandler) {
      try {
        sessionExpiredHandler(sessionErr)
      } catch {
        // Ignore errors from listener cleanup
      }
    }
    return sessionErr
  }
  return null
}

export function validateAppsScriptUrl(rawUrl) {
  const trimmed = String(rawUrl || '').trim()
  if (!trimmed) {
    return {
      valid: false,
      url: '',
      host: '',
      error: 'VITE_APPS_SCRIPT_URL is not configured. Add it in Vercel Project Settings -> Environment Variables and redeploy.',
    }
  }
  if (/google\.com\/url/i.test(trimmed)) {
    return {
      valid: false,
      url: trimmed,
      host: 'www.google.com',
      error: 'VITE_APPS_SCRIPT_URL is a google.com/url redirect link instead of the direct Apps Script /exec URL. Replace it in Vercel Environment Variables and trigger a fresh Vercel deploy.',
    }
  }
  if (/\/dev(?:[?#]|$)/i.test(trimmed)) {
    return {
      valid: false,
      url: trimmed,
      host: 'script.google.com',
      error: 'VITE_APPS_SCRIPT_URL uses a /dev test URL instead of a /exec deployment URL. Deploy as Web app and copy the /exec URL.',
    }
  }
  if (!APPS_SCRIPT_URL_REGEX.test(trimmed)) {
    let host = ''
    try {
      host = new URL(trimmed).host
    } catch {
      host = ''
    }
    return {
      valid: false,
      url: trimmed,
      host,
      error: 'VITE_APPS_SCRIPT_URL must match https://script.google.com/macros/s/<ID>/exec. Update Vercel Environment Variables and redeploy.',
    }
  }
  const parsed = new URL(trimmed)
  return {
    valid: true,
    url: trimmed,
    host: parsed.host,
    error: '',
  }
}

export function jsonpGet(rawUrl, params = {}, options = {}) {
  const check = validateAppsScriptUrl(rawUrl)
  if (!check.valid) {
    return Promise.reject(createApiError(check.error, 'INVALID_URL'))
  }
  if (typeof document === 'undefined' || typeof window === 'undefined') {
    return Promise.reject(createApiError('JSONP GET requires a browser environment.', 'NO_DOM'))
  }

  const timeoutMs = Number(options.timeoutMs || DEFAULT_TIMEOUT_MS)
  const cbName = `__amsJsonp_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`

  return new Promise((resolve, reject) => {
    let settled = false
    let timerId = null
    let script = null

    const cleanup = ({ keepSilentStub = false } = {}) => {
      if (timerId !== null) {
        clearTimeout(timerId)
        timerId = null
      }
      if (keepSilentStub && typeof Object.defineProperty === 'function') {
        try {
          Object.defineProperty(window, cbName, {
            value: () => {
              try {
                delete window[cbName]
              } catch {
                window[cbName] = undefined
              }
            },
            configurable: true,
            enumerable: false,
            writable: true,
          })
          setTimeout(() => {
            try {
              delete window[cbName]
            } catch {
              window[cbName] = undefined
            }
          }, 60000)
        } catch {
          try {
            delete window[cbName]
          } catch {
            window[cbName] = undefined
          }
        }
      } else {
        try {
          delete window[cbName]
        } catch {
          window[cbName] = undefined
        }
      }
      if (script && script.parentNode) {
        script.parentNode.removeChild(script)
      }
    }

    const finishError = (err, keepSilentStub = false) => {
      if (settled) return
      settled = true
      try {
        reject(err)
      } finally {
        cleanup({ keepSilentStub })
      }
    }

    const finishSuccess = (payload) => {
      if (settled) return
      settled = true
      try {
        resolve(payload)
      } finally {
        cleanup({ keepSilentStub: false })
      }
    }

    window[cbName] = (payload) => {
      if (!payload || typeof payload !== 'object') {
        finishError(createApiError('Apps Script returned an invalid JSONP response.', 'INVALID_RESPONSE'))
        return
      }
      if (payload.ok === false) {
        const sessionErr = notifyIfSessionExpired(null, payload)
        if (sessionErr) {
          finishError(sessionErr)
          return
        }
        finishError(createApiError(payload.error || 'Apps Script request failed.', payload.code || 'REMOTE_ERROR'))
        return
      }
      finishSuccess(payload)
    }

    try {
      const targetUrl = new URL(check.url)
      Object.entries(params || {}).forEach(([key, value]) => {
        if (value !== undefined && value !== null && value !== '') {
          targetUrl.searchParams.set(key, String(value))
        }
      })
      targetUrl.searchParams.set('callback', cbName)

      script = document.createElement('script')
      script.async = true
      script.src = targetUrl.toString()
      script.onerror = () => {
        finishError(createApiError(
          'JSONP read failed or was blocked (Apps Script may have returned an HTML sign-in page instead of JavaScript). Set Deploy -> Manage deployments -> "Who has access" to "Anyone".',
          'JSONP_LOAD_ERROR',
        ), true)
      }

      timerId = setTimeout(() => {
        finishError(createApiError(`Google Sheet read timed out after ${Math.round(timeoutMs / 1000)} seconds.`, 'TIMEOUT'), true)
      }, timeoutMs)

      const parent = document.head || document.body || document.documentElement
      parent.appendChild(script)
    } catch (error) {
      finishError(createApiError(error?.message || 'Failed to start JSONP request.', 'JSONP_INIT_ERROR'))
    }
  })
}

export async function postAction(rawUrl, action, data = {}, token = '', options = {}) {
  const check = validateAppsScriptUrl(rawUrl)
  if (!check.valid) {
    throw createApiError(check.error, 'INVALID_URL')
  }

  const timeoutMs = Number(options.timeoutMs || DEFAULT_TIMEOUT_MS)
  const retryCount = Number(options._jsonpRedirectRetry || 0)
  const netRetryCount = Number(options._networkRetry || 0)
  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null
  const timerId = controller
    ? setTimeout(() => controller.abort(), timeoutMs)
    : null

  let response
  try {
    response = await fetch(check.url, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({ action, data, token }),
      cache: 'no-store',
      credentials: 'omit',
      redirect: 'follow',
      ...(controller ? { signal: controller.signal } : {}),
    })
  } catch (err) {
    if (timerId !== null) clearTimeout(timerId)
    const isOnline = typeof navigator === 'undefined' ? true : navigator.onLine !== false
    if (action === 'login' && isOnline && netRetryCount < 1 && err?.name !== 'AbortError') {
      await new Promise((resolve) => setTimeout(resolve, 350))
      return postAction(rawUrl, action, data, token, { ...options, _networkRetry: netRetryCount + 1 })
    }
    if (err?.name === 'AbortError') {
      throw createApiError(`Google Apps Script request timed out after ${Math.round(timeoutMs / 1000)} seconds.`, 'TIMEOUT')
    }
    const detail = err?.message ? ` (${err.message})` : ''
    throw createApiError(
      `Cannot reach Google Apps Script. Check internet connection and verify Deploy -> Manage deployments has "Who has access" set to "Anyone".${detail}`,
      'NETWORK_ERROR',
    )
  } finally {
    if (timerId !== null) clearTimeout(timerId)
  }

  if (response.url && /accounts\.google\.com/i.test(response.url)) {
    throw createApiError(
      'Google Apps Script redirected to Google Sign-In. In Deploy -> Manage deployments -> Edit, set "Execute as: Me" and "Who has access: Anyone".',
      'ACCESS_DENIED',
    )
  }

  const contentType = response.headers?.get?.('content-type') || ''
  let rawText = ''
  try {
    rawText = await response.text()
  } catch {
    throw createApiError(`Failed to read Apps Script response (${response.status}).`, 'READ_ERROR')
  }

  if (!response.ok) {
    throw createApiError(
      `Google Sheets request failed (${response.status}). Verify deployment URL and set "Who has access" to "Anyone".`,
      'HTTP_ERROR',
    )
  }

  if ((contentType && /text\/html/i.test(contentType)) || /^\s*<!doctype|^\s*<html/i.test(rawText)) {
    throw createApiError(
      'Google Apps Script returned an HTML page instead of JSON. In Deploy -> Manage deployments -> Edit, set "Who has access" to "Anyone" and deploy a new version.',
      'HTML_RESPONSE',
    )
  }

  let result
  try {
    result = JSON.parse(rawText)
  } catch {
    throw createApiError(
      'Google Apps Script returned invalid JSON. Redeploy Code.gs with "Who has access" set to "Anyone".',
      'INVALID_JSON',
    )
  }

  if (!result || !result.ok) {
    const sessionErr = notifyIfSessionExpired(null, result)
    if (sessionErr) throw sessionErr
    if (/include a jsonp callback/i.test(String(result?.error || ''))) {
      if (retryCount < 1) {
        await new Promise((resolve) => setTimeout(resolve, 180))
        return postAction(rawUrl, action, data, token, { ...options, _jsonpRedirectRetry: retryCount + 1 })
      }
      throw createApiError(
        'The server redirected the save request. Please check your internet connection or refresh the page and try again.',
        'REDIRECT_ERROR',
      )
    }
    throw createApiError(result?.error || 'The Google Sheets request was not successful.', result?.code || 'REMOTE_ERROR')
  }

  return result
}

export async function testPingGet(rawUrl, options = {}) {
  const check = validateAppsScriptUrl(rawUrl)
  const started = typeof performance !== 'undefined' && performance.now ? performance.now() : Date.now()
  if (!check.valid) {
    return {
      ok: false,
      version: '',
      sheetsReady: null,
      host: check.host || '',
      latencyMs: 0,
      error: check.error,
    }
  }
  const timeoutMs = Number(options.timeoutMs || PING_TIMEOUT_MS)
  const maxRetries = options.retries !== undefined ? Number(options.retries) : 1
  const isOnline = typeof navigator === 'undefined' ? true : navigator.onLine !== false
  try {
    let payload
    try {
      payload = await jsonpGet(check.url, { action: 'ping' }, { timeoutMs })
    } catch (firstErr) {
      if (isOnline && maxRetries > 0 && (firstErr?.code === 'JSONP_LOAD_ERROR' || firstErr?.code === 'TIMEOUT')) {
        await new Promise((resolve) => setTimeout(resolve, 300))
        payload = await jsonpGet(check.url, { action: 'ping' }, { timeoutMs })
      } else {
        throw firstErr
      }
    }
    const ended = typeof performance !== 'undefined' && performance.now ? performance.now() : Date.now()
    return {
      ok: Boolean(payload?.ok),
      version: String(payload?.version || ''),
      sheetsReady: payload?.sheetsReady === undefined ? null : Boolean(payload.sheetsReady),
      host: check.host,
      latencyMs: Math.max(1, Math.round(ended - started)),
      error: '',
    }
  } catch (err) {
    const ended = typeof performance !== 'undefined' && performance.now ? performance.now() : Date.now()
    return {
      ok: false,
      version: '',
      sheetsReady: null,
      host: check.host,
      latencyMs: Math.max(1, Math.round(ended - started)),
      error: err?.message || 'JSONP GET ping failed.',
    }
  }
}

export async function testPingPost(rawUrl, options = {}) {
  const check = validateAppsScriptUrl(rawUrl)
  const started = typeof performance !== 'undefined' && performance.now ? performance.now() : Date.now()
  if (!check.valid) {
    return {
      ok: false,
      version: '',
      sheetsReady: null,
      host: check.host || '',
      latencyMs: 0,
      error: check.error,
    }
  }
  const timeoutMs = Number(options.timeoutMs || PING_TIMEOUT_MS)
  const maxRetries = options.retries !== undefined ? Number(options.retries) : 1
  const isOnline = typeof navigator === 'undefined' ? true : navigator.onLine !== false
  try {
    let payload
    try {
      payload = await postAction(check.url, 'ping', {}, '', { timeoutMs })
    } catch (firstErr) {
      if (isOnline && maxRetries > 0 && ['NETWORK_ERROR', 'TIMEOUT', 'REDIRECT_ERROR'].includes(firstErr?.code)) {
        await new Promise((resolve) => setTimeout(resolve, 250))
        payload = await postAction(check.url, 'ping', {}, '', { timeoutMs })
      } else {
        throw firstErr
      }
    }
    const ended = typeof performance !== 'undefined' && performance.now ? performance.now() : Date.now()
    return {
      ok: Boolean(payload?.ok),
      version: String(payload?.version || ''),
      sheetsReady: payload?.sheetsReady === undefined ? null : Boolean(payload.sheetsReady),
      host: check.host,
      latencyMs: Math.max(1, Math.round(ended - started)),
      error: '',
    }
  } catch (err) {
    const ended = typeof performance !== 'undefined' && performance.now ? performance.now() : Date.now()
    return {
      ok: false,
      version: '',
      sheetsReady: null,
      host: check.host,
      latencyMs: Math.max(1, Math.round(ended - started)),
      error: err?.message || 'POST ping failed.',
    }
  }
}

export async function getAllData(rawUrl, token, options = {}) {
  if (!token) {
    const err = createApiError('Your session expired. Please sign in again.', 'SESSION_EXPIRED')
    notifyIfSessionExpired(err, null)
    throw err
  }
  const params = { action: 'getAllData', token }
  const postData = {}
  if (options?.year && Number(options.year) > 2000) {
    params.year = String(Number(options.year))
    postData.year = Number(options.year)
  }
  if (options?.allYears) {
    params.allYears = '1'
    postData.allYears = '1'
  }
  if (options?.fullHistory) {
    params.fullHistory = '1'
    postData.fullHistory = '1'
  }
  try {
    const payload = await jsonpGet(rawUrl, params, options)
    return payload.data
  } catch (err) {
    if (err?.code === 'JSONP_LOAD_ERROR' || err?.code === 'TIMEOUT') {
      const postPayload = await postAction(rawUrl, 'getAllData', postData, token, options)
      return postPayload.data
    }
    throw err
  }
}

export async function getVersion(rawUrl, token, options = {}) {
  if (!token) {
    const err = createApiError('Your session expired. Please sign in again.', 'SESSION_EXPIRED')
    notifyIfSessionExpired(err, null)
    throw err
  }
  const timeoutMs = Number(options.timeoutMs || PING_TIMEOUT_MS)
  let payload
  try {
    payload = await jsonpGet(rawUrl, { action: 'getVersion', token }, { timeoutMs })
  } catch (err) {
    if (err?.code === 'JSONP_LOAD_ERROR' || err?.code === 'TIMEOUT') {
      payload = await postAction(rawUrl, 'getVersion', {}, token, { timeoutMs })
    } else {
      throw err
    }
  }
  return {
    dataVersion: Number(payload?.data?.dataVersion ?? payload?.dataVersion ?? 0),
    serverTime: payload?.data?.serverTime || payload?.serverTime || '',
  }
}

export function getPendingWrites() {
  try {
    const raw = localStorage.getItem(PENDING_WRITES_KEY)
    const parsed = raw ? JSON.parse(raw) : []
    return Array.isArray(parsed) ? parsed : []
  } catch {
    return []
  }
}

function savePendingWrites(queue) {
  try {
    localStorage.setItem(PENDING_WRITES_KEY, JSON.stringify(queue))
  } catch {
    // Ignore storage quota errors
  }
  if (typeof window !== 'undefined' && typeof CustomEvent !== 'undefined') {
    window.dispatchEvent(new CustomEvent('ams-queue-change', { detail: { count: queue.length } }))
  }
}

export function enqueuePendingWrite(action, data, errorMessage = '') {
  const queue = getPendingWrites()
  const entry = {
    id: typeof crypto !== 'undefined' && crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2)}`,
    action,
    data,
    queuedAt: new Date().toISOString(),
    ...(errorMessage ? { lastError: String(errorMessage) } : {}),
  }
  queue.push(entry)
  savePendingWrites(queue)
  return queue.length
}

export function clearPendingWrites() {
  savePendingWrites([])
}

export const EXPORT_TIMEOUT_MS = 90000

export async function retryFailedWrites(rawUrl, token) {
  const queue = getPendingWrites()
  if (!queue.length) return { flushed: 0, remaining: 0 }
  if (!token) return { flushed: 0, remaining: queue.length, error: 'Sign in first to retry pending changes.' }

  let flushed = 0
  while (queue.length > 0) {
    const item = queue[0]
    try {
      await postAction(rawUrl, item.action, item.data, token)
      queue.shift()
      flushed += 1
      savePendingWrites(queue)
    } catch (err) {
      queue[0] = { ...item, lastError: err?.message || 'Write failed' }
      savePendingWrites(queue)
      return { flushed, remaining: queue.length, error: err?.message || 'Retry failed.', code: err?.code || '' }
    }
  }
  return { flushed, remaining: 0 }
}
