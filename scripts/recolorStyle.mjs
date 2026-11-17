// Recolours public/map-styles/fiskekartan.json to the Fiskekartan dark palette.
// Re-runnable: rules set absolute colours, so repeated runs give the same result.
// Usage: node scripts/recolorStyle.mjs
import { readFileSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, resolve } from 'node:path'

const file = resolve(dirname(fileURLToPath(import.meta.url)), '../public/map-styles/fiskekartan.json')
const style = JSON.parse(readFileSync(file, 'utf8'))

const C = {
  land: '#1a2e1a',
  park: '#1d3a20',
  wood: '#152915',
  grass: '#1e341d',
  landuse: '#1f321f',
  ice: '#2a4048',
  sand: '#3a3a2a',
  water: '#0a2a3a',
  river: '#12384a',
  stream: '#0f3445',
  casing: '#101810',
  motorway: '#7a7060',
  trunk: '#5c584c',
  secondary: '#434a44',
  minor: '#343c37',
  path: '#4a4a3e',
  rail: '#4a5252',
  boundary: '#6a7a5a',
  building: '#111a11',
  buildingOutline: '#0e150e',
  label: '#e8dfc8',
  labelWater: '#7fb3c4',
  halo: '#0a2a3a',
}

// Each rule: [category, id test, { paintProperty: colour | [colours in expression order] }]
const rules = [
  ['land', /^background$/, { 'background-color': C.land }],
  ['parks', /^park$/, { 'fill-color': C.park, 'fill-outline-color': C.park }],
  ['parks', /^park_outline$/, { 'line-color': '#24472a' }],
  ['landuse', /^landuse_residential$/, { 'fill-color': [C.landuse, C.landuse] }],
  ['parks', /^landcover_wood$/, { 'fill-color': C.wood }],
  ['parks', /^landcover_grass$/, { 'fill-color': C.grass }],
  ['landuse', /^landcover_ice$/, { 'fill-color': C.ice }],
  ['landuse', /^landcover_sand$/, { 'fill-color': C.sand }],
  ['landuse', /^landuse_(pitch|track|cemetery|hospital|school)$/, { 'fill-color': C.landuse }],
  ['water', /^water$/, { 'fill-color': C.water }],
  ['rivers', /^waterway_river$/, { 'line-color': C.river }],
  ['rivers', /^waterway_(other|tunnel)$/, { 'line-color': C.stream }],
  ['landuse', /^aeroway_fill$/, { 'fill-color': '#22352a' }],
  ['roads', /^aeroway_(runway|taxiway)$/, { 'line-color': '#4a4f4a' }],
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
  ['labels', /^(waterway_line_label|water_name_point_label|water_name_line_label)$/, { 'text-color': C.labelWater, 'text-halo-color': C.halo }],
  ['labels', /^(poi_|highway-name-|airport$|label_)/, { 'text-color': C.label, 'text-halo-color': C.halo }],
  // Hillshade: dim, keep visible at low zoom.
  ['hillshade', /^natural_earth$/, { 'raster-opacity': ['interpolate', ['exponential', 1.5], ['zoom'], 0, 0.22, 6, 0.05] }],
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
    if (!(prop in layer.paint)) continue
    const cur = layer.paint[prop]
    if (prop === 'raster-opacity') layer.paint[prop] = col
    else if (typeof cur === 'string') layer.paint[prop] = Array.isArray(col) ? col[0] : col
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
