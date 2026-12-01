import type { SpeciesIllustration } from './speciesContent'

/**
 * Vertical `object-position` (percent) that centres the recorded subject in the frame. The image is
 * always fitted with `object-fit: contain`, so the whole plate (and the fish) stays visible; this only
 * decides where the leftover space goes. Without bounds the image is centred.
 */
export function subjectPosition(art: SpeciesIllustration, frameAspect: number): number {
  const { subject } = art
  if (!subject || !(art.width > 0) || !(art.height > 0)) return 50
  // Image height when its width fills the frame (frame width = 1), in frame-width units.
  const imageHeight = art.height / art.width
  const frameHeight = 1 / frameAspect
  const free = frameHeight - imageHeight
  if (free <= 0) return 50 // the plate is taller than the frame: contain fits by height, nothing to shift
  const centre = subject.y + subject.h / 2
  const top = frameHeight / 2 - centre * imageHeight
  return Math.min(100, Math.max(0, (top / free) * 100))
}
