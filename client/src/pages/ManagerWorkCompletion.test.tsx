import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { MotionGlobalConfig } from 'framer-motion'
import ManagerPage from '@/pages/ManagerPage'
import type {
  ManagerChecklist,
  ManagerProperty,
  ManagerWageEntry,
  ManagerWorkConfirmResult,
  ManagerWorkStatus,
} from '@/types/manager'

MotionGlobalConfig.skipAnimations = true

const api = vi.hoisted(() => ({
  fetchManagerMe: vi.fn(),
  managerLogin: vi.fn(),
  managerLogout: vi.fn(),
  fetchManagerProperties: vi.fn(),
  fetchManagerConfig: vi.fn(),
  fetchManagerChecklist: vi.fn(),
  setManagerChecklistCompletion: vi.fn(),
  fetchManagerWorkers: vi.fn(),
  fetchManagerWorkStatus: vi.fn(),
  completeManagerWork: vi.fn(),
  prepareManagerReport: vi.fn(),
  ManagerApiError: class ManagerApiError extends Error {
    status: number
    details?: Array<{ field: string; message: string }>

    constructor(shape: { status: number; message: string; details?: Array<{ field: string; message: string }> }) {
      super(shape.message)
      this.status = shape.status
      this.details = shape.details
    }
  },
}))

vi.mock('@/services/manager', () => api)

const DATE = '2026-12-01'
const PROPERTY: ManagerProperty = {
  id: 'p1',
  name: 'Aura Cozy Penthouse 1',
  slug: 'aura-cozy-penthouse-1',
}
const PROPERTY_LABEL = 'Aura Cozy Penthouse 1 (Penthouse 1)'

const CHECKLIST: ManagerChecklist = {
  propertyId: 'p1',
  propertyName: PROPERTY.name,
  dateKey: DATE,
  items: [
    {
      id: 'i1',
      title: 'Sweep floors',
      description: null,
      sortOrder: 0,
      isCompleted: true,
      completedAt: `${DATE}T07:30:00.000Z`,
    },
    {
      id: 'i2',
      title: 'Mop floors',
      description: null,
      sortOrder: 1,
      isCompleted: false,
      completedAt: null,
    },
  ],
  progress: { total: 2, completed: 1, remaining: 1, percent: 50 },
}

const PENDING_TASK = {
  propertyId: 'p1',
  propertyName: PROPERTY.name,
  itemId: 'i2',
  title: 'Mop floors',
}

const ENTRY: ManagerWageEntry = {
  id: 'e1',
  workerId: 'w1',
  workerName: 'Lakshmi',
  workDate: DATE,
  scopeKey: 'p1',
  scopeType: 'INDIVIDUAL',
  propertyId: 'p1',
  propertyName: PROPERTY.name,
  wageCategoryId: 'c1',
  wageCategoryName: 'Standard cleaning',
  amountPaise: 50000,
  checklistRef: 'p1:2026-12-01:m1',
  completedItemIds: ['i1', 'i2'],
  taskCount: 2,
  completedTaskCount: 2,
  completedAt: `${DATE}T10:00:00.000Z`,
  settlementStatus: 'UNSETTLED',
  settlementId: null,
  settledAt: null,
  createdAt: `${DATE}T10:00:00.000Z`,
  updatedAt: `${DATE}T10:00:00.000Z`,
}

function status(overrides: Partial<ManagerWorkStatus> = {}): ManagerWorkStatus {
  return {
    scopeKey: 'p1',
    scopeType: 'INDIVIDUAL',
    propertyId: 'p1',
    propertyName: PROPERTY.name,
    dateKey: DATE,
    progress: { total: 2, completed: 1, remaining: 1, percent: 50 },
    pendingTasks: [PENDING_TASK],
    canComplete: false,
    assignedWorkerId: 'w1',
    existingEntry: null,
    wageCategories: [
      { id: 'c1', name: 'Standard cleaning', amountPaise: 50000, isDefault: true },
    ],
    ...overrides,
  }
}

function result(overrides: Partial<ManagerWorkConfirmResult> = {}): ManagerWorkConfirmResult {
  return {
    status: 'INCOMPLETE',
    assignment: {
      id: 'a1',
      workerId: 'w1',
      workDate: DATE,
      scopeKey: 'p1',
      status: 'INCOMPLETE',
      updatedAt: `${DATE}T10:00:00.000Z`,
    },
    pendingTasks: [PENDING_TASK],
    progress: CHECKLIST.progress,
    entry: null,
    duplicate: false,
    ...overrides,
  }
}

function mockSignedIn(work: ManagerWorkStatus, confirmation: ManagerWorkConfirmResult) {
  api.fetchManagerMe.mockResolvedValue({ authenticated: true, username: 'manager1' })
  api.fetchManagerProperties.mockResolvedValue([PROPERTY])
  api.fetchManagerConfig.mockResolvedValue({ whatsappConfigured: true })
  api.fetchManagerChecklist.mockResolvedValue(CHECKLIST)
  api.fetchManagerWorkers.mockResolvedValue([
    { id: 'w1', name: 'Lakshmi', phone: null, isActive: true },
  ])
  api.fetchManagerWorkStatus.mockResolvedValue(work)
  api.completeManagerWork.mockResolvedValue(confirmation)
}

async function openChecklist() {
  fireEvent.change(await screen.findByLabelText('Select Date'), { target: { value: DATE } })
  const button = await waitFor(() => {
    const found = document.querySelector<HTMLButtonElement>(
      `button[aria-label="${PROPERTY_LABEL}"]`
    )
    if (!found) throw new Error('property button not ready')
    return found
  })
  fireEvent.click(button)
}

beforeEach(() => {
  vi.clearAllMocks()
  vi.stubGlobal('open', vi.fn())
  sessionStorage.clear()
})

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

describe('Manager work completion + wage confirmation', () => {
  it('warns with the exact pending tasks and creates no wage while work is incomplete', async () => {
    mockSignedIn(status(), result())
    render(<ManagerPage />)
    await openChecklist()

    expect(
      await screen.findByText('Work is not complete — no wage will be created.')
    ).toBeTruthy()
    // The task is shown in the checklist and in the pending-task warning.
    expect(screen.getAllByText('Mop floors').length).toBeGreaterThanOrEqual(2)
    expect(screen.getByText(/Worker:\s*Lakshmi/)).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: /Save worker & check completion/ }))

    await waitFor(() =>
      expect(api.completeManagerWork).toHaveBeenCalledWith({
        scope: 'p1',
        date: DATE,
        workerId: 'w1',
        wageCategoryId: 'c1',
      })
    )
    expect(
      await screen.findByText(/the work is still incomplete. No wage was created/i)
    ).toBeTruthy()
    expect(screen.queryByText('Wage already confirmed')).toBeNull()
  })

  it('confirms a fully completed scope and shows the single wage entry', async () => {
    mockSignedIn(
      status({
        pendingTasks: [],
        canComplete: true,
        progress: { total: 2, completed: 2, remaining: 0, percent: 100 },
      }),
      result({
        status: 'COMPLETE',
        pendingTasks: [],
        progress: { total: 2, completed: 2, remaining: 0, percent: 100 },
        entry: ENTRY,
        assignment: {
          id: 'a1',
          workerId: 'w1',
          workDate: DATE,
          scopeKey: 'p1',
          status: 'COMPLETE',
          updatedAt: `${DATE}T10:00:00.000Z`,
        },
      })
    )
    render(<ManagerPage />)
    await openChecklist()

    const confirm = await screen.findByRole('button', { name: /Confirm completed work/ })
    fireEvent.click(confirm)

    await waitFor(() => expect(api.completeManagerWork).toHaveBeenCalledTimes(1))
    expect(await screen.findByText('Wage already confirmed')).toBeTruthy()
    expect(screen.getByText(/Lakshmi · Standard cleaning · ₹500/)).toBeTruthy()
    // Once confirmed, the form is replaced by the entry — no second confirmation.
    expect(screen.queryByRole('button', { name: /Confirm completed work/ })).toBeNull()
  })

  it('can switch the work scope to all three penthouses together', async () => {
    mockSignedIn(status(), result())
    render(<ManagerPage />)
    await openChecklist()
    await screen.findByText('Work is not complete — no wage will be created.')

    api.fetchManagerWorkStatus.mockResolvedValue(
      status({
        scopeKey: 'ALL_THREE',
        scopeType: 'ALL_THREE',
        propertyId: null,
        propertyName: 'All three penthouses together',
        pendingTasks: [
          PENDING_TASK,
          {
            propertyId: 'p2',
            propertyName: 'Aura Cozy Penthouse 2',
            itemId: 'b1',
            title: 'Clean bathroom',
          },
        ],
      })
    )
    fireEvent.click(screen.getByRole('button', { name: 'All three together' }))

    await waitFor(() =>
      expect(api.fetchManagerWorkStatus).toHaveBeenCalledWith('ALL_THREE', DATE)
    )
    const warning = await screen.findByText(
      'Work is not complete — no wage will be created.'
    )
    expect(within(warning.closest('[role="alert"]') as HTMLElement).getByText(/Aura Cozy Penthouse 2: Clean bathroom/)).toBeTruthy()
  })
})
