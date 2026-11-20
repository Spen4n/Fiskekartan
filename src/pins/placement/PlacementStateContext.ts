import { createContext, useContext } from 'react'

export interface PlacementStateValue {
  /** True while placement mode (the + button) waits for the map click. Written by PinTools. */
  placing: boolean
  setPlacing(placing: boolean): void
}

/** Lets PinLayer know about placement mode, so a click in that mode never opens pin info. */
export const PlacementStateContext = createContext<PlacementStateValue>({
  placing: false,
  setPlacing: () => {},
})

export function usePlacementState(): PlacementStateValue {
  return useContext(PlacementStateContext)
}
