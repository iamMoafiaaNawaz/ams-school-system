// AMS Model School — Storage Namespace Management (Isolation for Automated Tests)

export function getTestNamespace() {
  if (typeof window !== 'undefined') {
    try {
      const search = window.location?.search || ''
      if (search.includes('testMode=true') || search.includes('testMode=1')) {
        const match = search.match(/testId=([a-zA-Z0-9_-]+)/)
        const ns = match ? match[1] : 'automated'
        try {
          window.sessionStorage?.setItem('ams-test-mode', ns)
        } catch {
          // ignore
        }
        return ns
      }
      if (window.__AMS_TEST_MODE__) {
        return typeof window.__AMS_TEST_MODE__ === 'string' ? window.__AMS_TEST_MODE__ : 'automated'
      }
      const sessionFlag = window.sessionStorage?.getItem('ams-test-mode')
      if (sessionFlag) return sessionFlag
    } catch {
      // ignore
    }
  }
  if (typeof globalThis !== 'undefined' && globalThis.__AMS_TEST_MODE__) {
    return typeof globalThis.__AMS_TEST_MODE__ === 'string' ? globalThis.__AMS_TEST_MODE__ : 'automated'
  }
  return null
}

export function isTestMode() {
  return Boolean(getTestNamespace())
}

export function getNamespacedKey(baseKey) {
  const ns = getTestNamespace()
  if (!ns) return baseKey
  return `ams-test-${ns}-${baseKey}`
}
