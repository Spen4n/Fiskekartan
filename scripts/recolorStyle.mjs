// Recolours public/map-styles/fiskekartan.json to the Fiskekartan palette.
// Re-runnable: rules set absolute colours, so repeated runs give the same result.
// Usage: node scripts/recolorStyle.mjs
import { readFileSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, resolve } from 'node:path'

const file = resolve(dirname(fileURLToPath(import.meta.url)), '../public/map-styles/fiskekartan.json')
const style = JSON.parse(readFileSync(file, 'utf8'))

// Strength of the Natural Earth relief on the globe (chosen by screenshot comparison).
const RELIEF_OPACITY = 0.6

// Bright, natural game-map palette (Checkpoint 2 redesign, after the dark palette
// proved unreadable). Reference: docs/design/02_world_map_karlskrona_style.png.
const C = {
  land: '#6e9b57',
  park: '#5f9450',
  parkOutline: '#4f8443',
  wood: '#3f7a3b',
  grass: '#86ad66',
  wetland: '#7fa48a',
  landuseLow: '#a9b08a',
  landuse: '#cbbf9c',
  landuseOther: '#9fbf7d',
  ice: '#eef4f6',
  sand: '#e2d3a2',
  water: '#23668a',
  river: '#2f7aa0',
  stream: '#3a82a6',
  aeroway: '#bdb9a6',
  runway: '#d8d3c4',
  pedestrian: '#d9cfb4',
  casing: '#4a3d26',
  motorway: '#f0c463',
  trunk: '#ecd28c',
  secondary: '#efe2b8',
  minor: '#f4ecd6',
  path: '#d9cfb0',
  rail: '#7d7a72',
  boundary: '#c9b98d',
  building: '#cdbf9e',
  buildingOutline: '#a99a78',
  label: '#fff8e6',
  labelWater: '#e3f4fa',
  halo: '#1d3324',
  haloWater: '#174a63',
}

// Each rule: [category, id test, { paintProperty: value | [colours in expression order] }]
// Missing paint properties are added; `null` removes a property.
const rules = [
  ['land', /^background$/, { 'background-color': C.land }],
  ['parks', /^park$/, { 'fill-color': C.park, 'fill-outline-color': C.parkOutline, 'fill-opacity': 0.6 }],
  ['parks', /^park_outline$/, { 'line-color': C.parkOutline }],
  ['landuse', /^landuse_residential$/, { 'fill-color': [C.landuseLow, C.landuse] }],
  ['parks', /^landcover_wood$/, { 'fill-color': C.wood, 'fill-opacity': 0.55 }],
  ['parks', /^landcover_grass$/, { 'fill-color': C.grass, 'fill-opacity': 0.45 }],
  ['landuse', /^landcover_ice$/, { 'fill-color': C.ice }],
  ['landuse', /^landcover_sand$/, { 'fill-color': C.sand }],
  // Liberty draws wetlands with the sprite pattern "wetland_bg_11" (pale beige tile
  // with grass tufts), which looked like stray symbols. Use a muted solid fill instead.
  ['wetland', /^landcover_wetland$/, { 'fill-pattern': null, 'fill-color': C.wetland, 'fill-opacity': 0.55 }],
  ['landuse', /^landuse_(pitch|track|cemetery|hospital|school)$/, { 'fill-color': C.landuseOther }],
  ['water', /^water$/, { 'fill-color': C.water }],
  ['rivers', /^waterway_river$/, { 'line-color': C.river }],
  ['rivers', /^waterway_(other|tunnel)$/, { 'line-color': C.stream }],
  ['landuse', /^aeroway_fill$/, { 'fill-color': C.aeroway }],
  ['roads', /^aeroway_(runway|taxiway)$/, { 'line-color': C.runway }],
  // Pedestrian areas used the sprite pattern "pedestrian_polygon"; solid fill for consistency.
  ['roads', /^road_area_pattern$/, { 'fill-pattern': null, 'fill-color': C.pedestrian }],
  ['roads', /_casing$/, { 'line-color': C.casing }],
  ['roads', /^(tunnel|road|bridge)_(motorway|motorway_link)$/, { 'line-color': [C.motorway, C.motorway] }],
  ['roads', /^(tunnel|road|bridge)_trunk_primary$/, { 'line-color': C.trunk }],
  ['roads', /^(tunnel|road|bridge)_secondary_tertiary$/, { 'line-color': C.secondary }],
  ['roads', /^(tunnel|road|bridge)_(minor|street|link|service_track)$/, { 'line-color': C.minor }],
  ['roads', /^(tunnel|road|bridge)_path_pedestrian$/, { 'line-color': C.path }],
  ['roads', /^(tunnel|road|bridge)_(major_rail|transit_rail)(_hatching)?$/, { 'line-color': C.rail }],
  ['buildings', /^building$/, { 'fill-color': C.building, 'fill-outline-color': [C.buildingOutline, C.buildingOutline] }],
  ['buildings', /^building-3d$/, { 'fill-extrusion-color': C.building }],
  ['other', /^boundary_/, { 'line-color': C.boundary }],
  ['labels', /^(waterway_line_label|water_name_point_label|water_name_line_label)$/, { 'text-color': C.labelWater, 'text-halo-color': C.haloWater }],
  ['labels', /^(poi_|highway-name-|airport$|label_)/, { 'text-color': C.label, 'text-halo-color': C.halo }],
  // Natural Earth relief: natural greens/tans on the globe, fading out before regional zooms.
  ['hillshade', /^natural_earth$/, { 'raster-opacity': ['interpolate', ['linear'], ['zoom'], 0, RELIEF_OPACITY, 4, RELIEF_OPACITY, 7, 0] }],
]
// Replace colour literals inside an existing expression in order, keeping structure.
const colourLiteral = /^(#|rgb|hsl)/i
function swapInExpr(value, colours) {
  let i = 0
  const walk = (v) => {
    if (typeof v === 'string' && colourLiteral.test(v)) return colours[Math.min(i++, colours.length - 1)]
    if (Array.isArray(v)) return v.map(walk)
    return v
  }
  return walk(value)
}

const before = JSON.parse(JSON.stringify(style))
const counts = {}
const untouched = []

for (const layer of style.layers) {
  const rule = rules.find(([, re]) => re.test(layer.id))
  if (!rule || !layer.paint) {
    if (layer.type !== 'symbol' || !/^(road_one_way|highway-shield|road_shield)/.test(layer.id)) {
      if (!rule) untouched.push(layer.id)
    }
    continue
  }
  const [cat, , props] = rule
  for (const [prop, col] of Object.entries(props)) {
    const cur = layer.paint[prop]
    if (col === null) delete layer.paint[prop]
    else if (prop === 'raster-opacity' || typeof col === 'number') layer.paint[prop] = col
    else if (cur === undefined || typeof cur === 'string') layer.paint[prop] = Array.isArray(col) ? col[0] : col
    else layer.paint[prop] = swapInExpr(cur, Array.isArray(col) ? col : [col])
  }
  counts[cat] = (counts[cat] || 0) + 1
}

// Validation against the original.
const fail = (m) => { throw new Error('Validation failed: ' + m) }
if (style.version !== 8) fail('version')
if (style.layers.length !== before.layers.length) fail('layer count')
style.layers.forEach((l, i) => {
  const b = before.layers[i]
  if (l.id !== b.id) fail('id changed ' + b.id)
  if (l.minzoom !== b.minzoom || l.maxzoom !== b.maxzoom) fail('zoom changed ' + b.id)
  if (JSON.stringify(l.filter) !== JSON.stringify(b.filter)) fail('filter changed ' + b.id)
  if (JSON.stringify(l.layout) !== JSON.stringify(b.layout)) fail('layout changed ' + b.id)
})

writeFileSync(file, JSON.stringify(style, null, 2) + '\n', 'utf8')
console.log('layers:', style.layers.length, 'symbol:', style.layers.filter((l) => l.type === 'symbol').length)
console.log('recoloured by category:', counts)
console.log('left unchanged (no rule):', untouched.join(', ') || 'none')
