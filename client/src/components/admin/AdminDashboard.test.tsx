import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import AdminDashboard from '@/components/admin/AdminDashboard'

const admin = vi.hoisted(() => ({
  fetchAdminMe: vi.fn(),
  isAdminUnauthorized: vi.fn(),
  ADMIN_UNAUTHORIZED_EVENT: 'aura:admin-unauthorized',
  AdminApiError: class AdminApiError extends Error {
    status: number

    constructor(status: number, message: string) {
      super(message)
      this.status = status
    }
  },
}))

vi.mock('@/services/admin', () => admin)
vi.mock('@/components/admin/AdminLogin', () => ({
  AdminLogin: ({ onLoggedIn }: { onLoggedIn: () => void }) => (
    <div>
      <p>Admin login</p>
      <button type="button" onClick={onLoggedIn}>
        Sign in
      </button>
    </div>
  ),
}))
vi.mock('@/components/admin/AdminShell', () => ({
  AdminShell: ({ onLoggedOut }: { onLoggedOut: () => void }) => (
    <div>
      <p>Admin shell</p>
      <button type="button" onClick={onLoggedOut}>
        Sign out
      </button>
    </div>
  ),
}))

beforeEach(() => {
  vi.clearAllMocks()
  admin.isAdminUnauthorized.mockReturnValue(false)
})

afterEach(() => {
  cleanup()
})

describe('AdminDashboard authentication states', () => {
  it('shows a loading state while checking the session, then the admin shell', async () => {
    let resolveMe: (() => void) | undefined
    admin.fetchAdminMe.mockImplementation(
      () =>
        new Promise<void>((resolve) => {
          resolveMe = resolve
        })
    )

    render(<AdminDashboard />)

    expect(screen.queryByText('Admin login')).toBeNull()
    expect(screen.queryByText('Admin shell')).toBeNull()
    expect(screen.queryByText('Admin is temporarily unavailable')).toBeNull()

    await act(async () => {
      resolveMe?.()
    })

    expect(await screen.findByText('Admin shell')).toBeTruthy()
    expect(admin.fetchAdminMe).toHaveBeenCalledTimes(1)
  })

  it('shows the login screen only when the server says the session is invalid', async () => {
    const error = new admin.AdminApiError(401, 'Unauthorized')
    admin.fetchAdminMe.mockRejectedValue(error)
    admin.isAdminUnauthorized.mockReturnValue(true)

    render(<AdminDashboard />)

    expect(await screen.findByText('Admin login')).toBeTruthy()
    expect(screen.queryByText('Admin is temporarily unavailable')).toBeNull()
    expect(admin.isAdminUnauthorized).toHaveBeenCalledWith(error)
  })

  it('shows a retry screen instead of the login screen on network and server errors', async () => {
    admin.fetchAdminMe.mockRejectedValue(
      new admin.AdminApiError(503, 'The server is temporarily unavailable.')
    )
    admin.isAdminUnauthorized.mockReturnValue(false)

    render(<AdminDashboard />)

    expect(await screen.findByText('Admin is temporarily unavailable')).toBeTruthy()
    expect(screen.getByText('The server is temporarily unavailable.')).toBeTruthy()
    expect(screen.getByText(/this is not a sign-out/i)).toBeTruthy()
    expect(screen.queryByText('Admin login')).toBeNull()
    expect(screen.queryByText('Admin shell')).toBeNull()

    admin.fetchAdminMe.mockResolvedValue(undefined)
    fireEvent.click(screen.getByRole('button', { name: /Retry/i }))

    expect(await screen.findByText('Admin shell')).toBeTruthy()
    expect(admin.fetchAdminMe).toHaveBeenCalledTimes(2)
    expect(screen.queryByText('Admin is temporarily unavailable')).toBeNull()
  })

  it('returns to login once when any authenticated admin request reports a 401', async () => {
    admin.fetchAdminMe.mockResolvedValue(undefined)

    render(<AdminDashboard />)
    expect(await screen.findByText('Admin shell')).toBeTruthy()

    await act(async () => {
      window.dispatchEvent(new Event(admin.ADMIN_UNAUTHORIZED_EVENT))
    })

    expect(await screen.findByText('Admin login')).toBeTruthy()
    expect(screen.queryByText('Admin shell')).toBeNull()
    // No extra /me call and no redirect loop: the shell simply yields to login.
    expect(admin.fetchAdminMe).toHaveBeenCalledTimes(1)
  })

  it('lets the login and shell callbacks move between states', async () => {
    admin.fetchAdminMe.mockRejectedValue(new admin.AdminApiError(401, 'Unauthorized'))
    admin.isAdminUnauthorized.mockReturnValue(true)

    render(<AdminDashboard />)
    const signIn = await screen.findByRole('button', { name: 'Sign in' })
    fireEvent.click(signIn)
    expect(screen.getByText('Admin shell')).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: 'Sign out' }))
    expect(screen.getByText('Admin login')).toBeTruthy()
  })
})
