import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  AddOnApiError,
  acceptAddOnQuote,
  fetchAddOns,
  lookupAddOnOrder,
  submitAddOnOrder,
  submitAddOnQuotePayment,
} from '@/services/addOns'
import type { AddOnOrderInfo, AddOnOrderSubmitPayload, AddOnSubmissionResult } from '@/types'

afterEach(() => {
  vi.unstubAllGlobals()
})

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })
}

const ORDER: AddOnOrderInfo = {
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
  itemsTotalPaise: 150000,
  quoteAmountPaise: 0,
  totalPaise: 150000,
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
}

const RESULT: AddOnSubmissionResult = {
  order: ORDER,
  whatsAppMessage: 'Customer: Asha Mehta',
  whatsAppUrl: 'https://wa.me/919000011111?text=Customer%3A%20Asha%20Mehta',
  recipient: '+91 90000 11111',
}

const PAYLOAD: AddOnOrderSubmitPayload = {
  customerName: 'Asha Mehta',
  phone: '9876543210',
  items: [{ addOnId: 'a1', quantity: 2 }],
  earlyCheckInOptionId: null,
  lateCheckoutOptionId: null,
  customRequirements: null,
  utr: '408216918253',
}

describe('public add-ons service', () => {
  it('loads the server-managed catalogue and categories from the public endpoint', async () => {
    const catalogue = {
      addOns: [
        {
          id: 'a1',
          name: 'Airport pickup',
          description: 'One-way pickup',
          categoryId: 'cat-1',
          category: 'Travel',
          pricePaise: 150000,
          imageUrl: null,
          maxQuantity: 2,
        },
      ],
      categories: [{ id: 'cat-1', name: 'Travel', sortOrder: 0 }],
    }
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse(catalogue))
    vi.stubGlobal('fetch', fetchMock)

    await expect(fetchAddOns()).resolves.toEqual(catalogue)
    expect(fetchMock).toHaveBeenCalledWith('/api/add-ons')
  })

  it('submits a standalone request with only customer name and phone, never a client-side price', async () => {
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse(RESULT))
    vi.stubGlobal('fetch', fetchMock)

    await expect(submitAddOnOrder(PAYLOAD)).resolves.toEqual(RESULT)
    expect(fetchMock.mock.calls[0][0]).toContain('/api/add-ons/orders')
    const [, options] = fetchMock.mock.calls[0]
    expect(options).toEqual({
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(PAYLOAD),
    })
    expect(options.body).not.toContain('bookingCode')
    expect(options.body).not.toContain('pricePaise')
    expect(options.body).not.toContain('totalPaise')
  })

  it('URL-encodes the reference when reloading a saved request by phone', async () => {
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse(RESULT))
    vi.stubGlobal('fetch', fetchMock)

    await lookupAddOnOrder('PAY-ABC/123', '9876543210')

    expect(fetchMock).toHaveBeenCalledWith(
      expect.stringContaining('/api/add-ons/orders/PAY-ABC%2F123/lookup'),
      expect.objectContaining({
        method: 'POST',
        body: JSON.stringify({ phone: '9876543210' }),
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

    expect(fetchMock.mock.calls[0][0]).toContain('/api/add-ons/orders/PAY-1/quote/accept')
    expect(fetchMock.mock.calls[1][0]).toContain('/api/add-ons/orders/PAY-1/quote/payment')
    expect(JSON.parse(fetchMock.mock.calls[1][1].body)).toEqual({
      phone: '9876543210',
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

    await expect(submitAddOnOrder(PAYLOAD)).rejects.toMatchObject({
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

    await expect(fetchAddOns()).rejects.toMatchObject({
      status: 502,
      code: 'INTERNAL_ERROR',
      message: 'Something went wrong. Please try again.',
    })
  })
})
