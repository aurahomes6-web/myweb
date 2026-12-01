import { Router } from 'express'
import {
  publicCheckInCheckoutSettingsHandler,
  submitCheckInCheckoutRequestHandler,
} from '../controllers/checkInCheckoutController.js'

const router = Router()

// Public availability: standard timings, enable flags and ACTIVE options only.
router.get('/', publicCheckInCheckoutSettingsHandler)

// Post-booking request. The booking code + primary phone are verified
// server-side; option prices and durations are always read from the database.
router.post('/requests/:code', submitCheckInCheckoutRequestHandler)

export default router
