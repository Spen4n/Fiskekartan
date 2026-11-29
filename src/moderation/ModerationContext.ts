import { createContext, useContext } from 'react'
import type { Access, ModerationApi } from './moderationApi'

interface State { api: ModerationApi | null; access: Access | null; refresh(): void }
export const ModerationContext = createContext<State>({ api: null, access: null, refresh: () => { } })
export const useModeration = () => useContext(ModerationContext)
