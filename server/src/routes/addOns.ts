import { Router } from 'express'
import {
  acceptAddOnQuoteHandler,
  listAddOnsHandler,
  lookupAddOnOrderHandler,
  submitAddOnOrderHandler,
  submitAddOnQuotePaymentHandler,
  verifyAddOnBookingHandler,
} from '../controllers/addOnController.js'

const router = Router()

// Dynamic, admin-managed catalogue. Inactive/archived items never appear here.
router.get('/', listAddOnsHandler)

// Mandatory booking ownership check before any request can be submitted.
router.post('/verify', verifyAddOnBookingHandler)

// Submit a request. Prices, durations, totals and the payment reference are all
// recomputed server-side from PostgreSQL; the response includes the saved order
// and the WhatsApp message composed from that saved data.
router.post('/orders', submitAddOnOrderHandler)

// Reload a saved request (booking code ownership verified via primary phone).
router.post('/orders/:reference/lookup', lookupAddOnOrderHandler)

// Quotation lifecycle for custom requirements (safe to expose: protected by
// the booking's primary phone, which is not stored on the client).
router.post('/orders/:reference/quote/accept', acceptAddOnQuoteHandler)
router.post('/orders/:reference/quote/payment', submitAddOnQuotePaymentHandler)

export default router
