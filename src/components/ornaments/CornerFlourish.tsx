import './ornaments.css'

export interface CornerFlourishProps {
  /** Which corner of the parent the piece sits in. */
  corner: 'top-left' | 'top-right' | 'bottom-left' | 'bottom-right'
}

/** Small bronze corner piece. Decorative only. */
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
    >
      <path
        d="M1 21 V1 H21 M5 21 V5 H21 M9 9 C12 9 12 13 9.5 13 C8 13 8 11 9.5 11"
        fill="none"
        stroke="#b08a4a"
        strokeWidth="1"
        strokeLinecap="round"
        opacity="0.7"
      />
      <circle cx="1" cy="1" r="1.5" fill="#d4b06a" opacity="0.8" />
    </svg>
  )
}
