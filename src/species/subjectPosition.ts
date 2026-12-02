import type { SpeciesIllustration } from './speciesContent'

/** Share of the frame height the subject band should fill (a little air above and below the fish). */
export const BAND_FILL = 0.92

export interface SubjectFit {
  /** Scale about the frame centre; always >= 1 (the plate is never shrunk below `contain`). */
  scale: number
  /** Vertical shift as a percentage of the frame height (positive moves the image down). */
  shiftPercent: number
}

export const NO_FIT: SubjectFit = { scale: 1, shiftPercent: 0 }

/**
 * How to fit the recorded subject band into a frame. The image box always has the frame size and is
 * drawn with `object-fit: contain` (whole plate visible); the result is a transform on top of that:
 *
 * - scale: grows the plate until the band fills BAND_FILL of the frame height, but never past the point
 *   where the plate is as wide as the frame, because bands have no horizontal bounds and the head, fins
 *   and tail must never be cut. A plate that is already width-limited therefore keeps scale 1.
 * - shift: moves the band centre to the frame centre, clamped so the plate never leaves a gap that was
 *   not already there.
 *
 * Without bounds (or without known dimensions) the result is the identity.
 */
export function subjectFit(art: SpeciesIllustration, frameAspect: number): SubjectFit {
  const { subject } = art
  if (!subject || !(art.width > 0) || !(art.height > 0) || !(frameAspect > 0) || !(subject.h > 0)) return NO_FIT
  const frameHeight = 1 / frameAspect // frame width = 1
  const plateAspect = art.width / art.height
  const containWidth = Math.min(1, frameHeight * plateAspect)
  const containHeight = containWidth / plateAspect
  const widthLimit = 1 / containWidth // plate as wide as the frame
  const bandLimit = (BAND_FILL * frameHeight) / (subject.h * containHeight)
  const scale = Math.max(1, Math.min(widthLimit, bandLimit))
  const height = containHeight * scale
  const centre = subject.y + subject.h / 2
  const wanted = (0.5 - centre) * height // image centre moves so the band centre meets the frame centre
  const room = Math.abs(frameHeight - height) / 2
  const shift = Math.min(room, Math.max(-room, wanted))
  return { scale, shiftPercent: (shift / frameHeight) * 100 }
}
