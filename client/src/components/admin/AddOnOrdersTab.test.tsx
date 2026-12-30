import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { AddOnOrdersTab } from '@/components/admin/AddOnOrdersTab'
import type { AdminAddOnOrder } from '@/types/admin'

const admin = vi.hoisted(() => ({
  fetchAdminAddOnOrders: vi.fn(),
  acceptAdminAddOnPayment: vi.fn(),
  rejectAdminAddOnPayment: vi.fn(),
  updateAdminAddOnService: vi.fn(),
  quoteAdminAddOnOrder: vi.fn(),
  acceptAdminAddOnQuotePayment: vi.fn(),
  rejectAdminAddOnQuotePayment: vi.fn(),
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

function order(overrides: Partial<AdminAddOnOrder> = {}): AdminAddOnOrder {
  return {
    id: 'order-1',
    reference: 'PAY-0123456789ABCDEF',
    bookingCode: 'AH123456',
    propertyName: 'Aura Cozy Penthouse 1',
    checkIn: '2026-12-10',
    checkOut: '2026-12-12',
    customerName: 'Test Guest',
    guestName: 'Test Guest',
    standalone: false,
    phone: '9876543210',
    items: [
      {
        id: 'i1',
        kind: 'CATALOGUE',
        addOnId: 'a1',
        name: 'Airport pickup',
        description: 'One-way pickup.',
        category: 'Travel',
        unitPricePaise: 150000,
        quantity: 1,
        lineTotalPaise: 150000,
        durationMinutes: null,
        sourceOptionId: null,
      },
    ],
    itemsTotalPaise: 150000,
    quoteAmountPaise: 0,
    totalPaise: 150000,
    customRequirements: 'Please arrange a birthday cake.',
    requiresQuotation: true,
    paymentStatus: 'PENDING',
    utr: '408216918253',
    paymentSubmittedAt: '2026-12-03T08:10:00.000Z',
    paymentAcceptedAt: null,
    paymentRejectedAt: null,
    paymentRejectionMessage: null,
    serviceStatus: 'PENDING_REVIEW',
    serviceNote: null,
    approvedAt: null,
    rejectedAt: null,
    startedAt: null,
    completedAt: null,
    quoteStatus: 'REQUESTED',
    quoteMessage: null,
    quotedAt: null,
    quoteAcceptedAt: null,
    quoteRejectedAt: null,
    quotePaymentStatus: null,
    quoteUtr: null,
    quotePaymentSubmittedAt: null,
    quotePaymentAcceptedAt: null,
    quotePaymentRejectedAt: null,
    quotePaymentRejectionMessage: null,
    createdAt: '2026-12-03T08:00:00.000Z',
    updatedAt: '2026-12-03T08:00:00.000Z',
    ...overrides,
  }
}

beforeEach(() => {
  vi.clearAllMocks()
  admin.fetchAdminAddOnOrders.mockResolvedValue([order()])
  admin.acceptAdminAddOnPayment.mockResolvedValue(
    order({ paymentStatus: 'ACCEPTED', paymentAcceptedAt: '2026-12-03T09:00:00.000Z' })
  )
  admin.updateAdminAddOnService.mockResolvedValue(
    order({ serviceStatus: 'APPROVED', serviceNote: 'Approved for the stay.' })
  )
  admin.quoteAdminAddOnOrder.mockResolvedValue(
    order({ quoteStatus: 'QUOTED', quoteAmountPaise: 250000, quoteMessage: 'Cake included.' })
  )
})

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

describe('AddOnOrdersTab', () => {
  it('shows the private UTR, custom quotation request and independent statuses', async () => {
    render(<AddOnOrdersTab />)

    expect(await screen.findByText('PAY-0123456789ABCDEF')).toBeTruthy()
    expect(screen.getByText('UTR: 408216918253')).toBeTruthy()
    expect(screen.getByText('Please arrange a birthday cake.')).toBeTruthy()
    expect(screen.getByText('Other requirements — quotation required')).toBeTruthy()
    expect(screen.getByText('Payment: pending')).toBeTruthy()
    expect(screen.getByText('Service: pending review')).toBeTruthy()
    expect(screen.getByText('Quote: requested')).toBeTruthy()
  })

  it('shows customer name, phone and standalone badge for orders without a booking', async () => {
    admin.fetchAdminAddOnOrders.mockResolvedValue([
      order({
        bookingCode: null,
        propertyName: null,
        checkIn: null,
        checkOut: null,
        customerName: 'Asha Mehta',
        guestName: null,
        standalone: true,
        phone: '9876543210',
      }),
    ])
    render(<AddOnOrdersTab />)

    expect(await screen.findByText('Asha Mehta')).toBeTruthy()
    expect(screen.getByText(/9876543210/)).toBeTruthy()
    expect(screen.getByText('Standalone')).toBeTruthy()
    expect(screen.getByText('No website booking linked')).toBeTruthy()
  })

  it('accepts the add-on payment without touching the service status', async () => {
    const confirm = vi.fn().mockReturnValue(true)
    vi.stubGlobal('confirm', confirm)
    render(<AddOnOrdersTab />)
    await screen.findByText('PAY-0123456789ABCDEF')

    fireEvent.click(screen.getByRole('button', { name: /Accept payment/i }))

    await waitFor(() => expect(admin.acceptAdminAddOnPayment).toHaveBeenCalledWith('order-1'))
    expect(confirm).toHaveBeenCalledWith(expect.stringContaining('Any original booking payment is not changed'))
    expect(await screen.findByText('Payment: accepted')).toBeTruthy()
    expect(screen.getByText('Service: pending review')).toBeTruthy()
  })

  it('shows placeholders rather than false zero counts while loading, and stacks the summary on small screens', async () => {
    let resolveOrders: ((orders: AdminAddOnOrder[]) => void) | undefined
    admin.fetchAdminAddOnOrders.mockImplementation(
      () =>
        new Promise<AdminAddOnOrder[]>((resolve) => {
          resolveOrders = resolve
        })
    )

    render(<AddOnOrdersTab />)

    const requestsCard = screen.getByText('Requests').parentElement as HTMLElement
    // Unknown totals must not be presented as a real zero.
    expect(screen.getAllByText('—')).toHaveLength(4)
    expect(requestsCard.textContent).toContain('—')
    expect(requestsCard.textContent).not.toMatch(/\b0\b/)
    // Two columns on small screens, four from `sm` upwards.
    expect(requestsCard.parentElement?.className).toContain('grid-cols-2')
    expect(requestsCard.parentElement?.className).toContain('sm:grid-cols-4')

    await act(async () => {
      resolveOrders?.([order()])
    })

    await waitFor(() => expect(requestsCard.textContent).toContain('1'))
    expect(screen.queryAllByText('—')).toHaveLength(0)
  })

  it('updates service fulfilment independently and sends a quotation', async () => {
    render(<AddOnOrdersTab />)
    await screen.findByText('PAY-0123456789ABCDEF')

    fireEvent.change(screen.getByLabelText('Service status'), { target: { value: 'APPROVED' } })
    fireEvent.change(screen.getByLabelText('Service note'), {
      target: { value: 'Approved for the stay.' },
    })
    fireEvent.click(screen.getByRole('button', { name: /Update service/i }))

    await waitFor(() =>
      expect(admin.updateAdminAddOnService).toHaveBeenCalledWith(
        'order-1',
        'APPROVED',
        'Approved for the stay.'
      )
    )
    expect(await screen.findByText('Service: approved')).toBeTruthy()
    expect(screen.getByText('Payment: pending')).toBeTruthy()

    fireEvent.change(screen.getByPlaceholderText('e.g. 2500'), { target: { value: '2500' } })
    fireEvent.change(screen.getByPlaceholderText('Shown to the guest with the quotation.'), {
      target: { value: 'Cake included.' },
    })
    fireEvent.click(screen.getByRole('button', { name: /Send quote/i }))

    await waitFor(() =>
      expect(admin.quoteAdminAddOnOrder).toHaveBeenCalledWith('order-1', 250000, 'Cake included.')
    )
    expect((await screen.findAllByText('₹2,500')).length).toBeGreaterThan(0)
  })
})
