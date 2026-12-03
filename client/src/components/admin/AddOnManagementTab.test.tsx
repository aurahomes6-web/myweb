import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { AddOnManagementTab } from '@/components/admin/AddOnManagementTab'
import type { AdminAddOn } from '@/types/admin'

const admin = vi.hoisted(() => ({
  fetchAdminAddOns: vi.fn(),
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

function addOn(overrides: Partial<AdminAddOn> = {}): AdminAddOn {
  return {
    id: 'a1',
    name: 'Airport pickup',
    description: 'One-way pickup.',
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
  admin.createAdminAddOn.mockResolvedValue(
    addOn({ id: 'a2', name: 'Celebration setup', category: 'Celebration', usageCount: 0 })
  )
  admin.deleteAdminAddOn.mockResolvedValue({ deleted: true, archived: true })
})

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

describe('AddOnManagementTab', () => {
  it('renders the live catalogue with active state, usage and archive/delete intent', async () => {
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
  })

  it('creates a catalogue item with a server-priced paise value', async () => {
    render(<AddOnManagementTab />)
    await screen.findByText('Airport pickup')

    fireEvent.click(screen.getByRole('button', { name: /New add-on/i }))
    fireEvent.change(screen.getByPlaceholderText('e.g. Airport pickup'), {
      target: { value: 'Celebration setup' },
    })
    fireEvent.change(screen.getByPlaceholderText('e.g. Transport'), {
      target: { value: 'Celebration' },
    })
    fireEvent.change(screen.getByPlaceholderText('e.g. 1500'), {
      target: { value: '2,500' },
    })
    fireEvent.change(screen.getByPlaceholderText('e.g. 4'), {
      target: { value: '1' },
    })
    fireEvent.click(screen.getByRole('button', { name: /Create add-on/i }))

    await waitFor(() =>
      expect(admin.createAdminAddOn).toHaveBeenCalledWith({
        name: 'Celebration setup',
        description: '',
        category: 'Celebration',
        pricePaise: 250000,
        isActive: true,
        maxQuantity: 1,
      })
    )
    expect(await screen.findByText('Celebration setup')).toBeTruthy()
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
