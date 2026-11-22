import './ornaments.css'

export interface WaveBorderProps {
  className?: string
}

/** Decorative host for the repeating wave image from the UI theme. */
export default function WaveBorder({ className }: WaveBorderProps) {
  return (
    <svg
      className={`ornament ornament--wave${className ? ` ${className}` : ''}`}
      aria-hidden="true"
      focusable="false"
      width="100%"
      height="12"
      style={{ pointerEvents: 'none' }}
    />
  )
}
