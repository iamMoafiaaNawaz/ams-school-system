// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  PENDING_WRITES_KEY,
  clearPendingWrites,
  enqueuePendingWrite,
  getAllData,
  getPendingWrites,
  getVersion,
  jsonpGet,
  postAction,
  retryFailedWrites,
  setSessionExpiredHandler,
  testPingGet,
  testPingPost,
  validateAppsScriptUrl,
} from './apiClient.js'

const VALID_URL = 'https://script.google.com/macros/s/AKfycbwGyys_p2LYRYcruFuv0jeZh6A0dKYIg4Y1_UQ-7g099XuYLpXwS6IPrVs15A431EyAqw/exec'

describe('apiClient — URL validation, JSONP reads, session expiry & failed-write queue', () => {
  beforeEach(() => {
    localStorage.clear()
    document.head.innerHTML = ''
    setSessionExpiredHandler(null)
  })

  afterEach(() => {
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
    vi.useRealTimers()
    setSessionExpiredHandler(null)
  })

  it('rejects google.com/url redirects and /dev deployments while accepting valid /exec URLs', () => {
    const redirectCheck = validateAppsScriptUrl('https://www.google.com/url?sa=E&q=https://script.google.com/macros/s/abc/exec')
    expect(redirectCheck.valid).toBe(false)
    expect(redirectCheck.error).toMatch(/redirect/i)

    const devCheck = validateAppsScriptUrl('https://script.google.com/macros/s/AKfycb123/dev')
    expect(devCheck.valid).toBe(false)
    expect(devCheck.error).toMatch(/\/exec/i)

    const emptyCheck = validateAppsScriptUrl('')
    expect(emptyCheck.valid).toBe(false)

    const validCheck = validateAppsScriptUrl(`  ${VALID_URL}  `)
    expect(validCheck).toMatchObject({
      valid: true,
      url: VALID_URL,
      host: 'script.google.com',
      error: '',
    })
  })

  it('jsonpGet injects a script tag, invokes callback, resolves data, and cleans up DOM/window', async () => {
    const appendSpy = vi.spyOn(document.head, 'appendChild').mockImplementation((script) => {
      const srcUrl = new URL(script.src)
      const cbName = srcUrl.searchParams.get('callback')
      expect(cbName).toMatch(/^__amsJsonp_/)
      expect(srcUrl.searchParams.get('action')).toBe('ping')
      setTimeout(() => {
        window[cbName]({ ok: true, version: '2.1.0', sheetsReady: true })
      }, 0)
      return script
    })

    const res = await jsonpGet(VALID_URL, { action: 'ping' })
    expect(appendSpy).toHaveBeenCalledTimes(1)
    expect(res).toMatchObject({ ok: true, version: '2.1.0', sheetsReady: true })

    const leakedKeys = Object.keys(window).filter((k) => k.startsWith('__amsJsonp_'))
    expect(leakedKeys).toHaveLength(0)
    expect(document.head.querySelectorAll('script')).toHaveLength(0)
  })

  it('jsonpGet triggers onerror and cleans up script/callback', async () => {
    vi.spyOn(document.head, 'appendChild').mockImplementation((script) => {
      setTimeout(() => {
        script.onerror?.(new Event('error'))
      }, 0)
      return script
    })

    await expect(jsonpGet(VALID_URL, { action: 'ping' })).rejects.toThrow(/JSONP read failed or was blocked/i)
    expect(Object.keys(window).filter((k) => k.startsWith('__amsJsonp_'))).toHaveLength(0)
  })

  it('jsonpGet times out cleanly when script never responds and ignores late callbacks without throwing Script error', async () => {
    vi.useFakeTimers()
    let capturedScript = null
    vi.spyOn(document.head, 'appendChild').mockImplementation((script) => {
      capturedScript = script
      return script
    })

    const promise = jsonpGet(VALID_URL, { action: 'getAllData', token: 'tok' }, { timeoutMs: 2000 })
    const assertion = expect(promise).rejects.toThrow(/timed out/i)
    await vi.advanceTimersByTimeAsync(2100)
    await assertion
    expect(Object.keys(window).filter((k) => k.startsWith('__amsJsonp_'))).toHaveLength(0)

    const cbName = new URL(capturedScript.src).searchParams.get('callback')
    expect(() => window[cbName]?.({ ok: true, data: {} })).not.toThrow()
    expect(window[cbName]).toBeUndefined()
  })

  it('fires sessionExpiredHandler on SESSION_EXPIRED from both jsonpGet and postAction', async () => {
    const expiredSpy = vi.fn()
    setSessionExpiredHandler(expiredSpy)

    vi.spyOn(document.head, 'appendChild').mockImplementation((script) => {
      const cbName = new URL(script.src).searchParams.get('callback')
      setTimeout(() => {
        window[cbName]({ ok: false, code: 'SESSION_EXPIRED', error: 'Your session expired.' })
      }, 0)
      return script
    })

    await expect(getAllData(VALID_URL, 'expired-tok')).rejects.toThrow(/session expired/i)
    expect(expiredSpy).toHaveBeenCalledTimes(1)

    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({
      ok: true,
      url: VALID_URL,
      headers: { get: () => 'application/json' },
      text: async () => JSON.stringify({ ok: false, error: 'Your session expired. Sign in again.' }),
    }))

    await expect(getVersion(VALID_URL, 'expired-tok')).rejects.toThrow(/session expired/i)
    await expect(postAction(VALID_URL, 'saveSettings', {}, 'expired-tok')).rejects.toThrow(/session expired/i)
    expect(expiredSpy).toHaveBeenCalledTimes(3)
  })

  it('testPingGet and testPingPost return structured latency, host, version, and sheetsReady', async () => {
    vi.spyOn(document.head, 'appendChild').mockImplementation((script) => {
      const cbName = new URL(script.src).searchParams.get('callback')
      setTimeout(() => window[cbName]({ ok: true, version: '2.1.0', sheetsReady: true }), 0)
      return script
    })
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({
      ok: true,
      url: VALID_URL,
      headers: { get: () => 'application/json' },
      text: async () => JSON.stringify({ ok: true, version: '2.1.0', sheetsReady: true }),
    }))

    const getRes = await testPingGet(VALID_URL)
    expect(getRes).toMatchObject({ ok: true, version: '2.1.0', sheetsReady: true, host: 'script.google.com' })
    expect(typeof getRes.latencyMs).toBe('number')

    const postRes = await testPingPost(VALID_URL)
    expect(postRes).toMatchObject({ ok: true, version: '2.1.0', sheetsReady: true, host: 'script.google.com' })
    expect(typeof postRes.latencyMs).toBe('number')
  })

  it('queues failed writes in localStorage and flushes/retains accurately on retryFailedWrites', async () => {
    clearPendingWrites()
    enqueuePendingWrite('saveStudent', { student: { id: '26001', className: 'Nine' }, mode: 'update' }, 'Network timeout')
    enqueuePendingWrite('recordPayment', { studentId: '26001', month: 'December 2026', amount: 10 }, 'Network timeout')

    expect(getPendingWrites()).toHaveLength(2)
    expect(JSON.parse(localStorage.getItem(PENDING_WRITES_KEY))).toHaveLength(2)

    // First item succeeds, second item fails -> second stays in queue
    let callIdx = 0
    vi.stubGlobal('fetch', vi.fn().mockImplementation(async () => {
      callIdx += 1
      if (callIdx === 1) {
        return {
          ok: true,
          url: VALID_URL,
          headers: { get: () => 'application/json' },
          text: async () => JSON.stringify({ ok: true, data: { saved: true } }),
        }
      }
      throw new TypeError('Failed to fetch')
    }))

    const partial = await retryFailedWrites(VALID_URL, 'tok-1')
    expect(partial.flushed).toBe(1)
    expect(partial.remaining).toBe(1)
    expect(getPendingWrites()).toHaveLength(1)
    expect(getPendingWrites()[0].action).toBe('recordPayment')

    // Now remaining item succeeds
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({
      ok: true,
      url: VALID_URL,
      headers: { get: () => 'application/json' },
      text: async () => JSON.stringify({ ok: true, data: { id: '26001-December-2026' } }),
    }))
    const done = await retryFailedWrites(VALID_URL, 'tok-1')
    expect(done).toMatchObject({ flushed: 1, remaining: 0 })
    expect(getPendingWrites()).toHaveLength(0)
  })

  it('testPingPost retries once on transient NETWORK_ERROR and preserves error detail when both fail', async () => {
    const fetchMock = vi.fn()
      .mockRejectedValueOnce(new TypeError('Failed to fetch'))
      .mockResolvedValueOnce({
        ok: true,
        url: VALID_URL,
        headers: { get: () => 'application/json' },
        text: async () => JSON.stringify({ ok: true, version: '2.2.0', sheetsReady: true }),
      })
    vi.stubGlobal('fetch', fetchMock)

    const recovered = await testPingPost(VALID_URL)
    expect(fetchMock).toHaveBeenCalledTimes(2)
    expect(recovered).toMatchObject({ ok: true, version: '2.2.0', sheetsReady: true })

    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('CORS blocked')))
    const failed = await testPingPost(VALID_URL)
    expect(failed.ok).toBe(false)
    expect(failed.error).toMatch(/Cannot reach Google Apps Script/i)
    expect(failed.error).toMatch(/CORS blocked/)

    // testPingGet retries once on transient JSONP_LOAD_ERROR
    let getAttempt = 0
    vi.spyOn(document.head, 'appendChild').mockImplementation((script) => {
      getAttempt += 1
      const cbName = new URL(script.src).searchParams.get('callback')
      setTimeout(() => {
        if (getAttempt === 1) script.onerror?.(new Event('error'))
        else window[cbName]?.({ ok: true, version: '2.6.0', sheetsReady: true })
      }, 0)
      return script
    })
    const getRecovered = await testPingGet(VALID_URL)
    expect(getAttempt).toBe(2)
    expect(getRecovered).toMatchObject({ ok: true, version: '2.6.0', sheetsReady: true })
  })

  it('falls back to POST for getAllData and getVersion on JSONP_LOAD_ERROR/TIMEOUT, but never on SESSION_EXPIRED', async () => {
    vi.spyOn(document.head, 'appendChild').mockImplementation((script) => {
      setTimeout(() => {
        script.onerror?.(new Event('error'))
      }, 0)
      return script
    })

    const fetchMock = vi.fn().mockImplementation(async (_url, init) => {
      const body = JSON.parse(init.body)
      if (body.action === 'getAllData') {
        return {
          ok: true,
          url: VALID_URL,
          headers: { get: () => 'application/json' },
          text: async () => JSON.stringify({ ok: true, data: { students: [{ id: '26001' }], dataVersion: 4 } }),
        }
      }
      if (body.action === 'getVersion') {
        return {
          ok: true,
          url: VALID_URL,
          headers: { get: () => 'application/json' },
          text: async () => JSON.stringify({ ok: true, data: { dataVersion: 4, serverTime: '2026-12-14T10:00:00Z' } }),
        }
      }
      throw new Error('Unexpected action')
    })
    vi.stubGlobal('fetch', fetchMock)

    const allData = await getAllData(VALID_URL, 'tok-live', { year: 2026 })
    expect(allData.students).toHaveLength(1)
    expect(allData.dataVersion).toBe(4)

    const ver = await getVersion(VALID_URL, 'tok-live')
    expect(ver.dataVersion).toBe(4)
    expect(fetchMock).toHaveBeenCalledTimes(2)

    // When JSONP returns SESSION_EXPIRED, getAllData must fail immediately without calling POST fallback
    vi.spyOn(document.head, 'appendChild').mockImplementation((script) => {
      const cbName = new URL(script.src).searchParams.get('callback')
      setTimeout(() => {
        window[cbName]({ ok: false, code: 'SESSION_EXPIRED', error: 'Your session expired.' })
      }, 0)
      return script
    })
    const postSpy = vi.fn()
    vi.stubGlobal('fetch', postSpy)
    await expect(getAllData(VALID_URL, 'expired-tok')).rejects.toThrow(/session expired/i)
    expect(postSpy).not.toHaveBeenCalled()
  })
})

