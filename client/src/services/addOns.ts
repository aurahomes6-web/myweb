import { API_BASE_URL } from '@/config/api'
import type {
  AddOnBookingSummary,
  AddOnInfo,
  AddOnOrderLookupResult,
  AddOnOrderInfo,
  AddOnOrderSubmitPayload,
  AddOnSubmissionResult,
  AddOnVerifyPayload,
} from '@/types'

/**
 * Public Add-ons API client.
 *
 * The catalogue and every price come from the server; the browser never sends a
 * price or a trusted total. Submitting requires the Booking ID plus the primary
 * contact phone, which the server checks before reading any booking data.
 */

const ENDPOINT = `${API_BASE_URL}/api/add-ons`

export class AddOnApiError extends Error {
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
    this.name = 'AddOnApiError'
    this.status = status
    this.code = code
    this.details = details
  }
}

async function unwrap<T>(response: Response): Promise<T> {
  const json: unknown = await response.json().catch(() => null)
  if (!response.ok) {
    const body = (json ?? null) as {
      error?: string
      message?: string
      details?: Array<{ field: string; message: string }>
    } | null
    throw new AddOnApiError(
      response.status,
      body?.error ?? 'INTERNAL_ERROR',
      body?.message ?? 'Something went wrong. Please try again.',
      body?.details
    )
  }
  return json as T
}

async function post<T>(path: string, body: unknown): Promise<T> {
  const response = await fetch(`${ENDPOINT}${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
  return unwrap<T>(response)
}

/** Active catalogue only, ordered by the admin-configured display order. */
export async function fetchAddOns(): Promise<AddOnInfo[]> {
  const response = await fetch(ENDPOINT)
  const body = await unwrap<{ addOns: AddOnInfo[] }>(response)
  return body.addOns
}

/** Mandatory ownership check before any add-on can be chosen. */
export async function verifyAddOnBooking(
  payload: AddOnVerifyPayload
): Promise<AddOnBookingSummary> {
  const body = await post<{ booking: AddOnBookingSummary }>('/verify', payload)
  return body.booking
}

/** Submit the request; the server recalculates all totals and returns the saved order. */
export async function submitAddOnOrder(
  payload: AddOnOrderSubmitPayload
): Promise<AddOnSubmissionResult> {
  return post<AddOnSubmissionResult>('/orders', payload)
}

/** Reload a saved request for the verified booking owner. */
export async function lookupAddOnOrder(
  reference: string,
  primaryPhone: string
): Promise<AddOnOrderLookupResult> {
  return post<AddOnOrderLookupResult>(
    `/orders/${encodeURIComponent(reference)}/lookup`,
    { primaryPhone }
  )
}

export async function acceptAddOnQuote(
  reference: string,
  primaryPhone: string
): Promise<AddOnOrderInfo> {
  const body = await post<{ order: AddOnOrderInfo }>(
    `/orders/${encodeURIComponent(reference)}/quote/accept`,
    { primaryPhone }
  )
  return body.order
}

export async function submitAddOnQuotePayment(
  reference: string,
  primaryPhone: string,
  utr: string
): Promise<AddOnOrderInfo> {
  const body = await post<{ order: AddOnOrderInfo }>(
    `/orders/${encodeURIComponent(reference)}/quote/payment`,
    { primaryPhone, utr }
  )
  return body.order
}
