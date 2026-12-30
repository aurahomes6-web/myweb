import type { BookingStatusValue, GuestGenderValue, PaymentStatusValue } from '@/types'

export type AirbnbStatusValue = 'ACTIVE' | 'CANCELLED'

/** An uploaded property photograph (Phase 5), shaped like the admin serializer. */
export interface AdminPropertyImage {
  id: string
  kind: string
  sort: number
  url: string
  alt: string
}

/** One “THE SPACE” attribute card as returned by the admin API. */
export interface AdminSpaceAttribute {
  id: string
  label: string
  value: string
  icon: string | null
  sort: number
}

/** Editable “THE SPACE” attribute card sent when saving. */
export interface AdminSpaceAttributeInput {
  label: string
  value: string
  icon: string | null
}

/** Full “THE SPACE” document returned by GET/PUT /admin/properties/:id/space. */
export interface AdminPropertySpace {
  minGuests: number
  maxGuests: number
  attributes: AdminSpaceAttribute[]
}

/** Payload for PUT /admin/properties/:id/space (full replace). */
export interface AdminPropertySpacePayload {
  minGuests: number
  maxGuests: number
  attributes: AdminSpaceAttributeInput[]
}

export interface AdminPropertyRef {
  id: string
  name: string
  slug: string
  shortLabel: string
}

/**
 * Admin guest with FULL Aadhaar.
 *
 * These types are ONLY consumed inside the `/admin/*` section. The full
 * `aadhaarNumber` is never sent to any public endpoint — the public API always
 * returns `aadhaarNumberMasked` only.
 */
export interface AdminGuest {
  id: string
  fullName: string
  aadhaarNumber: string
  aadhaarNumberMasked: string
  gender: GuestGenderValue
  age: number
  phone: string | null
  isPrimary: boolean
}

export interface AdminBooking {
  id: string
  code: string
  propertyId: string
  property: AdminPropertyRef
  checkIn: string
  checkOut: string
  nights: number
  guestCount: number
  primaryPhone: string
  notes: string | null
  status: BookingStatusValue
  paymentStatus: PaymentStatusValue | null
  utr: string | null
  paymentSubmittedAt: string | null
  paymentAcceptedAt: string | null
  paymentRejectedAt: string | null
  rejectionMessage: string | null
  createdAt: string
  updatedAt: string
  guests: AdminGuest[]
}

export interface AdminAirbnb {
  id: string
  /** Null when the reservation came from the public flow and has no home assigned yet. */
  propertyId: string | null
  property: AdminPropertyRef | null
  reservationNumber: string
  guestName: string
  primaryPhone: string
  checkIn: string
  checkOut: string
  nights: number
  guestCount: number
  status: AirbnbStatusValue
  notes: string | null
  createdAt: string
  updatedAt: string
  guests: AdminGuest[]
}

export interface AdminProperty {
  id: string
  slug: string
  name: string
  shortLabel: string
  description: string
  shortDescription: string
  capacity: number
  minGuests: number
  maxGuests: number
  isActive?: boolean
  bedrooms?: number | null
  beds?: number | null
  bathrooms?: number | null
  sqft?: number | null
  amenities: string[]
  accent: string
  visual: string
  location: string | null
  /** Nightly rate in integer paise (₹3,000 → 300000). Server-authoritative. */
  pricePerNightPaise: number
  discountedPricePerNightPaise: number | null
  /** Uploaded photographs (Phase 5). Empty when the static fallbacks are used. */
  images: AdminPropertyImage[]
  /** Ordered THE SPACE attribute cards for this home. */
  spaceAttributes: AdminSpaceAttribute[]
}

export interface AdminBookingDateBlock {
  id: string
  propertyId: string
  startDate: string
  endDate: string
}

export interface AdminBookingDateBlockPayload {
  startDate: string
  endDate: string
}

/** Per-day status used by the interactive Block Dates calendar. */
export type AdminCalendarDayStatus = 'available' | 'booked' | 'blocked' | 'past'

/** Non-personal booking metadata shown when a booked date is clicked. */
export interface AdminCalendarBooking {
  id: string
  code: string
  status: BookingStatusValue
  checkIn: string
  checkOut: string
}

/** Non-personal Airbnb metadata shown when an Airbnb-occupied date is clicked. */
export interface AdminCalendarAirbnb {
  id: string
  reservationNumber: string
  status: AirbnbStatusValue
  checkIn: string
  checkOut: string
}

/** The removable manual block covering a date (orange). */
export interface AdminCalendarBlock {
  id: string
  startDate: string
  endDate: string
}

export interface AdminCalendarDay {
  date: string
  status: AdminCalendarDayStatus
  booking: AdminCalendarBooking | null
  airbnb: AdminCalendarAirbnb | null
  block: AdminCalendarBlock | null
}

export interface AdminCalendarAvailability {
  propertyId: string
  from: string
  to: string
  days: AdminCalendarDay[]
}

export interface AdminGuestPayload {
  fullName: string
  aadhaarNumber: string
  gender: GuestGenderValue
  age: number
  phone?: string
}

export interface BookingUpdatePayload {
  propertyId: string
  checkIn: string
  checkOut: string
  guestCount: number
  primaryPhone: string
  notes?: string
  guests: AdminGuestPayload[]
}

export interface AdminAirbnbPayload {
  propertyId: string
  reservationNumber: string
  guestName: string
  primaryPhone: string
  checkIn: string
  checkOut: string
  guestCount: number
  notes?: string
  guests: AdminGuestPayload[]
}

export type AdminPropertyPayload = Omit<
  AdminProperty,
  'id' | 'slug' | 'images' | 'minGuests' | 'maxGuests' | 'spaceAttributes'
>

/** Image slot names accepted by the admin image endpoints (server: imageService). */
export type AdminImageSlot = 'main' | 'sub1' | 'sub2' | 'sub3' | 'extra'

export type AdminCouponDiscountType = 'FIXED' | 'PERCENTAGE'

/** Coupon row as returned by the admin coupon endpoints (server: couponService DTO). */
export interface AdminCoupon {
  id: string
  code: string
  discountType: AdminCouponDiscountType
  /** FIXED → paise; PERCENTAGE → whole percent. */
  discountValue: number
  maxUses: number | null
  expiresAt: string | null
  deactivatedAt: string | null
  createdAt: string
  updatedAt: string
  uses: number
  usageCount: number
}

/** Payload for creating a coupon (server: parseCouponInput — exact fields). */
export interface AdminCouponPayload {
  code: string
  discountType: AdminCouponDiscountType
  discountValue: number
  maxUses: number | null
  /** YYYY-MM-DD date. Server stores it as end-of-day UTC. */
  expiresAt: string | null
}

/** Error shape returned by the admin API (mirrors the server controller). */
export interface AdminApiErrorShape {
  error: string
  message: string
  details?: Array<{ field: string; message: string }>
}

/**
 * A manager checklist task as configured from Admin → Manager.
 *
 * `deletedAt` marks a soft-deleted task: it no longer appears for managers but
 * its historical completion records are retained, which is what
 * `completionCount` reports.
 */
export interface AdminManagerChecklistItem {
  id: string
  propertyId: string
  title: string
  description: string | null
  sortOrder: number
  isActive: boolean
  deletedAt: string | null
  createdAt: string
  updatedAt: string
  completionCount: number
}

export interface AdminManagerChecklistItemInput {
  title: string
  description?: string | null
  isActive?: boolean
}

export interface AdminManagerChecklistItemUpdate {
  title?: string
  description?: string | null
  isActive?: boolean
}

/** Result of a Database Cleanup action (counters of removed rows). */
export interface AdminCleanupResult {
  deletedBookings: number
  deletedGuests: number
  deletedReservations: number
  deletedAirbnbGuests: number
  deletedBlockedDates: number
}

/** Global contact configuration editable from the Contact admin tab. */
export interface AdminContactSettings {
  email: string
  phone: string
  description: string
}

export interface AdminHomepageSettings {
  visualImageUrl: string | null
  visualImageAlt: string
  visualSource: 'custom' | 'fallback'
}

/** Promotional banner settings editable from the Website Promotions admin tab. */
export interface AdminPromotionSettings {
  enabled: boolean
  heading: string
  description: string
  imageUrl: string | null
  imageAlt: string
  websiteUrl: string
  showVisit: boolean
  showCopy: boolean
  showBookmark: boolean
  showOnPayment: boolean
  showOnConfirmation: boolean
  showOnTracking: boolean
  imageSource: 'custom' | 'fallback'
}

/** Payload for PUT /admin/promotion-settings (full replace). */
export interface AdminPromotionSettingsPayload {
  enabled: boolean
  heading: string
  description: string
  websiteUrl: string
  imageAlt: string
  showVisit: boolean
  showCopy: boolean
  showBookmark: boolean
  showOnPayment: boolean
  showOnConfirmation: boolean
  showOnTracking: boolean
}

export type AdminCheckInCheckoutOptionType = 'EARLY_CHECK_IN' | 'LATE_CHECKOUT'

/** One configurable early check-in / late checkout option (admin view). */
export interface AdminCheckInCheckoutOption {
  id: string
  type: AdminCheckInCheckoutOptionType
  durationMinutes: number
  durationHours: number
  label: string
  pricePaise: number
  isActive: boolean
  sortOrder: number
  createdAt: string
  updatedAt: string
}

export interface AdminCheckInCheckoutSettings {
  standardCheckInTime: string
  standardCheckOutTime: string
  earlyCheckInEnabled: boolean
  lateCheckoutEnabled: boolean
  earlyCheckInOptions: AdminCheckInCheckoutOption[]
  lateCheckoutOptions: AdminCheckInCheckoutOption[]
}

export interface AdminCheckInCheckoutOptionCreatePayload {
  type: AdminCheckInCheckoutOptionType
  durationHours: number
  label: string
  pricePaise: number
  isActive?: boolean
}

export interface AdminCheckInCheckoutOptionUpdatePayload {
  durationHours?: number
  label?: string
  pricePaise?: number
  isActive?: boolean
}

export interface AdminCheckInCheckoutSettingsUpdatePayload {
  standardCheckInTime: string
  standardCheckOutTime: string
  earlyCheckInEnabled: boolean
  lateCheckoutEnabled: boolean
}

export interface AdminMarqueeNotification {
  id: string
  message: string
  isActive: boolean
  sort: number
  createdAt: string
  updatedAt: string
}

export interface AdminMarqueeNotificationPayload {
  message?: string
  isActive?: boolean
}

/**
 * A customer-submitted review as seen by an admin. Customers can only write
 * `customerName`, `rating` and `reviewText`; the reply fields are admin-only.
 */
export interface AdminReview {
  id: string
  customerName: string
  rating: number
  reviewText: string
  adminReply: string | null
  adminReplyUpdatedAt: string | null
  createdAt: string
  updatedAt: string
}

/**
 * Direct-UPI payment settings editable from the Payment Settings admin tab.
 * `qrCodeUrl` is the ACTIVE QR asset (a Vercel Blob URL once one is uploaded,
 * otherwise the static `/qr.jpeg` fallback); `qrSource` tells the UI which of
 * the two is currently in use.
 */
export interface AdminPaymentSettings {
  upiName: string
  upiId: string
  upiPhone: string
  qrCodeUrl: string
  qrSource: 'blob' | 'fallback'
}

/**
 * A direct-UPI payment record as seen by the admin (server: paymentService DTO).
 * This is the ONLY place a guest's UTR is shown to staff — it is never
 * returned by any public API.
 */
export interface AdminPayment {
  id: string
  code: string
  propertyId: string
  property: AdminPropertyRef
  checkIn: string
  checkOut: string
  nights: number
  guestCount: number
  primaryPhone: string
  paymentStatus: PaymentStatusValue
  utr: string | null
  paymentSubmittedAt: string
  paymentAcceptedAt: string | null
  paymentRejectedAt: string | null
  rejectionMessage: string | null
  bookingStatus: BookingStatusValue
  originalPricePaise: number | null
  discountPaise: number | null
  finalPricePaise: number | null
}

// ── worker wages + payroll settlement ───────────────────────────────────────

export type WageScopeTypeValue = 'INDIVIDUAL' | 'ALL_THREE'
export type WageSettlementStatusValue = 'UNSETTLED' | 'SETTLED'

export interface AdminWorker {
  id: string
  name: string
  phone: string | null
  isActive: boolean
  createdAt: string
  updatedAt: string
}

export interface AdminWorkerInput {
  name: string
  phone?: string | null
  isActive?: boolean
}

export interface AdminWorkerUpdate {
  name?: string
  phone?: string | null
  isActive?: boolean
}

export interface AdminWageCategory {
  id: string
  name: string
  /** Integer paise. */
  amountPaise: number
  isActive: boolean
  createdAt: string
  updatedAt: string
  /** Historical wage entries referencing this category. */
  usageCount: number
  /** Scope keys whose configured default is this category. */
  configuredScopeKeys: string[]
}

export interface AdminWageCategoryInput {
  name: string
  amountPaise: number
  isActive?: boolean
}

export interface AdminWageCategoryUpdate {
  name?: string
  amountPaise?: number
  isActive?: boolean
}

export interface AdminWageScopeSetting {
  scopeKey: string
  scopeType: WageScopeTypeValue
  propertyId: string | null
  propertyName: string
  wageCategoryId: string | null
  wageCategoryName: string | null
  amountPaise: number | null
}

export interface AdminWageSettings {
  scopes: AdminWageScopeSetting[]
  categories: AdminWageCategory[]
}

export interface AdminWorkPendingTask {
  propertyId: string
  propertyName: string
  itemId: string
  title: string
}

export interface AdminIncompleteWork {
  id: string
  managerId: string
  workerId: string
  workerName: string
  workDate: string
  scopeKey: string
  scopeType: WageScopeTypeValue
  propertyId: string | null
  propertyName: string
  pendingTasks: AdminWorkPendingTask[]
  progress: { total: number; completed: number; remaining: number; percent: number }
  lastUpdatedAt: string
}

export interface AdminWageEntry {
  id: string
  workerId: string
  workerName: string
  workDate: string
  scopeKey: string
  scopeType: WageScopeTypeValue
  propertyId: string | null
  propertyName: string
  wageCategoryId: string
  wageCategoryName: string
  /** Integer paise snapshot taken at completion time. */
  amountPaise: number
  checklistRef: string
  completedItemIds: string[]
  taskCount: number
  completedTaskCount: number
  completedAt: string
  settlementStatus: WageSettlementStatusValue
  settlementId: string | null
  settledAt: string | null
  createdAt: string
  updatedAt: string
}

export interface AdminWageSummary {
  from: string
  to: string
  entryCount: number
  settledCount: number
  unsettledCount: number
  totalEarnedPaise: number
  settledPaise: number
  unsettledPaise: number
}

export interface AdminWageFilter {
  from: string
  to: string
  preset: 'month' | 'week' | 'custom'
  month: string | null
  week: string | null
  workerId: string | null
  propertyId: string | null
}

export interface AdminWageLedger {
  filter: AdminWageFilter
  entries: AdminWageEntry[]
  summary: AdminWageSummary
}

export interface AdminWageSettlement {
  id: string
  amountPaise: number
  paymentDate: string
  paymentMethod: string
  referenceNote: string | null
  entryCount: number
  createdAt: string
  entryIds: string[]
}

export interface AdminSettlementInput {
  entryIds: string[]
  paymentDate: string
  paymentMethod: string
  referenceNote?: string | null
}

// ── dynamic Add-ons ─────────────────────────────────────────────────────────

export interface AdminAddOnCategory {
  id: string
  name: string
  sortOrder: number
}

export interface AdminAddOnCategoryPayload {
  name: string
  sortOrder?: number
}

export interface AdminAddOn {
  id: string
  name: string
  description: string
  categoryId: string | null
  category: string | null
  pricePaise: number
  imageUrl: string | null
  maxQuantity: number | null
  isActive: boolean
  sortOrder: number
  deletedAt: string | null
  usageCount: number
  createdAt: string
  updatedAt: string
}

export interface AdminAddOnCreatePayload {
  name: string
  description: string
  categoryId: string | null
  pricePaise: number
  isActive: boolean
  maxQuantity: number | null
}

export interface AdminAddOnUpdatePayload {
  name?: string
  description?: string
  categoryId?: string | null
  pricePaise?: number
  isActive?: boolean
  maxQuantity?: number | null
}

export type AdminAddOnPaymentStatus = 'PENDING' | 'ACCEPTED' | 'REJECTED'
export type AdminAddOnServiceStatus =
  | 'PENDING_REVIEW'
  | 'APPROVED'
  | 'REJECTED'
  | 'IN_PROGRESS'
  | 'COMPLETED'
export type AdminAddOnQuoteStatus =
  | 'NOT_REQUESTED'
  | 'REQUESTED'
  | 'QUOTED'
  | 'ACCEPTED'
  | 'REJECTED'
export type AdminAddOnItemKind = 'CATALOGUE' | 'EARLY_CHECK_IN' | 'LATE_CHECKOUT'

export interface AdminAddOnOrderItem {
  id: string
  kind: AdminAddOnItemKind
  addOnId: string | null
  name: string
  description: string | null
  category: string | null
  unitPricePaise: number
  quantity: number
  lineTotalPaise: number
  durationMinutes: number | null
  sourceOptionId: string | null
}

/** Admin-only add-on order view. Phone and UTRs are never exposed publicly. */
export interface AdminAddOnOrder {
  id: string
  reference: string
  bookingCode: string | null
  propertyName: string | null
  checkIn: string | null
  checkOut: string | null
  customerName: string
  guestName: string | null
  standalone: boolean
  phone: string
  items: AdminAddOnOrderItem[]
  itemsTotalPaise: number
  quoteAmountPaise: number
  totalPaise: number
  customRequirements: string | null
  requiresQuotation: boolean
  paymentStatus: AdminAddOnPaymentStatus
  utr?: string | null
  paymentSubmittedAt: string | null
  paymentAcceptedAt: string | null
  paymentRejectedAt: string | null
  paymentRejectionMessage: string | null
  serviceStatus: AdminAddOnServiceStatus
  serviceNote: string | null
  approvedAt: string | null
  rejectedAt: string | null
  startedAt: string | null
  completedAt: string | null
  quoteStatus: AdminAddOnQuoteStatus
  quoteMessage: string | null
  quotedAt: string | null
  quoteAcceptedAt: string | null
  quoteRejectedAt: string | null
  quotePaymentStatus: AdminAddOnPaymentStatus | null
  quoteUtr?: string | null
  quotePaymentSubmittedAt: string | null
  quotePaymentAcceptedAt: string | null
  quotePaymentRejectedAt: string | null
  quotePaymentRejectionMessage: string | null
  createdAt: string
  updatedAt: string
}