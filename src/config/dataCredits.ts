/** Data sources credited in the app (shown in the data credits / about view). */
export interface DataCredit {
  name: string
  usedFor: string
  url: string
  licence: string
  licenceUrl: string
}

export const DATA_CREDITS: readonly DataCredit[] = [
  {
    name: 'GBIF Backbone Taxonomy (GBIF Secretariat)',
    usedFor: 'Scientific names of fish species',
    url: 'https://doi.org/10.15468/39omei',
    licence: 'CC BY 4.0',
    licenceUrl: 'https://creativecommons.org/licenses/by/4.0/',
  },
]