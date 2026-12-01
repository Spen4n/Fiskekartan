import { useState } from 'react'
import { createRoot } from 'react-dom/client'
import FishCompendium from '../../../src/species/FishCompendium'
import { reviewReader } from '../../../src/species/reviewReader'
import '../../../src/styles/theme.css'
import '../../../src/index.css'

export default function Preview() {
  const [open, setOpen] = useState(true)
  return open ? (
    <FishCompendium reader={reviewReader} editorial onClose={() => setOpen(false)} />
  ) : (
    <button type="button" onClick={() => setOpen(true)}>
      Open Fish Compendium
    </button>
  )
}
createRoot(document.getElementById('root')!).render(<Preview />)
