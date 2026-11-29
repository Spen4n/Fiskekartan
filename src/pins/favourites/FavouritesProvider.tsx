import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react'
import { useAuth } from '../../auth'
import { createDefaultFavouritesBackend } from '../../supabase/client'
import { FavouritesContext } from './FavouritesContext'
import type { FavouritesBackend } from './favouritesApi'

export default function FavouritesProvider({ backend, children }: { backend?: FavouritesBackend | null; children: ReactNode }) {
  const { userId } = useAuth()
  const [defaultBackend] = useState(() => backend === undefined ? createDefaultFavouritesBackend() : null)
  const api = backend === undefined ? defaultBackend : backend
  const audience = useMemo(() => ({ userId }), [userId])
  const [openFor, setOpenFor] = useState<typeof audience | null>(null)
  const [notice, setNotice] = useState<{ audience: typeof audience; text: string } | null>(null)
  useEffect(() => {
    if (!notice) return
    const timer = setTimeout(() => setNotice(null), 5500)
    return () => clearTimeout(timer)
  }, [notice])
  const openList = useCallback(() => { if (audience.userId) setOpenFor(audience) }, [audience])
  const closeList = useCallback(() => setOpenFor(null), [])
  const notify = useCallback((text: string) => { if (audience.userId) setNotice({ audience, text }) }, [audience])
  const listOpen = openFor === audience
  const value = useMemo(() => ({ backend: api, listOpen, openList, closeList, notify }), [api, listOpen, openList, closeList, notify])
  return <FavouritesContext.Provider value={value}>{children}
    {notice && notice.audience === audience && <p className="favourites-notice" role="status">{notice.text}</p>}
  </FavouritesContext.Provider>
}
