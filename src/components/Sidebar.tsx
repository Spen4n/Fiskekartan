import type { ReactNode } from 'react'
import WaveBorder from './ornaments/WaveBorder'
import './Sidebar.css'

export interface SidebarProps {
  mapView: boolean
  reducedMotion: boolean
  children?: ReactNode
}

export default function Sidebar({ mapView, reducedMotion, children }: SidebarProps) {
  return (
    <aside
      className="sidebar"
      data-map-view={mapView ? 'true' : 'false'}
      data-reduced-motion={reducedMotion ? 'true' : 'false'}
      aria-hidden={mapView ? true : undefined}
      inert={mapView}
    >
      <div className="sidebar__brand">
        <img src={`${import.meta.env.BASE_URL}favicon.svg`} width="64" height="64" alt="" />
        <span>Fiskekartan</span>
        <WaveBorder className="sidebar__brand-wave" />
      </div>
      <nav aria-label="Main menu" className="sidebar__nav">
        {children}
      </nav>
    </aside>
  )
}
