import WaveBorder from './ornaments/WaveBorder'
import './MenuPlaceholders.css'

/**
 * Non-interactive Trophies and News panels (Req 4 AC-5).
 * Task 10.1 (RightPanels) adds the slide animation.
 */
export default function MenuPlaceholders({ inline = false }: { inline?: boolean }) {
  return (
    <div className={inline ? 'menu-placeholders menu-placeholders--inline' : 'menu-placeholders'}>
      <div className="menu-placeholder menu-placeholder--disabled" aria-disabled="true">
        <WaveBorder className="ornament--wave-top" />
        <h2 className="menu-placeholder__title">Trophies</h2>
      </div>
      <div className="menu-placeholder menu-placeholder--disabled" aria-disabled="true">
        <WaveBorder className="ornament--wave-top" />
        <h2 className="menu-placeholder__title">News</h2>
      </div>
    </div>
  )
}
