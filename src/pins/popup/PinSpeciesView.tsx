import type { ReactNode } from 'react'

/**
 * Frame for the species page inside the same panel. The species content, including its Back
 * button, comes from the container (the existing SpeciesDetail), so this file stays free of data.
 */
export default function PinSpeciesView({ children }: { children: ReactNode }) {
  return <div className="pin-popup__species">{children}</div>
}
