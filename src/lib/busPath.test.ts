import { describe, expect, it } from 'vitest'
import { pathLengths, pointAlongPath, routePathBetween } from './busPath'

// ~111 m per 0.001° of latitude; longitude a bit less at Athens' latitude.
const LAT = 33.95
const LNG = -83.37

// An L-shaped street: east 0.002°, then north 0.002°.
const corner: [number, number] = [LAT, LNG + 0.002]
const lSegment: [number, number][] = [[LAT, LNG], [LAT, LNG + 0.001], corner, [LAT + 0.001, LNG + 0.002], [LAT + 0.002, LNG + 0.002]]

describe('routePathBetween', () => {
  it('goes around the corner instead of cutting across it', () => {
    const path = routePathBetween([lSegment], { lat: LAT, lng: LNG + 0.0005 }, { lat: LAT + 0.0015, lng: LNG + 0.002 })
    expect(path).not.toBeNull()
    expect(path).toContainEqual(corner)
    expect(path![0]).toEqual([LAT, LNG + 0.0005])
    expect(path![path!.length - 1]).toEqual([LAT + 0.0015, LNG + 0.002])
  })

  it('falls back to the chord when a fix is far off every segment', () => {
    expect(routePathBetween([lSegment], { lat: LAT, lng: LNG + 0.0005 }, { lat: LAT + 0.002, lng: LNG })).toBeNull()
  })

  it('does not run a bus backwards along an open segment', () => {
    expect(routePathBetween([lSegment], { lat: LAT + 0.0015, lng: LNG + 0.002 }, { lat: LAT, lng: LNG + 0.0005 })).toBeNull()
  })

  it('wraps past the end of a closed loop', () => {
    const loop: [number, number][] = [[LAT, LNG], [LAT, LNG + 0.002], [LAT + 0.002, LNG + 0.002], [LAT + 0.002, LNG], [LAT, LNG]]
    const path = routePathBetween([loop], { lat: LAT + 0.001, lng: LNG }, { lat: LAT, lng: LNG + 0.001 })
    expect(path).not.toBeNull()
    expect(path).toContainEqual([LAT, LNG])
    expect(path).not.toContainEqual([LAT + 0.002, LNG + 0.002])
  })

  it('picks the segment that actually carries the bus', () => {
    const other: [number, number][] = [[LAT + 0.01, LNG], [LAT + 0.01, LNG + 0.002]]
    const path = routePathBetween([other, lSegment], { lat: LAT, lng: LNG + 0.0005 }, { lat: LAT + 0.0015, lng: LNG + 0.002 })
    expect(path).toContainEqual(corner)
  })
})

describe('pointAlongPath', () => {
  it('moves at constant speed by distance, not by vertex count', () => {
    const path: [number, number][] = [[LAT, LNG], [LAT, LNG + 0.0001], [LAT, LNG + 0.001]]
    const cum = pathLengths(path)
    const [, lng] = pointAlongPath(path, cum, 0.5)
    expect(lng).toBeCloseTo(LNG + 0.0005, 6)
  })
})
