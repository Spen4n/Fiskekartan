import { act, render, screen, waitFor } from '@testing-library/react'
import { useContext } from 'react'
import { afterEach, expect, it, vi } from 'vitest'
import { AuthContext } from '../auth/AuthContext'
import MainMenuItems from '../components/MainMenuItems'
import { useModeration } from './ModerationContext'
import { ModerationProvider } from './ModerationProvider'
import type { Access } from './moderationApi'

const status = vi.hoisted(() => vi.fn())
vi.mock('../supabase/client', () => ({ createDefaultModerationApi: () => ({ status }) }))
function Probe() { return <><MainMenuItems /><output>{useModeration().access?.role ?? 'none'}</output></> }
function Viewer({ id }: { id: string | null }) {
  const auth = useContext(AuthContext)
  return <AuthContext.Provider value={{ ...auth, userId: id, status: id ? 'signed-in' : 'signed-out' }}>
    <ModerationProvider><Probe /></ModerationProvider></AuthContext.Provider>
}
const access = (n: number): Access => ({ role: 'admin', verified: true, counts: { new: { cases: n, reports: n } } })
afterEach(() => { vi.useRealTimers(); vi.clearAllMocks() })
it('polls the indicator while visible, then clears it without a new login', async () => {
  vi.useFakeTimers()
  status.mockResolvedValueOnce(access(2)).mockResolvedValueOnce(access(0))
  render(<Viewer id="one" />)
  await act(async () => { })
  expect(screen.getByText('Administration (2)')).toBeTruthy()
  await act(async () => { await vi.advanceTimersByTimeAsync(45000) })
  expect(screen.getByRole('button', { name: 'Administration' })).toBeTruthy()
  expect(status).toHaveBeenCalledTimes(2)
})
it('drops late replies across users and guests never request an administrative count', async () => {
  let resolve!: (a: Access) => void
  status.mockImplementationOnce(() => new Promise<Access>(r => { resolve = r })).mockResolvedValueOnce({ role: null, verified: false })
  const view = render(<Viewer id="one" />)
  view.rerender(<Viewer id={null} />)
  await act(async () => resolve(access(99)))
  expect(screen.queryByText(/Administration/)).toBeNull()
  expect(status).toHaveBeenCalledTimes(1)
  view.rerender(<Viewer id="two" />)
  await waitFor(() => expect(status).toHaveBeenCalledTimes(2))
  expect(screen.queryByText(/Administration/)).toBeNull()
})
it('removes controls if a fresh authorization check fails', async () => {
  status.mockResolvedValueOnce(access(1)).mockRejectedValueOnce(new Error('denied'))
  render(<Viewer id="one" />)
  await screen.findByText('Administration (1)')
  await act(async () => { window.dispatchEvent(new Event('focus')) })
  expect(screen.queryByText(/Administration/)).toBeNull()
})
