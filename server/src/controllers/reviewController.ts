import type { NextFunction, Request, Response } from 'express'
import type { PrismaClient } from '../generated/prisma/client.js'
import { prisma } from '../lib/db.js'
import {
  parseAdminReply,
  parseCreateReview,
  parsePublicReviewQuery,
  type ReviewIssue,
} from '../lib/reviewValidation.js'
import {
  createReview,
  deleteAdminReview,
  listAdminReviews,
  listPublicReviews,
  ReviewNotFoundError,
  setAdminReply,
} from '../services/reviewService.js'

function wrap(handler: (req: Request, res: Response) => Promise<Response | void>) {
  return async (req: Request, res: Response, next: NextFunction) => {
    try {
      await handler(req, res)
    } catch (error) {
      if (error instanceof ReviewNotFoundError) {
        res.status(404).json({ error: 'NOT_FOUND', message: error.message })
        return
      }
      next(error)
    }
  }
}

function validationError(res: Response, issues: ReviewIssue[]) {
  res.status(400).json({
    error: 'VALIDATION_ERROR',
    message: 'Please review the highlighted fields.',
    details: issues,
  })
}

function readId(req: Request): string {
  return typeof req.params.id === 'string' ? req.params.id : ''
}

export function makePublicReviewsHandler(client?: PrismaClient) {
  return wrap(async (req: Request, res: Response) => {
    const parsed = parsePublicReviewQuery(req.query)
    if (!parsed.ok) return void validationError(res, parsed.issues)
    res.setHeader('Cache-Control', 'no-store')
    res.json(await listPublicReviews(client ?? prisma, parsed.value))
  })
}

export const publicReviewsHandler = makePublicReviewsHandler()

export function makeSubmitReviewHandler(client?: PrismaClient) {
  return wrap(async (req: Request, res: Response) => {
    const parsed = parseCreateReview(req.body)
    if (!parsed.ok) return void validationError(res, parsed.issues)
    const review = await createReview(client ?? prisma, parsed.value)
    res.status(201).json({ review })
  })
}

export const submitReviewHandler = makeSubmitReviewHandler()

export function makeAdminListReviewsHandler(client?: PrismaClient) {
  return wrap(async (_req: Request, res: Response) => {
    res.json({ reviews: await listAdminReviews(client ?? prisma) })
  })
}

export const adminListReviewsHandler = makeAdminListReviewsHandler()

/** POST creates the reply and PATCH edits it; both share this handler. */
export function makeAdminReplyReviewHandler(client?: PrismaClient) {
  return wrap(async (req: Request, res: Response) => {
    const parsed = parseAdminReply(req.body)
    if (!parsed.ok) return void validationError(res, parsed.issues)
    const review = await setAdminReply(client ?? prisma, readId(req), parsed.value.reply)
    res.json({ review })
  })
}

export const adminReplyReviewHandler = makeAdminReplyReviewHandler()

export function makeAdminDeleteReviewHandler(client?: PrismaClient) {
  return wrap(async (req: Request, res: Response) => {
    res.json(await deleteAdminReview(client ?? prisma, readId(req)))
  })
}

export const adminDeleteReviewHandler = makeAdminDeleteReviewHandler()
