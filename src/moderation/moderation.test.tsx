import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { useContext, type ReactNode } from 'react'
import { afterEach, expect, it, vi } from 'vitest'
import { AuthContext } from '../auth/AuthContext'
import MainMenuItems from '../components/MainMenuItems'
import { MapNavigationContext } from '../map/MapNavigationContext'
import GalleryViewer from '../pins/popup/GalleryViewer'
import { ModerationContext } from './ModerationContext'
import Administration from './Administration'
import Authenticator from './Authenticator'
import ReportDialog from './ReportDialog'
import type { Access, CaseDetail, Impact, ModerationApi } from './moderationApi'

const pin = '00000000-0000-4000-8000-000000000001'
const image = '00000000-0000-4000-8000-000000000002'
const row = { id: 17, pin_id: pin, image_id: null, status: 'new' as const, opened_at: '2026-01-01', escalated: false, name: 'Blue Lake', reports: 2 }
const detail: CaseDetail = {
  ...row, target_stamp: "reviewed", allowed_actions: ["delete_pin", "delete_copies"], version: 3, content: { name: 'Blue Lake', latitude: 53, longitude: 12, creator: 'Lake owner', description: 'Public bank', images: [] },
  reports: [{ id: 4, category: 'privacy', message: 'Public report', guest: true, sent_at: '2026-01-01' }], history: [], audit: []
}
const impact: Impact = { state: 'public', token: 'ticket', action: 'delete_copies', name: 'Blue Lake', pin, image: null, copies: 3, references: 0, phrase: 'DELETE 17' }
const admin: Access = { role: 'admin', verified: true, counts: { new: { cases: 2, reports: 5 }, in_review: { cases: 1, reports: 3 }, resolved: { cases: 4, reports: 4 } } }
function api() {
  return {
    status: vi.fn(async () => admin), list: vi.fn(async () => [row]), detail: vi.fn(async () => detail),
    review: vi.fn(async () => { }), prepare: vi.fn(async () => impact), execute: vi.fn(async () => { }), moderator: vi.fn(async () => { }),
    audit: vi.fn(async () => []), report: vi.fn(async () => { }), factors: vi.fn(async () => ['factor']),
    enroll: vi.fn(async () => ({ id: 'newFactor', qr: 'data:image/png;base64,AA==', secret: 'TEST' })),
    cancelEnrollment: vi.fn(async () => { }), verify: vi.fn(async () => { }),
  } satisfies ModerationApi
}
function Host({ backend, access = admin, guest = false, children, refresh = () => { } }: {
  backend: ModerationApi; access?: Access | null; guest?: boolean; children: ReactNode; refresh?: () => void
}) {
  const auth = useContext(AuthContext)
  return <AuthContext.Provider value={{ ...auth, userId: guest ? null : 'test-user', status: guest ? 'signed-out' : 'signed-in' }}>
    <ModerationContext.Provider value={{ api: backend, access, refresh }}>{children}</ModerationContext.Provider>
  </AuthContext.Provider>
}
const lang = document.documentElement.lang
afterEach(() => { document.documentElement.lang = lang; vi.restoreAllMocks() })
it('restricts guest categories and binds an image report to the exact slot', async () => {
  const backend = api()
  render(<Host guest backend={backend} access={null}><ReportDialog pin={pin} image={image} name="Blue Lake" close={() => { }} /></Host>)
  expect(screen.getAllByRole('option').map(x => x.textContent)).toEqual(['Illegal content', 'Privacy violation'])
  fireEvent.change(screen.getByRole('combobox'), { target: { value: 'privacy' } })
  fireEvent.change(screen.getByRole('textbox'), { target: { value: 'Check this image' } })
  fireEvent.click(screen.getByRole('button', { name: 'Send report' }))
  await screen.findByText('Thank you. Your report has been submitted.')
  expect(backend.report).toHaveBeenCalledWith(pin, image, 'privacy', 'Check this image', true, expect.any(AbortSignal))
})
it('offers six localized member reasons and keeps a failed form editable', async () => {
  document.documentElement.lang = 'sv'
  const backend = api()
  backend.report.mockRejectedValueOnce(new Error('quota_exceeded'))
  render(<Host backend={backend}><ReportDialog pin={pin} image={null} name="Blue Lake" close={() => { }} /></Host>)
  expect(screen.getAllByRole('option')).toHaveLength(6)
  fireEvent.change(screen.getByRole('combobox'), { target: { value: 'spam' } })
  fireEvent.click(screen.getByText('Skicka rapport'))
  expect((await screen.findByRole('alert')).textContent).toContain('För många')
  expect(backend.report).toHaveBeenCalledWith(pin, null, 'spam', '', false, expect.any(AbortSignal))
})
it('unmount cancels guest work and double submit makes one request', async () => {
  const backend = api()
  let called: AbortSignal | undefined
  const mock: ModerationApi = { ...backend, report: vi.fn((_p, _i, _c, _m, _g, s) => { called = s; return new Promise<void>(() => { }) }) }
  const v = render(<Host backend={mock} guest><ReportDialog pin={pin} image={null} name="Blue Lake" close={() => { }} /></Host>)
  fireEvent.click(screen.getByText('Send report'))
  fireEvent.click(screen.getByText('Sending…'))
  expect(mock.report).toHaveBeenCalledTimes(1)
  v.unmount()
  expect(called?.aborted).toBe(true)
})
it('routes the enlarged gallery index to Report photo', () => {
  const choose = vi.fn()
  render(<GalleryViewer index={1} urls={['a', 'b']} onSelect={() => { }} onClose={() => { }} onBackToGrid={() => { }} onReport={choose} />)
  fireEvent.click(screen.getByText('Report photo'))
  expect(choose).toHaveBeenCalledWith(1)
})
it('keeps the administrative menu private and excludes closed cases from its badge', () => {
  const backend = api(), onSelect = vi.fn()
  const v = render(<Host backend={backend} access={null}><MainMenuItems onSelect={onSelect} /></Host>)
  expect(screen.queryByText(/Administration/)).toBeNull()
  v.rerender(<Host backend={backend} access={admin}><MainMenuItems onSelect={onSelect} /></Host>)
  fireEvent.click(screen.getByRole('button', { name: 'Administration (3)' }))
  expect(onSelect).toHaveBeenCalledWith('administration')
  v.rerender(<Host backend={backend} guest access={admin}><MainMenuItems /></Host>)
  expect(screen.queryByText(/Administration/)).toBeNull()
})
it('shows no case data or counts before MFA and verifies the selected authenticator', async () => {
  const backend = api(), refresh = vi.fn()
  render(<Host backend={backend} access={{ role: 'admin', verified: false }} refresh={refresh}><Administration close={() => { }} /></Host>)
  const code = await screen.findByLabelText('Six-digit code')
  expect(backend.list).not.toHaveBeenCalled()
  fireEvent.change(code, { target: { value: '123456' } })
  fireEvent.click(screen.getByText('Verify'))
  await waitFor(() => expect(refresh).toHaveBeenCalled())
  expect(backend.verify).toHaveBeenCalledWith('factor', '123456')
})
it('limits the moderator to status, dismissal and escalation with the case version', async () => {
  const backend = api()
  render(<Host backend={backend} access={{ ...admin, role: 'moderator' }}><Administration close={() => { }} /></Host>)
  fireEvent.click(await screen.findByText('#17 · Blue Lake'))
  await screen.findByText('Public report')
  expect(screen.queryByText('Permanent actions')).toBeNull()
  expect(screen.queryByText('Moderator roles')).toBeNull()
  fireEvent.change(screen.getByLabelText('Internal reason'), { target: { value: 'Review complete' } })
  fireEvent.click(screen.getByRole('button', { name: 'Dismiss' }))
  expect(backend.review).toHaveBeenCalledWith(detail, 'dismiss', 'Review complete')
})
it('requires distinct server impact, exact phrase and reason before cascade execution', async () => {
  const backend = api()
  render(<Host backend={backend}><Administration close={() => { }} /></Host>)
  fireEvent.click(await screen.findByText('#17 · Blue Lake'))
  fireEvent.click(await screen.findByRole('button', { name: 'Delete Pin & All Copies' }))
  const confirm = await screen.findByRole('button', { name: 'Confirm permanent action' })
  expect((confirm as HTMLButtonElement).disabled).toBe(true)
  expect(screen.getByText(/Other users’ saved copies/).textContent).toContain('3')
  fireEvent.change(screen.getByLabelText('Internal reason'), { target: { value: 'Verified decision' } })
  fireEvent.change(screen.getByLabelText('Type DELETE 17'), { target: { value: 'DELETE 17' } })
  fireEvent.click(confirm)
  expect(backend.prepare).toHaveBeenCalledWith(detail, 'delete_copies')
  expect(backend.execute).toHaveBeenCalledWith(17, 'ticket', 'DELETE 17', 'Verified decision')
})
it('shows changed impact and requires another server confirmation rather than automatic retry', async () => {
  const backend = api()
  backend.prepare.mockResolvedValue({ ...impact, action: 'delete_pin', phrase: null })
  backend.execute.mockRejectedValue(new Error('impact_changed'))
  render(<Host backend={backend}><Administration close={() => { }} /></Host>)
  fireEvent.click(await screen.findByText('#17 · Blue Lake'))
  fireEvent.change(await screen.findByLabelText('Internal reason'), { target: { value: 'Review' } })
  fireEvent.click(screen.getByRole('button', { name: 'Delete Pin' }))
  fireEvent.click(await screen.findByText('Confirm permanent action'))
  await screen.findByRole('alert')
  expect(screen.queryByText('Confirm permanent action')).toBeNull()
  expect(backend.execute).toHaveBeenCalledTimes(1)
})
it('offers image-specific actions only and navigates to the authorized map location', async () => {
  const backend = api(), navigate = vi.fn(), close = vi.fn()
  backend.detail.mockResolvedValue({ ...detail, allowed_actions: ['unlink_image', 'delete_image'], image_id: image, content: { ...detail.content!, images: [image] } })
  render(<MapNavigationContext.Provider value={{ available: true, viewOnMap: navigate, register: () => { } }}>
    <Host backend={backend}><Administration close={close} /></Host></MapNavigationContext.Provider>)
  fireEvent.click(await screen.findByText('#17 · Blue Lake'))
  expect(await screen.findByRole('button', { name: 'Delete image everywhere' })).toBeTruthy()
  expect(screen.queryByRole('button', { name: 'Delete Pin' })).toBeNull()
  fireEvent.click(screen.getByText('View on map'))
  expect(navigate).toHaveBeenCalledWith({ latitude: 53, longitude: 12, pinId: pin })
  expect(close).toHaveBeenCalled()
})
it('does not offer destructive or map actions once the server finds no remaining eligible target', async () => {
  const backend = api()
  backend.detail.mockResolvedValue({ ...detail, content: null, allowed_actions: [] })
  render(<Host backend={backend}><Administration close={() => { }} /></Host>)
  fireEvent.click(await screen.findByText('#17 · Blue Lake'))
  await screen.findByText('#17 · Unavailable spot')
  expect(screen.queryByText('Permanent actions')).toBeNull()
  expect(screen.queryByText('View on map')).toBeNull()
})
it('starts enrollment only on request and removes the pending factor when abandoned', async () => {
  const backend = api(); backend.factors.mockResolvedValue([])
  const v = render(<Authenticator api={backend} onVerified={() => { }} />)
  const enroll = await screen.findByText('Set up authenticator')
  expect(backend.enroll).not.toHaveBeenCalled()
  fireEvent.click(enroll)
  expect(await screen.findByText('TEST')).toBeTruthy()
  v.unmount()
  expect(backend.cancelEnrollment).toHaveBeenCalledWith('newFactor')
})
it('filters the review queue on the server and reads the role audit only when expanded', async () => {
  const backend = api()
  render(<Host backend={backend}><Administration close={() => { }} /></Host>)
  await screen.findByText('#17 · Blue Lake')
  fireEvent.change(screen.getByLabelText('Case status'), { target: { value: 'resolved' } })
  await waitFor(() => expect(backend.list).toHaveBeenCalledWith('resolved', null, expect.any(AbortSignal)))
  expect(backend.audit).not.toHaveBeenCalled()
  const log = screen.getByText('Administrative log').closest('details')!
  await act(async () => { log.open = true; fireEvent(log, new Event('toggle')) })
  await waitFor(() => expect(backend.audit).toHaveBeenCalled())
  expect(within(log).getByText('Administrative log')).toBeTruthy()
})

it('uses the immutable ID and requires a fresh typed confirmation for withdrawn evidence', async () => {
  const backend = api()
  backend.detail.mockResolvedValue({ ...detail, content: null, allowed_actions: ['delete_pin', 'delete_copies'] })
  backend.prepare.mockResolvedValue({ ...impact, action: 'delete_pin', state: 'withdrawn', name: pin })
  render(<Host backend={backend}><Administration close={() => { }} /></Host>)
  fireEvent.click(await screen.findByText('#17 · Blue Lake'))
  fireEvent.click(await screen.findByRole('button', { name: 'Delete Pin' }))
  expect(await screen.findByText(/no longer publicly readable/)).toBeTruthy()
  expect(screen.queryByText('Public bank')).toBeNull()
  expect((screen.getByText('Confirm permanent action') as HTMLButtonElement).disabled).toBe(true)
})
it('does not unenroll a factor when the dialog closes during a verification that succeeds', async () => {
  const backend = api()
  backend.factors.mockResolvedValue([])
  let complete!: () => void
  backend.verify.mockImplementationOnce(() => new Promise<void>(r => { complete = r }))
  const view = render(<Authenticator api={backend} onVerified={() => { }} />)
  fireEvent.click(await screen.findByText('Set up authenticator'))
  fireEvent.change(await screen.findByLabelText('Six-digit code'), { target: { value: '123456' } })
  fireEvent.click(screen.getByText('Verify'))
  view.unmount()
  complete()
  await Promise.resolve()
  expect(backend.cancelEnrollment).not.toHaveBeenCalled()
})
