import type { ExpressionSpecification, FilterSpecification } from 'maplibre-gl'

// The subclass takes precedence: OpenMapTiles groups scrub and heath under grass.
export const OPEN_TERRAIN_FILTER: FilterSpecification = [
  'in', ['get', 'class'], ['literal', ['grass', 'farmland', 'rock']],
]

export const OPEN_TERRAIN_PATTERN: ExpressionSpecification = [
  'case',
  ['in', ['get', 'subclass'], ['literal', ['scrub', 'shrubbery']]], 'relief:scrubland',
  ['in', ['get', 'subclass'], ['literal', ['heath', 'fell', 'tundra']]], 'relief:heathland',
  ['in', ['get', 'subclass'], ['literal', ['scree', 'shingle']]], 'relief:scree',
  ['==', ['get', 'class'], 'rock'], 'relief:bare-rock',
  ['==', ['get', 'class'], 'farmland'],
  ['match', ['get', 'subclass'], ['orchard', 'vineyard', 'plant_nursery'], 'relief:field-green', 'relief:field-ochre'],
  'relief:grassland',
]
