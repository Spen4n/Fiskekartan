import { flushSync } from 'react-dom'
import { createRoot } from 'react-dom/client'
import ModDialog from '../../src/moderation/ModDialog'
import { FLOTET_V1 } from '../../src/pin-design/defaults'
import CreatePinForm from '../../src/pins/forms/CreatePinForm'
import PinVisibilityOptions from '../../src/pins/PinVisibilityOptions'
import PinPopupView from '../../src/pins/popup/PinPopupView'
import { PinSettingsContext } from '../../src/pins/usePinVisibilityPreference'
import theme from '../../src/styles/theme.css?inline'
import base from '../../src/index.css?inline'
import pins from '../../src/pins/pins.css?inline'
import popup from '../../src/pins/popup/pinPopup.css?inline'
import panel from '../../src/moderation/moderation.css?inline'

const rules = 'Club card.\n' + 'Å'.repeat(489)
const pause = () => new Promise<void>(resolve => setTimeout(resolve, 20))

function check(ok: unknown, message: string) {
  if (!ok) throw new Error(message)
}

async function checkPanel(kind: string) {
  const style = document.createElement('style')
  style.textContent = [theme, base, pins, popup, panel].join('\n')
  document.head.append(style)
  const host = document.createElement('div')
  document.body.append(host)
  const root = createRoot(host)
  const close = () => { }
  const settings = { readDefaultVisibility: async () => 'public' as const, saveDefaultVisibility: async () => { } }
  let component
  if (kind === 'options') {
    component = <PinSettingsContext.Provider value={settings}><ModDialog title="Options" close={close}>
      <PinVisibilityOptions userId="layout-fixture" />
    </ModDialog></PinSettingsContext.Provider>
  } else if (kind === 'create') {
    component = <CreatePinForm latitude={55} longitude={15} visibility="public" onClose={close} />
  } else {
    component = <PinPopupView name="Club lake" status="ready" message={null} description="Fishing from the pier"
      permitRequired="yes" permitInfo={rules} visibility="public" pinType="normal" creatorName="Angler"
      design={FLOTET_V1} favouriteCount={0} images={[]} species={[]} canSeeNotes={false} note={null}
      canDelete={false} editDialog={null} onClose={close} onOpenSpecies={close} onOpenGallery={close}
      speciesView={null} galleryOpen={false} galleryIndex={null} onGalleryIndexChange={close}
      onGalleryBack={close} onCloseGallery={close} confirmDelete={null} />
  }
  flushSync(() => root.render(component))
  const dialog = document.querySelector<HTMLElement>('[role="dialog"]')!
  let target: HTMLElement
  if (kind === 'options') {
    const select = dialog.querySelector('select')!
    for (let i = 0; select.value !== 'public' && i < 80; i++) await pause()
    check(select.value === 'public' && dialog.textContent?.includes('including guests'), 'Missing default or coordinate notice')
    target = select
  } else if (kind === 'create') {
    const label = [...dialog.querySelectorAll('label')].find(node => node.textContent?.includes('Fishing permit information'))
    const field = label?.querySelector('textarea')
    check(field && document.getElementById(field.getAttribute('aria-describedby')!)?.textContent === '0 / 500', 'Missing permit field or counter')
    target = field!
  } else {
    target = dialog.querySelector<HTMLElement>('[aria-label="Fishing permit information"] p')!
    check(target.textContent === rules && target.scrollWidth <= target.clientWidth + 1, 'Long rules overflow or lose text')
    check(!dialog.querySelector('header')?.contains(target), 'Long rules displace the header')
  }
  target.scrollIntoView({ block: 'center' })
  const box = target.getBoundingClientRect()
  check(box.left >= 0 && box.right <= innerWidth + 1 && box.bottom > 0 && box.top < innerHeight, 'Field or text is unreachable')
  if (kind === 'create') {
    // FL5 can already scroll horizontally on narrow screens. Measure the incremental
    // width of the new field and counter without changing that existing layout.
    const withPermit = dialog.scrollWidth
    target.closest('label')!.style.display = 'none'
    document.getElementById(target.getAttribute('aria-describedby')!)!.style.display = 'none'
    check(withPermit <= dialog.scrollWidth + 1, 'Permit field increased the form width')
  } else {
    check(dialog.scrollWidth <= dialog.clientWidth + 1, 'Horizontal panel overflow')
  }
  root.unmount()
}

async function run() {
  const kind = new URL(location.href).searchParams.get('frame')
  if (kind) { await checkPanel(kind); return 'Frame passed' }
  let checks = 0
  for (const [width, height] of [[320, 568], [760, 360], [1280, 800]]) {
    for (const screen of ['create', 'options', 'popup']) {
      const frame = document.createElement('iframe')
      frame.style.cssText = 'border:0;width:' + width + 'px;height:' + height + 'px'
      const next = new URL(location.href)
      next.searchParams.set('frame', screen)
      frame.src = next.href
      document.body.append(frame)
      try {
        for (let i = 0; !frame.contentDocument?.documentElement.dataset.result && i < 250; i++) await pause()
        const doc = frame.contentDocument
        check(doc?.documentElement.dataset.result === 'passed', screen + ' ' + width + '×' + height + ' · ' + doc?.querySelector('#result')?.textContent)
        checks++
      } finally { frame.remove() }
    }
  }
  return checks + ' FL6 layouts passed'
}
void run().then(message => {
  document.querySelector('#result')!.textContent = message
  document.documentElement.dataset.result = 'passed'
}, error => {
  document.querySelector('#result')!.textContent = String(error)
  document.documentElement.dataset.result = 'failed'
})
