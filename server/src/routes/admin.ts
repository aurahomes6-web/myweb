import { Router } from 'express'
import { adminConfig, requireConfiguredAdmin, requireCsrfHeader } from '../lib/adminAuth.js'
import {
  cancelAirbnbHandler,
  cancelBookingHandler,
  clearAirbnbBlockedDatesHandler,
  clearAirbnbHandler,
  clearAllBookingDataHandler,
  clearBookingsHandler,
  createAirbnbHandler,
   createCouponHandler,
   createBookingDateBlockHandler,
   deleteBookingDateBlockHandler,
   getCalendarAvailabilityHandler,
  deleteAirbnbHandler,
  deleteCouponHandler,
  deletePropertyHandler,
  deletePropertyImageHandler,
  getAirbnbHandler,
  getBookingHandler,
  getContactSettingsHandler,
  getPropertySpaceHandler,
   listAirbnbHandler,
   listBookingDateBlocksHandler,
   listBookingsHandler,
  listCouponsHandler,
  listPaymentsHandler,
  listPropertiesHandler,
  login,
  logout,
  me,
  bookingsReportHandler,
  rejectPaymentHandler,
  acceptPaymentHandler,
  setCouponActiveHandler,
  updateAirbnbHandler,
  updateBookingHandler,
  updateContactSettingsHandler,
  updatePropertyHandler,
  updatePropertySpaceHandler,
  uploadPropertyImageHandler,
  uploadImageMiddleware,
} from '../controllers/adminController.js'
import {
  adminGetPaymentSettingsHandler,
  adminUpdatePaymentSettingsHandler,
  adminUploadPaymentQrHandler,
} from '../controllers/paymentSettingsController.js'
import {
  adminDeleteHomepageVisualHandler,
  adminGetHomepageSettingsHandler,
  adminUpdateHomepageSettingsHandler,
  adminUploadHomepageVisualHandler,
} from '../controllers/homepageSettingsController.js'
import {
  adminDeletePromotionImageHandler,
  adminGetPromotionSettingsHandler,
  adminUpdatePromotionSettingsHandler,
  adminUploadPromotionImageHandler,
} from '../controllers/promotionSettingsController.js'
import {
  adminCreateMarqueeNotificationHandler,
  adminDeleteMarqueeNotificationHandler,
  adminListMarqueeNotificationsHandler,
  adminReorderMarqueeNotificationsHandler,
  adminUpdateMarqueeNotificationHandler,
} from '../controllers/marqueeNotificationController.js'
import {
  adminDeleteReviewHandler,
  adminListReviewsHandler,
  adminReplyReviewHandler,
} from '../controllers/reviewController.js'
import {
  adminCreateCheckInCheckoutOptionHandler,
  adminDeleteCheckInCheckoutOptionHandler,
  adminGetCheckInCheckoutSettingsHandler,
  adminReorderCheckInCheckoutOptionsHandler,
  adminUpdateCheckInCheckoutOptionHandler,
  adminUpdateCheckInCheckoutSettingsHandler,
} from '../controllers/checkInCheckoutController.js'
import {
  adminAcceptAddOnPaymentHandler,
  adminAcceptAddOnQuotePaymentHandler,
  adminCreateAddOnCategoryHandler,
  adminCreateAddOnHandler,
  adminDeleteAddOnCategoryHandler,
  adminDeleteAddOnHandler,
  adminDeleteAddOnImageHandler,
  adminListAddOnCategoriesHandler,
  adminListAddOnOrdersHandler,
  adminListAddOnsHandler,
  adminQuoteAddOnOrderHandler,
  adminRejectAddOnPaymentHandler,
  adminRejectAddOnQuotePaymentHandler,
  adminReorderAddOnsHandler,
  adminUpdateAddOnCategoryHandler,
  adminUpdateAddOnHandler,
  adminUpdateAddOnServiceHandler,
  adminUploadAddOnImageHandler,
} from '../controllers/addOnController.js'
import {
  exportDetailsExcelHandler,
  exportDetailsPdfHandler,
  listDetailsHandler,
} from '../controllers/detailsController.js'
import {
  createManagerChecklistItemHandler,
  deleteManagerChecklistItemHandler,
  listManagerChecklistHandler,
  reorderManagerChecklistHandler,
  updateManagerChecklistItemHandler,
} from '../controllers/adminManagerController.js'
import {
  createSettlementHandler,
  createWageCategoryHandler,
  createWorkerHandler,
  deleteWageCategoryHandler,
  getWageSettingsHandler,
  listIncompleteWorkHandler,
  listSettlementsHandler,
  listWageCategoriesHandler,
  listWageEntriesHandler,
  listWorkersHandler,
  setScopeWageCategoryHandler,
  updateWageCategoryHandler,
  updateWorkerHandler,
} from '../controllers/adminWageController.js'

const config = adminConfig(process.env)
const auth = requireConfiguredAdmin(config)
const router = Router()

// Public entry point: exchange admin credentials for a session cookie.
router.post('/login', requireCsrfHeader, login(config))

// Everything below requires a valid admin session.
router.post('/logout', requireCsrfHeader, auth, logout(config))
router.get('/me', auth, me)

router.get('/bookings', auth, listBookingsHandler)
router.get('/bookings/:id', auth, getBookingHandler)
router.patch('/bookings/:id', requireCsrfHeader, auth, updateBookingHandler)
router.post('/bookings/:id/cancel', requireCsrfHeader, auth, cancelBookingHandler)

router.get('/airbnb', auth, listAirbnbHandler)
router.get('/airbnb/:id', auth, getAirbnbHandler)
router.post('/airbnb', requireCsrfHeader, auth, createAirbnbHandler)
router.patch('/airbnb/:id', requireCsrfHeader, auth, updateAirbnbHandler)
router.post('/airbnb/:id/cancel', requireCsrfHeader, auth, cancelAirbnbHandler)
router.delete('/airbnb/:id', requireCsrfHeader, auth, deleteAirbnbHandler)

router.get('/properties', auth, listPropertiesHandler)
router.patch('/properties/:id', requireCsrfHeader, auth, updatePropertyHandler)
router.delete('/properties/:id', requireCsrfHeader, auth, deletePropertyHandler)

// THE SPACE: per-property capacity range + ordered attribute cards.
router.get('/properties/:id/space', auth, getPropertySpaceHandler)
router.put('/properties/:id/space', requireCsrfHeader, auth, updatePropertySpaceHandler)

router.get('/properties/:id/date-blocks', auth, listBookingDateBlocksHandler)
router.get('/properties/:id/calendar', auth, getCalendarAvailabilityHandler)
router.post('/properties/:id/date-blocks', requireCsrfHeader, auth, createBookingDateBlockHandler)
router.delete(
  '/properties/:id/date-blocks/:blockId',
  requireCsrfHeader,
  auth,
  deleteBookingDateBlockHandler
)

// Phase 5: photo upload/delete + promo coupons (auth + CSRF everywhere).
router.post(
  '/properties/:id/images',
  requireCsrfHeader,
  auth,
  uploadImageMiddleware,
  uploadPropertyImageHandler
)
router.delete(
  '/properties/:id/images/:imageId',
  requireCsrfHeader,
  auth,
  deletePropertyImageHandler
)

router.get('/coupons', auth, listCouponsHandler)
router.post('/coupons', requireCsrfHeader, auth, createCouponHandler)
router.patch('/coupons/:id', requireCsrfHeader, auth, setCouponActiveHandler)
router.delete('/coupons/:id', requireCsrfHeader, auth, deleteCouponHandler)

// Direct-UPI payment review. Listing needs a session; accepting/rejecting
// additionally requires the CSRF header.
router.get('/payments', auth, listPaymentsHandler)
router.post('/payments/:id/accept', requireCsrfHeader, auth, acceptPaymentHandler)
router.post('/payments/:id/reject', requireCsrfHeader, auth, rejectPaymentHandler)

// Booking report download. The action is read-only but streams admin data
// (full Aadhaar), so it is gated behind the session AND the CSRF header so a
// cross-origin top-level navigation can never silently download it. Auth runs
// first so unauthenticated callers get 401 and only real admins hit CSRF.
router.get('/reports/bookings', auth, requireCsrfHeader, bookingsReportHandler)

// Admin → Details: a read-only reporting view over NORMAL bookings and AIRBNB
// reservations. Exposes full Aadhaar, so the downloads carry the same
// session + CSRF protection as the existing booking report.
router.get('/details', auth, listDetailsHandler)
router.get('/details/export/excel', auth, requireCsrfHeader, exportDetailsExcelHandler)
router.get('/details/export/pdf', auth, requireCsrfHeader, exportDetailsPdfHandler)

// Admin → Manager: checklist CONFIGURATION only. This configures the tasks
// managers tick; it is not a link or a door into the manager panel itself, which
// stays unlinked and is reached only by typing /manager.
router.get('/manager/checklist/:propertyId', auth, listManagerChecklistHandler)
router.post('/manager/checklist/:propertyId', requireCsrfHeader, auth, createManagerChecklistItemHandler)
router.put('/manager/checklist/:propertyId/reorder', requireCsrfHeader, auth, reorderManagerChecklistHandler)
router.patch(
  '/manager/checklist/:propertyId/:itemId',
  requireCsrfHeader,
  auth,
  updateManagerChecklistItemHandler
)
router.delete(
  '/manager/checklist/:propertyId/:itemId',
  requireCsrfHeader,
  auth,
  deleteManagerChecklistItemHandler
)

// Admin → Worker wages: workers, wage categories, per-scope default wage
// configuration, incomplete-work dashboard, the wage ledger and full payroll
// settlement. Wage amounts and settlement totals are always recomputed on the
// server; the client never supplies a trusted amount.
router.get('/workers', auth, listWorkersHandler)
router.post('/workers', requireCsrfHeader, auth, createWorkerHandler)
router.patch('/workers/:id', requireCsrfHeader, auth, updateWorkerHandler)

router.get('/wage-categories', auth, listWageCategoriesHandler)
router.post('/wage-categories', requireCsrfHeader, auth, createWageCategoryHandler)
router.patch('/wage-categories/:id', requireCsrfHeader, auth, updateWageCategoryHandler)
router.delete('/wage-categories/:id', requireCsrfHeader, auth, deleteWageCategoryHandler)

router.get('/wage-settings', auth, getWageSettingsHandler)
router.put('/wage-settings/:scopeKey', requireCsrfHeader, auth, setScopeWageCategoryHandler)

router.get('/work/incomplete', auth, listIncompleteWorkHandler)

router.get('/wages', auth, listWageEntriesHandler)
router.get('/wage-settlements', auth, listSettlementsHandler)
router.post('/wage-settlements', requireCsrfHeader, auth, createSettlementHandler)

// Global contact configuration (single-row singleton shown in the public footer).
router.get('/contact', auth, getContactSettingsHandler)
router.put('/contact', requireCsrfHeader, auth, updateContactSettingsHandler)

router.get('/homepage-settings', auth, adminGetHomepageSettingsHandler)
router.put('/homepage-settings', requireCsrfHeader, auth, adminUpdateHomepageSettingsHandler)
router.post(
  '/homepage-settings/visual',
  requireCsrfHeader,
  auth,
  uploadImageMiddleware,
  adminUploadHomepageVisualHandler
)
router.delete('/homepage-settings/visual', requireCsrfHeader, auth, adminDeleteHomepageVisualHandler)

// Admin-managed promotional banner (payment, confirmation and tracking pages).
// Reads need a valid session; mutations additionally need the CSRF header. The
// optional image is validated + size-capped by the shared multer middleware and
// persisted to the existing Vercel Blob store.
router.get('/promotion-settings', auth, adminGetPromotionSettingsHandler)
router.put('/promotion-settings', requireCsrfHeader, auth, adminUpdatePromotionSettingsHandler)
router.post(
  '/promotion-settings/image',
  requireCsrfHeader,
  auth,
  uploadImageMiddleware,
  adminUploadPromotionImageHandler
)
router.delete('/promotion-settings/image', requireCsrfHeader, auth, adminDeletePromotionImageHandler)

// Post-booking early check-in / late checkout configuration. Admin-only reads;
// every mutation also carries the CSRF header.
router.get('/check-in-checkout-settings', auth, adminGetCheckInCheckoutSettingsHandler)
router.put(
  '/check-in-checkout-settings',
  requireCsrfHeader,
  auth,
  adminUpdateCheckInCheckoutSettingsHandler
)
router.post(
  '/check-in-checkout-options',
  requireCsrfHeader,
  auth,
  adminCreateCheckInCheckoutOptionHandler
)
router.put(
  '/check-in-checkout-options/reorder',
  requireCsrfHeader,
  auth,
  adminReorderCheckInCheckoutOptionsHandler
)
router.patch(
  '/check-in-checkout-options/:id',
  requireCsrfHeader,
  auth,
  adminUpdateCheckInCheckoutOptionHandler
)
router.delete(
  '/check-in-checkout-options/:id',
  requireCsrfHeader,
  auth,
  adminDeleteCheckInCheckoutOptionHandler
)

// Dynamic add-on categories. Registered before /add-ons/:id so category ids
// never collide with add-on id routes.
router.get('/add-ons/categories', auth, adminListAddOnCategoriesHandler)
router.post('/add-ons/categories', requireCsrfHeader, auth, adminCreateAddOnCategoryHandler)
router.patch('/add-ons/categories/:id', requireCsrfHeader, auth, adminUpdateAddOnCategoryHandler)
router.delete('/add-ons/categories/:id', requireCsrfHeader, auth, adminDeleteAddOnCategoryHandler)

// Dynamic add-on catalogue. Every mutation needs the admin session + CSRF
// header; image upload reuses the shared multer middleware and Vercel Blob
// storage. Archive/safe-delete is decided by the service from historical usage.
router.get('/add-ons', auth, adminListAddOnsHandler)
router.post('/add-ons', requireCsrfHeader, auth, adminCreateAddOnHandler)
router.put('/add-ons/reorder', requireCsrfHeader, auth, adminReorderAddOnsHandler)
router.patch('/add-ons/:id', requireCsrfHeader, auth, adminUpdateAddOnHandler)
router.delete('/add-ons/:id', requireCsrfHeader, auth, adminDeleteAddOnHandler)
router.post(
  '/add-ons/:id/image',
  requireCsrfHeader,
  auth,
  uploadImageMiddleware,
  adminUploadAddOnImageHandler
)
router.delete('/add-ons/:id/image', requireCsrfHeader, auth, adminDeleteAddOnImageHandler)

// Add-on orders. Payment verification, service fulfilment and custom-requirement
// quotations are separate state machines on the AddOnOrder row; none of these
// routes ever touch the original Booking payment.
router.get('/add-on-orders', auth, adminListAddOnOrdersHandler)
router.post(
  '/add-on-orders/:id/payment/accept',
  requireCsrfHeader,
  auth,
  adminAcceptAddOnPaymentHandler
)
router.post(
  '/add-on-orders/:id/payment/reject',
  requireCsrfHeader,
  auth,
  adminRejectAddOnPaymentHandler
)
router.patch(
  '/add-on-orders/:id/service',
  requireCsrfHeader,
  auth,
  adminUpdateAddOnServiceHandler
)
router.post(
  '/add-on-orders/:id/quote',
  requireCsrfHeader,
  auth,
  adminQuoteAddOnOrderHandler
)
router.post(
  '/add-on-orders/:id/quote-payment/accept',
  requireCsrfHeader,
  auth,
  adminAcceptAddOnQuotePaymentHandler
)
router.post(
  '/add-on-orders/:id/quote-payment/reject',
  requireCsrfHeader,
  auth,
  adminRejectAddOnQuotePaymentHandler
)

// Customer reviews. Reads need a valid admin session; replies and deletes also
// require the CSRF header. A public submission can never reach these routes.
router.get('/reviews', auth, adminListReviewsHandler)
router.post('/reviews/:id/reply', requireCsrfHeader, auth, adminReplyReviewHandler)
router.patch('/reviews/:id/reply', requireCsrfHeader, auth, adminReplyReviewHandler)
router.delete('/reviews/:id', requireCsrfHeader, auth, adminDeleteReviewHandler)

router.get('/marquee-notifications', auth, adminListMarqueeNotificationsHandler)
router.post(
  '/marquee-notifications',
  requireCsrfHeader,
  auth,
  adminCreateMarqueeNotificationHandler
)
router.put(
  '/marquee-notifications/reorder',
  requireCsrfHeader,
  auth,
  adminReorderMarqueeNotificationsHandler
)
router.patch(
  '/marquee-notifications/:id',
  requireCsrfHeader,
  auth,
  adminUpdateMarqueeNotificationHandler
)
router.delete(
  '/marquee-notifications/:id',
  requireCsrfHeader,
  auth,
  adminDeleteMarqueeNotificationHandler
)

// Direct-UPI payment settings (payee name/id/phone + QR asset) editable from
// the Admin panel. All three endpoints reuse the existing admin auth: reads
// need a valid session; mutations additionally need the CSRF header. The QR
// upload accepts an image (validated + size-capped by the shared multer
// middleware) and persists it to the existing Vercel Blob store.
router.get('/payment-settings', auth, adminGetPaymentSettingsHandler)
router.put('/payment-settings', requireCsrfHeader, auth, adminUpdatePaymentSettingsHandler)
router.post(
  '/payment-settings/qr',
  requireCsrfHeader,
  auth,
  uploadImageMiddleware,
  adminUploadPaymentQrHandler
)

// Destructive maintenance. Auth + CSRF + an explicit confirmation phrase are
// all required before any data is removed. Properties are always preserved.
router.post('/cleanup/bookings', requireCsrfHeader, auth, clearBookingsHandler)
router.post('/cleanup/airbnb', requireCsrfHeader, auth, clearAirbnbHandler)
router.post('/cleanup/blocked-dates', requireCsrfHeader, auth, clearAirbnbBlockedDatesHandler)
router.post('/cleanup/all', requireCsrfHeader, auth, clearAllBookingDataHandler)

export default router