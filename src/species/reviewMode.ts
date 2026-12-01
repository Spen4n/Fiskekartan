declare const __FISKEKARTAN_MENU_REVIEW__: boolean

/**
 * The single decision for the local editorial review mode. The dedicated loopback launcher
 * (`npm run dev:compendium`) enables the define only for its Vite dev server; builds and tests have it off.
 */
export function isReviewMode(): boolean {
  return Boolean(import.meta.env.DEV && __FISKEKARTAN_MENU_REVIEW__)
}
