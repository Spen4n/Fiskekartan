import { useState } from 'react'
import { createRoot } from 'react-dom/client'
import FishCompendium from '../../../src/species/FishCompendium'
import type { CatalogueReader } from '../../../src/species/catalogue'
import '../../../src/styles/theme.css'
import '../../../src/index.css'

async function read(path: string, signal: AbortSignal) {
  const response = await fetch('/__compendium_review/' + path, { signal, cache: 'no-store' })
  if (!response.ok) throw new Error('Review preview unavailable')
  return response.json()
}
const reader: CatalogueReader = {
  list: (signal) => read('index', signal),
  profile: (id, signal) => read('profile/' + id, signal),
}
export default function Preview() {
  const [open, setOpen] = useState(true)
  return open ? (
    <FishCompendium reader={reader} editorial onClose={() => setOpen(false)} />
  ) : (
    <button type="button" onClick={() => setOpen(true)}>
      Open Fish Compendium
    </button>
  )
}
createRoot(document.getElementById('root')!).render(<Preview />)
