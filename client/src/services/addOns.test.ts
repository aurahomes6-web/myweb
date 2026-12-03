import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  AddOnApiError,
  acceptAddOnQuote,
  fetchAddOns,
  lookupAddOnOrder,
  submitAddOnOrder,
  submitAddOnQuotePayment,
  verifyAddOnBooking,
} from '@/services/addOns'
import type { AddOnBookingSummary, AddOnSubmissionResult } from '@/types'

afterEach(() => {
  vi.unstubAllGlobals()
})

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })
}

const SUMMARY: AddOnBookingSummary = {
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
}

const ORDER = {
  id: 'order-1',
  reference: 'PAY-0123456789ABCDEF',
  bookingCode: 'AH123456',
  propertyName: 'Aura Cozy Penthouse 1',
  checkIn: '2026-12-10',
  checkOut: '2026-12-12',
  guestName: 'Guest',
  items: [],
  itemsTotalPaise: 150000,
  quoteAmountPaise: 0,
  totalPaise: 150000,
  customRequirements: null,
  requiresQuotation: false,
  paymentStatus: 'PENDING' as const,
  paymentSubmittedAt: null,
  paymentAcceptedAt: null,
  paymentRejectedAt: null,
  paymentRejectionMessage: null,
  serviceStatus: 'PENDING_REVIEW' as const,
  serviceNote: null,
  approvedAt: null,
  rejectedAt: null,
  startedAt: null,
  completedAt: null,
  quoteStatus: 'NOT_REQUESTED' as const,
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
}

const RESULT: AddOnSubmissionResult = {
  order: ORDER,
  whatsAppMessage: 'Add-on request AH123456',
  whatsAppUrl: 'https://wa.me/919000011111?text=Add-on%20request',
  recipient: '+91 90000 11111',
}

describe('public add-ons service', () => {
  it('loads the server-managed catalogue from the public endpoint', async () => {
    const catalogue = [
      {
        id: 'a1',
        name: 'Airport pickup',
        description: 'One-way pickup',
        category: 'Travel',
        pricePaise: 150000,
        imageUrl: null,
        maxQuantity: 2,
      },
    ]
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse({ addOns: catalogue }))
    vi.stubGlobal('fetch', fetchMock)

    await expect(fetchAddOns()).resolves.toEqual(catalogue)
    expect(fetchMock).toHaveBeenCalledWith('/api/add-ons')
  })

  it('verifies the booking with the exact payload and returns only the safe summary', async () => {
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse({ booking: SUMMARY }))
    vi.stubGlobal('fetch', fetchMock)

    const summary = await verifyAddOnBooking({
      bookingCode: 'AH123456',
      primaryPhone: '98765 43210',
    })

    expect(summary).toEqual(SUMMARY)
    expect(fetchMock).toHaveBeenCalledWith('/api/add-ons/verify', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ bookingCode: 'AH123456', primaryPhone: '98765 43210' }),
    })
  })

  it('submits a priced request without sending any client-side price or total', async () => {
    const payload = {
      bookingCode: 'AH123456',
      primaryPhone: '9876543210',
      items: [{ addOnId: 'a1', quantity: 2 }],
      earlyCheckInOptionId: null,
      lateCheckoutOptionId: null,
      customRequirements: null,
      utr: '408216918253',
    }
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse(RESULT))
    vi.stubGlobal('fetch', fetchMock)

    await expect(submitAddOnOrder(payload)).resolves.toEqual(RESULT)
    const [, options] = fetchMock.mock.calls[0]
    expect(JSON.parse(options.body)).toEqual(payload)
    expect(options.body).not.toContain('pricePaise')
    expect(options.body).not.toContain('totalPaise')
  })

  it('URL-encodes the reference when reloading a saved request', async () => {
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse(RESULT))
    vi.stubGlobal('fetch', fetchMock)

    await lookupAddOnOrder('PAY-ABC/123', '9876543210')

    expect(fetchMock).toHaveBeenCalledWith(
      '/api/add-ons/orders/PAY-ABC%2F123/lookup',
      expect.objectContaining({
        method: 'POST',
        body: JSON.stringify({ primaryPhone: '9876543210' }),
      })
    )
  })

  it('accepts a quotation and submits its UTR against the same order', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse({ order: ORDER }))
      .mockResolvedValueOnce(jsonResponse({ order: { ...ORDER, quotePaymentStatus: 'PENDING' } }))
    vi.stubGlobal('fetch', fetchMock)

    await expect(acceptAddOnQuote('PAY-1', '9876543210')).resolves.toEqual(ORDER)
    await expect(submitAddOnQuotePayment('PAY-1', '9876543210', '608216918253')).resolves.toMatchObject({
      quotePaymentStatus: 'PENDING',
    })

    expect(fetchMock.mock.calls[0][0]).toBe('/api/add-ons/orders/PAY-1/quote/accept')
    expect(fetchMock.mock.calls[1][0]).toBe('/api/add-ons/orders/PAY-1/quote/payment')
    expect(JSON.parse(fetchMock.mock.calls[1][1].body)).toEqual({
      primaryPhone: '9876543210',
      utr: '608216918253',
    })
  })

  it('maps a structured API error, including field details', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        jsonResponse(
          {
            error: 'VALIDATION_ERROR',
            message: 'Enter a valid UTR.',
            details: [{ field: 'utr', message: 'Enter a valid UTR.' }],
          },
          422
        )
      )
    )

    await expect(
      submitAddOnOrder({
        bookingCode: 'AH123456',
        primaryPhone: '9876543210',
        items: [],
        earlyCheckInOptionId: null,
        lateCheckoutOptionId: null,
        customRequirements: null,
        utr: null,
      })
    ).rejects.toMatchObject({
      name: 'AddOnApiError',
      status: 422,
      code: 'VALIDATION_ERROR',
      message: 'Enter a valid UTR.',
      details: [{ field: 'utr', message: 'Enter a valid UTR.' }],
    })

    expect(new AddOnApiError(409, 'ORDER_ALREADY_SUBMITTED', 'Already saved')).toBeInstanceOf(Error)
  })

  it('never leaks an unstructured server body as an error message', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(new Response('upstream unavailable', { status: 502 }))
    )

    await expect(verifyAddOnBooking({ bookingCode: 'AH1', primaryPhone: '9876543210' })).rejects.toMatchObject({
      status: 502,
      code: 'INTERNAL_ERROR',
      message: 'Something went wrong. Please try again.',
    })
  })
})
