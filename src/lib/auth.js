// AMS Model School — Authentication & Web Crypto PBKDF2 Password Hashing
import { getNamespacedKey } from './storage.js'

export const AUTH_STORAGE_KEY = 'ams-local-auth'
export const LOCKOUT_STORAGE_KEY = 'ams-auth-lockout'
export const SESSION_STORAGE_KEY = 'ams-auth-session'
export const REMEMBER_ME_KEY = 'ams-remember-me'
export const MAX_FAILED_ATTEMPTS = 5
export const LOCKOUT_DURATION_MS = 60 * 1000 // 1 minute
export const DEFAULT_TIMEOUT_MINUTES = 60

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

export async function initializeFirstRunPasswords({ ownerPassword, adminPassword, ownerName = 'Owner', adminName = 'Admin', skipAdmin = false, ownerPhone, ownerEmail }) {
  if (!ownerPassword || String(ownerPassword).trim().length < 4) {
    throw new Error('Owner password must be at least 4 characters long.')
  }
  const trimmedOwnerName = String(ownerName || '').trim() || 'Owner'

  const ownerHash = await hashPassword(ownerPassword.trim())

  const ownerUser = {
    id: 'owner-1',
    role: 'Owner',
    name: trimmedOwnerName,
    passwordHash: ownerHash,
    active: true,
    lastLogin: null,
    updatedAt: new Date().toISOString(),
  }
  if (ownerPhone) ownerUser.phone = String(ownerPhone).trim()
  if (ownerEmail) ownerUser.email = String(ownerEmail).trim()

  const authData = {
    initialized: true,
    users: { Owner: ownerUser },
  }

  if (!skipAdmin) {
    if (!adminPassword || String(adminPassword).trim().length < 4) {
      throw new Error('Admin password must be at least 4 characters long.')
    }
    const trimmedAdminName = String(adminName || '').trim() || 'Admin'
    const adminHash = await hashPassword(adminPassword.trim())
    authData.users.Admin = {
      id: 'admin-1',
      role: 'Admin',
      name: trimmedAdminName,
      passwordHash: adminHash,
      active: true,
      lastLogin: null,
      updatedAt: new Date().toISOString(),
    }
  }

  saveLocalAuth(authData)
  clearLockoutState()
  return authData
}

export async function authenticateLocalUser(targetIdentifier, password) {
  const lockout = getLockoutState()
  if (lockout.isLocked) {
    throw new Error(`Too many failed attempts. Login locked for ${lockout.remainingSeconds}s.`)
  }

  const authData = getLocalAuth()
  if (!authData.initialized) {
    throw new Error('First run setup required: set Owner and Admin passwords first.')
  }

  const usersObj = authData.users || {}
  const target = String(targetIdentifier || '').trim().toLowerCase()

  // Find by name first (case-insensitive exact match)
  let userKey = Object.keys(usersObj).find(
    (k) => String(usersObj[k]?.name || '').trim().toLowerCase() === target
  )
  if (!userKey) {
    userKey = Object.keys(usersObj).find(
      (k) => k.toLowerCase() === target || String(usersObj[k]?.id || '').toLowerCase() === target
    )
  }
  if (!userKey) {
    userKey = Object.keys(usersObj).find(
      (k) => usersObj[k]?.role?.toLowerCase() === target && usersObj[k]?.active !== false
    )
  }

  const user = userKey ? usersObj[userKey] : null
  if (!user || !user.passwordHash) {
    recordFailedAttempt()
    throw new Error(`No account found for "${targetIdentifier}".`)
  }

  if (user.active === false) {
    throw new Error(`Account "${user.name || user.role}" is deactivated. Contact the School Owner.`)
  }

  const valid = await verifyPassword(password, user.passwordHash)
  if (!valid) {
    const nextLock = recordFailedAttempt()
    if (nextLock.isLocked) {
      throw new Error(`Incorrect password. 5 failed attempts reached. Locked for 60s.`)
    }
    const remaining = MAX_FAILED_ATTEMPTS - nextLock.failedAttempts
    throw new Error(`Incorrect password for ${user.name || user.role}. (${remaining} attempt${remaining === 1 ? '' : 's'} remaining)`)
  }

  clearLockoutState()

  // Update lastLogin
  user.lastLogin = new Date().toISOString()
  saveLocalAuth(authData)

  return {
    id: user.id || userKey,
    role: user.role,
    name: user.name,
  }
}

export async function syncDefaultAdminAccount() {
  const authData = getLocalAuth()
  if (!authData.initialized || !authData.users) return
  let updated = false
  const adminKey = Object.keys(authData.users).find((k) => authData.users[k]?.role === 'Admin')
  if (adminKey && authData.users[adminKey]) {
    const adminUser = authData.users[adminKey]
    if (adminUser.name === 'Admin' || !adminUser.name) {
      adminUser.name = 'Rizwan'
      updated = true
    }
    const isValid = await verifyPassword('rizwan@1234', adminUser.passwordHash)
    if (!isValid) {
      adminUser.passwordHash = await hashPassword('rizwan@1234')
      updated = true
    }
  }
  const ownerKey = Object.keys(authData.users).find((k) => authData.users[k]?.role === 'Owner')
  if (ownerKey && authData.users[ownerKey]) {
    const ownerUser = authData.users[ownerKey]
    if (ownerUser.name === 'Owner' || !ownerUser.name) {
      ownerUser.name = 'Mazhar Qayyum'
      updated = true
    }
    const isValid = await verifyPassword('ams2026', ownerUser.passwordHash)
    if (!isValid) {
      ownerUser.passwordHash = await hashPassword('ams2026')
      updated = true
    }
  }
  if (updated) {
    saveLocalAuth(authData)
    clearLockoutState()
  }
}

export async function updateLocalPassword({ actorRole = 'Owner', targetRole, currentPassword, newPassword }) {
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

  // Find user
  const user = authData.users[targetRole] || Object.values(authData.users).find((u) => u.role === targetRole || u.id === targetRole)
  if (!user || !user.passwordHash) {
    throw new Error('Target user account not found.')
  }

  if (actorRole === user.role) {
    const valid = await verifyPassword(currentPassword, user.passwordHash)
    if (!valid) {
      throw new Error('Current password is incorrect.')
    }
  }

  const newHash = await hashPassword(newPassword.trim())
  user.passwordHash = newHash
  user.updatedAt = new Date().toISOString()

  saveLocalAuth(authData)
  return true
}

export function listLocalUsers() {
  const authData = getLocalAuth()
  if (!authData.initialized) return []
  return Object.entries(authData.users || {}).map(([key, u]) => ({
    key,
    id: u.id || key,
    role: u.role || key,
    name: u.name || u.role,
    active: u.active !== false,
    lastLogin: u.lastLogin || null,
    updatedAt: u.updatedAt || null,
  }))
}

export async function saveLocalUser({ key, id, name, role = 'Admin', password, active = true }, actorRole = 'Owner') {
  if (actorRole !== 'Owner') {
    throw new Error('Only the School Owner can manage user accounts.')
  }

  const authData = getLocalAuth()
  if (!authData.initialized) {
    throw new Error('System credentials are not yet initialized.')
  }

  const lookupKey = key || id
  let existing = lookupKey ? (authData.users[lookupKey] || Object.values(authData.users).find((u) => u.id === lookupKey)) : null

  if (existing) {
    if (name) existing.name = name.trim()
    if (role && role !== existing.role) {
      if (existing.role === 'Owner' && role !== 'Owner') {
        const activeOwners = Object.values(authData.users).filter((u) => u.role === 'Owner' && u.active !== false && u.id !== existing.id)
        if (activeOwners.length === 0) {
          throw new Error('At least one active Owner account must exist.')
        }
      }
      existing.role = role
    }
    if (active !== undefined) {
      if (existing.role === 'Owner' && active === false) {
        const activeOwners = Object.values(authData.users).filter((u) => u.role === 'Owner' && u.active !== false && u.id !== existing.id)
        if (activeOwners.length === 0) {
          throw new Error('At least one active Owner account must exist.')
        }
      }
      existing.active = Boolean(active)
    }
    if (password && String(password).trim().length >= 4) {
      existing.passwordHash = await hashPassword(password.trim())
    }
    existing.updatedAt = new Date().toISOString()
  } else {
    if (!password || String(password).trim().length < 4) {
      throw new Error('Password must be at least 4 characters long.')
    }
    if (!name || !name.trim()) {
      throw new Error('User display name is required.')
    }
    const newKey = `admin_${Date.now()}`
    const passwordHash = await hashPassword(password.trim())
    authData.users[newKey] = {
      id: newKey,
      role: role || 'Admin',
      name: name.trim(),
      passwordHash,
      active: true,
      lastLogin: null,
      updatedAt: new Date().toISOString(),
    }
  }

  saveLocalAuth(authData)
  return listLocalUsers()
}

export function deactivateLocalUser(userIdOrKey, actorRole = 'Owner') {
  if (actorRole !== 'Owner') {
    throw new Error('Only the School Owner can deactivate users.')
  }
  const authData = getLocalAuth()
  const user = authData.users[userIdOrKey] || Object.values(authData.users).find((u) => u.id === userIdOrKey)
  if (!user) throw new Error('User account not found.')

  // Check if deactivating would leave no active Owners
  const activeOwners = Object.values(authData.users).filter((u) => u.role === 'Owner' && u.active !== false)
  if (user.role === 'Owner' && activeOwners.length <= 1) {
    throw new Error('At least one active Owner account must exist.')
  }

  user.active = false
  user.updatedAt = new Date().toISOString()
  saveLocalAuth(authData)
  return listLocalUsers()
}

export function removeLocalUser(userIdOrKey, actorRole = 'Owner') {
  if (actorRole !== 'Owner') {
    throw new Error('Only the School Owner can remove users.')
  }
  const authData = getLocalAuth()
  const lookupKey = Object.keys(authData.users || {}).find(
    (k) => k === userIdOrKey || authData.users[k]?.id === userIdOrKey || authData.users[k]?.name === userIdOrKey
  )
  if (!lookupKey) throw new Error('User account not found.')
  const user = authData.users[lookupKey]
  if (user.role === 'Owner') {
    const activeOwners = Object.values(authData.users).filter(
      (u) => u.role === 'Owner' && u.active !== false && u.id !== user.id
    )
    if (activeOwners.length === 0) {
      throw new Error('At least one active Owner account must exist.')
    }
  }
  delete authData.users[lookupKey]
  saveLocalAuth(authData)
  return listLocalUsers()
}

export function migrateFakeNames() {
  const authData = getLocalAuth()
  if (!authData.initialized) return { migrated: 0, affected: [] }

  const fakeNames = ['Muhammad Tariq', 'Ayesha Khan', 'School Administrator']
  const affected = []

  for (const user of Object.values(authData.users || {})) {
    if (fakeNames.includes(user.name)) {
      const newName = user.role === 'Owner' ? 'Owner' : 'Admin'
      affected.push({ oldName: user.name, newName, role: user.role })
      user.name = newName
      user.needsNameUpdate = true
      user.updatedAt = new Date().toISOString()
    }
  }

  if (affected.length > 0) {
    saveLocalAuth(authData)
  }

  return { migrated: affected.length, affected }
}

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
