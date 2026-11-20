import { describe, expect, it } from 'vitest'
import { FLOTET_V1 } from '../pin-design/defaults'
import type { PinDesign } from '../pin-design/types'
import { validatePinDesign } from '../pin-design/validatePinDesign'
import {
  addLayer, canAddLayer, canRemoveLayer, defaultDraft, designsEqual, moveLayer, removeLayer, ROTATION_VALUES,
  stepRotation, updateLayer,
} from './designEditing'

const flotet = FLOTET_V1 as PinDesign

describe('designEditing', () => {
  it('adds layers up to 3 and removes down to 1', () => {
    expect(canAddLayer(flotet)).toBe(false)
    expect(addLayer(flotet)).toBe(flotet)
    const two = removeLayer(flotet, 2)
    expect(two.shapes).toHaveLength(2)
    const one = removeLayer(two, 0)
    expect(one.shapes).toHaveLength(1)
    expect(canRemoveLayer(one)).toBe(false)
    expect(removeLayer(one, 0)).toBe(one)
    const three = addLayer(addLayer(one))
    expect(three.shapes).toHaveLength(3)
    expect(validatePinDesign(three).ok).toBe(true)
  })

  it('moves layers in the bottom-to-top order and stops at the ends', () => {
    const up = moveLayer(flotet, 0, 1)
    expect(up.shapes.map((s) => s.shape)).toEqual(['sphere', 'cone', 'cylinder'])
    expect(moveLayer(flotet, 0, -1)).toBe(flotet)
    expect(moveLayer(flotet, 2, 1)).toBe(flotet)
  })

  it('never changes its input', () => {
    const before = JSON.stringify(flotet)
    updateLayer(flotet, 0, { color: 3 })
    moveLayer(flotet, 0, 1)
    removeLayer(flotet, 1)
    expect(JSON.stringify(flotet)).toBe(before)
    expect(designsEqual(defaultDraft(), flotet)).toBe(true)
  })

  it('offers rotation only in 15 degree steps from 0 to 345 and wraps around', () => {
    expect(ROTATION_VALUES).toHaveLength(24)
    expect(ROTATION_VALUES[0]).toBe(0)
    expect(ROTATION_VALUES[23]).toBe(345)
    expect(stepRotation(345, 1)).toBe(0)
    expect(stepRotation(0, -1)).toBe(345)
    expect(stepRotation(180, 1)).toBe(195)
  })

  it('updateLayer keeps the design valid and has no Z rotation key', () => {
    const next = updateLayer(flotet, 1, { shape: 'heart', color: 47, size: 'L', rotX: 345, rotY: 15, gapAbove: 2 })
    expect(validatePinDesign(next).ok).toBe(true)
    expect(Object.keys(next.shapes[1])).not.toContain('rotZ')
  })
})
