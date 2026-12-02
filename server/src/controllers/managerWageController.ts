import type { NextFunction, Request, Response } from 'express'
import { prisma } from '../lib/db.js'
import { currentManager } from '../lib/managerAuth.js'
import { parseChecklistDate } from '../lib/managerChecklistValidation.js'
import { parseWorkCompletion } from '../lib/wageValidation.js'
import { BadRequestError, ConflictError, NotFoundError } from '../services/adminService.js'
import {
  confirmWorkCompletion,
  getWorkStatus,
  listActiveWorkers,
} from '../services/wageService.js'

/**
 * Manager-only work-completion endpoints. A manager can assign an active worker
 * and confirm the completed scope; the server validates every checklist item
 * and creates at most one wage entry per (date, scope).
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

function requirePrincipal(res: Response): { id: string; username: string } {
  const manager = currentManager(res)
  if (!manager) throw new BadRequestError('Manager session missing.')
  return manager
}

export const managerWorkersHandler = wrap(async (_req: Request, res: Response) => {
  res.json({ workers: await listActiveWorkers(prisma) })
})

export const managerWorkStatusHandler = wrap(async (req: Request, res: Response) => {
  const manager = requirePrincipal(res)
  const scope =
    typeof req.query.scope === 'string' ? req.query.scope.trim() : ''
  if (scope === '') {
    return void validationError(res, [{ field: 'scope', message: 'Choose a work scope.' }])
  }
  const parsedDate = parseChecklistDate(
    typeof req.query.date === 'string' ? req.query.date : ''
  )
  if (!parsedDate.ok) return void validationError(res, parsedDate.issues)

  const status = await getWorkStatus(prisma, manager.id, scope, parsedDate.value.dateKey)
  res.json({ status })
})

export const managerWorkCompletionHandler = wrap(async (req: Request, res: Response) => {
  const manager = requirePrincipal(res)
  const parsed = parseWorkCompletion(req.body)
  if (!parsed.ok) return void validationError(res, parsed.issues)
  const result = await confirmWorkCompletion(prisma, manager.id, parsed.value)
  res.status(result.status === 'COMPLETE' && !result.duplicate ? 201 : 200).json({ result })
})
