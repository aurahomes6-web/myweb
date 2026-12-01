import type { NextFunction, Request, Response } from 'express'
import type { PrismaClient } from '../generated/prisma/client.js'
import { prisma } from '../lib/db.js'
import {
  parseCheckInCheckoutOptionCreate,
  parseCheckInCheckoutOptionReorder,
  parseCheckInCheckoutOptionUpdate,
  parseCheckInCheckoutRequest,
  parseCheckInCheckoutSettingsUpdate,
  type ValidationIssue,
} from '../lib/checkInCheckoutValidation.js'
import {
  CheckInCheckoutError,
  createCheckInCheckoutOption,
  deleteCheckInCheckoutOption,
  getAdminCheckInCheckoutSettings,
  getPublicCheckInCheckoutSettings,
  reorderCheckInCheckoutOptions,
  submitCheckInCheckoutRequest,
  updateCheckInCheckoutOption,
  updateCheckInCheckoutSettings,
} from '../services/checkInCheckoutService.js'

/**
 * Public availability + submission, plus admin configuration. Admin routes are
 * mounted behind the existing session + CSRF middleware in routes/admin.ts.
 * Every handler is a factory so tests can inject a fake Prisma client.
 */

function wrap(handler: (req: Request, res: Response) => Promise<Response | void>) {
  return async (req: Request, res: Response, next: NextFunction) => {
    try {
      await handler(req, res)
    } catch (error) {
      if (error instanceof CheckInCheckoutError) {
        res.status(error.status).json({ error: error.code, message: error.message })
        return
      }
      next(error)
    }
  }
}

function validationError(res: Response, issues: ValidationIssue[]) {
  res.status(400).json({
    error: 'VALIDATION_ERROR',
    message: 'Please review the highlighted fields.',
    details: issues,
  })
}

export function makePublicCheckInCheckoutSettingsHandler(client?: PrismaClient) {
  return wrap(async (_req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store')
    res.json({ settings: await getPublicCheckInCheckoutSettings(client ?? prisma) })
  })
}

export const publicCheckInCheckoutSettingsHandler = makePublicCheckInCheckoutSettingsHandler()

export function makeSubmitCheckInCheckoutRequestHandler(client?: PrismaClient) {
  return wrap(async (req: Request, res: Response) => {
    const parsed = parseCheckInCheckoutRequest(req.body)
    if (!parsed.ok) return void validationError(res, parsed.issues)
    const code = typeof req.params.code === 'string' ? req.params.code : ''
    if (!code.trim()) {
      return void validationError(res, [
        { field: 'bookingCode', message: 'A Booking ID is required.' },
      ])
    }
    res.status(201).json(
      await submitCheckInCheckoutRequest(client ?? prisma, code, parsed.value)
    )
  })
}

export const submitCheckInCheckoutRequestHandler = makeSubmitCheckInCheckoutRequestHandler()

export function makeAdminGetCheckInCheckoutSettingsHandler(client?: PrismaClient) {
  return wrap(async (_req: Request, res: Response) => {
    res.json({ settings: await getAdminCheckInCheckoutSettings(client ?? prisma) })
  })
}

export const adminGetCheckInCheckoutSettingsHandler =
  makeAdminGetCheckInCheckoutSettingsHandler()

export function makeAdminUpdateCheckInCheckoutSettingsHandler(client?: PrismaClient) {
  return wrap(async (req: Request, res: Response) => {
    const parsed = parseCheckInCheckoutSettingsUpdate(req.body)
    if (!parsed.ok) return void validationError(res, parsed.issues)
    res.json({
      settings: await updateCheckInCheckoutSettings(client ?? prisma, parsed.value),
    })
  })
}

export const adminUpdateCheckInCheckoutSettingsHandler =
  makeAdminUpdateCheckInCheckoutSettingsHandler()

export function makeAdminCreateCheckInCheckoutOptionHandler(client?: PrismaClient) {
  return wrap(async (req: Request, res: Response) => {
    const parsed = parseCheckInCheckoutOptionCreate(req.body)
    if (!parsed.ok) return void validationError(res, parsed.issues)
    res.status(201).json({
      option: await createCheckInCheckoutOption(client ?? prisma, parsed.value),
    })
  })
}

export const adminCreateCheckInCheckoutOptionHandler =
  makeAdminCreateCheckInCheckoutOptionHandler()

export function makeAdminUpdateCheckInCheckoutOptionHandler(client?: PrismaClient) {
  return wrap(async (req: Request, res: Response) => {
    const parsed = parseCheckInCheckoutOptionUpdate(req.body)
    if (!parsed.ok) return void validationError(res, parsed.issues)
    const id = typeof req.params.id === 'string' ? req.params.id : ''
    res.json({
      option: await updateCheckInCheckoutOption(client ?? prisma, id, parsed.value),
    })
  })
}

export const adminUpdateCheckInCheckoutOptionHandler =
  makeAdminUpdateCheckInCheckoutOptionHandler()

export function makeAdminDeleteCheckInCheckoutOptionHandler(client?: PrismaClient) {
  return wrap(async (req: Request, res: Response) => {
    const id = typeof req.params.id === 'string' ? req.params.id : ''
    res.json(await deleteCheckInCheckoutOption(client ?? prisma, id))
  })
}

export const adminDeleteCheckInCheckoutOptionHandler =
  makeAdminDeleteCheckInCheckoutOptionHandler()

export function makeAdminReorderCheckInCheckoutOptionsHandler(client?: PrismaClient) {
  return wrap(async (req: Request, res: Response) => {
    const parsed = parseCheckInCheckoutOptionReorder(req.body)
    if (!parsed.ok) return void validationError(res, parsed.issues)
    res.json({
      options: await reorderCheckInCheckoutOptions(client ?? prisma, parsed.value),
    })
  })
}

export const adminReorderCheckInCheckoutOptionsHandler =
  makeAdminReorderCheckInCheckoutOptionsHandler()
