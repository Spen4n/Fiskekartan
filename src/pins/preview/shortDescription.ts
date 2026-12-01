export const HOVER_SPECIES = 3
export const HOVER_DESCRIPTION_CHARS = 120

/** First ~120 characters, cut at a word where possible, with an ellipsis. */
export function shortDescription(text: string): string {
  const flat = text.replace(/\s+/g, ' ').trim()
  if (flat.length <= HOVER_DESCRIPTION_CHARS) return flat
  const cut = flat.slice(0, HOVER_DESCRIPTION_CHARS)
  const space = cut.lastIndexOf(' ')
  return (space > HOVER_DESCRIPTION_CHARS * 0.6 ? cut.slice(0, space) : cut).trimEnd() + '…'
}


