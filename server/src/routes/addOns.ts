import { Router } from 'express'
import {
  acceptAddOnQuoteHandler,
  listAddOnsHandler,
  lookupAddOnOrderHandler,
  submitAddOnOrderHandler,
  submitAddOnQuotePaymentHandler,
} from '../controllers/addOnController.js'

const router = Router()

// Dynamic, admin-managed catalogue and its categories. Inactive/archived items
// never appear here. No Booking ID or booking verification is required.
router.get('/', listAddOnsHandler)

// Submit a standalone request. Prices, durations, totals and the payment
// reference are all recomputed server-side from PostgreSQL; the response
// includes the saved order and the WhatsApp message composed from that data.
router.post('/orders', submitAddOnOrderHandler)

// Reload a saved request (ownership verified via the customer's phone).
router.post('/orders/:reference/lookup', lookupAddOnOrderHandler)

// Quotation lifecycle for custom requirements (protected by customer phone).
router.post('/orders/:reference/quote/accept', acceptAddOnQuoteHandler)
router.post('/orders/:reference/quote/payment', submitAddOnQuotePaymentHandler)

export default router
