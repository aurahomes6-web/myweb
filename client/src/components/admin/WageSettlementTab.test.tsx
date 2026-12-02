import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { WageSettlementTab } from '@/components/admin/WageSettlementTab'
import type { AdminIncompleteWork, AdminWageEntry, AdminWageLedger } from '@/types/admin'

const api = vi.hoisted(() => ({
  fetchAdminWorkers: vi.fn(),
  fetchAdminProperties: vi.fn(),
  fetchAdminWageLedger: vi.fn(),
  fetchAdminWageSettlements: vi.fn(),
  fetchAdminIncompleteWork: vi.fn(),
  createAdminWageSettlement: vi.fn(),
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

function entry(overrides: Partial<AdminWageEntry>): AdminWageEntry {
  return {
    id: 'e1',
    workerId: 'w1',
    workerName: 'Lakshmi',
    workDate: '2026-12-01',
    scopeKey: 'p1',
    scopeType: 'INDIVIDUAL',
    propertyId: 'p1',
    propertyName: 'Aura Cozy Penthouse 1',
    wageCategoryId: 'c1',
    wageCategoryName: 'Standard cleaning',
    amountPaise: 50000,
    checklistRef: 'p1:2026-12-01:m1',
    completedItemIds: ['i1', 'i2'],
    taskCount: 2,
    completedTaskCount: 2,
    completedAt: '2026-12-01T10:00:00.000Z',
    settlementStatus: 'UNSETTLED',
    settlementId: null,
    settledAt: null,
    createdAt: '2026-12-01T10:00:00.000Z',
    updatedAt: '2026-12-01T10:00:00.000Z',
    ...overrides,
  }
}

const UNPAID = entry({ id: 'e1', amountPaise: 50000 })
const UNPAID_TWO = entry({
  id: 'e2',
  workerId: 'w2',
  workerName: 'Meena',
  workDate: '2026-12-02',
  scopeKey: 'p2',
  propertyId: 'p2',
  propertyName: 'Aura Cozy Penthouse 2',
  wageCategoryName: 'Deep cleaning',
  amountPaise: 80000,
})
const SETTLED = entry({
  id: 'e3',
  workDate: '2026-11-20',
  amountPaise: 30000,
  settlementStatus: 'SETTLED',
  settlementId: 's1',
  settledAt: '2026-11-21T10:00:00.000Z',
})

const LEDGER: AdminWageLedger = {
  filter: {
    from: '2026-12-01',
    to: '2026-12-31',
    preset: 'month',
    month: '2026-12',
    week: null,
    workerId: null,
    propertyId: null,
  },
  entries: [UNPAID, UNPAID_TWO, SETTLED],
  summary: {
    from: '2026-12-01',
    to: '2026-12-31',
    entryCount: 3,
    settledCount: 1,
    unsettledCount: 2,
    totalEarnedPaise: 160000,
    settledPaise: 30000,
    unsettledPaise: 130000,
  },
}

const INCOMPLETE: AdminIncompleteWork = {
  id: 'a1',
  managerId: 'm1',
  workerId: 'w1',
  workerName: 'Lakshmi',
  workDate: '2026-12-03',
  scopeKey: 'p1',
  scopeType: 'INDIVIDUAL',
  propertyId: 'p1',
  propertyName: 'Aura Cozy Penthouse 1',
  pendingTasks: [
    { propertyId: 'p1', propertyName: 'Aura Cozy Penthouse 1', itemId: 'i2', title: 'Mop floors' },
  ],
  progress: { total: 2, completed: 1, remaining: 1, percent: 50 },
  lastUpdatedAt: '2026-12-03T09:00:00.000Z',
}

beforeEach(() => {
  vi.clearAllMocks()
  api.fetchAdminWorkers.mockResolvedValue([
    { id: 'w1', name: 'Lakshmi', phone: null, isActive: true, createdAt: '', updatedAt: '' },
    { id: 'w2', name: 'Meena', phone: null, isActive: true, createdAt: '', updatedAt: '' },
  ])
  api.fetchAdminProperties.mockResolvedValue([
    { id: 'p1', name: 'Aura Cozy Penthouse 1' },
    { id: 'p2', name: 'Aura Cozy Penthouse 2' },
  ])
  api.fetchAdminWageLedger.mockResolvedValue(LEDGER)
  api.fetchAdminWageSettlements.mockResolvedValue([])
  api.fetchAdminIncompleteWork.mockResolvedValue([INCOMPLETE])
})

afterEach(() => {
  cleanup()
})

describe('WageSettlementTab', () => {
  it('shows completed entries, totals and incomplete work separately', async () => {
    render(<WageSettlementTab />)

    expect(await screen.findByText('Wage settlement')).toBeTruthy()
    expect(screen.getByText('₹1,600')).toBeTruthy()
    expect(screen.getAllByText('₹1,300').length).toBeGreaterThan(0)
    expect(screen.getAllByText('₹300').length).toBeGreaterThan(0)
    expect(screen.getAllByText('Lakshmi').length).toBeGreaterThan(0)
    expect(screen.getByText('Mop floors')).toBeTruthy()
    expect(screen.getByText(/Incomplete work — no wage payable/)).toBeTruthy()
  })

  it('settles the FULL selected unpaid amount and sends only entry ids', async () => {
    api.createAdminWageSettlement.mockResolvedValue({
      id: 's2',
      amountPaise: 130000,
      paymentDate: '2026-12-02',
      paymentMethod: 'Cash',
      referenceNote: null,
      entryCount: 2,
      createdAt: '2026-12-02T10:00:00.000Z',
      entryIds: ['e1', 'e2'],
    })
    render(<WageSettlementTab />)
    await screen.findByText('Wage settlement')

    fireEvent.click(screen.getByLabelText('Select wage for Lakshmi on 2026-12-01'))
    fireEvent.click(screen.getByLabelText('Select wage for Meena on 2026-12-02'))

    expect(screen.getAllByText('₹1,300').length).toBeGreaterThan(0)
    fireEvent.click(screen.getByRole('button', { name: /Settle selected amount/ }))

    await waitFor(() =>
      expect(api.createAdminWageSettlement).toHaveBeenCalledWith({
        entryIds: ['e1', 'e2'],
        paymentDate: expect.any(String),
        paymentMethod: 'Cash',
        referenceNote: null,
      })
    )
    expect(await screen.findByText(/Settled 2 entries for ₹1,300/)).toBeTruthy()
  })

  it('does not offer already-settled entries for selection', async () => {
    render(<WageSettlementTab />)
    await screen.findByText('Wage settlement')

    const settledCheckbox = screen.getByLabelText(/Select wage for Lakshmi on 2026-11-20/)
    expect((settledCheckbox as HTMLInputElement).disabled).toBe(true)
    expect(screen.getAllByText('₹300').length).toBeGreaterThan(0)
  })

  it('keeps incomplete work out of the payable selection', async () => {
    render(<WageSettlementTab />)
    await screen.findByText('Wage settlement')

    // The pending task is shown, but only completed entries have checkboxes.
    expect(screen.getByText('Mop floors')).toBeTruthy()
    expect(screen.getAllByRole('checkbox')).toHaveLength(4) // header + 3 ledger rows
    expect(screen.getByRole('button', { name: /Settle selected amount/ })).toHaveProperty(
      'disabled',
      true
    )
  })
})
