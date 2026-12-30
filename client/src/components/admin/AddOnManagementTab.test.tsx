import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { AddOnManagementTab } from '@/components/admin/AddOnManagementTab'
import type { AdminAddOn, AdminAddOnCategory } from '@/types/admin'

const admin = vi.hoisted(() => ({
  fetchAdminAddOns: vi.fn(),
  fetchAdminAddOnCategories: vi.fn(),
  createAdminAddOnCategory: vi.fn(),
  updateAdminAddOnCategory: vi.fn(),
  deleteAdminAddOnCategory: vi.fn(),
  createAdminAddOn: vi.fn(),
  updateAdminAddOn: vi.fn(),
  deleteAdminAddOn: vi.fn(),
  reorderAdminAddOns: vi.fn(),
  uploadAdminAddOnImage: vi.fn(),
  resetAdminAddOnImage: vi.fn(),
  AdminApiError: class AdminApiError extends Error {
    status: number
    details?: Array<{ field: string; message: string }>

    constructor(status: number, message: string, details?: Array<{ field: string; message: string }>) {
      super(message)
      this.status = status
      this.details = details
    }
  },
}))

vi.mock('@/services/admin', () => admin)

const TRAVEL: AdminAddOnCategory = { id: 'cat-1', name: 'Travel', sortOrder: 0 }
const DECOR: AdminAddOnCategory = { id: 'cat-2', name: 'Decorations', sortOrder: 1 }

function addOn(overrides: Partial<AdminAddOn> = {}): AdminAddOn {
  return {
    id: 'a1',
    name: 'Airport pickup',
    description: 'One-way pickup.',
    categoryId: 'cat-1',
    category: 'Travel',
    pricePaise: 150000,
    imageUrl: null,
    maxQuantity: 2,
    isActive: true,
    sortOrder: 0,
    deletedAt: null,
    usageCount: 3,
    createdAt: '2026-12-01T00:00:00.000Z',
    updatedAt: '2026-12-01T00:00:00.000Z',
    ...overrides,
  }
}

beforeEach(() => {
  vi.clearAllMocks()
  admin.fetchAdminAddOns.mockResolvedValue([addOn()])
  admin.fetchAdminAddOnCategories.mockResolvedValue([TRAVEL, DECOR])
  admin.createAdminAddOn.mockResolvedValue(
    addOn({ id: 'a2', name: 'Celebration setup', categoryId: 'cat-2', category: 'Decorations', usageCount: 0 })
  )
  admin.deleteAdminAddOn.mockResolvedValue({ deleted: true, archived: true })
})

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

describe('AddOnManagementTab', () => {
  it('renders the live catalogue and admin-managed categories', async () => {
    admin.fetchAdminAddOns.mockResolvedValue([
      addOn(),
      addOn({ id: 'a2', name: 'Late key handover', isActive: false, usageCount: 0 }),
    ])
    render(<AddOnManagementTab />)

    expect(await screen.findByText('Airport pickup')).toBeTruthy()
    expect(screen.getAllByText('₹1,500').length).toBeGreaterThan(0)
    expect(screen.getByText('Active')).toBeTruthy()
    expect(screen.getByText('Inactive')).toBeTruthy()
    expect(screen.getByText(/3 requests/)).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Delete or archive Airport pickup' }).textContent).toContain(
      'Archive'
    )
    expect(screen.getByRole('button', { name: 'Delete or archive Late key handover' }).textContent).toContain(
      'Delete'
    )
    expect(screen.getByRole('button', { name: 'Edit category Travel' })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Delete category Decorations' })).toBeTruthy()
  })

  it('creates a category and assigns it to a new catalogue item', async () => {
    admin.createAdminAddOnCategory.mockResolvedValue({
      id: 'cat-3',
      name: 'Electronics',
      sortOrder: 2,
    })
    render(<AddOnManagementTab />)
    await screen.findByText('Airport pickup')

    fireEvent.click(screen.getByRole('button', { name: /Add category/i }))
    fireEvent.change(screen.getByPlaceholderText(/Electronics, Gadgets/), {
      target: { value: 'Electronics' },
    })
    fireEvent.click(screen.getByRole('button', { name: /Create category/i }))

    await waitFor(() =>
      expect(admin.createAdminAddOnCategory).toHaveBeenCalledWith({ name: 'Electronics' })
    )
    expect(await screen.findByRole('button', { name: 'Edit category Electronics' })).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: /New add-on/i }))
    fireEvent.change(screen.getByPlaceholderText('e.g. Airport pickup'), {
      target: { value: 'Celebration setup' },
    })
    fireEvent.change(screen.getByPlaceholderText('e.g. 1500'), {
      target: { value: '2,500' },
    })
    fireEvent.change(screen.getByPlaceholderText('e.g. 4'), {
      target: { value: '1' },
    })
    fireEvent.change(screen.getByLabelText(/Category \(optional\)/), {
      target: { value: 'cat-3' },
    })
    fireEvent.click(screen.getByRole('button', { name: /Create add-on/i }))

    await waitFor(() =>
      expect(admin.createAdminAddOn).toHaveBeenCalledWith({
        name: 'Celebration setup',
        description: '',
        categoryId: 'cat-3',
        pricePaise: 250000,
        isActive: true,
        maxQuantity: 1,
      })
    )
    expect(await screen.findByText('Celebration setup')).toBeTruthy()
  })

  it('renames a category and syncs its add-on badge', async () => {
    admin.updateAdminAddOnCategory.mockResolvedValue({ id: 'cat-1', name: 'Transport', sortOrder: 0 })
    render(<AddOnManagementTab />)
    await screen.findByText('Airport pickup')

    fireEvent.click(screen.getByRole('button', { name: 'Edit category Travel' }))
    fireEvent.change(screen.getByLabelText('Rename category'), { target: { value: 'Transport' } })
    fireEvent.click(screen.getByRole('button', { name: /Save name/i }))

    await waitFor(() =>
      expect(admin.updateAdminAddOnCategory).toHaveBeenCalledWith('cat-1', { name: 'Transport' })
    )
    expect(await screen.findByRole('button', { name: 'Edit category Transport' })).toBeTruthy()
    expect(screen.getAllByText('Transport')).toHaveLength(2)
  })

  it('deletes a category after confirmation without deleting its add-ons', async () => {
    const confirm = vi.fn().mockReturnValue(true)
    vi.stubGlobal('confirm', confirm)
    admin.deleteAdminAddOnCategory.mockResolvedValue({ deleted: true, reassignedCount: 1 })
    admin.fetchAdminAddOnCategories
      .mockResolvedValueOnce([TRAVEL, DECOR])
      .mockResolvedValueOnce([DECOR])
    admin.fetchAdminAddOns
      .mockResolvedValueOnce([addOn()])
      .mockResolvedValueOnce([addOn({ categoryId: null, category: null })])
    render(<AddOnManagementTab />)
    await screen.findByText('Airport pickup')

    fireEvent.click(screen.getByRole('button', { name: 'Delete category Travel' }))

    await waitFor(() => expect(admin.deleteAdminAddOnCategory).toHaveBeenCalledWith('cat-1'))
    expect(confirm).toHaveBeenCalledWith(expect.stringContaining('move to Uncategorized'))
    expect(await screen.findByText(/1 add-on\(s\) moved to Uncategorized/)).toBeTruthy()
    expect(screen.getByText('Airport pickup')).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Edit category Travel' })).toBeNull()
  })

  it('preserves a legacy free-text category when editing unless reassigned', async () => {
    const legacy = addOn({ id: 'a3', name: 'Legacy item', categoryId: null, category: 'Vintage' })
    admin.fetchAdminAddOns.mockResolvedValue([legacy])
    admin.updateAdminAddOn.mockResolvedValue(legacy)
    render(<AddOnManagementTab />)
    await screen.findByText('Legacy item')

    fireEvent.click(screen.getByRole('button', { name: /Edit$/ }))
    expect((screen.getByLabelText(/Category \(optional\)/) as HTMLSelectElement).value).toBe('__legacy__')
    fireEvent.click(screen.getByRole('button', { name: /Save changes/i }))

    await waitFor(() => expect(admin.updateAdminAddOn).toHaveBeenCalled())
    expect('categoryId' in admin.updateAdminAddOn.mock.calls[0][1]).toBe(false)
  })

  it('archives used add-ons after confirmation and keeps historical snapshots untouched', async () => {
    const confirm = vi.fn().mockReturnValue(true)
    vi.stubGlobal('confirm', confirm)
    render(<AddOnManagementTab />)
    await screen.findByText('Airport pickup')

    fireEvent.click(screen.getByRole('button', { name: 'Delete or archive Airport pickup' }))

    await waitFor(() => expect(admin.deleteAdminAddOn).toHaveBeenCalledWith('a1'))
    expect(confirm).toHaveBeenCalledWith(expect.stringContaining('used by 3 request(s)'))
    expect(await screen.findByRole('status')).toBeTruthy()
    expect(screen.getByRole('status').textContent).toContain('Existing requests keep their saved details')
  })
})
