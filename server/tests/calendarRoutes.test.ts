import { test } from 'node:test'
import assert from 'node:assert/strict'
import express from 'express'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import {
  ADMIN_COOKIE_NAME,
  adminConfig,
  issueSession,
  sessionCookie,
  type AdminConfig,
} from '../src/lib/adminAuth.js'

// Auth is built from env at route-module load time, so the test env must be
// set BEFORE importing the admin router.
process.env.ADMIN_USERNAME = 'calendar-admin'
process.env.ADMIN_PASSWORD = 'calendar-pass'
process.env.ADMIN_SESSION_SECRET = 'calendar-secret-123'
process.env.NODE_ENV = 'development'

const { default: adminRouter } = await import('../src/routes/admin.js')
const config: AdminConfig = adminConfig(process.env) as AdminConfig

const app = express()
app.use(express.json())
app.use('/api/admin', adminRouter)

const server = createServer(app)
await new Promise<void>((resolve) => server.listen(0, resolve))
const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/admin`

function sessionCookieHeader(): Record<string, string> {
  return { Cookie: sessionCookie(ADMIN_COOKIE_NAME, issueSession(config), config) }
}

test('the calendar availability endpoint requires an admin session', async () => {
  const res = await fetch(`${base}/properties/prop-1/calendar?from=2026-11-01&to=2026-11-30`)
  assert.equal(res.status, 401)
})

test('the calendar availability endpoint validates the requested window before querying', async () => {
  const headers = sessionCookieHeader()

  const missing = await fetch(`${base}/properties/prop-1/calendar`, { headers })
  assert.equal(missing.status, 400)

  const malformed = await fetch(`${base}/properties/prop-1/calendar?from=nope&to=2026-11-30`, { headers })
  assert.equal(malformed.status, 400)

  const reversed = await fetch(`${base}/properties/prop-1/calendar?from=2026-11-30&to=2026-11-01`, { headers })
  assert.equal(reversed.status, 400)

  const tooLarge = await fetch(`${base}/properties/prop-1/calendar?from=2026-01-01&to=2028-01-01`, { headers })
  assert.equal(tooLarge.status, 400)
})

test('manual block creation keeps its CSRF + session protection', async () => {
  const withoutCsrf = await fetch(`${base}/properties/prop-1/date-blocks`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...sessionCookieHeader() },
    body: JSON.stringify({ startDate: '2026-11-01', endDate: '2026-11-03' }),
  })
  assert.equal(withoutCsrf.status, 403)

  const withoutSession = await fetch(`${base}/properties/prop-1/date-blocks`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'XMLHttpRequest' },
    body: JSON.stringify({ startDate: '2026-11-01', endDate: '2026-11-03' }),
  })
  assert.equal(withoutSession.status, 401)

  const withoutCsrfDelete = await fetch(`${base}/properties/prop-1/date-blocks/block-1`, {
    method: 'DELETE',
    headers: { ...sessionCookieHeader() },
  })
  assert.equal(withoutCsrfDelete.status, 403)
})

test('teardown: stop the ephemeral server', () => {
  server.closeAllConnections()
  server.close()
})
