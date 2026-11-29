import type { Action, CaseStatus, Category } from './moderationApi'

export const tr = (en: string, sv: string) => document.documentElement.lang.toLowerCase().startsWith('sv') ? sv : en

export const categories = {
  illegal: ['Illegal content', 'Olagligt innehåll'],
  privacy: ['Privacy violation', 'Integritetsintrång'],
  inappropriate: ['Inappropriate content', 'Olämpligt innehåll'],
  spam: ['Spam', 'Spam'],
  misleading: ['Misleading information', 'Vilseledande uppgifter'],
  other: ['Other', 'Annan anledning'],
} as const satisfies Record<Category, readonly [string, string]>
export const statuses = {
  new: ['New', 'Nya'], in_review: ['In review', 'Under granskning'],
  dismissed: ['Dismissed', 'Avslagna'], resolved: ['Resolved', 'Åtgärdade'],
} as const satisfies Record<CaseStatus, readonly [string, string]>
export const actions = {
  review: ['Start review', 'Påbörja granskning'], escalate: ['Escalate', 'Eskalera'], dismiss: ['Dismiss', 'Avslå'],
  delete_pin: ['Delete Pin', 'Radera pin'], delete_copies: ['Delete Pin & All Copies', 'Radera pin och samtliga kopior'],
  unlink_image: ['Remove image from this spot', 'Ta bort bilden från denna plats'],
  delete_image: ['Delete image everywhere', 'Radera bilden överallt'],
  grant_moderator: ['Grant moderator role', 'Tilldela moderatorroll'], revoke_moderator: ['Revoke moderator role', 'Återkalla moderatorroll'],
} as const satisfies Record<Action, readonly [string, string]>
export function label(pair: readonly [string, string]) { return tr(pair[0], pair[1]) }
export function errorText(error: unknown) {
  const code = error && typeof error === 'object' && 'message' in error ? error.message : ''
  switch (code) {
    case 'quota_exceeded': return tr('Too many requests. Please try again later.', 'För många försök. Försök igen senare.')
    case 'case_changed': case 'impact_changed': case 'target_unavailable': case 'confirmation_invalid':
      return tr('The case, its contents or the confirmation has changed. Review it again.', 'Ärendet, innehållet eller bekräftelsen har ändrats. Granska ärendet igen.')
    case 'permission_denied': return tr('Access denied. Check your role and authenticator.', 'Åtkomst nekad. Kontrollera din roll och tvåfaktorsinloggning.')
    case 'verified_factor_required': return tr('Check the account ID and verified authenticator.', 'Kontrollera konto-ID och att användaren har verifierat sin autentiseringsapp.')
    case 'invalid_ticket': return tr('The verification expired. Try sending again.', 'Verifieringen har gått ut. Försök skicka igen.')
    case 'secure_context_required': return tr('Open the app over HTTPS or localhost to send a guest report.', 'Öppna appen via HTTPS eller localhost för att skicka en gästrapport.')
    default: return tr('The request could not be completed. Check the connection and try again.', 'Begäran kunde inte slutföras. Kontrollera anslutningen och försök igen.')
  }
}
