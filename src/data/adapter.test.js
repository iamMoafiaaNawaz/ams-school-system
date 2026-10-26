import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { LocalAdapter } from './adapter.js'

function createStorage() {
  const values = new Map()
  return {
    getItem: (key) => values.get(key) || null,
    setItem: (key, value) => values.set(key, String(value)),
    removeItem: (key) => values.delete(key),
  }
}

describe('student persistence', () => {
  beforeEach(() => {
    vi.stubGlobal('localStorage', createStorage())
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: false }))
  })

  afterEach(() => vi.unstubAllGlobals())

  it('adds a student with a generated family ID and preserves it after reload', async () => {
    const adapter = new LocalAdapter()
    await adapter.initialize()
    const added = await adapter.saveStudent({
      name: 'Amina Khan',
      regNo: '26001',
      fatherName: 'Imran Khan',
      className: 'Nursery',
      sex: 'Female',
    }, 'Admin', 'create')

    expect(added).toMatchObject({ id: '26001', familyId: 'F0001' })
    const reloaded = new LocalAdapter()
    await reloaded.initialize()
    expect((await reloaded.getState()).students).toContainEqual(expect.objectContaining({
      id: '26001',
      name: 'Amina Khan',
      familyId: 'F0001',
    }))
  })

  it('edits an existing student without creating a duplicate and rejects duplicate admissions', async () => {
    const adapter = new LocalAdapter()
    await adapter.initialize()
    const student = {
      name: 'Amina Khan',
      regNo: '26001',
      fatherName: 'Imran Khan',
      className: 'Nursery',
      sex: 'Female',
    }
    await adapter.saveStudent(student, 'Admin', 'create')

    await expect(adapter.saveStudent({ ...student, name: 'Amina I. Khan' }, 'Admin', 'update'))
      .resolves.toMatchObject({ name: 'Amina I. Khan', familyId: 'F0001' })
    await expect(adapter.saveStudent({ ...student, name: 'Another student' }, 'Admin', 'create'))
      .rejects.toThrow('Reg. No. is already in use')
    await expect(adapter.saveStudent({ ...student, regNo: '26002', name: 'Sara Khan' }, 'Admin', 'create'))
      .resolves.toMatchObject({ familyId: 'F0001' })
    await expect(adapter.saveStudent({ ...student, regNo: '26003', fatherName: 'Farah Ali' }, 'Admin', 'create'))
      .resolves.toMatchObject({ familyId: 'F0002' })

    const state = await adapter.getState()
    expect(state.students).toHaveLength(3)
    expect(state.students[0].name).toBe('Amina I. Khan')
  })
})
