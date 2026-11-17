import type { ReactNode } from 'react'
import WaveBorder from './ornaments/WaveBorder'
import CornerFlourish from './ornaments/CornerFlourish'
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
      <WaveBorder className="ornament--wave-top" />
      <CornerFlourish corner="top-left" />
      <CornerFlourish corner="top-right" />
      <nav aria-label="Main menu" className="sidebar__nav">
        {children}
      </nav>
      <CornerFlourish corner="bottom-left" />
      <CornerFlourish corner="bottom-right" />
      <WaveBorder className="ornament--wave-bottom" />
    </aside>
  )
}
