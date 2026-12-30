import { API_BASE_URL } from '@/config/api'
import type {
  AddOnCatalogue,
  AddOnOrderLookupResult,
  AddOnOrderInfo,
  AddOnOrderSubmitPayload,
  AddOnSubmissionResult,
} from '@/types'

/**
 * Public Add-ons API client.
 *
 * The catalogue, categories and every price come from the server; the browser
 * never sends a price or a trusted total. Submitting requires only the
 * customer's name and phone — no Booking ID or booking verification.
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

/** Active catalogue and categories, ordered by admin-configured display order. */
export async function fetchAddOns(): Promise<AddOnCatalogue> {
  const response = await fetch(ENDPOINT)
  return unwrap<AddOnCatalogue>(response)
}

/** Submit the request; the server recalculates all totals and returns the saved order. */
export async function submitAddOnOrder(
  payload: AddOnOrderSubmitPayload
): Promise<AddOnSubmissionResult> {
  return post<AddOnSubmissionResult>('/orders', payload)
}

/** Reload a saved request after verifying the customer's phone. */
export async function lookupAddOnOrder(
  reference: string,
  phone: string
): Promise<AddOnOrderLookupResult> {
  return post<AddOnOrderLookupResult>(
    `/orders/${encodeURIComponent(reference)}/lookup`,
    { phone }
  )
}

export async function acceptAddOnQuote(
  reference: string,
  phone: string
): Promise<AddOnOrderInfo> {
  const body = await post<{ order: AddOnOrderInfo }>(
    `/orders/${encodeURIComponent(reference)}/quote/accept`,
    { phone }
  )
  return body.order
}

export async function submitAddOnQuotePayment(
  reference: string,
  phone: string,
  utr: string
): Promise<AddOnOrderInfo> {
  const body = await post<{ order: AddOnOrderInfo }>(
    `/orders/${encodeURIComponent(reference)}/quote/payment`,
    { phone, utr }
  )
  return body.order
}
