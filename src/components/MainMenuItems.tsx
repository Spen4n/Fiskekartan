import { useModeration } from '../moderation/ModerationContext'
import { tr } from '../moderation/labels'
import { useAuth } from '../auth'
import './MainMenuItems.css'

export type MainMenuItemId = 'world-map' | 'fish-compendium' | 'my-profile' | 'my-favourites' | 'options' | 'administration'

const MAIN_MENU_ITEMS: ReadonlyArray<{ id: MainMenuItemId; label: string }> = [
  { id: 'world-map', label: 'World Map' },
  { id: 'fish-compendium', label: 'Fish Compendium' },
  { id: 'my-profile', label: 'My Profile' },
  { id: 'my-favourites', label: 'My Favourites' },
  { id: 'options', label: 'Options' },
]

export interface MainMenuItemsProps {
  onSelect?: (item: MainMenuItemId) => void
  /** Items to leave out (the Map_View menu has no World Map entry). */
  exclude?: readonly MainMenuItemId[]
}

export default function MainMenuItems({ onSelect, exclude = [] }: MainMenuItemsProps) {
  const signedIn = useAuth().status === 'signed-in'
  const {access}=useModeration()
  const pending=(access?.counts?.new?.cases??0)+(access?.counts?.in_review?.cases??0)
  return (
    <ul className="main-menu-items">
      {MAIN_MENU_ITEMS.filter(({ id }) => !exclude.includes(id) && (id !== 'my-favourites' || signedIn)).map(({ id, label }) => (
        <li key={id}>
          <button
            type="button"
            data-menu-item={id}
            className="main-menu-items__button"
            aria-current={id === 'world-map' ? 'page' : undefined}
            onClick={() => onSelect?.(id)}
          >
            {label}
          </button>
        </li>
      ))}
      {signedIn && access?.role && !exclude.includes('administration') && <li><button type="button" className="main-menu-items__button" onClick={()=>onSelect?.('administration')}>
        {tr('Administration','Administration')}{access.verified && pending>0 ? ' ('+pending+')' : ''}
      </button></li>}
    </ul>
  )
}
