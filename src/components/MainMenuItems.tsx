import './MainMenuItems.css'

export type MainMenuItemId = 'world-map' | 'fish-compendium' | 'my-profile' | 'options'

const MAIN_MENU_ITEMS: ReadonlyArray<{ id: MainMenuItemId; label: string }> = [
  { id: 'world-map', label: 'World Map' },
  { id: 'fish-compendium', label: 'Fish Compendium' },
  { id: 'my-profile', label: 'My Profile' },
  { id: 'options', label: 'Options' },
]

export interface MainMenuItemsProps {
  onSelect?: (item: MainMenuItemId) => void
  /** Items to leave out (the Map_View menu has no World Map entry). */
  exclude?: readonly MainMenuItemId[]
}

export default function MainMenuItems({ onSelect, exclude = [] }: MainMenuItemsProps) {
  return (
    <ul className="main-menu-items">
      {MAIN_MENU_ITEMS.filter(({ id }) => !exclude.includes(id)).map(({ id, label }) => (
        <li key={id}>
          <button
            type="button"
            className="main-menu-items__button"
            aria-current={id === 'world-map' ? 'page' : undefined}
            onClick={() => onSelect?.(id)}
          >
            {label}
          </button>
        </li>
      ))}
    </ul>
  )
}
