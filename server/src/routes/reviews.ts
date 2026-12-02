import { Router } from 'express'
import { publicReviewsHandler, submitReviewHandler } from '../controllers/reviewController.js'

const router = Router()

// Public: list persisted customer reviews and submit a new one. Admin replies
// are read-only here and cannot be written through this router.
router.get('/', publicReviewsHandler)
router.post('/', submitReviewHandler)

export default router
