import { describe, it } from 'vitest';
import * as fc from 'fast-check';
import {
  CONTINENT_PRESETS,
  MAP_MIN_ZOOM,
  UI_PANEL_THRESHOLD,
} from './mapConstants';

describe('mapConstants properties', () => {
  // Feature: world-map-foundation, Property 3: All continent presets stay within globe zoom range
  // Validates: Requirement 2 AC-6
  it('every continent preset zoom is within [MAP_MIN_ZOOM, UI_PANEL_THRESHOLD]', () => {
    fc.assert(
      fc.property(fc.constantFrom(...CONTINENT_PRESETS), (preset) => {
        return preset.zoom >= MAP_MIN_ZOOM && preset.zoom <= UI_PANEL_THRESHOLD;
      }),
    );
  });
});
