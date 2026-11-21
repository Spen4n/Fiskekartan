import type { Species } from '../supabase/backend'

/**
 * Headline name of a species in a SEARCH result row: the specific name that matched in the register
 * (`matchedName`, decided by the database): the English or Swedish name, or the alias text itself.
 * A scientific-name match, or a missing match, falls back to the normal display name (`nameEn`);
 * the scientific name is never the headline. Lists without a search keep `nameEn`.
 */
export function displayNameForSearchResult(
  result: Pick<Species, 'nameEn' | 'matchedLang' | 'matchedName'>,
): string {
  const { matchedLang, matchedName } = result
  if (!matchedLang || matchedLang === 'sci' || !matchedName) return result.nameEn
  // Aliases are stored lowercase; show the headline with a capital first letter (display only).
  return matchedName.charAt(0).toLocaleUpperCase('sv') + matchedName.slice(1)
}
