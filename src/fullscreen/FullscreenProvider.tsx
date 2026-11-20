import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { FullscreenContext, type FullscreenValue } from './FullscreenContext'
import { exitAppFullscreen, isFullscreenActive, isFullscreenSupported, requestAppFullscreen } from './fullscreenApi'

export const FULLSCREEN_UNAVAILABLE = 'Fullscreen is not available.'
const MESSAGE_MS = 4000

/** One app-wide fullscreen state. `active` is derived only from fullscreenchange events, never set optimistically. */
export default function FullscreenProvider({ children }: { children: ReactNode }) {
  const [supported] = useState(isFullscreenSupported)
  const [active, setActive] = useState(isFullscreenActive)
  const [message, setMessage] = useState<string | null>(null)
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)

  useEffect(() => {
    const sync = () => setActive(isFullscreenActive())
    document.addEventListener('fullscreenchange', sync)
    document.addEventListener('webkitfullscreenchange', sync)
    sync()
    return () => {
      document.removeEventListener('fullscreenchange', sync)
      document.removeEventListener('webkitfullscreenchange', sync)
    }
  }, [])

  useEffect(() => () => clearTimeout(timer.current), [])

  const showUnavailable = useCallback(() => {
    setMessage(FULLSCREEN_UNAVAILABLE)
    clearTimeout(timer.current)
    timer.current = setTimeout(() => setMessage(null), MESSAGE_MS)
  }, [])

  const enter = useCallback(() => {
    requestAppFullscreen().catch(showUnavailable)
  }, [showUnavailable])

  const exit = useCallback(() => {
    exitAppFullscreen().catch(() => {})
  }, [])

  const toggle = useCallback(() => {
    if (isFullscreenActive()) exit()
    else enter()
  }, [enter, exit])

  const value = useMemo<FullscreenValue>(
    () => ({ supported, active, message, enter, exit, toggle }),
    [supported, active, message, enter, exit, toggle],
  )
  return <FullscreenContext.Provider value={value}>{children}</FullscreenContext.Provider>
}
