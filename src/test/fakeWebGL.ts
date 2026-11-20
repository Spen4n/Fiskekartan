import { vi } from 'vitest'

/**
 * jsdom has no WebGL. Tests that use the pin renderer mock three's WebGLRenderer with this:
 *
 *   vi.mock('three', async (importOriginal) => (await import('../../test/fakeWebGL')).withFakeWebGL(await importOriginal()))
 */
export const fakeWebGL = {
  /** Make the next `new WebGLRenderer()` throw (a context failure). */
  throwOnConstruct: null as Error | null,
  instances: [] as FakeWebGLRenderer[],
}

export class FakeWebGLRenderer {
  setPixelRatio = vi.fn()
  setSize = vi.fn()
  setClearColor = vi.fn()
  render = vi.fn()
  clear = vi.fn()
  dispose = vi.fn()
  forceContextLoss = vi.fn()
  parameters: { canvas: HTMLCanvasElement }
  constructor(parameters: { canvas: HTMLCanvasElement }) {
    this.parameters = parameters
    if (fakeWebGL.throwOnConstruct) {
      const error = fakeWebGL.throwOnConstruct
      fakeWebGL.throwOnConstruct = null
      throw error
    }
    fakeWebGL.instances.push(this)
  }
}

export function resetFakeWebGL(): void {
  fakeWebGL.throwOnConstruct = null
  fakeWebGL.instances = []
}

export function withFakeWebGL<T extends object>(actual: T): T {
  return { ...actual, WebGLRenderer: FakeWebGLRenderer }
}
