import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { MemoryRouter } from 'react-router-dom'
import { MotionGlobalConfig } from 'framer-motion'
import AddonsPage from '@/pages/AddonsPage'
import type {
  AddOnBookingSummary,
  AddOnOrderInfo,
  AddOnSubmissionResult,
} from '@/types'

// The page's animations are irrelevant to these behaviour assertions.
MotionGlobalConfig.skipAnimations = true

const api = vi.hoisted(() => ({
  fetchAddOns: vi.fn(),
  verifyAddOnBooking: vi.fn(),
  lookupAddOnOrder: vi.fn(),
  submitAddOnOrder: vi.fn(),
  acceptAddOnQuote: vi.fn(),
  submitAddOnQuotePayment: vi.fn(),
  AddOnApiError: class AddOnApiError extends Error {
    status: number
    code: string
    details?: Array<{ field: string; message: string }>

    constructor(
      status: number,
      code: string,
      message: string,
      details?: Array<{ field: string; message: string }>
    ) {
      super(message)
      this.status = status
      this.code = code
      this.details = details
    }
  },
  fetchCheckInCheckoutSettings: vi.fn(),
}))

vi.mock('@/services/addOns', () => api)
vi.mock('@/services/checkInCheckout', () => ({
  fetchCheckInCheckoutSettings: api.fetchCheckInCheckoutSettings,
}))
vi.mock('@/services/paymentSettings', () => ({
  usePaymentSettings: () => ({
    settings: {
      upiName: 'AURA HOMES',
      upiId: 'aura@upi',
      upiPhone: '9000011111',
      qrCodeUrl: '/payment-qr.png',
    },
    status: 'ready' as const,
  }),
}))
vi.mock('@/components/booking/PaymentDetails', () => ({
  PaymentDetails: () => <div data-testid="payment-details" />,
}))

const CATALOGUE = [
  {
    id: 'a1',
    name: 'Airport pickup',
    description: 'One-way pickup from the airport.',
    category: 'Travel',
    pricePaise: 150000,
    imageUrl: null,
    maxQuantity: 2,
  },
  {
    id: 'a2',
    name: 'Celebration setup',
    description: 'Balloons and a cake.',
    category: 'Celebration',
    pricePaise: 250000,
    imageUrl: null,
    maxQuantity: 1,
  },
]

const NO_TIME_OPTIONS = {
  standardCheckInTime: '14:00',
  standardCheckOutTime: '11:00',
  earlyCheckInEnabled: false,
  lateCheckoutEnabled: false,
  earlyCheckInOptions: [],
  lateCheckoutOptions: [],
}

const TIME_OPTIONS = {
  standardCheckInTime: '14:00',
  standardCheckOutTime: '11:00',
  earlyCheckInEnabled: true,
  lateCheckoutEnabled: true,
  earlyCheckInOptions: [
    {
      id: 'early-1',
      type: 'EARLY_CHECK_IN',
      durationMinutes: 120,
      durationHours: 2,
      label: '2 hours early',
      pricePaise: 50000,
    },
  ],
  lateCheckoutOptions: [
    {
      id: 'late-1',
      type: 'LATE_CHECKOUT',
      durationMinutes: 180,
      durationHours: 3,
      label: '3 hours late',
      pricePaise: 75000,
    },
  ],
}

function summary(overrides: Partial<AddOnBookingSummary> = {}): AddOnBookingSummary {
  return {
    code: 'AH123456',
    propertyName: 'Aura Cozy Penthouse 1',
    checkIn: '2026-12-10',
    checkOut: '2026-12-12',
    nights: 2,
    guestCount: 2,
    primaryPhoneMasked: '••••••3210',
    eligible: true,
    eligibilityMessage: null,
    hasCheckInRequest: false,
    hasExistingOrder: false,
    existingOrder: null,
    ...overrides,
  }
}

function order(overrides: Partial<AddOnOrderInfo> = {}): AddOnOrderInfo {
  return {
    id: 'order-1',
    reference: 'PAY-0123456789ABCDEF',
    bookingCode: 'AH123456',
    propertyName: 'Aura Cozy Penthouse 1',
    checkIn: '2026-12-10',
    checkOut: '2026-12-12',
    guestName: 'Guest',
    items: [],
    itemsTotalPaise: 0,
    quoteAmountPaise: 0,
    totalPaise: 0,
    customRequirements: null,
    requiresQuotation: false,
    paymentStatus: 'PENDING',
    paymentSubmittedAt: null,
    paymentAcceptedAt: null,
    paymentRejectedAt: null,
    paymentRejectionMessage: null,
    serviceStatus: 'PENDING_REVIEW',
    serviceNote: null,
    approvedAt: null,
    rejectedAt: null,
    startedAt: null,
    completedAt: null,
    quoteStatus: 'NOT_REQUESTED',
    quoteMessage: null,
    quotedAt: null,
    quoteAcceptedAt: null,
    quoteRejectedAt: null,
    quotePaymentStatus: null,
    quotePaymentSubmittedAt: null,
    quotePaymentAcceptedAt: null,
    quotePaymentRejectedAt: null,
    quotePaymentRejectionMessage: null,
    createdAt: '2026-12-03T08:00:00.000Z',
    updatedAt: '2026-12-03T08:00:00.000Z',
    ...overrides,
  }
}

function result(orderOverrides: Partial<AddOnOrderInfo> = {}): AddOnSubmissionResult {
  return {
    order: order(orderOverrides),
    whatsAppMessage: 'AURA HOMES add-on request AH123456',
    whatsAppUrl: 'https://wa.me/919000011111?text=AURA%20HOMES',
    recipient: '+91 90000 11111',
  }
}

function renderPage(entry = '/add-ons') {
  return render(
    <MemoryRouter initialEntries={[entry]}>
      <AddonsPage />
    </MemoryRouter>
  )
}

async function verifyBooking() {
  fireEvent.change(screen.getByPlaceholderText('e.g. AURA8F2K9Q'), {
    target: { value: 'AH123456' },
  })
  fireEvent.change(screen.getByPlaceholderText('10-digit mobile number'), {
    target: { value: '9876543210' },
  })
  fireEvent.click(screen.getByRole('button', { name: /Verify booking/i }))
  await screen.findByText('Aura Cozy Penthouse 1')
}

beforeEach(() => {
  vi.clearAllMocks()
  api.fetchAddOns.mockResolvedValue(CATALOGUE)
  api.fetchCheckInCheckoutSettings.mockResolvedValue(NO_TIME_OPTIONS)
  api.verifyAddOnBooking.mockResolvedValue(summary())
  api.lookupAddOnOrder.mockResolvedValue(result())
  api.submitAddOnOrder.mockResolvedValue(result())
})

afterEach(() => {
  cleanup()
})

describe('AddonsPage', () => {
  it('hides the catalogue until the booking is verified', async () => {
    renderPage()

    expect(screen.getByText('Verify your booking first')).toBeTruthy()
    expect(screen.queryByText('Airport pickup')).toBeNull()
    expect(screen.queryByRole('button', { name: /Save add-on request/i })).toBeNull()

    await verifyBooking()

    expect(await screen.findByText('Airport pickup')).toBeTruthy()
    expect(screen.getByText('Celebration setup')).toBeTruthy()
    expect(api.verifyAddOnBooking).toHaveBeenCalledWith({
      bookingCode: 'AH123456',
      primaryPhone: '9876543210',
    })
  })

  it('shows live totals for server-priced add-ons and extra time, then saves the verified request', async () => {
    api.fetchCheckInCheckoutSettings.mockResolvedValue(TIME_OPTIONS)
    renderPage()
    await verifyBooking()

    await screen.findByText('Airport pickup')
    fireEvent.click(screen.getByRole('button', { name: 'Add one Airport pickup' }))
    fireEvent.click(screen.getByRole('button', { name: 'Add one Airport pickup' }))
    fireEvent.change(screen.getByRole('combobox', { name: /Early check-in/i }), {
      target: { value: 'early-1' },
    })
    fireEvent.change(screen.getByRole('combobox', { name: /Late checkout/i }), {
      target: { value: 'late-1' },
    })

    expect(screen.getByText('2 selected')).toBeTruthy()
    // Two airport pickups (₹3,000) + early check-in (₹500) + late checkout (₹750).
    expect(screen.getByText('₹4,250')).toBeTruthy()
    expect(screen.getByTestId('payment-details')).toBeTruthy()

    // A priced request cannot be saved without a real UTR.
    fireEvent.click(screen.getByRole('button', { name: /Save add-on request/i }))
    expect(await screen.findByText(/Enter the 12–22 character UTR/i)).toBeTruthy()
    expect(api.submitAddOnOrder).not.toHaveBeenCalled()

    fireEvent.change(screen.getByLabelText(/UTR number/i), {
      target: { value: '408216918253' },
    })
    fireEvent.click(screen.getByRole('button', { name: /Save add-on request/i }))

    await screen.findByText('Request saved')
    expect(api.submitAddOnOrder).toHaveBeenCalledWith({
      bookingCode: 'AH123456',
      primaryPhone: '9876543210',
      items: [{ addOnId: 'a1', quantity: 2 }],
      earlyCheckInOptionId: 'early-1',
      lateCheckoutOptionId: 'late-1',
      customRequirements: null,
      utr: '408216918253',
    })
    expect(screen.getByRole('link', { name: /Send Request to WhatsApp/i }).getAttribute('href')).toBe(
      'https://wa.me/919000011111?text=AURA%20HOMES'
    )
    expect(screen.getByText('AURA HOMES add-on request AH123456')).toBeTruthy()
  })

  it('submits a custom-only request with no fabricated payment or UTR', async () => {
    api.submitAddOnOrder.mockResolvedValue(
      result({
        customRequirements: 'Please arrange a birthday cake.',
        requiresQuotation: true,
        quoteStatus: 'REQUESTED',
      })
    )
    renderPage()
    await verifyBooking()

    fireEvent.change(screen.getByLabelText('Other requirements'), {
      target: { value: '  Please arrange a birthday cake.  ' },
    })

    expect(screen.getByText('No payment due now')).toBeTruthy()
    expect(screen.queryByLabelText(/UTR number/i)).toBeNull()
    expect(screen.queryByTestId('payment-details')).toBeNull()

    fireEvent.click(screen.getByRole('button', { name: /Save add-on request/i }))

    await screen.findByText('Request saved')
    expect(api.submitAddOnOrder).toHaveBeenCalledWith({
      bookingCode: 'AH123456',
      primaryPhone: '9876543210',
      items: [],
      earlyCheckInOptionId: null,
      lateCheckoutOptionId: null,
      customRequirements: 'Please arrange a birthday cake.',
      utr: null,
    })
    expect(screen.getByText('No payment due')).toBeTruthy()
    expect(screen.getByText(/not included in the priced total/i)).toBeTruthy()
  })

  it('reloads an existing request after verification and never offers a duplicate submission', async () => {
    api.verifyAddOnBooking.mockResolvedValue(
      summary({
        hasExistingOrder: true,
        existingOrder: {
          reference: 'PAY-0123456789ABCDEF',
          paymentStatus: 'ACCEPTED',
          serviceStatus: 'APPROVED',
          quoteStatus: 'NOT_REQUESTED',
          quoteAmountPaise: 0,
          quoteMessage: null,
          quotePaymentStatus: null,
          itemsTotalPaise: 150000,
          totalPaise: 150000,
          requiresQuotation: false,
          createdAt: '2026-12-03T08:00:00.000Z',
        },
      })
    )
    api.lookupAddOnOrder.mockResolvedValue(
      result({
        items: [
          {
            id: 'i1',
            kind: 'CATALOGUE',
            addOnId: 'a1',
            name: 'Airport pickup',
            description: null,
            category: 'Travel',
            unitPricePaise: 150000,
            quantity: 1,
            lineTotalPaise: 150000,
            durationMinutes: null,
            sourceOptionId: null,
          },
        ],
        itemsTotalPaise: 150000,
        totalPaise: 150000,
        paymentStatus: 'ACCEPTED',
        serviceStatus: 'APPROVED',
      })
    )

    renderPage('/add-ons?booking=ah123456')
    expect(
      (screen.getByPlaceholderText('e.g. AURA8F2K9Q') as HTMLInputElement).value
    ).toBe('AH123456')
    fireEvent.change(screen.getByPlaceholderText('10-digit mobile number'), {
      target: { value: '9876543210' },
    })
    fireEvent.click(screen.getByRole('button', { name: /Verify booking/i }))

    expect(await screen.findByText('Add-on request already submitted')).toBeTruthy()
    expect(api.lookupAddOnOrder).toHaveBeenCalledWith('PAY-0123456789ABCDEF', '9876543210')
    expect(screen.getByText('PAY-0123456789ABCDEF')).toBeTruthy()
    expect(screen.getByText('Payment verified')).toBeTruthy()
    expect(screen.queryByText('Airport pickup')).toBeTruthy() // item snapshot shown above
    expect(screen.queryByRole('button', { name: /Save add-on request/i })).toBeNull()

    await waitFor(() =>
      expect(screen.getByRole('link', { name: /Send Request to WhatsApp/i })).toBeTruthy()
    )
  })

  it('explains an ownership mismatch without leaking booking data', async () => {
    api.verifyAddOnBooking.mockRejectedValue(
      new api.AddOnApiError(401, 'UNAUTHORIZED', 'Phone does not match.')
    )
    renderPage()
    fireEvent.change(screen.getByPlaceholderText('e.g. AURA8F2K9Q'), {
      target: { value: 'AH123456' },
    })
    fireEvent.change(screen.getByPlaceholderText('10-digit mobile number'), {
      target: { value: '9876543210' },
    })
    fireEvent.click(screen.getByRole('button', { name: /Verify booking/i }))

    expect((await screen.findByRole('alert')).textContent).toMatch(
      /phone number does not match this booking/i
    )
    expect(screen.queryByText('Aura Cozy Penthouse 1')).toBeNull()
  })
})
