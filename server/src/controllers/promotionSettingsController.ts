import type { NextFunction, Request, Response } from 'express'
import type { PrismaClient } from '../generated/prisma/client.js'
import { parsePromotionSettingsUpdate } from '../lib/promotionSettingsValidation.js'
import { prisma } from '../lib/db.js'
import { getObjectStorage, type ObjectStorage } from '../storage/storage.js'
import { BadRequestError } from '../services/adminService.js'
import {
  getAdminPromotionSettings,
  getPromotionSettings,
  PromotionStorageError,
  resetPromotionImage,
  updatePromotionSettings,
  uploadPromotionImage,
} from '../services/promotionSettingsService.js'

/**
 * Promotional-banner endpoints.
 *
 * The public handler serializes only the display fields — never ids, timestamps
 * or admin data. The admin handlers sit behind the existing admin session +
 * CSRF middleware; this controller never introduces a second auth system.
 *
 * Every handler is exposed as a factory so unit tests can inject a fake Prisma
 * client (and, for the image upload, a fake object store); the production routes
 * use the shared singleton and the real Vercel Blob storage.
 */

function wrap(handler: (req: Request, res: Response) => Promise<Response | void>) {
  return async (req: Request, res: Response, next: NextFunction) => {
    try {
      await handler(req, res)
    } catch (error) {
      if (error instanceof BadRequestError) {
        res.status(400).json({ error: 'VALIDATION_ERROR', message: error.message })
        return
      }
      if (error instanceof PromotionStorageError) {
        res.status(503).json({ error: 'STORAGE_UNAVAILABLE', message: error.message })
        return
      }
      next(error)
    }
  }
}

function validationError(res: Response, issues: Array<{ field: string; message: string }>) {
  res.status(400).json({
    error: 'VALIDATION_ERROR',
    message: 'Please review the highlighted fields.',
    details: issues,
  })
}

export function makePublicPromotionSettingsHandler(client?: PrismaClient) {
  return wrap(async (_req: Request, res: Response) => {
    const db = client ?? prisma
    res.json(await getPromotionSettings(db))
  })
}

export const publicPromotionSettingsHandler = makePublicPromotionSettingsHandler()

export function makeAdminGetPromotionSettingsHandler(client?: PrismaClient) {
  return wrap(async (_req: Request, res: Response) => {
    const db = client ?? prisma
    res.json({ settings: await getAdminPromotionSettings(db) })
  })
}

export const adminGetPromotionSettingsHandler = makeAdminGetPromotionSettingsHandler()

export function makeAdminUpdatePromotionSettingsHandler(client?: PrismaClient) {
  return wrap(async (req: Request, res: Response) => {
    const parsed = parsePromotionSettingsUpdate(req.body)
    if (!parsed.ok) return void validationError(res, parsed.issues)
    const db = client ?? prisma
    res.json({ settings: await updatePromotionSettings(db, parsed.value) })
  })
}

export const adminUpdatePromotionSettingsHandler = makeAdminUpdatePromotionSettingsHandler()

export function makeAdminUploadPromotionImageHandler(
  client?: PrismaClient,
  storage?: ObjectStorage
) {
  return wrap(async (req: Request, res: Response) => {
    if (!req.file) {
      return void validationError(res, [
        { field: 'image', message: 'Choose a promotion image to upload.' },
      ])
    }
    const db = client ?? prisma
    const store = storage ?? getObjectStorage()
    const settings = await uploadPromotionImage(db, store, req.file.buffer, req.file.mimetype)
    res.json({ settings })
  })
}

export const adminUploadPromotionImageHandler = makeAdminUploadPromotionImageHandler()

export function makeAdminDeletePromotionImageHandler(
  client?: PrismaClient,
  storage?: ObjectStorage
) {
  return wrap(async (_req: Request, res: Response) => {
    const db = client ?? prisma
    const store = storage ?? getObjectStorage()
    res.json({ settings: await resetPromotionImage(db, store) })
  })
}

export const adminDeletePromotionImageHandler = makeAdminDeletePromotionImageHandler()
