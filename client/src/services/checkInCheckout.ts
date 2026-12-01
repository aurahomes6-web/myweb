import { API_BASE_URL } from '@/config/api'
import type {
  CheckInCheckoutRequestPayload,
  CheckInCheckoutRequestResult,
  CheckInCheckoutSettingsInfo,
} from '@/types'

const ENDPOINT = `${API_BASE_URL}/api/check-in-checkout`

export class CheckInCheckoutApiError extends Error {
  status: number
  code: string

  constructor(status: number, code: string, message: string) {
    super(message)
    this.name = 'CheckInCheckoutApiError'
    this.status = status
    this.code = code
  }
}

async function unwrap<T>(response: Response): Promise<T> {
  const json: unknown = await response.json().catch(() => null)
  if (!response.ok) {
    const body = (json ?? null) as { error?: string; message?: string } | null
    throw new CheckInCheckoutApiError(
      response.status,
      body?.error ?? 'INTERNAL_ERROR',
      body?.message ?? 'Something went wrong. Please try again.'
    )
  }
  return json as T
}

/** Public availability: standard timings + active options only. */
export async function fetchCheckInCheckoutSettings(): Promise<CheckInCheckoutSettingsInfo> {
  const response = await fetch(ENDPOINT)
  const body = await unwrap<{ settings: CheckInCheckoutSettingsInfo }>(response)
  return body.settings
}

/**
 * Submit a post-booking request. The server re-verifies the booking and the
 * primary phone, reads every price/duration from the database, and returns the
 * WhatsApp click-to-chat message for the existing admin number.
 */
export async function submitCheckInCheckoutRequest(
  bookingCode: string,
  payload: CheckInCheckoutRequestPayload
): Promise<CheckInCheckoutRequestResult> {
  const response = await fetch(`${ENDPOINT}/requests/${encodeURIComponent(bookingCode)}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  })
  return unwrap<CheckInCheckoutRequestResult>(response)
}
