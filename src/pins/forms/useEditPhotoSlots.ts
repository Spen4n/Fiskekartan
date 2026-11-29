import { useEffect, useState } from 'react'
import type { EditPhotoSlot, PinImagesBackend, PinPopupBackend } from '../../supabase/backend'
import { IMAGE_REFRESH_MS } from '../gallery/PinImagesContext'

interface Snapshot {
  slots: EditPhotoSlot[] | null
  urls: Record<string, string>
  error: string
}

const loading: Snapshot = { slots: null, urls: {}, error: '' }

export function samePhotoSlot(a: EditPhotoSlot, b: EditPhotoSlot): boolean {
  if (a.state === 'unavailable') return b.state === 'unavailable' && a.sortOrder === b.sortOrder
  return a.imageId === b.imageId
}

export function useEditPhotoSlots(pinId: string, backend: PinPopupBackend | null, images: PinImagesBackend | null) {
  const [snapshot, setSnapshot] = useState<Snapshot>(loading)
  const [round, setRound] = useState(0)
  useEffect(() => {
    if (!backend || !images) return
    let current = true
    const timer = setTimeout(() => setRound(n => n + 1), IMAGE_REFRESH_MS)
    async function load(owner: PinPopupBackend, storage: PinImagesBackend) {
      const listed = await owner.listEditPhotos(pinId)
      if (!current) return
      if (listed.error || !listed.slots) throw new Error()
      const slots = listed.slots
      setSnapshot({ slots, error: '', urls: {} })
      const ids = slots.flatMap(s => s.state === 'active' ? [s.imageId] : [])
      if (ids.length === 0) return
      try {
        const signed = await storage.getImageUrls(ids)
        if (!current) return
        const urls = signed.urls ?? {}
        const missing = signed.error || ids.some(id => !urls[id])
        setSnapshot({ slots, urls, error: missing ? 'Some photo previews could not be loaded.' : '' })
      } catch {
        if (current) setSnapshot({ slots, urls: {}, error: 'Some photo previews could not be loaded.' })
      }
    }
    void load(backend, images).catch(() => {
      if (current) setSnapshot({ ...loading, error: 'Could not load the photos. Please try again.' })
    })
    return () => {
      current = false
      clearTimeout(timer)
    }
  }, [backend, images, pinId, round])

  const retry = () => {
    setSnapshot(loading)
    setRound(n => n + 1)
  }
  return { ...snapshot, retry }
}

export type EditPhotoGallery = ReturnType<typeof useEditPhotoSlots>
