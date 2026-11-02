import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  authenticateLocalUser,
  clearLockoutState,
  getLockoutState,
  hashPassword,
  initializeFirstRunPasswords,
  recordFailedAttempt,
  updateLocalPassword,
  verifyPassword,
} from './auth.js'

function createStorage() {
  const values = new Map()
  return {
    getItem: (key) => values.get(key) || null,
    setItem: (key, value) => values.set(key, String(value)),
    removeItem: (key) => values.delete(key),
    clear: () => values.clear(),
  }
}

describe('authentication and PBKDF2 password hashing', () => {
  beforeEach(() => {
    vi.stubGlobal('localStorage', createStorage())
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('generates salted PBKDF2 hashes with 100,000 iterations and verifies passwords', async () => {
    const password = 'SchoolSecret2026!'
    const hash = await hashPassword(password)
    expect(hash).toContain(':')
    const [salt, derived] = hash.split(':')
    expect(salt).toHaveLength(32) // 16 bytes = 32 hex chars
    expect(derived).toHaveLength(64) // 32 bytes = 64 hex chars

    const valid = await verifyPassword(password, hash)
    expect(valid).toBe(true)

    const invalid = await verifyPassword('WrongPassword', hash)
    expect(invalid).toBe(false)
  })

  it('initializes first-run passwords for Owner and Admin', async () => {
    const auth = await initializeFirstRunPasswords({
      ownerPassword: 'ownerPassword123',
      adminPassword: 'adminPassword123',
    })

    expect(auth.initialized).toBe(true)
    expect(auth.users.Owner.passwordHash).toBeDefined()
    expect(auth.users.Admin.passwordHash).toBeDefined()

    const ownerLogin = await authenticateLocalUser('Owner', 'ownerPassword123')
    expect(ownerLogin.role).toBe('Owner')

    const adminLogin = await authenticateLocalUser('Admin', 'adminPassword123')
    expect(adminLogin.role).toBe('Admin')
  })

  it('rejects passwords shorter than 4 characters during initialization', async () => {
    await expect(
      initializeFirstRunPasswords({ ownerPassword: '12', adminPassword: 'adminPassword123' }),
    ).rejects.toThrow('Owner password must be at least 4 characters long.')
  })

  it('locks login for 1 minute after 5 consecutive failed attempts', async () => {
    await initializeFirstRunPasswords({
      ownerPassword: 'ownerPassword123',
      adminPassword: 'adminPassword123',
    })

    for (let i = 1; i <= 4; i++) {
      await expect(authenticateLocalUser('Admin', 'bad-pass')).rejects.toThrow(/Incorrect password for Admin/)
      const lockState = getLockoutState()
      expect(lockState.failedAttempts).toBe(i)
      expect(lockState.isLocked).toBe(false)
    }

    // 5th attempt triggers lockout
    await expect(authenticateLocalUser('Admin', 'bad-pass')).rejects.toThrow(/Locked for 60s/)
    const lockStateAfter5 = getLockoutState()
    expect(lockStateAfter5.isLocked).toBe(true)
    expect(lockStateAfter5.remainingSeconds).toBeGreaterThan(0)

    // Subsequent attempt while locked is blocked immediately
    await expect(authenticateLocalUser('Admin', 'adminPassword123')).rejects.toThrow(/Login locked/)

    // Clearing lockout restores access
    clearLockoutState()
    const valid = await authenticateLocalUser('Admin', 'adminPassword123')
    expect(valid.role).toBe('Admin')
  })

  it('allows Owner to change Admin password and users to change own password with verification', async () => {
    await initializeFirstRunPasswords({
      ownerPassword: 'ownerPassword123',
      adminPassword: 'adminPassword123',
    })

    // Admin updates own password
    await updateLocalPassword({
      actorRole: 'Admin',
      targetRole: 'Admin',
      currentPassword: 'adminPassword123',
      newPassword: 'newAdminPassword!',
    })

    const loginWithNew = await authenticateLocalUser('Admin', 'newAdminPassword!')
    expect(loginWithNew.role).toBe('Admin')

    // Wrong current password is rejected
    await expect(
      updateLocalPassword({
        actorRole: 'Admin',
        targetRole: 'Admin',
        currentPassword: 'wrongCurrentPassword',
        newPassword: 'anotherPassword',
      }),
    ).rejects.toThrow('Current password is incorrect.')

    // Owner can change Admin password without knowing old Admin password
    await updateLocalPassword({
      actorRole: 'Owner',
      targetRole: 'Admin',
      currentPassword: '',
      newPassword: 'resetByOwner2026',
    })

    const loginAfterOwnerReset = await authenticateLocalUser('Admin', 'resetByOwner2026')
    expect(loginAfterOwnerReset.role).toBe('Admin')
  })
})
