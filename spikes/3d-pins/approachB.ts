// Approach B: separate Three.js canvas overlay positioned with map.project().
import * as THREE from 'three'
import type { Map as MapLibreMap } from 'maplibre-gl'
import { addLights, buildPin } from './pinScene.ts'
import type { SpikePin } from './data.ts'
import type { Approach } from './approach.ts'
import { PIN_PX, VIEW_TILT } from './approachA.ts'

export function createApproachB(map: MapLibreMap, pins: SpikePin[]): Approach {
  const container = map.getContainer()
  const canvas = document.createElement('canvas')
  Object.assign(canvas.style, { position: 'absolute', inset: '0', width: '100%', height: '100%', pointerEvents: 'none', zIndex: '2' })
  container.appendChild(canvas)
  const renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true })
  renderer.setPixelRatio(window.devicePixelRatio)
  const scene = new THREE.Scene()
  addLights(scene)
  const camera = new THREE.OrthographicCamera(0, 1, 0, -1, -1000, 1000)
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
  let enabled = false
  const stats = { drawCalls: 0, triangles: 0, frames: 0 }
  const placed: { x: number; y: number }[] = pins.map(() => ({ x: 0, y: 0 }))

  const resize = () => {
    const w = container.clientWidth, h = container.clientHeight
    renderer.setSize(w, h, false)
    Object.assign(camera, { left: 0, right: w, top: 0, bottom: -h })
    camera.updateProjectionMatrix()
  }
  resize()

  const draw = () => {
    if (!enabled) return
    const w = container.clientWidth, h = container.clientHeight
    pins.forEach((p, i) => {
      const pt = map.project([p.lng, p.lat])
      placed[i] = { x: pt.x, y: pt.y }
      wrappers[i].visible = pt.x > -80 && pt.x < w + 80 && pt.y > -80 && pt.y < h + 80
      wrappers[i].position.set(pt.x, -pt.y, 0)
    })
    renderer.render(scene, camera)
    stats.drawCalls = renderer.info.render.calls
    stats.triangles = renderer.info.render.triangles
    stats.frames++
  }
  // 'render' fires in the same animation frame in which MapLibre draws.
  map.on('render', draw)
  map.on('resize', () => { resize(); draw() })

  return {
    name: 'B (overlay canvas)',
    setEnabled(v) {
      enabled = v
      if (!v) renderer.clear()
      else draw()
    },
    isEnabled: () => enabled,
    stats: () => ({ ...stats, geometries: renderer.info.memory.geometries, textures: renderer.info.memory.textures }),
    placementErrors: () => pins.map((p, i) => {
      const ref = map.project([p.lng, p.lat])
      return Math.hypot(placed[i].x - ref.x, placed[i].y - ref.y)
    }),
    dispose() { map.off('render', draw); renderer.dispose(); canvas.remove() },
  }
}