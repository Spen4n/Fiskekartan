import './ornaments.css'

export interface CornerFlourishProps {
  /** Which corner of the parent the piece sits in. */
  corner: 'top-left' | 'top-right' | 'bottom-left' | 'bottom-right'
}

/** Decorative host for the corner image from the UI theme. */
export default function CornerFlourish({ corner }: CornerFlourishProps) {
  return (
    <svg
      className={`ornament ornament--corner ornament--${corner}`}
      aria-hidden="true"
      focusable="false"
      width="22"
      height="22"
      viewBox="0 0 22 22"
      style={{ pointerEvents: 'none' }}
    />
  )
}
