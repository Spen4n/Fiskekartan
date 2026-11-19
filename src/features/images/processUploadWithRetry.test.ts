import fc from 'fast-check'
import { describe, expect, it } from 'vitest'
import { type InvokeResponse, MAX_WAIT_SECONDS, processUploadWithRetry } from './processUploadWithRetry.ts'

type Step = InvokeResponse | 'throw'

function harness(steps: Step[]) {
  const calls: string[] = []
  const sleeps: number[] = []
  return {
    calls,
    sleeps,
    deps: {
      invoke: (id: string) => {
        calls.push(id)
        const step = steps[calls.length - 1] ?? { status: 503, body: { error: 'processing_failed_transient' } }
        return step === 'throw' ? Promise.reject(new Error('network')) : Promise.resolve(step)
      },
      sleep: (ms: number) => {
        sleeps.push(ms)
        return Promise.resolve()
      },
    },
  }
}

const ACTIVE: InvokeResponse = { status: 200, body: { status: 'active' } }
const WORKER_LIMIT: InvokeResponse = { status: 546, body: {} }
const IN_PROGRESS = (s: number): InvokeResponse => ({ status: 409, body: { error: 'processing_in_progress', retry_after_seconds: s } })

describe('processUploadWithRetry', () => {
  it('succeeds on the first try with one invocation', async () => {
    const h = harness([ACTIVE])
    expect(await processUploadWithRetry('img', h.deps)).toEqual({ ok: true })
    expect(h.calls).toHaveLength(1)
  })

  it('retries once after 546 and then succeeds', async () => {
    const h = harness([WORKER_LIMIT, ACTIVE])
    expect(await processUploadWithRetry('img', h.deps)).toEqual({ ok: true })
    expect(h.calls).toHaveLength(2)
  })

  it('retries once after a thrown network error', async () => {
    const h = harness(['throw', ACTIVE])
    expect(await processUploadWithRetry('img', h.deps)).toEqual({ ok: true })
    expect(h.calls).toHaveLength(2)
  })

  it('gives a final error after two transient failures with exactly two invocations', async () => {
    const h = harness([WORKER_LIMIT, { status: 503, body: { error: 'processing_failed_transient' } }, ACTIVE])
    const result = await processUploadWithRetry('img', h.deps)
    expect(result).toEqual({ ok: false, code: 'processing_failed_transient', userMessage: 'The photo could not be processed. Please try again.' })
    expect(h.calls).toHaveLength(2)
  })

  it('waits retry_after_seconds on 409, then retries once', async () => {
    const h = harness([IN_PROGRESS(42), ACTIVE])
    expect(await processUploadWithRetry('img', h.deps)).toEqual({ ok: true })
    expect(h.sleeps).toEqual([42_000])
    expect(h.calls).toHaveLength(2)
  })

  it('caps the wait at 180 seconds', async () => {
    const h = harness([IN_PROGRESS(9999), ACTIVE])
    await processUploadWithRetry('img', h.deps)
    expect(h.sleeps).toEqual([MAX_WAIT_SECONDS * 1000])
  })

  it('does not retry a second 409', async () => {
    const h = harness([IN_PROGRESS(1), IN_PROGRESS(1), ACTIVE])
    const result = await processUploadWithRetry('img', h.deps)
    expect(result).toMatchObject({ ok: false, code: 'processing_in_progress' })
    expect(h.calls).toHaveLength(2)
  })

  it.each([
    ['image_too_large', 422, 'too large'],
    ['image_invalid', 422, 'not a valid image'],
    ['not_owner', 403, 'own pins'],
    ['image_removed', 410, 'removed'],
  ])('never retries permanent error %s', async (code, status, text) => {
    const h = harness([{ status, body: { error: code } }, ACTIVE])
    const result = await processUploadWithRetry('img', h.deps)
    expect(result).toMatchObject({ ok: false, code })
    expect(result.ok === false && result.userMessage).toContain(text)
    expect(h.calls).toHaveLength(1)
    expect(h.sleeps).toHaveLength(0)
  })

  it('treats already-active 200 on the retry as success', async () => {
    const h = harness(['throw', { status: 200, body: { status: 'active', image_id: 'img' } }])
    expect(await processUploadWithRetry('img', h.deps)).toEqual({ ok: true })
  })

  it('stops after a permanent error on the retry', async () => {
    const h = harness([WORKER_LIMIT, { status: 422, body: { error: 'image_invalid' } }])
    expect(await processUploadWithRetry('img', h.deps)).toMatchObject({ ok: false, code: 'image_invalid' })
    expect(h.calls).toHaveLength(2)
  })

  // Feature: accounts-and-pins, client side of Property 43 (retry policy)
  // **Validates: Requirements 17.23, 17.24, 17.26**
  it('property: at most two invocations, and a permanent first answer is never retried', async () => {
    const step: fc.Arbitrary<Step> = fc.oneof(
      fc.constant<Step>('throw'),
      fc.constant<Step>(ACTIVE),
      fc.constant<Step>(WORKER_LIMIT),
      fc.integer({ min: 500, max: 599 }).map<Step>((status) => ({ status, body: {} })),
      fc.constantFrom('image_too_large', 'image_invalid', 'not_owner', 'image_removed', 'upload_missing')
        .chain((code) => fc.integer({ min: 400, max: 451 }).filter((s) => s !== 409).map<Step>((status) => ({ status, body: { error: code } }))),
      fc.integer({ min: -5, max: 100_000 }).map<Step>((s) => IN_PROGRESS(s)),
    )
    await fc.assert(
      fc.asyncProperty(fc.array(step, { maxLength: 6 }), async (steps) => {
        const h = harness(steps)
        const result = await processUploadWithRetry('img', h.deps)
        expect(h.calls.length).toBeLessThanOrEqual(2)
        expect(h.sleeps.length).toBeLessThanOrEqual(1)
        expect(h.sleeps.every((ms) => ms >= 0 && ms <= MAX_WAIT_SECONDS * 1000)).toBe(true)
        const first = steps[0]
        if (first !== undefined && first !== 'throw' && first.status >= 400 && first.status < 500 && first.status !== 409) {
          expect(h.calls).toHaveLength(1)
          expect(result.ok).toBe(false)
        }
      }),
    )
  })
})
