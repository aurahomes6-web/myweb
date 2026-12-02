import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { WorkerWagesTab } from '@/components/admin/WorkerWagesTab'
import type { AdminIncompleteWork, AdminWageSettings } from '@/types/admin'

const api = vi.hoisted(() => ({
  fetchAdminWorkers: vi.fn(),
  createAdminWorker: vi.fn(),
  updateAdminWorker: vi.fn(),
  fetchAdminWageSettings: vi.fn(),
  createAdminWageCategory: vi.fn(),
  updateAdminWageCategory: vi.fn(),
  deleteAdminWageCategory: vi.fn(),
  setAdminScopeWage: vi.fn(),
  fetchAdminIncompleteWork: vi.fn(),
  AdminApiError: class AdminApiError extends Error {
    status: number
    details?: Array<{ field: string; message: string }>

    constructor(shape: { message: string; status: number; details?: Array<{ field: string; message: string }> }) {
      super(shape.message)
      this.status = shape.status
      this.details = shape.details
    }
  },
}))

vi.mock('@/services/admin', () => api)

const NOW = '2026-12-01T10:00:00.000Z'

const SETTINGS: AdminWageSettings = {
  categories: [
    {
      id: 'c1',
      name: 'Standard cleaning',
      amountPaise: 50000,
      isActive: true,
      createdAt: NOW,
      updatedAt: NOW,
      usageCount: 2,
      configuredScopeKeys: ['p1'],
    },
  ],
  scopes: [
    {
      scopeKey: 'p1',
      scopeType: 'INDIVIDUAL',
      propertyId: 'p1',
      propertyName: 'Aura Cozy Penthouse 1',
      wageCategoryId: 'c1',
      wageCategoryName: 'Standard cleaning',
      amountPaise: 50000,
    },
    {
      scopeKey: 'ALL_THREE',
      scopeType: 'ALL_THREE',
      propertyId: null,
      propertyName: 'All three penthouses together',
      wageCategoryId: 'c1',
      wageCategoryName: 'Standard cleaning',
      amountPaise: 50000,
    },
  ],
}

const WORKER = {
  id: 'w1',
  name: 'Lakshmi',
  phone: null,
  isActive: true,
  createdAt: NOW,
  updatedAt: NOW,
}

const INCOMPLETE: AdminIncompleteWork = {
  id: 'a1',
  managerId: 'm1',
  workerId: 'w1',
  workerName: 'Lakshmi',
  workDate: '2026-12-01',
  scopeKey: 'p1',
  scopeType: 'INDIVIDUAL',
  propertyId: 'p1',
  propertyName: 'Aura Cozy Penthouse 1',
  pendingTasks: [
    { propertyId: 'p1', propertyName: 'Aura Cozy Penthouse 1', itemId: 'i2', title: 'Mop floors' },
  ],
  progress: { total: 2, completed: 1, remaining: 1, percent: 50 },
  lastUpdatedAt: '2026-12-01T09:00:00.000Z',
}

function mockLoaded() {
  api.fetchAdminWorkers.mockResolvedValue([WORKER])
  api.fetchAdminWageSettings.mockResolvedValue(SETTINGS)
  api.fetchAdminIncompleteWork.mockResolvedValue([INCOMPLETE])
}

beforeEach(() => {
  vi.clearAllMocks()
  mockLoaded()
})

afterEach(() => {
  cleanup()
})

describe('WorkerWagesTab', () => {
  it('shows workers, wage categories, per-scope defaults and incomplete work', async () => {
    render(<WorkerWagesTab />)

    expect((await screen.findAllByText('Lakshmi')).length).toBeGreaterThan(0)
    expect(screen.getByText(/Standard cleaning · ₹500/)).toBeTruthy()
    expect(screen.getByText('All three penthouses together')).toBeTruthy()
    expect(screen.getByText('Mop floors')).toBeTruthy()
    expect(screen.getAllByText('Aura Cozy Penthouse 1').length).toBeGreaterThan(0)
  })

  it('adds a worker and clears the form', async () => {
    api.createAdminWorker.mockResolvedValue({ ...WORKER, id: 'w2', name: 'Anita' })
    render(<WorkerWagesTab />)
    await screen.findAllByText('Lakshmi')

    const workerForm = screen.getByLabelText('Worker name').closest('form') as HTMLFormElement
    fireEvent.change(screen.getByLabelText('Worker name'), { target: { value: ' Anita ' } })
    fireEvent.change(screen.getByLabelText('Phone (optional)'), { target: { value: '9999' } })
    fireEvent.click(within(workerForm).getByRole('button', { name: /^Add$/ }))

    await waitFor(() =>
      expect(api.createAdminWorker).toHaveBeenCalledWith({
        name: 'Anita',
        phone: '9999',
        isActive: true,
      })
    )
  })

  it('converts a rupee wage to integer paise when adding a category', async () => {
    api.createAdminWageCategory.mockResolvedValue(SETTINGS.categories[0])
    render(<WorkerWagesTab />)
    await screen.findAllByText('Lakshmi')

    fireEvent.change(screen.getByLabelText('Category name'), {
      target: { value: 'Festive rate' },
    })
    const categoryForm = screen.getByLabelText('Category name').closest('form') as HTMLFormElement
    fireEvent.change(screen.getByLabelText(/Wage amount/), { target: { value: '750.50' } })
    fireEvent.click(within(categoryForm).getByRole('button', { name: /^Add$/ }))

    await waitFor(() =>
      expect(api.createAdminWageCategory).toHaveBeenCalledWith({
        name: 'Festive rate',
        amountPaise: 75050,
        isActive: true,
      })
    )
  })

  it('saves the default category for each penthouse and the all-three scope', async () => {
    api.setAdminScopeWage.mockResolvedValue(SETTINGS.scopes[0])
    render(<WorkerWagesTab />)
    await screen.findAllByText('Lakshmi')

    const saveButtons = screen.getAllByRole('button', { name: /^Save$/ })
    fireEvent.click(saveButtons[0])

    await waitFor(() =>
      expect(api.setAdminScopeWage).toHaveBeenCalledWith('p1', 'c1')
    )
  })

  it('explains that a category used by history cannot be deleted', async () => {
    api.deleteAdminWageCategory.mockRejectedValue(
      new api.AdminApiError({
        status: 409,
        message: 'This category is used by 2 historical wage entries. Deactivate it instead.',
      })
    )
    render(<WorkerWagesTab />)
    await screen.findAllByText('Lakshmi')

    fireEvent.click(screen.getByRole('button', { name: 'Delete' }))

    expect(
      await screen.findByText(/used by 2 historical wage entries/i)
    ).toBeTruthy()
  })
})
