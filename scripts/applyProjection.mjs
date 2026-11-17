// Adds the globe-to-Mercator projection expression and the zoom-dependent
// background transparency to public/map-styles/fiskekartan.json.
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
const LAND_RGB = [26, 46, 26] // #1a2e1a
const LAND_HEX = '#1a2e1a'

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
// Same RGB at alpha 0 avoids a dark fringe while interpolating.
bg.paint = {
  ...bg.paint,
  'background-color': [
    'interpolate',
    ['linear'],
    ['zoom'],
    PROJECTION_TRANSITION_START,
    `rgba(${LAND_RGB.join(', ')}, 0)`,
    PROJECTION_TRANSITION_END,
    LAND_HEX,
  ],
}
delete bg.paint['background-opacity']

// No root "sky" is added on purpose: when absent, MapLibre uses a fully
// transparent sky with atmosphere-blend 0, so nothing opaque is painted
// outside the globe. An explicit sky object would fall back to the spec
// defaults (sky-color #88C6FC, atmosphere-blend 0.8) for omitted keys.

writeFileSync(file, JSON.stringify(style, null, 2) + '\n', 'utf8')
console.log('projection and background transparency applied')
