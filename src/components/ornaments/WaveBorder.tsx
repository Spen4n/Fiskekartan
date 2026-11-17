import { useId } from 'react'
import './ornaments.css'

export interface WaveBorderProps {
  className?: string
}

/** Thin repeating running-wave band in restrained bronze. Decorative only. */
export default function WaveBorder({ className }: WaveBorderProps) {
  const patternId = useId()
  return (
    <svg
      className={`ornament ornament--wave${className ? ` ${className}` : ''}`}
      aria-hidden="true"
      focusable="false"
      width="100%"
      height="12"
      style={{ pointerEvents: 'none' }}
    >
      <defs>
        <pattern id={patternId} width="24" height="12" patternUnits="userSpaceOnUse">
          <path
            d="M0 9 C4 9 4 3 8 3 C11 3 11 7 8.5 7 C7 7 7 5 8.5 5 M8 9 C12 9 12 3 16 3 C19 3 19 7 16.5 7 C15 7 15 5 16.5 5 M16 9 L24 9"
            fill="none"
            stroke="#b08a4a"
            strokeWidth="1"
            strokeLinecap="round"
          />
        </pattern>
      </defs>
      <rect width="100%" height="12" fill={`url(#${patternId})`} opacity="0.55" />
    </svg>
  )
}
