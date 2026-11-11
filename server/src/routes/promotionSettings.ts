import { Router } from 'express'
import { publicPromotionSettingsHandler } from '../controllers/promotionSettingsController.js'

const router = Router()

router.get('/', publicPromotionSettingsHandler)

export default router
