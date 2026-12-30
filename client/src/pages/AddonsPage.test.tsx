import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { MemoryRouter } from 'react-router-dom'
import { MotionGlobalConfig } from 'framer-motion'
import AddonsPage from '@/pages/AddonsPage'
import type { AddOnOrderInfo, AddOnSubmissionResult } from '@/types'

// The page's animations are irrelevant to these behaviour assertions.
MotionGlobalConfig.skipAnimations = true

const api = vi.hoisted(() => ({
  fetchAddOns: vi.fn(),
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

const CATEGORIES = [
  { id: 'cat-1', name: 'Electronics', sortOrder: 0 },
  { id: 'cat-2', name: 'Decorations', sortOrder: 1 },
]

const CATALOGUE = {
  categories: CATEGORIES,
  addOns: [
    {
      id: 'a1',
      name: 'Airport pickup',
      description: 'One-way pickup from the airport.',
      categoryId: 'cat-1',
      category: 'Electronics',
      pricePaise: 150000,
      imageUrl: null,
      maxQuantity: 2,
    },
    {
      id: 'a2',
      name: 'Celebration setup',
      description: 'Balloons and a cake.',
      categoryId: 'cat-2',
      category: 'Decorations',
      pricePaise: 250000,
      imageUrl: null,
      maxQuantity: 1,
    },
  ],
}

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

function order(overrides: Partial<AddOnOrderInfo> = {}): AddOnOrderInfo {
  return {
    id: 'order-1',
    reference: 'PAY-0123456789ABCDEF',
    bookingCode: null,
    propertyName: null,
    checkIn: null,
    checkOut: null,
    customerName: 'Asha Mehta',
    guestName: null,
    standalone: true,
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
    whatsAppMessage: 'Customer: Asha Mehta\nPhone: 9876543210',
    whatsAppUrl: 'https://wa.me/919000011111?text=Customer%3A%20Asha%20Mehta',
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

async function goToCheckout() {
  await screen.findByText('Airport pickup')
  fireEvent.click(screen.getByRole('button', { name: 'Add one Airport pickup' }))
  fireEvent.click(screen.getByRole('button', { name: /Continue to checkout/i }))
  await screen.findByText('Your contact details')
}

async function fillContactDetails(name = 'Asha Mehta', phone = '9876543210') {
  fireEvent.change(screen.getByLabelText(/Customer name/i), { target: { value: name } })
  fireEvent.change(screen.getByLabelText(/Phone number/i), { target: { value: phone } })
}

beforeEach(() => {
  vi.clearAllMocks()
  api.fetchAddOns.mockResolvedValue(CATALOGUE)
  api.fetchCheckInCheckoutSettings.mockResolvedValue(NO_TIME_OPTIONS)
  api.lookupAddOnOrder.mockResolvedValue(result())
  api.submitAddOnOrder.mockResolvedValue(result())
})

afterEach(() => {
  cleanup()
})

describe('AddonsPage', () => {
  it('shows the catalogue and dynamic category filters without any Booking ID field', async () => {
    renderPage()

    expect(await screen.findByText('Airport pickup')).toBeTruthy()
    expect(screen.getByText('Celebration setup')).toBeTruthy()
    expect(screen.getByRole('heading', { name: 'Other requirements' })).toBeTruthy()
    expect(screen.queryByPlaceholderText('e.g. AURA8F2K9Q')).toBeNull()
    expect(screen.queryByText('Verify your booking')).toBeNull()
    expect(screen.queryByRole('button', { name: /Save add-on request/i })).toBeNull()
    expect(api.fetchAddOns).toHaveBeenCalledTimes(1)

    const group = screen.getByRole('group', { name: 'Filter add-ons by category' })
    expect(group.querySelectorAll('button')).toHaveLength(3)
    expect(screen.getByRole('button', { name: 'All' }).getAttribute('aria-pressed')).toBe('true')

    fireEvent.click(screen.getByRole('button', { name: 'Decorations' }))
    expect(screen.queryByText('Airport pickup')).toBeNull()
    expect(screen.getByText('Celebration setup')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'All' }))
    expect(screen.getByText('Airport pickup')).toBeTruthy()

    // Continuing with nothing selected is blocked, so no contact form is requested.
    fireEvent.click(screen.getByRole('button', { name: /Continue to checkout/i }))
    expect(await screen.findByText(/Choose at least one add-on/i)).toBeTruthy()
    expect(screen.queryByLabelText(/Customer name/i)).toBeNull()
  })

  it('hides category filters when no categories exist and still shows all active add-ons', async () => {
    api.fetchAddOns.mockResolvedValue({
      addOns: CATALOGUE.addOns,
      categories: [],
    })
    renderPage()

    expect(await screen.findByText('Airport pickup')).toBeTruthy()
    expect(screen.getByText('Celebration setup')).toBeTruthy()
    expect(screen.queryByRole('group', { name: 'Filter add-ons by category' })).toBeNull()
  })

  it('keeps selections when moving between add-ons and checkout', async () => {
    renderPage()

    fireEvent.click(await screen.findByRole('button', { name: 'Add one Airport pickup' }))
    expect(screen.getByText('1 selected')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: /Continue to checkout/i }))
    await screen.findByText('Your contact details')

    expect(screen.getByText('Request summary')).toBeTruthy()
    expect(screen.getAllByText('₹1,500').length).toBeGreaterThan(0)
    expect(screen.queryByPlaceholderText('e.g. AURA8F2K9Q')).toBeNull()

    fireEvent.click(screen.getByRole('button', { name: /Back to add-ons/i }))

    expect(await screen.findByText('Choose add-ons')).toBeTruthy()
    expect(screen.getByText('1 selected')).toBeTruthy()
    expect(screen.getAllByText('₹1,500').length).toBeGreaterThan(0)
  })

  it('saves a standalone priced request with only customer name, phone and UTR', async () => {
    api.fetchCheckInCheckoutSettings.mockResolvedValue(TIME_OPTIONS)
    renderPage()

    fireEvent.click(await screen.findByRole('button', { name: 'Add one Airport pickup' }))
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

    fireEvent.click(screen.getByRole('button', { name: /Continue to checkout/i }))
    await screen.findByText('Your contact details')
    expect(screen.getByText('₹4,250')).toBeTruthy()
    expect(screen.getByTestId('payment-details')).toBeTruthy()

    await fillContactDetails()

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
      customerName: 'Asha Mehta',
      phone: '9876543210',
      items: [{ addOnId: 'a1', quantity: 2 }],
      earlyCheckInOptionId: 'early-1',
      lateCheckoutOptionId: 'late-1',
      customRequirements: null,
      utr: '408216918253',
    })
    expect(screen.getByRole('link', { name: /Send Request to WhatsApp/i }).getAttribute('href')).toBe(
      'https://wa.me/919000011111?text=Customer%3A%20Asha%20Mehta'
    )
    expect(screen.getByText(/Customer: Asha Mehta/)).toBeTruthy()
  })

  it('requires a customer name and valid Indian phone number before submitting', async () => {
    renderPage()
    await goToCheckout()
    fireEvent.change(screen.getByLabelText(/UTR number/i), {
      target: { value: '408216918253' },
    })

    fireEvent.click(screen.getByRole('button', { name: /Save add-on request/i }))
    expect((await screen.findAllByRole('alert'))[0].textContent).toMatch(/Enter your name/i)
    expect(api.submitAddOnOrder).not.toHaveBeenCalled()

    fireEvent.change(screen.getByLabelText(/Customer name/i), {
      target: { value: 'Asha Mehta' },
    })
    fireEvent.change(screen.getByLabelText(/Phone number/i), {
      target: { value: '12345' },
    })
    fireEvent.click(screen.getByRole('button', { name: /Save add-on request/i }))
    expect((await screen.findAllByRole('alert'))[0].textContent).toMatch(
      /Enter a valid 10-digit Indian phone number/i
    )
    expect(api.submitAddOnOrder).not.toHaveBeenCalled()

    await fillContactDetails()
    fireEvent.click(screen.getByRole('button', { name: /Save add-on request/i }))
    await screen.findByText('Request saved')
    expect(api.submitAddOnOrder).toHaveBeenCalledTimes(1)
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

    fireEvent.change(await screen.findByLabelText('Other requirements'), {
      target: { value: '  Please arrange a birthday cake.  ' },
    })

    expect(screen.getByText('₹0')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: /Continue to checkout/i }))
    await screen.findByText('Your contact details')
    await fillContactDetails()

    expect(screen.getByText('No payment due now')).toBeTruthy()
    expect(screen.queryByLabelText(/UTR number/i)).toBeNull()
    expect(screen.queryByTestId('payment-details')).toBeNull()

    fireEvent.click(screen.getByRole('button', { name: /Save add-on request/i }))

    await screen.findByText('Request saved')
    expect(api.submitAddOnOrder).toHaveBeenCalledWith({
      customerName: 'Asha Mehta',
      phone: '9876543210',
      items: [],
      earlyCheckInOptionId: null,
      lateCheckoutOptionId: null,
      customRequirements: 'Please arrange a birthday cake.',
      utr: null,
    })
    expect(screen.getByText('No payment due')).toBeTruthy()
    expect(screen.getByText(/not included in the priced total/i)).toBeTruthy()
  })

  it('reloads a saved standalone request by reference and phone and supports its quotation', async () => {
    const customOrder = result({
      customRequirements: 'Birthday cake',
      requiresQuotation: true,
      quoteStatus: 'QUOTED',
      quoteAmountPaise: 250000,
    })
    api.lookupAddOnOrder.mockResolvedValue(customOrder)
    api.acceptAddOnQuote.mockResolvedValue(
      order({
        ...customOrder.order,
        quoteStatus: 'ACCEPTED',
      })
    )
    api.submitAddOnQuotePayment.mockResolvedValue(
      order({
        ...customOrder.order,
        quoteStatus: 'ACCEPTED',
        quotePaymentStatus: 'PENDING',
      })
    )

    renderPage('/add-ons?booking=ah123456')
    fireEvent.change(await screen.findByLabelText('Payment reference'), {
      target: { value: 'PAY-0123456789ABCDEF' },
    })
    fireEvent.change(screen.getByLabelText('Phone used for the request'), {
      target: { value: '9876543210' },
    })
    fireEvent.click(screen.getByRole('button', { name: /Look up/i }))

    expect(await screen.findByText('Request saved')).toBeTruthy()
    expect(api.lookupAddOnOrder).toHaveBeenCalledWith('PAY-0123456789ABCDEF', '9876543210')
    expect(screen.getByText('PAY-0123456789ABCDEF')).toBeTruthy()
    expect(screen.getByText('Asha Mehta')).toBeTruthy()
    expect(screen.getByRole('link', { name: /Send Request to WhatsApp/i })).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: /Accept quotation/i }))
    await waitFor(() => expect(api.acceptAddOnQuote).toHaveBeenCalledWith('PAY-0123456789ABCDEF', '9876543210'))

    fireEvent.change(await screen.findByLabelText(/Quotation UTR/i), {
      target: { value: '608216918253' },
    })
    fireEvent.click(screen.getByRole('button', { name: /Submit quotation payment/i }))
    await waitFor(() =>
      expect(api.submitAddOnQuotePayment).toHaveBeenCalledWith(
        'PAY-0123456789ABCDEF',
        '9876543210',
        '608216918253'
      )
    )
    expect(await screen.findByText(/Your quotation payment is awaiting/)).toBeTruthy()
  })

  it('shows a structured API error without losing the form', async () => {
    api.submitAddOnOrder.mockRejectedValue(
      new api.AddOnApiError(422, 'VALIDATION_ERROR', 'Enter a valid UTR.')
    )
    renderPage()
    await goToCheckout()
    await fillContactDetails()
    fireEvent.change(screen.getByLabelText(/UTR number/i), { target: { value: '408216918253' } })
    fireEvent.click(screen.getByRole('button', { name: /Save add-on request/i }))

    expect((await screen.findByRole('alert')).textContent).toContain('Enter a valid UTR.')
    expect(screen.getByRole('button', { name: /Save add-on request/i })).toBeTruthy()
  })
})
