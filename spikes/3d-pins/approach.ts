export interface Approach {
  name: string
  setEnabled(enabled: boolean): void
  isEnabled(): boolean
  stats(): { drawCalls: number; triangles: number; frames: number; geometries: number; textures: number }
  /** Distance in CSS px between each pin anchor and map.project() of its coordinate. */
  placementErrors(): number[]
  dispose(): void
}