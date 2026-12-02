import type { NextFunction, Request, Response } from 'express'
import { prisma } from '../lib/db.js'
import {
  parseScopeWageSetting,
  parseSettlement,
  parseWageCategoryCreate,
  parseWageCategoryUpdate,
  parseWageFilter,
  parseWorkerCreate,
  parseWorkerUpdate,
} from '../lib/wageValidation.js'
import { BadRequestError, ConflictError, NotFoundError } from '../services/adminService.js'
import {
  createSettlement,
  createWageCategory,
  createWorker,
  deleteWageCategory,
  getWageSettings,
  listIncompleteWork,
  listSettlements,
  listWageCategories,
  listWageEntries,
  listWorkers,
  setScopeWageCategory,
  updateWageCategory,
  updateWorker,
} from '../services/wageService.js'

/**
 * Admin-only worker wage and payroll endpoints.
 *
 * Mounted behind `requireAdmin`; every mutation additionally requires the CSRF
 * header. Wage amounts and settlement totals are always recomputed server-side.
 */

function validationError(res: Response, issues: Array<{ field: string; message: string }>) {
  res.status(400).json({
    error: 'VALIDATION_ERROR',
    message: 'Please review the highlighted fields.',
    details: issues,
  })
}

function wrap(handler: (req: Request, res: Response) => Promise<Response | void>) {
  return async (req: Request, res: Response, next: NextFunction) => {
    try {
      await handler(req, res)
    } catch (err) {
      if (err instanceof NotFoundError) {
        return res.status(404).json({ error: 'NOT_FOUND', message: err.message })
      }
      if (err instanceof ConflictError) {
        return res.status(409).json({ error: 'CONFLICT', message: err.message })
      }
      if (err instanceof BadRequestError) {
        return res.status(400).json({ error: 'VALIDATION_ERROR', message: err.message })
      }
      return next(err)
    }
  }
}

function param(req: Request, key: string): string {
  return typeof req.params[key] === 'string' ? req.params[key] : ''
}

function queryString(req: Request, key: string): string | null {
  const value = req.query[key]
  return typeof value === 'string' && value.trim() !== '' ? value.trim() : null
}

// ── workers ─────────────────────────────────────────────────────────────────

export const listWorkersHandler = wrap(async (_req: Request, res: Response) => {
  res.json({ workers: await listWorkers(prisma) })
})

export const createWorkerHandler = wrap(async (req: Request, res: Response) => {
  const parsed = parseWorkerCreate(req.body)
  if (!parsed.ok) return void validationError(res, parsed.issues)
  res.status(201).json({ worker: await createWorker(prisma, parsed.value) })
})

export const updateWorkerHandler = wrap(async (req: Request, res: Response) => {
  const parsed = parseWorkerUpdate(req.body)
  if (!parsed.ok) return void validationError(res, parsed.issues)
  res.json({ worker: await updateWorker(prisma, param(req, 'id'), parsed.value) })
})

// ── wage categories ─────────────────────────────────────────────────────────

export const listWageCategoriesHandler = wrap(async (_req: Request, res: Response) => {
  res.json({ categories: await listWageCategories(prisma) })
})

export const createWageCategoryHandler = wrap(async (req: Request, res: Response) => {
  const parsed = parseWageCategoryCreate(req.body)
  if (!parsed.ok) return void validationError(res, parsed.issues)
  res.status(201).json({ category: await createWageCategory(prisma, parsed.value) })
})

export const updateWageCategoryHandler = wrap(async (req: Request, res: Response) => {
  const parsed = parseWageCategoryUpdate(req.body)
  if (!parsed.ok) return void validationError(res, parsed.issues)
  res.json({ category: await updateWageCategory(prisma, param(req, 'id'), parsed.value) })
})

export const deleteWageCategoryHandler = wrap(async (req: Request, res: Response) => {
  res.json(await deleteWageCategory(prisma, param(req, 'id')))
})

// ── per-scope wage configuration ────────────────────────────────────────────

export const getWageSettingsHandler = wrap(async (_req: Request, res: Response) => {
  res.json({ settings: await getWageSettings(prisma) })
})

export const setScopeWageCategoryHandler = wrap(async (req: Request, res: Response) => {
  const parsed = parseScopeWageSetting(param(req, 'scopeKey'), req.body)
  if (!parsed.ok) return void validationError(res, parsed.issues)
  res.json({ scope: await setScopeWageCategory(prisma, parsed.value) })
})

// ── incomplete work dashboard ───────────────────────────────────────────────

export const listIncompleteWorkHandler = wrap(async (req: Request, res: Response) => {
  const propertyId = queryString(req, 'propertyId')
  res.json({ incomplete: await listIncompleteWork(prisma, { propertyId }) })
})

// ── wage ledger + settlement ────────────────────────────────────────────────

export const listWageEntriesHandler = wrap(async (req: Request, res: Response) => {
  const parsed = parseWageFilter(req.query)
  if (!parsed.ok) return void validationError(res, parsed.issues)
  res.json({ ledger: await listWageEntries(prisma, parsed.value) })
})

export const listSettlementsHandler = wrap(async (_req: Request, res: Response) => {
  res.json({ settlements: await listSettlements(prisma) })
})

export const createSettlementHandler = wrap(async (req: Request, res: Response) => {
  const parsed = parseSettlement(req.body)
  if (!parsed.ok) return void validationError(res, parsed.issues)
  res.status(201).json({ settlement: await createSettlement(prisma, parsed.value) })
})
