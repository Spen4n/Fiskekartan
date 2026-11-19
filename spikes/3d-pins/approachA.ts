// Approach A: MapLibre custom layer, Three.js in the shared WebGL context.
// PV-4: MapLibre 6 passes args.defaultProjectionData.mainMatrix (mercator 0..1
// world -> clip) to render(); it replaces the removed map.transform.
// (args.modelViewProjectionMatrix is not in MercatorCoordinate units.)
//
// Finding: drawing the pins in the map's 3D world space with that matrix fails
// at pitch 0. A pin that leans towards the viewer extends below the ground
// plane and is clipped, and lifting it above the plane makes the perspective
// camera shift it radially (about 10 px at the screen edge for a 40 px pin).
// So the anchor is projected with mainMatrix and the pin is drawn with an
// orthographic camera in screen space, still inside the custom layer.
import * as THREE from 'three'
import { MercatorCoordinate, type CustomLayerInterface, type Map as MapLibreMap } from 'maplibre-gl'
import { addLights, buildPin } from './pinScene.ts'
import type { SpikePin } from './data.ts'
import type { Approach } from './approach.ts'

export const PIN_PX = 16 // screen pixels per pin unit (a 3-shape pin is about 40 px tall)
export const VIEW_TILT = -0.45 // radians: the top leans away so the viewer sees it

export function createApproachA(map: MapLibreMap, pins: SpikePin[]): Approach {
  const scene = new THREE.Scene()
  addLights(scene)
  const camera = new THREE.OrthographicCamera(0, 1, 0, -1, -1000, 1000)
  const anchors = pins.map((p) => MercatorCoordinate.fromLngLat([p.lng, p.lat], 0))
  const wrappers = pins.map((p) => {
    const wrapper = new THREE.Group()
    wrapper.scale.setScalar(PIN_PX)
    const tilt = new THREE.Group()
    tilt.rotation.x = VIEW_TILT
    tilt.add(buildPin(p.design, { padlock: p.padlock, flame: p.flame }))
    wrapper.add(tilt)
    scene.add(wrapper)
    return wrapper
  })
  let renderer: THREE.WebGLRenderer | null = null
  let enabled = false
  const placed = pins.map(() => ({ x: 0, y: 0 }))
  const stats = { drawCalls: 0, triangles: 0, frames: 0 }
  const m = new THREE.Matrix4()
  const v = new THREE.Vector4()

  const layer: CustomLayerInterface = {
    id: 's1-pins-a',
    type: 'custom',
    renderingMode: '3d',
    onAdd(mp, gl) {
      renderer = new THREE.WebGLRenderer({ canvas: mp.getCanvas(), context: gl as WebGL2RenderingContext, antialias: true })
      renderer.autoClear = false
      // Never call setPixelRatio/setSize here: they resize MapLibre's canvas.
    },
    render(gl, args) {
      if (!enabled || !renderer) return
      const canvas = map.getCanvas()
      const w = canvas.clientWidth, h = canvas.clientHeight
      m.fromArray(Array.from(args.defaultProjectionData.mainMatrix as ArrayLike<number>))
      anchors.forEach((a, i) => {
        v.set(a.x, a.y, 0, 1).applyMatrix4(m)
        const x = ((v.x / v.w + 1) / 2) * w, y = ((1 - v.y / v.w) / 2) * h
        placed[i] = { x, y }
        wrappers[i].visible = x > -80 && x < w + 80 && y > -80 && y < h + 80
        wrappers[i].position.set(x, -y, 0)
      })
      Object.assign(camera, { left: 0, right: w, top: 0, bottom: -h })
      camera.updateProjectionMatrix()
      renderer.resetState()
      renderer.setViewport(0, 0, gl.drawingBufferWidth, gl.drawingBufferHeight)
      renderer.clearDepth()
      renderer.render(scene, camera)
      // Give MapLibre back the state it expects (it caches GL state).
      renderer.resetState()
      gl.viewport(0, 0, gl.drawingBufferWidth, gl.drawingBufferHeight)
      stats.drawCalls = renderer.info.render.calls
      stats.triangles = renderer.info.render.triangles
      stats.frames++
    },
  }
  map.addLayer(layer)

  return {
    name: 'A (custom layer)',
    setEnabled(value) { enabled = value; map.triggerRepaint() },
    isEnabled: () => enabled,
    stats: () => ({ ...stats, geometries: renderer?.info.memory.geometries ?? 0, textures: renderer?.info.memory.textures ?? 0 }),
    placementErrors: () => pins.map((p, i) => {
      const ref = map.project([p.lng, p.lat])
      return Math.hypot(placed[i].x - ref.x, placed[i].y - ref.y)
    }),
    dispose() { map.removeLayer(layer.id) },
  }
}