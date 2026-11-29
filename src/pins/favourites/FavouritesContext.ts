import { createContext, useContext } from 'react'
import type { FavouritesBackend } from './favouritesApi'

export const FavouritesContext = createContext<{
  backend: FavouritesBackend | null
  listOpen: boolean
  openList(): void
  closeList(): void
  notify(message: string): void
}>({ backend: null, listOpen: false, openList: () => {}, closeList: () => {}, notify: () => {} })

export const useFavourites = () => useContext(FavouritesContext)
