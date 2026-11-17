// Adds the globe-to-Mercator projection expression and an opaque land
// background to public/map-styles/fiskekartan.json.
//
// The background layer is the land colour in this style. It is opaque at every
// zoom so the globe is a solid sphere: the underwater CSS scene shows only
// around the globe, never through land or oceans (Checkpoint 2 redesign, P1).
// Idempotent: sets absolute values, so repeated runs give the same result.
// Run after scripts/recolorStyle.mjs (it reads the land colour from the
// background layer only when that colour is still a plain string).
// Usage: node scripts/applyProjection.mjs
import { readFileSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, resolve } from 'node:path'

// Must match PROJECTION_TRANSITION_START / PROJECTION_TRANSITION_END in
// src/config/mapConstants.ts (not imported: this is a plain .mjs script).
const PROJECTION_TRANSITION_START = 9
const PROJECTION_TRANSITION_END = 11

// Land colour; must match C.land in scripts/recolorStyle.mjs.
const LAND_HEX = '#6e9b57'

const file = resolve(dirname(fileURLToPath(import.meta.url)), '../public/map-styles/fiskekartan.json')
const style = JSON.parse(readFileSync(file, 'utf8'))

style.projection = {
  type: [
    'interpolate',
    ['linear'],
    ['zoom'],
    PROJECTION_TRANSITION_START,
    'vertical-perspective',
    PROJECTION_TRANSITION_END,
    'mercator',
  ],
}

const bg = style.layers.find((l) => l.id === 'background' && l.type === 'background')
if (!bg) throw new Error('background layer not found')
bg.paint = { ...bg.paint, 'background-color': LAND_HEX }
delete bg.paint['background-opacity']

// Subtle teal atmosphere rim on the globe, fading out before regional zooms.
// Every colour key is set explicitly so no spec default (sky-color #88C6FC)
// can paint blue; with pitch 0 the sky itself is never visible.
style.sky = {
  'sky-color': '#1b5e57',
  'horizon-color': '#8fe0cf',
  'fog-color': '#1b5e57',
  'sky-horizon-blend': 0.5,
  'horizon-fog-blend': 0.5,
  'fog-ground-blend': 0.5,
  'atmosphere-blend': ['interpolate', ['linear'], ['zoom'], 0, 0.85, 4, 0.6, 6, 0],
}

writeFileSync(file, JSON.stringify(style, null, 2) + '\n', 'utf8')
console.log('projection and opaque land background applied')
