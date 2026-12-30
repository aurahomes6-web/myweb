import { API_BASE_URL } from '@/config/api'
import type {
  AdminAddOn,
  AdminAddOnCategory,
  AdminAddOnCategoryPayload,
  AdminAddOnCreatePayload,
  AdminAddOnOrder,
  AdminAddOnServiceStatus,
  AdminAddOnUpdatePayload,
  AdminAirbnb,
  AdminAirbnbPayload,
  AdminApiErrorShape,
  AdminBooking,
  AdminBookingDateBlock,
  AdminBookingDateBlockPayload,
  AdminCalendarAvailability,
  AdminCheckInCheckoutOption,
  AdminCheckInCheckoutOptionCreatePayload,
  AdminCheckInCheckoutOptionUpdatePayload,
  AdminCheckInCheckoutSettings,
  AdminCheckInCheckoutSettingsUpdatePayload,
  AdminCleanupResult,
  AdminContactSettings,
  AdminCoupon,
  AdminCouponPayload,
  AdminHomepageSettings,
  AdminImageSlot,
  AdminMarqueeNotification,
  AdminMarqueeNotificationPayload,
  AdminManagerChecklistItem,
  AdminManagerChecklistItemInput,
  AdminManagerChecklistItemUpdate,
  AdminPayment,
  AdminPaymentSettings,
  AdminPromotionSettings,
  AdminPromotionSettingsPayload,
  AdminProperty,
  AdminReview,
  AdminPropertyImage,
  AdminPropertyPayload,
  AdminPropertySpace,
  AdminPropertySpacePayload,
  AdminSettlementInput,
  AdminWageCategory,
  AdminWageCategoryInput,
  AdminWageCategoryUpdate,
  AdminWageEntry,
  AdminWageLedger,
  AdminWageScopeSetting,
  AdminWageSettings,
  AdminWageSettlement,
  AdminWorker,
  AdminWorkerInput,
  AdminWorkerUpdate,
  AdminIncompleteWork,
  BookingUpdatePayload,
} from '@/types/admin'

/**
 * Admin API client.
 *
 * Every request runs with `credentials: 'include'` so the HttpOnly
 * `aura_admin_session` cookie is sent cross-origin (landing site ≠ API site on
 * Vercel). Mutating requests also send the `X-Requested-With` header, which the
 * server requires as its CSRF protection.
 *
 * Nothing in this module is linked from the public site — `/admin/*` routes are
 * only reachable by direct navigation.
 */
export const ADMIN_ENDPOINT = `${API_BASE_URL}/api/admin`

/**
 * Fired whenever an authenticated admin call comes back 401 (expired/invalid
 * session). The shell listens for this and returns to the login screen; network
 * errors and 5xx responses deliberately do NOT fire it, so a temporary outage
 * never looks like a logout.
 */
export const ADMIN_UNAUTHORIZED_EVENT = 'aura:admin-unauthorized'

function signalAdminUnauthorized(response: Response, isLoginRequest = false): void {
  if (isLoginRequest || response.status !== 401) return
  if (typeof window === 'undefined') return
  window.dispatchEvent(new Event(ADMIN_UNAUTHORIZED_EVENT))
}

export function isAdminUnauthorized(error: unknown): boolean {
  return error instanceof AdminApiError && error.status === 401
}

export class AdminApiError extends Error {
  status: number
  code: string
  details?: AdminApiErrorShape['details']

  constructor(shape: AdminApiErrorShape & { status: number }) {
    super(shape.message)
    this.name = 'AdminApiError'
    this.status = shape.status
    this.code = shape.error
    this.details = shape.details
  }
}

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const method = (init.method ?? 'GET').toUpperCase()
  const headers = new Headers(init.headers)
  headers.set('Content-Type', 'application/json')
  if (method !== 'GET' && method !== 'HEAD') {
    headers.set('X-Requested-With', 'XMLHttpRequest')
  }

  const response = await fetch(`${ADMIN_ENDPOINT}${path}`, {
    ...init,
    method,
    headers,
    credentials: 'include',
  })

  signalAdminUnauthorized(response, path === '/login')

  const json: unknown = await response.json().catch(() => null)
  if (!response.ok) {
    const body = (json ?? null) as Partial<AdminApiErrorShape> | null
    throw new AdminApiError({
      status: response.status,
      error: body?.error ?? 'INTERNAL_ERROR',
      message: body?.message ?? 'Request failed. Please try again.',
      details: body?.details,
    })
  }
  return json as T
}

export interface AdminMe {
  username: string
  loggedInAt: string
  expiresAt: string
}

export async function adminLogin(username: string, password: string): Promise<AdminMe> {
  return request<AdminMe>('/login', { method: 'POST', body: JSON.stringify({ username, password }) })
}

export async function adminLogout(): Promise<void> {
  await request<{ ok: boolean }>('/logout', { method: 'POST' })
}

export async function fetchAdminMe(): Promise<AdminMe> {
  return request<AdminMe>('/me')
}

export async function fetchAdminBookings(): Promise<AdminBooking[]> {
  const body = await request<{ bookings: AdminBooking[] }>('/bookings')
  return body.bookings
}

export async function fetchAdminBooking(id: string): Promise<AdminBooking> {
  const body = await request<{ booking: AdminBooking }>(`/bookings/${encodeURIComponent(id)}`)
  return body.booking
}

export async function updateAdminBooking(id: string, payload: BookingUpdatePayload): Promise<AdminBooking> {
  const body = await request<{ booking: AdminBooking }>(`/bookings/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    body: JSON.stringify(payload),
  })
  return body.booking
}

export async function cancelAdminBooking(id: string): Promise<AdminBooking> {
  const body = await request<{ booking: AdminBooking }>(`/bookings/${encodeURIComponent(id)}/cancel`, { method: 'POST' })
  return body.booking
}

export async function fetchAdminAirbnb(): Promise<AdminAirbnb[]> {
  const body = await request<{ airbnbReservations: AdminAirbnb[] }>('/airbnb')
  return body.airbnbReservations
}

export async function fetchAdminAirbnbItem(id: string): Promise<AdminAirbnb> {
  const body = await request<{ reservation: AdminAirbnb }>(`/airbnb/${encodeURIComponent(id)}`)
  return body.reservation
}

export async function createAdminAirbnb(payload: AdminAirbnbPayload): Promise<AdminAirbnb> {
  const body = await request<{ reservation: AdminAirbnb }>('/airbnb', {
    method: 'POST',
    body: JSON.stringify(payload),
  })
  return body.reservation
}

export async function updateAdminAirbnb(id: string, payload: AdminAirbnbPayload): Promise<AdminAirbnb> {
  const body = await request<{ reservation: AdminAirbnb }>(`/airbnb/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    body: JSON.stringify(payload),
  })
  return body.reservation
}

export async function cancelAdminAirbnb(id: string): Promise<AdminAirbnb> {
  const body = await request<{ reservation: AdminAirbnb }>(`/airbnb/${encodeURIComponent(id)}/cancel`, {
    method: 'POST',
  })
  return body.reservation
}

export async function deleteAdminAirbnb(id: string): Promise<{ ok: true }> {
  return request<{ ok: true }>(`/airbnb/${encodeURIComponent(id)}`, { method: 'DELETE' })
}

export async function fetchAdminProperties(): Promise<AdminProperty[]> {
  const body = await request<{ properties: AdminProperty[] }>('/properties')
  return body.properties
}

export async function updateAdminProperty(id: string, payload: AdminPropertyPayload): Promise<AdminProperty> {
  const body = await request<{ property: AdminProperty }>(`/properties/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    body: JSON.stringify(payload),
  })
  return body.property
}

export async function fetchAdminBookingDateBlocks(id: string): Promise<AdminBookingDateBlock[]> {
  const body = await request<{ blocks: AdminBookingDateBlock[] }>(
    `/properties/${encodeURIComponent(id)}/date-blocks`
  )
  return body.blocks
}

/**
 * Per-day availability for the interactive Block Dates calendar. The window is
 * inclusive. The server is the source of truth: it combines non-cancelled
 * normal bookings, ACTIVE Airbnb reservations and manual BookingDateBlock rows
 * so the calendar can never disagree with the booking engine.
 */
export async function fetchAdminCalendarAvailability(
  id: string,
  from: string,
  to: string
): Promise<AdminCalendarAvailability> {
  const params = new URLSearchParams({ from, to })
  const body = await request<{ availability: AdminCalendarAvailability }>(
    `/properties/${encodeURIComponent(id)}/calendar?${params.toString()}`
  )
  return body.availability
}

export async function createAdminBookingDateBlock(
  id: string,
  payload: AdminBookingDateBlockPayload
): Promise<AdminBookingDateBlock> {
  const body = await request<{ block: AdminBookingDateBlock }>(
    `/properties/${encodeURIComponent(id)}/date-blocks`,
    { method: 'POST', body: JSON.stringify(payload) }
  )
  return body.block
}

export async function deleteAdminBookingDateBlock(
  id: string,
  blockId: string
): Promise<void> {
  await request<{ ok: true }>(
    `/properties/${encodeURIComponent(id)}/date-blocks/${encodeURIComponent(blockId)}`,
    { method: 'DELETE' }
  )
}

// ── THE SPACE (properties) ──────────────────────────────────────────────────
//
// Each property owns its own capacity range + ordered attribute cards. Keys are
// documented in `types/admin.ts`; the server validates everything in
// `server/src/lib/spaceValidation.ts`.

export async function fetchAdminPropertySpace(id: string): Promise<AdminPropertySpace> {
  const body = await request<{ space: AdminPropertySpace }>(
    `/properties/${encodeURIComponent(id)}/space`
  )
  return body.space
}

/** Full replace: add / edit / delete / reorder in a single save. */
export async function updateAdminPropertySpace(
  id: string,
  payload: AdminPropertySpacePayload
): Promise<AdminPropertySpace> {
  const body = await request<{ space: AdminPropertySpace }>(
    `/properties/${encodeURIComponent(id)}/space`,
    { method: 'PUT', body: JSON.stringify(payload) }
  )
  return body.space
}

export async function deleteAdminProperty(id: string): Promise<{ ok: true }> {
  return request<{ ok: true }>(`/properties/${encodeURIComponent(id)}`, { method: 'DELETE' })
}

// ── property photos (Phase 5) ──────────────────────────────────────────────
//
// Uploads are real multipart/form-data (`image` field + `slot` + optional
// `alt`). The browser sets the multipart boundary, so the CSRF header travels
// as a plain header exactly like every other admin mutation.

function parseAdminError(json: unknown, fallback: string): AdminApiError {
  const body = (json ?? null) as Partial<AdminApiErrorShape> | null
  return new AdminApiError({
    status: 400,
    error: body?.error ?? 'INTERNAL_ERROR',
    message: body?.message ?? fallback,
    details: body?.details,
  })
}

export async function uploadAdminPropertyImage(
  propertyId: string,
  slot: AdminImageSlot,
  file: File,
  alt = ''
): Promise<AdminPropertyImage> {
  const form = new FormData()
  form.append('image', file)
  form.append('slot', slot)
  if (alt.trim()) form.append('alt', alt.trim())

  const response = await fetch(
    `${ADMIN_ENDPOINT}/properties/${encodeURIComponent(propertyId)}/images`,
    {
      method: 'POST',
      headers: { 'X-Requested-With': 'XMLHttpRequest' },
      credentials: 'include',
      body: form,
    }
  )
  signalAdminUnauthorized(response)
  const json: unknown = await response.json().catch(() => null)
  if (!response.ok) throw parseAdminError(json, 'Image upload failed. Please check the file and try again.')
  return (json as { image: AdminPropertyImage }).image
}

export async function deleteAdminPropertyImage(propertyId: string, imageId: string): Promise<{ ok: true }> {
  return request<{ ok: true }>(
    `/properties/${encodeURIComponent(propertyId)}/images/${encodeURIComponent(imageId)}`,
    { method: 'DELETE' }
  )
}

// ── coupons (Phase 5) ──────────────────────────────────────────────────────
//
// Exact endpoints and payload shapes mirror server/src/routes/admin.ts and the
// couponService DTO. Discount values are paise for FIXED and whole percents
// for PERCENTAGE.

export async function fetchAdminCoupons(): Promise<AdminCoupon[]> {
  const body = await request<{ coupons: AdminCoupon[] }>('/coupons')
  return body.coupons
}

export async function createAdminCoupon(payload: AdminCouponPayload): Promise<AdminCoupon> {
  const body = await request<{ coupon: AdminCoupon }>('/coupons', {
    method: 'POST',
    body: JSON.stringify(payload),
  })
  return body.coupon
}

export async function setAdminCouponActive(id: string, active: boolean): Promise<AdminCoupon> {
  const body = await request<{ coupon: AdminCoupon }>(`/coupons/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    body: JSON.stringify({ active }),
  })
  return body.coupon
}

export async function deleteAdminCoupon(id: string): Promise<{ deleted: true }> {
  return request<{ deleted: true }>(`/coupons/${encodeURIComponent(id)}`, { method: 'DELETE' })
}

// ── database cleanup ────────────────────────────────────────────────────────
//
// Destructive maintenance. The server requires the exact confirmation phrase
// plus the CSRF header (sent automatically above) and a valid admin session.

async function runCleanup(path: string, confirm: string): Promise<AdminCleanupResult> {
  const body = await request<{ ok: true; result: AdminCleanupResult }>(path, {
    method: 'POST',
    body: JSON.stringify({ confirm }),
  })
  return body.result
}

export function cleanupAdminBookings(): Promise<AdminCleanupResult> {
  return runCleanup('/cleanup/bookings', 'DELETE')
}

export function cleanupAdminAirbnb(): Promise<AdminCleanupResult> {
  return runCleanup('/cleanup/airbnb', 'DELETE')
}

export function cleanupAdminBlockedDates(): Promise<AdminCleanupResult> {
  return runCleanup('/cleanup/blocked-dates', 'DELETE')
}

export function cleanupAdminAllData(): Promise<AdminCleanupResult> {
  return runCleanup('/cleanup/all', 'DELETE ALL')
}

// ── global contact settings ─────────────────────────────────────────────────

export async function fetchAdminContactSettings(): Promise<AdminContactSettings> {
  const body = await request<{ contact: AdminContactSettings }>('/contact')
  return body.contact
}

export async function updateAdminContactSettings(
  payload: AdminContactSettings
): Promise<AdminContactSettings> {
  const body = await request<{ contact: AdminContactSettings }>('/contact', {
    method: 'PUT',
    body: JSON.stringify(payload),
  })
  return body.contact
}

export async function fetchAdminHomepageSettings(): Promise<AdminHomepageSettings> {
  const body = await request<{ settings: AdminHomepageSettings }>('/homepage-settings')
  return body.settings
}

export async function updateAdminHomepageSettings(
  visualImageAlt: string
): Promise<AdminHomepageSettings> {
  const body = await request<{ settings: AdminHomepageSettings }>('/homepage-settings', {
    method: 'PUT',
    body: JSON.stringify({ visualImageAlt }),
  })
  return body.settings
}

export async function uploadAdminHomepageVisual(file: File): Promise<AdminHomepageSettings> {
  const form = new FormData()
  form.append('image', file)

  const response = await fetch(`${ADMIN_ENDPOINT}/homepage-settings/visual`, {
    method: 'POST',
    headers: { 'X-Requested-With': 'XMLHttpRequest' },
    credentials: 'include',
    body: form,
  })
  signalAdminUnauthorized(response)
  const json: unknown = await response.json().catch(() => null)
  if (!response.ok) {
    throw parseAdminError(json, 'The homepage visual could not be uploaded. Please try again.')
  }
  return (json as { settings: AdminHomepageSettings }).settings
}

export async function resetAdminHomepageVisual(): Promise<AdminHomepageSettings> {
  const body = await request<{ settings: AdminHomepageSettings }>('/homepage-settings/visual', {
    method: 'DELETE',
  })
  return body.settings
}

// ── promotional banner (payment / confirmation / tracking) ───────────────────

export async function fetchAdminPromotionSettings(): Promise<AdminPromotionSettings> {
  const body = await request<{ settings: AdminPromotionSettings }>('/promotion-settings')
  return body.settings
}

export async function updateAdminPromotionSettings(
  payload: AdminPromotionSettingsPayload
): Promise<AdminPromotionSettings> {
  const body = await request<{ settings: AdminPromotionSettings }>('/promotion-settings', {
    method: 'PUT',
    body: JSON.stringify(payload),
  })
  return body.settings
}

export async function uploadAdminPromotionImage(file: File): Promise<AdminPromotionSettings> {
  const form = new FormData()
  form.append('image', file)

  const response = await fetch(`${ADMIN_ENDPOINT}/promotion-settings/image`, {
    method: 'POST',
    headers: { 'X-Requested-With': 'XMLHttpRequest' },
    credentials: 'include',
    body: form,
  })
  signalAdminUnauthorized(response)
  const json: unknown = await response.json().catch(() => null)
  if (!response.ok) {
    throw parseAdminError(json, 'The promotion image could not be uploaded. Please try again.')
  }
  return (json as { settings: AdminPromotionSettings }).settings
}

export async function resetAdminPromotionImage(): Promise<AdminPromotionSettings> {
  const body = await request<{ settings: AdminPromotionSettings }>('/promotion-settings/image', {
    method: 'DELETE',
  })
  return body.settings
}

// ── check-in & checkout settings ─────────────────────────────────────────────

export async function fetchAdminCheckInCheckoutSettings(): Promise<AdminCheckInCheckoutSettings> {
  const body = await request<{ settings: AdminCheckInCheckoutSettings }>(
    '/check-in-checkout-settings'
  )
  return body.settings
}

export async function updateAdminCheckInCheckoutSettings(
  payload: AdminCheckInCheckoutSettingsUpdatePayload
): Promise<AdminCheckInCheckoutSettings> {
  const body = await request<{ settings: AdminCheckInCheckoutSettings }>(
    '/check-in-checkout-settings',
    { method: 'PUT', body: JSON.stringify(payload) }
  )
  return body.settings
}

export async function createAdminCheckInCheckoutOption(
  payload: AdminCheckInCheckoutOptionCreatePayload
): Promise<AdminCheckInCheckoutOption> {
  const body = await request<{ option: AdminCheckInCheckoutOption }>(
    '/check-in-checkout-options',
    { method: 'POST', body: JSON.stringify(payload) }
  )
  return body.option
}

export async function updateAdminCheckInCheckoutOption(
  id: string,
  payload: AdminCheckInCheckoutOptionUpdatePayload
): Promise<AdminCheckInCheckoutOption> {
  const body = await request<{ option: AdminCheckInCheckoutOption }>(
    `/check-in-checkout-options/${encodeURIComponent(id)}`,
    { method: 'PATCH', body: JSON.stringify(payload) }
  )
  return body.option
}

export async function deleteAdminCheckInCheckoutOption(id: string): Promise<{ deleted: true }> {
  return request<{ deleted: true }>(
    `/check-in-checkout-options/${encodeURIComponent(id)}`,
    { method: 'DELETE' }
  )
}

export async function reorderAdminCheckInCheckoutOptions(
  type: AdminCheckInCheckoutOption['type'],
  ids: string[]
): Promise<AdminCheckInCheckoutOption[]> {
  const body = await request<{ options: AdminCheckInCheckoutOption[] }>(
    '/check-in-checkout-options/reorder',
    { method: 'PUT', body: JSON.stringify({ type, ids }) }
  )
  return body.options
}

export async function fetchAdminMarqueeNotifications(): Promise<AdminMarqueeNotification[]> {
  const body = await request<{ notifications: AdminMarqueeNotification[] }>(
    '/marquee-notifications'
  )
  return body.notifications
}

export async function createAdminMarqueeNotification(
  payload: Required<AdminMarqueeNotificationPayload>
): Promise<AdminMarqueeNotification> {
  const body = await request<{ notification: AdminMarqueeNotification }>('/marquee-notifications', {
    method: 'POST',
    body: JSON.stringify(payload),
  })
  return body.notification
}

export async function updateAdminMarqueeNotification(
  id: string,
  payload: AdminMarqueeNotificationPayload
): Promise<AdminMarqueeNotification> {
  const body = await request<{ notification: AdminMarqueeNotification }>(
    `/marquee-notifications/${encodeURIComponent(id)}`,
    {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }
  )
  return body.notification
}

export async function reorderAdminMarqueeNotifications(
  ids: string[]
): Promise<AdminMarqueeNotification[]> {
  const body = await request<{ notifications: AdminMarqueeNotification[] }>(
    '/marquee-notifications/reorder',
    {
      method: 'PUT',
      body: JSON.stringify({ ids }),
    }
  )
  return body.notifications
}

export async function deleteAdminMarqueeNotification(id: string): Promise<void> {
  await request<{ deleted: true }>(`/marquee-notifications/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  })
}

// ── customer reviews ────────────────────────────────────────────────────────
//
// Public submissions are listed here so an admin can reply or remove abusive
// content. Creating a reply uses POST and editing it uses PATCH; both write the
// same reply fields server-side. Deleting a review removes its rating from the
// public count/average.

export async function fetchAdminReviews(): Promise<AdminReview[]> {
  const body = await request<{ reviews: AdminReview[] }>('/reviews')
  return body.reviews
}

export async function replyAdminReview(
  id: string,
  reply: string,
  editing: boolean
): Promise<AdminReview> {
  const body = await request<{ review: AdminReview }>(
    `/reviews/${encodeURIComponent(id)}/reply`,
    { method: editing ? 'PATCH' : 'POST', body: JSON.stringify({ reply }) }
  )
  return body.review
}

export async function deleteAdminReview(id: string): Promise<{ deleted: true }> {
  return request<{ deleted: true }>(`/reviews/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  })
}

// ── manager checklist configuration (Admin → Manager) ──────────────────────
//
// This is CONFIGURATION for the manager panel. It deliberately contains no link
// or button into /manager: the manager panel is intentionally unlinked and is
// only reachable by typing the path.

export async function fetchAdminManagerChecklist(
  propertyId: string
): Promise<AdminManagerChecklistItem[]> {
  const body = await request<{ items: AdminManagerChecklistItem[] }>(
    `/manager/checklist/${encodeURIComponent(propertyId)}`
  )
  return body.items
}

export async function createAdminManagerChecklistItem(
  propertyId: string,
  payload: AdminManagerChecklistItemInput
): Promise<AdminManagerChecklistItem> {
  const body = await request<{ item: AdminManagerChecklistItem }>(
    `/manager/checklist/${encodeURIComponent(propertyId)}`,
    { method: 'POST', body: JSON.stringify(payload) }
  )
  return body.item
}

export async function updateAdminManagerChecklistItem(
  propertyId: string,
  itemId: string,
  payload: AdminManagerChecklistItemUpdate
): Promise<AdminManagerChecklistItem> {
  const body = await request<{ item: AdminManagerChecklistItem }>(
    `/manager/checklist/${encodeURIComponent(propertyId)}/${encodeURIComponent(itemId)}`,
    { method: 'PATCH', body: JSON.stringify(payload) }
  )
  return body.item
}

export async function deleteAdminManagerChecklistItem(
  propertyId: string,
  itemId: string
): Promise<{ deleted: true; retainedCompletionRecords: number }> {
  return request<{ deleted: true; retainedCompletionRecords: number }>(
    `/manager/checklist/${encodeURIComponent(propertyId)}/${encodeURIComponent(itemId)}`,
    { method: 'DELETE' }
  )
}

export async function reorderAdminManagerChecklist(
  propertyId: string,
  ids: string[]
): Promise<AdminManagerChecklistItem[]> {
  const body = await request<{ items: AdminManagerChecklistItem[] }>(
    `/manager/checklist/${encodeURIComponent(propertyId)}/reorder`,
    { method: 'PUT', body: JSON.stringify({ ids }) }
  )
  return body.items
}

// ── UPI payments (Phase 7) ──────────────────────────────────────────────────
//
// The payment ledger is the set of bookings with a recorded `paymentStatus`.
// Accepting confirms a PENDING transfer; rejecting one cancels the booking and
// releases the dates. The UTR is only ever surfaced inside this admin section.

export async function fetchAdminPayments(): Promise<AdminPayment[]> {
  const body = await request<{ payments: AdminPayment[] }>('/payments')
  return body.payments
}

export async function acceptAdminPayment(id: string): Promise<AdminPayment> {
  const body = await request<{ payment: AdminPayment }>(
    `/payments/${encodeURIComponent(id)}/accept`,
    { method: 'POST' }
  )
  return body.payment
}

export async function rejectAdminPayment(
  id: string,
  rejectionMessage?: string
): Promise<AdminPayment> {
  const body = await request<{ payment: AdminPayment }>(
    `/payments/${encodeURIComponent(id)}/reject`,
    { method: 'POST', body: JSON.stringify({ rejectionMessage }) }
  )
  return body.payment
}

// ── Direct-UPI payment settings ─────────────────────────────────────────────
//
// Payee name/id/phone and the active QR asset shown on the customer payment
// page. Text details are saved as JSON (PUT); the QR is a multipart image
// upload (POST /qr) that the server persists to Vercel Blob and returns as a
// public URL. Both use the same session cookie + CSRF header as every admin
// mutation.

export async function fetchAdminPaymentSettings(): Promise<AdminPaymentSettings> {
  const body = await request<{ settings: AdminPaymentSettings }>('/payment-settings')
  return body.settings
}

export async function updateAdminPaymentSettings(
  payload: Pick<AdminPaymentSettings, 'upiName' | 'upiId' | 'upiPhone'>
): Promise<AdminPaymentSettings> {
  const body = await request<{ settings: AdminPaymentSettings }>('/payment-settings', {
    method: 'PUT',
    body: JSON.stringify(payload),
  })
  return body.settings
}

export async function uploadAdminPaymentQr(file: File): Promise<AdminPaymentSettings> {
  const form = new FormData()
  form.append('image', file)

  const response = await fetch(`${ADMIN_ENDPOINT}/payment-settings/qr`, {
    method: 'POST',
    headers: { 'X-Requested-With': 'XMLHttpRequest' },
    credentials: 'include',
    body: form,
  })
  signalAdminUnauthorized(response)
  const json: unknown = await response.json().catch(() => null)
  if (!response.ok) {
    throw parseAdminError(json, 'The QR image could not be uploaded. Please try again.')
  }
  return (json as { settings: AdminPaymentSettings }).settings
}

// ── booking report download ──────────────────────────────────────────────────
//
// GET streams an .xlsx when bookings exist in the range, or a JSON marker when
// the period is empty. The endpoint requires the session cookie AND the CSRF
// header (sent below), and the filename is deterministic from the range, so the
// client never needs to read a cross-origin header.

export interface BookingReportRange {
  from: string
  to: string
}

export type BookingReportResult =
  | { status: 'downloaded'; fileName: string; blob: Blob }
  | { status: 'empty'; message: string }

export async function downloadBookingReport(range: BookingReportRange): Promise<BookingReportResult> {
  const params = new URLSearchParams({ from: range.from, to: range.to })
  const response = await fetch(`${ADMIN_ENDPOINT}/reports/bookings?${params.toString()}`, {
    headers: { 'X-Requested-With': 'XMLHttpRequest' },
    credentials: 'include',
  })

  signalAdminUnauthorized(response)

  if (!response.ok) {
    const body = (await response.json().catch(() => null)) as Partial<AdminApiErrorShape> | null
    throw new AdminApiError({
      status: response.status,
      error: body?.error ?? 'INTERNAL_ERROR',
      message: body?.message ?? 'Could not generate the report. Please try again.',
      details: body?.details,
    })
  }

  const contentType = response.headers.get('Content-Type') ?? ''
  if (contentType.includes('application/json')) {
    const body = (await response.json()) as { empty?: boolean; message?: string }
    return {
      status: 'empty',
      message: body.message ?? 'No bookings found for the selected period.',
    }
  }

  const blob = await response.blob()
  return {
    status: 'downloaded',
    fileName: `AURA_HOMES_BOOKINGS_${range.from}_TO_${range.to}.xlsx`,
    blob,
  }
}

// ── worker wages + payroll settlement ───────────────────────────────────────
//
// Wage CATEGORIES carry the amount (integer paise). A completed scope snapshots
// the category label + amount server-side, so none of these calls ever send a
// wage amount for a work entry. A settlement total is likewise recomputed from
// the selected entry ids by the server.

export async function fetchAdminWorkers(): Promise<AdminWorker[]> {
  const body = await request<{ workers: AdminWorker[] }>('/workers')
  return body.workers
}

export async function createAdminWorker(payload: AdminWorkerInput): Promise<AdminWorker> {
  const body = await request<{ worker: AdminWorker }>('/workers', {
    method: 'POST',
    body: JSON.stringify(payload),
  })
  return body.worker
}

export async function updateAdminWorker(id: string, payload: AdminWorkerUpdate): Promise<AdminWorker> {
  const body = await request<{ worker: AdminWorker }>(`/workers/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    body: JSON.stringify(payload),
  })
  return body.worker
}

export async function fetchAdminWageCategories(): Promise<AdminWageCategory[]> {
  const body = await request<{ categories: AdminWageCategory[] }>('/wage-categories')
  return body.categories
}

export async function createAdminWageCategory(payload: AdminWageCategoryInput): Promise<AdminWageCategory> {
  const body = await request<{ category: AdminWageCategory }>('/wage-categories', {
    method: 'POST',
    body: JSON.stringify(payload),
  })
  return body.category
}

export async function updateAdminWageCategory(
  id: string,
  payload: AdminWageCategoryUpdate
): Promise<AdminWageCategory> {
  const body = await request<{ category: AdminWageCategory }>(
    `/wage-categories/${encodeURIComponent(id)}`,
    { method: 'PATCH', body: JSON.stringify(payload) }
  )
  return body.category
}

export async function deleteAdminWageCategory(id: string): Promise<{ deleted: true }> {
  return request<{ deleted: true }>(`/wage-categories/${encodeURIComponent(id)}`, { method: 'DELETE' })
}

export async function fetchAdminWageSettings(): Promise<AdminWageSettings> {
  const body = await request<{ settings: AdminWageSettings }>('/wage-settings')
  return body.settings
}

export async function setAdminScopeWage(
  scopeKey: string,
  wageCategoryId: string
): Promise<AdminWageScopeSetting> {
  const body = await request<{ scope: AdminWageScopeSetting }>(
    `/wage-settings/${encodeURIComponent(scopeKey)}`,
    { method: 'PUT', body: JSON.stringify({ wageCategoryId }) }
  )
  return body.scope
}

export async function fetchAdminIncompleteWork(propertyId?: string): Promise<AdminIncompleteWork[]> {
  const params = new URLSearchParams()
  if (propertyId) params.set('propertyId', propertyId)
  const suffix = params.toString() ? `?${params.toString()}` : ''
  const body = await request<{ incomplete: AdminIncompleteWork[] }>(`/work/incomplete${suffix}`)
  return body.incomplete
}

export interface AdminWageLedgerQuery {
  month?: string
  week?: string
  from?: string
  to?: string
  workerId?: string
  propertyId?: string
}

export async function fetchAdminWageLedger(query: AdminWageLedgerQuery = {}): Promise<AdminWageLedger> {
  const params = new URLSearchParams()
  for (const [key, value] of Object.entries(query)) {
    if (typeof value === 'string' && value !== '') params.set(key, value)
  }
  const suffix = params.toString() ? `?${params.toString()}` : ''
  const body = await request<{ ledger: AdminWageLedger }>(`/wages${suffix}`)
  return body.ledger
}

export async function fetchAdminWageSettlements(): Promise<AdminWageSettlement[]> {
  const body = await request<{ settlements: AdminWageSettlement[] }>('/wage-settlements')
  return body.settlements
}

export async function createAdminWageSettlement(payload: AdminSettlementInput): Promise<AdminWageSettlement> {
  const body = await request<{ settlement: AdminWageSettlement }>('/wage-settlements', {
    method: 'POST',
    body: JSON.stringify(payload),
  })
  return body.settlement
}

export type { AdminWageEntry }

// ── dynamic Add-ons ─────────────────────────────────────────────────────────
//
// Catalogue CRUD + reorder, image upload, and the Add-on Orders fulfilment
// surface. Payment verification, service status and custom quotations are
// independent state machines; these calls never modify the original booking.

export async function fetchAdminAddOnCategories(): Promise<AdminAddOnCategory[]> {
  const body = await request<{ categories: AdminAddOnCategory[] }>('/add-ons/categories')
  return body.categories
}

export async function createAdminAddOnCategory(
  payload: AdminAddOnCategoryPayload
): Promise<AdminAddOnCategory> {
  const body = await request<{ category: AdminAddOnCategory }>('/add-ons/categories', {
    method: 'POST',
    body: JSON.stringify(payload),
  })
  return body.category
}

export async function updateAdminAddOnCategory(
  id: string,
  payload: Partial<AdminAddOnCategoryPayload>
): Promise<AdminAddOnCategory> {
  const body = await request<{ category: AdminAddOnCategory }>(
    `/add-ons/categories/${encodeURIComponent(id)}`,
    { method: 'PATCH', body: JSON.stringify(payload) }
  )
  return body.category
}

export async function deleteAdminAddOnCategory(
  id: string
): Promise<{ deleted: true; reassignedCount: number }> {
  return request<{ deleted: true; reassignedCount: number }>(
    `/add-ons/categories/${encodeURIComponent(id)}`,
    { method: 'DELETE' }
  )
}

export async function fetchAdminAddOns(): Promise<AdminAddOn[]> {
  const body = await request<{ addOns: AdminAddOn[] }>('/add-ons')
  return body.addOns
}

export async function createAdminAddOn(payload: AdminAddOnCreatePayload): Promise<AdminAddOn> {
  const body = await request<{ addOn: AdminAddOn }>('/add-ons', {
    method: 'POST',
    body: JSON.stringify(payload),
  })
  return body.addOn
}

export async function updateAdminAddOn(
  id: string,
  payload: AdminAddOnUpdatePayload
): Promise<AdminAddOn> {
  const body = await request<{ addOn: AdminAddOn }>(`/add-ons/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    body: JSON.stringify(payload),
  })
  return body.addOn
}

export async function deleteAdminAddOn(
  id: string
): Promise<{ deleted: true; archived: boolean }> {
  return request<{ deleted: true; archived: boolean }>(`/add-ons/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  })
}

export async function reorderAdminAddOns(ids: string[]): Promise<AdminAddOn[]> {
  const body = await request<{ addOns: AdminAddOn[] }>('/add-ons/reorder', {
    method: 'PUT',
    body: JSON.stringify({ ids }),
  })
  return body.addOns
}

export async function uploadAdminAddOnImage(id: string, file: File): Promise<AdminAddOn> {
  const form = new FormData()
  form.append('image', file)

  const response = await fetch(`${ADMIN_ENDPOINT}/add-ons/${encodeURIComponent(id)}/image`, {
    method: 'POST',
    headers: { 'X-Requested-With': 'XMLHttpRequest' },
    credentials: 'include',
    body: form,
  })
  signalAdminUnauthorized(response)
  const json: unknown = await response.json().catch(() => null)
  if (!response.ok) {
    throw parseAdminError(json, 'The add-on image could not be uploaded. Please try again.')
  }
  return (json as { addOn: AdminAddOn }).addOn
}

export async function resetAdminAddOnImage(id: string): Promise<AdminAddOn> {
  const body = await request<{ addOn: AdminAddOn }>(
    `/add-ons/${encodeURIComponent(id)}/image`,
    { method: 'DELETE' }
  )
  return body.addOn
}

export async function fetchAdminAddOnOrders(): Promise<AdminAddOnOrder[]> {
  const body = await request<{ orders: AdminAddOnOrder[] }>('/add-on-orders')
  return body.orders
}

export async function acceptAdminAddOnPayment(id: string): Promise<AdminAddOnOrder> {
  const body = await request<{ order: AdminAddOnOrder }>(
    `/add-on-orders/${encodeURIComponent(id)}/payment/accept`,
    { method: 'POST' }
  )
  return body.order
}

export async function rejectAdminAddOnPayment(
  id: string,
  rejectionMessage?: string | null
): Promise<AdminAddOnOrder> {
  const body = await request<{ order: AdminAddOnOrder }>(
    `/add-on-orders/${encodeURIComponent(id)}/payment/reject`,
    { method: 'POST', body: JSON.stringify({ rejectionMessage }) }
  )
  return body.order
}

export async function updateAdminAddOnService(
  id: string,
  status: AdminAddOnServiceStatus,
  note?: string | null
): Promise<AdminAddOnOrder> {
  const body = await request<{ order: AdminAddOnOrder }>(
    `/add-on-orders/${encodeURIComponent(id)}/service`,
    { method: 'PATCH', body: JSON.stringify({ status, note }) }
  )
  return body.order
}

export async function quoteAdminAddOnOrder(
  id: string,
  amountPaise: number,
  message?: string | null
): Promise<AdminAddOnOrder> {
  const body = await request<{ order: AdminAddOnOrder }>(
    `/add-on-orders/${encodeURIComponent(id)}/quote`,
    { method: 'POST', body: JSON.stringify({ amountPaise, message }) }
  )
  return body.order
}

export async function acceptAdminAddOnQuotePayment(id: string): Promise<AdminAddOnOrder> {
  const body = await request<{ order: AdminAddOnOrder }>(
    `/add-on-orders/${encodeURIComponent(id)}/quote-payment/accept`,
    { method: 'POST' }
  )
  return body.order
}

export async function rejectAdminAddOnQuotePayment(
  id: string,
  rejectionMessage?: string | null
): Promise<AdminAddOnOrder> {
  const body = await request<{ order: AdminAddOnOrder }>(
    `/add-on-orders/${encodeURIComponent(id)}/quote-payment/reject`,
    { method: 'POST', body: JSON.stringify({ rejectionMessage }) }
  )
  return body.order
}