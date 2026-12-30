import type { NextFunction, Request, Response } from 'express'
import type { PrismaClient } from '../generated/prisma/client.js'
import {
  parseAddOnCategoryCreate,
  parseAddOnCategoryUpdate,
  parseAddOnCreate,
  parseAddOnOrder,
  parseAddOnQuoteAccept,
  parseAddOnQuotePayment,
  parseAddOnReorder,
  parseAddOnUpdate,
  parseAdminAddOnDecision,
  parseAdminAddOnQuote,
  parseAdminAddOnService,
  type ValidationIssue,
} from '../lib/addOnValidation.js'
import { prisma } from '../lib/db.js'
import { getObjectStorage, type ObjectStorage } from '../storage/storage.js'
import {
  acceptAddOnPayment,
  acceptAddOnQuote,
  acceptAddOnQuotePayment,
  AddOnError,
  createAddOn,
  createAddOnCategory,
  deleteAddOn,
  deleteAddOnCategory,
  getPublicAddOnOrder,
  listAdminAddOnCategories,
  listAdminAddOnOrders,
  listAdminAddOns,
  listPublicAddOnCatalogue,
  quoteAddOnOrder,
  rejectAddOnPayment,
  rejectAddOnQuotePayment,
  reorderAddOns,
  resetAddOnImage,
  submitAddOnOrder,
  submitAddOnQuotePayment,
  updateAddOn,
  updateAddOnCategory,
  updateAddOnServiceStatus,
  uploadAddOnImage,
} from '../services/addOnService.js'

/**
 * Public catalogue + standalone add-on requests, plus admin catalogue and
 * order fulfilment. Admin routes are mounted behind the existing session +
 * CSRF middleware in routes/admin.ts. Every handler is a factory so tests can
 * inject a fake Prisma client (and storage for image endpoints).
 */

function wrap(handler: (req: Request, res: Response) => Promise<Response | void>) {
  return async (req: Request, res: Response, next: NextFunction) => {
    try {
      await handler(req, res)
    } catch (error) {
      if (error instanceof AddOnError) {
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

function param(req: Request, key: string): string {
  const value = req.params[key]
  return typeof value === 'string' ? value : ''
}

// ── public ──────────────────────────────────────────────────────────────────

export function makeListAddOnsHandler(client?: PrismaClient) {
  return wrap(async (_req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store')
    res.json(await listPublicAddOnCatalogue(client ?? prisma))
  })
}

export const listAddOnsHandler = makeListAddOnsHandler()

export function makeSubmitAddOnOrderHandler(client?: PrismaClient) {
  return wrap(async (req: Request, res: Response) => {
    const parsed = parseAddOnOrder(req.body)
    if (!parsed.ok) return void validationError(res, parsed.issues)
    res.status(201).json(await submitAddOnOrder(client ?? prisma, parsed.value))
  })
}

export const submitAddOnOrderHandler = makeSubmitAddOnOrderHandler()

export function makeLookupAddOnOrderHandler(client?: PrismaClient) {
  return wrap(async (req: Request, res: Response) => {
    const parsed = parseAddOnQuoteAccept(req.body)
    if (!parsed.ok) return void validationError(res, parsed.issues)
    res.json(
      await getPublicAddOnOrder(
        client ?? prisma,
        param(req, 'reference'),
        parsed.value.phone
      )
    )
  })
}

export const lookupAddOnOrderHandler = makeLookupAddOnOrderHandler()

export function makeAcceptAddOnQuoteHandler(client?: PrismaClient) {
  return wrap(async (req: Request, res: Response) => {
    const parsed = parseAddOnQuoteAccept(req.body)
    if (!parsed.ok) return void validationError(res, parsed.issues)
    const order = await acceptAddOnQuote(
      client ?? prisma,
      param(req, 'reference'),
      parsed.value.phone
    )
    res.json({ order })
  })
}

export const acceptAddOnQuoteHandler = makeAcceptAddOnQuoteHandler()

export function makeSubmitAddOnQuotePaymentHandler(client?: PrismaClient) {
  return wrap(async (req: Request, res: Response) => {
    const parsed = parseAddOnQuotePayment(req.body)
    if (!parsed.ok) return void validationError(res, parsed.issues)
    const order = await submitAddOnQuotePayment(
      client ?? prisma,
      param(req, 'reference'),
      parsed.value.phone,
      parsed.value.utr
    )
    res.json({ order })
  })
}

export const submitAddOnQuotePaymentHandler = makeSubmitAddOnQuotePaymentHandler()

// ── admin catalogue ─────────────────────────────────────────────────────────

export function makeAdminListAddOnCategoriesHandler(client?: PrismaClient) {
  return wrap(async (_req: Request, res: Response) => {
    res.json({ categories: await listAdminAddOnCategories(client ?? prisma) })
  })
}

export const adminListAddOnCategoriesHandler = makeAdminListAddOnCategoriesHandler()

export function makeAdminCreateAddOnCategoryHandler(client?: PrismaClient) {
  return wrap(async (req: Request, res: Response) => {
    const parsed = parseAddOnCategoryCreate(req.body)
    if (!parsed.ok) return void validationError(res, parsed.issues)
    res.status(201).json({ category: await createAddOnCategory(client ?? prisma, parsed.value) })
  })
}

export const adminCreateAddOnCategoryHandler = makeAdminCreateAddOnCategoryHandler()

export function makeAdminUpdateAddOnCategoryHandler(client?: PrismaClient) {
  return wrap(async (req: Request, res: Response) => {
    const parsed = parseAddOnCategoryUpdate(req.body)
    if (!parsed.ok) return void validationError(res, parsed.issues)
    res.json({
      category: await updateAddOnCategory(client ?? prisma, param(req, 'id'), parsed.value),
    })
  })
}

export const adminUpdateAddOnCategoryHandler = makeAdminUpdateAddOnCategoryHandler()

export function makeAdminDeleteAddOnCategoryHandler(client?: PrismaClient) {
  return wrap(async (req: Request, res: Response) => {
    res.json(await deleteAddOnCategory(client ?? prisma, param(req, 'id')))
  })
}

export const adminDeleteAddOnCategoryHandler = makeAdminDeleteAddOnCategoryHandler()

export function makeAdminListAddOnsHandler(client?: PrismaClient) {
  return wrap(async (_req: Request, res: Response) => {
    res.json({ addOns: await listAdminAddOns(client ?? prisma) })
  })
}

export const adminListAddOnsHandler = makeAdminListAddOnsHandler()

export function makeAdminCreateAddOnHandler(client?: PrismaClient) {
  return wrap(async (req: Request, res: Response) => {
    const parsed = parseAddOnCreate(req.body)
    if (!parsed.ok) return void validationError(res, parsed.issues)
    res.status(201).json({ addOn: await createAddOn(client ?? prisma, parsed.value) })
  })
}

export const adminCreateAddOnHandler = makeAdminCreateAddOnHandler()

export function makeAdminUpdateAddOnHandler(client?: PrismaClient) {
  return wrap(async (req: Request, res: Response) => {
    const parsed = parseAddOnUpdate(req.body)
    if (!parsed.ok) return void validationError(res, parsed.issues)
    res.json({
      addOn: await updateAddOn(client ?? prisma, param(req, 'id'), parsed.value),
    })
  })
}

export const adminUpdateAddOnHandler = makeAdminUpdateAddOnHandler()

export function makeAdminDeleteAddOnHandler(
  client?: PrismaClient,
  storage?: ObjectStorage
) {
  return wrap(async (req: Request, res: Response) => {
    res.json(
      await deleteAddOn(client ?? prisma, param(req, 'id'), storage ?? getObjectStorage())
    )
  })
}

export const adminDeleteAddOnHandler = makeAdminDeleteAddOnHandler()

export function makeAdminReorderAddOnsHandler(client?: PrismaClient) {
  return wrap(async (req: Request, res: Response) => {
    const parsed = parseAddOnReorder(req.body)
    if (!parsed.ok) return void validationError(res, parsed.issues)
    res.json({ addOns: await reorderAddOns(client ?? prisma, parsed.value.ids) })
  })
}

export const adminReorderAddOnsHandler = makeAdminReorderAddOnsHandler()

export function makeAdminUploadAddOnImageHandler(
  client?: PrismaClient,
  storage?: ObjectStorage
) {
  return wrap(async (req: Request, res: Response) => {
    if (!req.file) {
      return void validationError(res, [
        { field: 'image', message: 'Choose an add-on image to upload.' },
      ])
    }
    const addOn = await uploadAddOnImage(
      client ?? prisma,
      storage ?? getObjectStorage(),
      param(req, 'id'),
      req.file.buffer,
      req.file.mimetype
    )
    res.json({ addOn })
  })
}

export const adminUploadAddOnImageHandler = makeAdminUploadAddOnImageHandler()

export function makeAdminDeleteAddOnImageHandler(
  client?: PrismaClient,
  storage?: ObjectStorage
) {
  return wrap(async (req: Request, res: Response) => {
    const addOn = await resetAddOnImage(
      client ?? prisma,
      storage ?? getObjectStorage(),
      param(req, 'id')
    )
    res.json({ addOn })
  })
}

export const adminDeleteAddOnImageHandler = makeAdminDeleteAddOnImageHandler()

// ── admin orders ────────────────────────────────────────────────────────────

export function makeAdminListAddOnOrdersHandler(client?: PrismaClient) {
  return wrap(async (_req: Request, res: Response) => {
    res.json({ orders: await listAdminAddOnOrders(client ?? prisma) })
  })
}

export const adminListAddOnOrdersHandler = makeAdminListAddOnOrdersHandler()

export function makeAdminAcceptAddOnPaymentHandler(client?: PrismaClient) {
  return wrap(async (req: Request, res: Response) => {
    res.json({ order: await acceptAddOnPayment(client ?? prisma, param(req, 'id')) })
  })
}

export const adminAcceptAddOnPaymentHandler = makeAdminAcceptAddOnPaymentHandler()

export function makeAdminRejectAddOnPaymentHandler(client?: PrismaClient) {
  return wrap(async (req: Request, res: Response) => {
    const parsed = parseAdminAddOnDecision(req.body)
    if (!parsed.ok) return void validationError(res, parsed.issues)
    res.json({
      order: await rejectAddOnPayment(
        client ?? prisma,
        param(req, 'id'),
        parsed.value.rejectionMessage
      ),
    })
  })
}

export const adminRejectAddOnPaymentHandler = makeAdminRejectAddOnPaymentHandler()

export function makeAdminUpdateAddOnServiceHandler(client?: PrismaClient) {
  return wrap(async (req: Request, res: Response) => {
    const parsed = parseAdminAddOnService(req.body)
    if (!parsed.ok) return void validationError(res, parsed.issues)
    res.json({
      order: await updateAddOnServiceStatus(
        client ?? prisma,
        param(req, 'id'),
        parsed.value
      ),
    })
  })
}

export const adminUpdateAddOnServiceHandler = makeAdminUpdateAddOnServiceHandler()

export function makeAdminQuoteAddOnOrderHandler(client?: PrismaClient) {
  return wrap(async (req: Request, res: Response) => {
    const parsed = parseAdminAddOnQuote(req.body)
    if (!parsed.ok) return void validationError(res, parsed.issues)
    res.json({
      order: await quoteAddOnOrder(client ?? prisma, param(req, 'id'), parsed.value),
    })
  })
}

export const adminQuoteAddOnOrderHandler = makeAdminQuoteAddOnOrderHandler()

export function makeAdminAcceptAddOnQuotePaymentHandler(client?: PrismaClient) {
  return wrap(async (req: Request, res: Response) => {
    res.json({
      order: await acceptAddOnQuotePayment(client ?? prisma, param(req, 'id')),
    })
  })
}

export const adminAcceptAddOnQuotePaymentHandler =
  makeAdminAcceptAddOnQuotePaymentHandler()

export function makeAdminRejectAddOnQuotePaymentHandler(client?: PrismaClient) {
  return wrap(async (req: Request, res: Response) => {
    const parsed = parseAdminAddOnDecision(req.body)
    if (!parsed.ok) return void validationError(res, parsed.issues)
    res.json({
      order: await rejectAddOnQuotePayment(
        client ?? prisma,
        param(req, 'id'),
        parsed.value.rejectionMessage
      ),
    })
  })
}

export const adminRejectAddOnQuotePaymentHandler =
  makeAdminRejectAddOnQuotePaymentHandler()
