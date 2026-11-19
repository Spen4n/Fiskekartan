import { describe, expect, it } from 'vitest'
import { PUBLICATION_NOTICE } from './publicationNotice.ts'

describe('publication notice', () => {
  it('uses the exact owner-approved text (Requirement 10.12)', () => {
    expect(PUBLICATION_NOTICE).toBe(
      'Always check local fishing regulations and restrictions before publishing a fishing spot. The absence of a marked restricted area does not guarantee that fishing or publishing is permitted.',
    )
  })
})