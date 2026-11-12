// AMS Model School — Authentication & Web Crypto PBKDF2 Password Hashing (Item 4)
import { getNamespacedKey } from './storage.js'

export const AUTH_STORAGE_KEY = 'ams-local-auth'
export const LOCKOUT_STORAGE_KEY = 'ams-auth-lockout'
export const SESSION_STORAGE_KEY = 'ams-auth-session'
export const MAX_FAILED_ATTEMPTS = 5
export const LOCKOUT_DURATION_MS = 60 * 1000 // 1 minute

export const getEffectiveAuthKey = () => getNamespacedKey(AUTH_STORAGE_KEY)
export const getEffectiveLockoutKey = () => getNamespacedKey(LOCKOUT_STORAGE_KEY)
export const getEffectiveSessionKey = () => getNamespacedKey(SESSION_STORAGE_KEY)
export const getEffectiveRememberKey = () => getNamespacedKey(REMEMBER_ME_KEY)

function getStorage() {
  if (typeof globalThis !== 'undefined' && globalThis.localStorage) {
    return globalThis.localStorage
  }
  return null
}

function bufferToHex(buffer) {
  const bytes = new Uint8Array(buffer)
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('')
}

function hexToBytes(hex) {
  const bytes = new Uint8Array(hex.length / 2)
  for (let i = 0; i < bytes.length; i++) {
    bytes[i] = parseInt(hex.substr(i * 2, 2), 16)
  }
  return bytes
}

export async function hashPassword(password, existingSaltHex = null) {
  const enc = new TextEncoder()
  const passwordBytes = enc.encode(String(password || ''))

  const saltBytes = existingSaltHex
    ? hexToBytes(existingSaltHex)
    : globalThis.crypto.getRandomValues(new Uint8Array(16))
  const saltHex = existingSaltHex || bufferToHex(saltBytes)

  const keyMaterial = await globalThis.crypto.subtle.importKey(
    'raw',
    passwordBytes,
    { name: 'PBKDF2' },
    false,
    ['deriveBits'],
  )

  const derivedBits = await globalThis.crypto.subtle.deriveBits(
    {
      name: 'PBKDF2',
      salt: saltBytes,
      iterations: 100000,
      hash: 'SHA-256',
    },
    keyMaterial,
    256,
  )

  const hashHex = bufferToHex(derivedBits)
  return `${saltHex}:${hashHex}`
}

export async function verifyPassword(password, storedSaltAndHash) {
  if (!password || !storedSaltAndHash) return false
  const parts = storedSaltAndHash.split(':')
  if (parts.length !== 2) return false
  const [saltHex, expectedHashHex] = parts
  const computed = await hashPassword(password, saltHex)
  const computedHashHex = computed.split(':')[1]
  return computedHashHex === expectedHashHex
}

export function getLocalAuth() {
  const storage = getStorage()
  if (!storage) return { initialized: false, users: {} }
  try {
    const raw = storage.getItem(getEffectiveAuthKey())
    if (!raw) return { initialized: false, users: {} }
    const parsed = JSON.parse(raw)
    return {
      initialized: Boolean(parsed.initialized),
      users: parsed.users || {},
    }
  } catch {
    return { initialized: false, users: {} }
  }
}

export function saveLocalAuth(authData) {
  const storage = getStorage()
  if (storage) {
    storage.setItem(getEffectiveAuthKey(), JSON.stringify(authData))
  }
  return authData
}

export function getLockoutState() {
  const storage = getStorage()
  if (!storage) return { failedAttempts: 0, lockUntil: 0, isLocked: false, remainingSeconds: 0 }
  try {
    const raw = storage.getItem(getEffectiveLockoutKey())
    if (!raw) return { failedAttempts: 0, lockUntil: 0, isLocked: false, remainingSeconds: 0 }
    const parsed = JSON.parse(raw)
    const now = Date.now()
    const lockUntil = Number(parsed.lockUntil) || 0
    const isLocked = lockUntil > now
    const remainingSeconds = isLocked ? Math.ceil((lockUntil - now) / 1000) : 0
    return {
      failedAttempts: Number(parsed.failedAttempts) || 0,
      lockUntil,
      isLocked,
      remainingSeconds,
    }
  } catch {
    return { failedAttempts: 0, lockUntil: 0, isLocked: false, remainingSeconds: 0 }
  }
}

export function recordFailedAttempt() {
  const storage = getStorage()
  const current = getLockoutState()
  const nextAttempts = current.failedAttempts + 1
  let lockUntil = current.lockUntil
  if (nextAttempts >= MAX_FAILED_ATTEMPTS) {
    lockUntil = Date.now() + LOCKOUT_DURATION_MS
  }
  const updated = { failedAttempts: nextAttempts, lockUntil }
  if (storage) {
    storage.setItem(getEffectiveLockoutKey(), JSON.stringify(updated))
  }
  return {
    ...updated,
    isLocked: lockUntil > Date.now(),
    remainingSeconds: Math.ceil(Math.max(0, lockUntil - Date.now()) / 1000),
  }
}

export function clearLockoutState() {
  const storage = getStorage()
  if (storage) {
    storage.removeItem(getEffectiveLockoutKey())
  }
}

export async function initializeFirstRunPasswords({ ownerPassword, adminPassword }) {
  if (!ownerPassword || String(ownerPassword).trim().length < 4) {
    throw new Error('Owner password must be at least 4 characters long.')
  }
  if (!adminPassword || String(adminPassword).trim().length < 4) {
    throw new Error('Admin password must be at least 4 characters long.')
  }

  const ownerHash = await hashPassword(ownerPassword.trim())
  const adminHash = await hashPassword(adminPassword.trim())

  const authData = {
    initialized: true,
    users: {
      Owner: {
        role: 'Owner',
        name: 'School Owner',
        passwordHash: ownerHash,
        updatedAt: new Date().toISOString(),
      },
      Admin: {
        role: 'Admin',
        name: 'School Administrator',
        passwordHash: adminHash,
        updatedAt: new Date().toISOString(),
      },
    },
  }

  saveLocalAuth(authData)
  clearLockoutState()
  return authData
}

export async function authenticateLocalUser(role, password) {
  const lockout = getLockoutState()
  if (lockout.isLocked) {
    throw new Error(`Too many failed attempts. Login locked for ${lockout.remainingSeconds}s.`)
  }

  const authData = getLocalAuth()
  if (!authData.initialized) {
    throw new Error('First run setup required: set Owner and Admin passwords first.')
  }

  const user = authData.users?.[role]
  if (!user || !user.passwordHash) {
    recordFailedAttempt()
    throw new Error(`No account found for role "${role}".`)
  }

  const valid = await verifyPassword(password, user.passwordHash)
  if (!valid) {
    const nextLock = recordFailedAttempt()
    if (nextLock.isLocked) {
      throw new Error(`Incorrect password. 5 failed attempts reached. Locked for 60s.`)
    }
    const remaining = MAX_FAILED_ATTEMPTS - nextLock.failedAttempts
    throw new Error(`Incorrect password for ${role}. (${remaining} attempt${remaining === 1 ? '' : 's'} remaining)`)
  }

  clearLockoutState()
  return {
    role: user.role,
    name: user.name || (user.role === 'Owner' ? 'School Owner' : 'School Administrator'),
  }
}

export async function updateLocalPassword({ actorRole, targetRole, currentPassword, newPassword }) {
  if (!newPassword || String(newPassword).trim().length < 4) {
    throw new Error('New password must be at least 4 characters long.')
  }

  const authData = getLocalAuth()
  if (!authData.initialized) {
    throw new Error('System credentials are not yet initialized.')
  }

  if (actorRole !== 'Owner' && actorRole !== targetRole) {
    throw new Error('Only the school Owner can change other user passwords.')
  }

  // If user is changing their own password, verify current password
  if (actorRole === targetRole) {
    const user = authData.users[targetRole]
    if (!user || !user.passwordHash) {
      throw new Error('Target user account not found.')
    }
    const valid = await verifyPassword(currentPassword, user.passwordHash)
    if (!valid) {
      throw new Error('Current password is incorrect.')
    }
  }

  const newHash = await hashPassword(newPassword.trim())
  authData.users[targetRole] = {
    ...authData.users[targetRole],
    role: targetRole,
    passwordHash: newHash,
    updatedAt: new Date().toISOString(),
  }

  saveLocalAuth(authData)
  return true
}

export const REMEMBER_ME_KEY = 'ams-remember-me'
export const DEFAULT_TIMEOUT_MINUTES = 60

function getSessionStorage() {
  if (typeof globalThis !== 'undefined' && globalThis.sessionStorage) {
    return globalThis.sessionStorage
  }
  return null
}

function getLocalStorage() {
  if (typeof globalThis !== 'undefined' && globalThis.localStorage) {
    return globalThis.localStorage
  }
  return null
}

export function isRememberMeEnabled() {
  const local = getLocalStorage()
  return local ? local.getItem(getEffectiveRememberKey()) === 'true' : false
}

export function setRememberMeEnabled(enabled) {
  const local = getLocalStorage()
  if (!local) return
  if (enabled) {
    local.setItem(getEffectiveRememberKey(), 'true')
  } else {
    local.removeItem(getEffectiveRememberKey())
    local.removeItem(getEffectiveSessionKey())
  }
}

export function getActiveSession(timeoutMinutes = DEFAULT_TIMEOUT_MINUTES) {
  const sessionStore = getSessionStorage()
  const localStore = getLocalStorage()
  const rememberMe = isRememberMeEnabled()

  let raw = sessionStore?.getItem(getEffectiveSessionKey())
  if (!raw && rememberMe && localStore) {
    raw = localStore.getItem(getEffectiveSessionKey())
  }
  if (!raw) return null

  try {
    const session = JSON.parse(raw)
    const now = Date.now()
    const lastActive = Number(session.lastActive || session.loginTime || 0)
    const timeoutMs = (timeoutMinutes || DEFAULT_TIMEOUT_MINUTES) * 60 * 1000

    if (lastActive && now - lastActive > timeoutMs) {
      clearActiveSession()
      return null
    }

    session.lastActive = now
    sessionStore?.setItem(getEffectiveSessionKey(), JSON.stringify(session))
    if (rememberMe && localStore) {
      localStore.setItem(getEffectiveSessionKey(), JSON.stringify(session))
    }
    return session
  } catch {
    clearActiveSession()
    return null
  }
}

export function setActiveSession(session) {
  const sessionStore = getSessionStorage()
  const localStore = getLocalStorage()
  const rememberMe = isRememberMeEnabled()

  if (!session) {
    clearActiveSession()
    return
  }

  const enriched = {
    ...session,
    loginTime: session.loginTime || Date.now(),
    lastActive: Date.now(),
  }

  sessionStore?.setItem(getEffectiveSessionKey(), JSON.stringify(enriched))
  if (rememberMe && localStore) {
    localStore.setItem(getEffectiveSessionKey(), JSON.stringify(enriched))
  } else {
    localStore?.removeItem(getEffectiveSessionKey())
  }
}

export function clearActiveSession() {
  const sessionStore = getSessionStorage()
  const localStore = getLocalStorage()
  sessionStore?.removeItem(getEffectiveSessionKey())
  localStore?.removeItem(getEffectiveSessionKey())
}
