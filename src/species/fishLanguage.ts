import { useSyncExternalStore } from 'react'
import type { FishLanguage } from './catalogue'
import type { Species } from '../supabase/backend'

const key = 'fiskekartan.fishNameLanguage'
const event = 'fish-name-language-changed'
let sessionChoice: FishLanguage | null = null
function saved(): FishLanguage | null {
  try {
    const value = localStorage.getItem(key)
    if (value === 'en' || value === 'sv') return value
  } catch {
    /* Storage may be disabled. Keep this visit's choice in memory. */
  }
  return sessionChoice
}
function listen(fn: () => void) {
  window.addEventListener(event, fn)
  window.addEventListener('storage', fn)
  return () => {
    window.removeEventListener(event, fn)
    window.removeEventListener('storage', fn)
  }
}
export function saveFishLanguage(choice: FishLanguage) {
  sessionChoice = choice
  try {
    localStorage.setItem(key, choice)
  } catch {
    /* The in-memory preference still works. */
  }
  window.dispatchEvent(new Event(event))
}
export function useSavedFishLanguage() {
  return useSyncExternalStore(listen, saved, () => null)
}
export function useFishLanguage(): FishLanguage {
  const choice = useSavedFishLanguage()
  return choice ?? (document.documentElement.lang.toLowerCase().startsWith('sv') ? 'sv' : 'en')
}
export function registerName(species: Pick<Species, 'nameEn' | 'nameSv'>, language: FishLanguage) {
  return (language === 'sv' && species.nameSv) || species.nameEn
}
