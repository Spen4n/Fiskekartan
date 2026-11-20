import { useMemo, useState, type ReactNode } from 'react'
import { PlacementStateContext } from './PlacementStateContext'

export default function PlacementStateProvider({ children }: { children: ReactNode }) {
  const [placing, setPlacing] = useState(false)
  const value = useMemo(() => ({ placing, setPlacing }), [placing])
  return <PlacementStateContext.Provider value={value}>{children}</PlacementStateContext.Provider>
}
