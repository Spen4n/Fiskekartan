import { describe, expect, it } from 'vitest'
import fc from 'fast-check'
import { MercatorCoordinate, type Map as MapLibreMap } from 'maplibre-gl'
import { gridDimensions, longitudeNear, viewportCells } from './mapGrid'

function camera(w: number, h: number, west: number, zoom = 7, bearing = 0) {
  const scale = 0.01 / 2 ** (zoom - 7)
  const angle = bearing * Math.PI / 180
  return {
    getContainer: () => ({ clientWidth: w, clientHeight: h }),
    getCenter: () => ({ lng: west + w * scale / 2, lat: 52 }),
    unproject: ([x,y]: [number,number]) => ({ lng: ((west + (x*Math.cos(angle)-y*Math.sin(angle))*scale + 540) % 360) - 180,
      lat: 52 - (x*Math.sin(angle)+y*Math.cos(angle))*scale }),
  } as unknown as MapLibreMap
}

describe('geographic screen cells', () => {
  it.each([[1920,1080,5,4],[390,844,4,5],[3400,700,10,2],[600,3200,2,10]])(
    'adapts a %d × %d viewport', (w,h,columns,rows) => expect(gridDimensions(w,h)).toEqual({ columns,rows }))
  it('partitions arbitrary viewports into exactly 20 cells with shared borders', () => {
    fc.assert(fc.property(fc.integer({min:200,max:3000}),fc.integer({min:200,max:2000}),(w,h) => {
      const grid = viewportCells(camera(w,h,4))
      const {columns,rows} = gridDimensions(w,h)
      expect(grid).toHaveLength(20)
      expect(columns*rows).toBe(20)
      for (let i=0; i<20; i++) {
        if ((i+1)%columns) expect(grid[i][1]).toBe(grid[i+1][0])
        if (i+columns<20) expect(grid[i][3]).toBe(grid[i+columns][0])
      }
    }),{numRuns:40})
  })
  it('reduces the represented area with zoom and follows rotation', () => {
    const broad = viewportCells(camera(900,600,8)), close = viewportCells(camera(900,600,8,10))
    expect((broad[0][1][0]-broad[0][0][0])/(close[0][1][0]-close[0][0][0])).toBeCloseTo(8)
    const rotated = viewportCells(camera(900,600,8,9,30))
    expect(rotated[0][0][1]).not.toBe(rotated[0][1][1])
  })
  it('keeps both sides of the dateline in a narrow polygon and supports other world copies', () => {
    const grid = viewportCells(camera(900,600,178))
    for (const cell of grid) expect(Math.max(...cell.map(p=>p[0])) - Math.min(...cell.map(p=>p[0]))).toBeLessThan(3)
    expect(longitudeNear(-179,181)).toBe(181)
    const otherWorld = viewportCells(camera(900,600,538))
    grid.forEach((cell,i) => cell.forEach((point,j) => {
      expect(otherWorld[i][j][0]).toBeCloseTo(point[0],10)
      expect(otherWorld[i][j][1]).toEqual(point[1])
    }))
  })
  it('skips a hidden or zero-sized map', () => expect(viewportCells(camera(0,600,0))).toEqual([]))
})

it('matches MapLibre Mercator northing at the equator and high latitudes', () => {
  const map = camera(1200, 800, 176)
  for (const latitude of [-82, -34.125, 0, 79]) {
    map.unproject = () => ({lng: 176, lat: latitude}) as ReturnType<MapLibreMap['unproject']>
    const actual = viewportCells(map)[0][0][1]
    expect(actual).toBeCloseTo((0.5 - MercatorCoordinate.fromLngLat([176,latitude]).y) * 360, 10)
  }
})

it('centres the FL4 test cell on the independently projected fixture at southern and northern latitudes', () => {
  for (const lat of [-75, -34.125, 0, 62]) {
    const mercator = (0.5 - MercatorCoordinate.fromLngLat([-124.375,lat]).y) * 360
    const y = Math.log(Math.tan(Math.PI/4 + lat*Math.PI/360)) * 180/Math.PI
    expect(y).toBeCloseTo(mercator, 10)
    expect(mercator - (y-0.005)).toBeCloseTo(0.005, 10)
    expect((y+0.005) - mercator).toBeCloseTo(0.005, 10)
    if (lat === -34.125) expect(y).toBeCloseTo(-36.3422327781, 9)
  }
})
