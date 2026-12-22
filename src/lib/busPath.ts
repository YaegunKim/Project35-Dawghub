import type { LatLng } from './geo'

// How a live bus marker gets from its last GPS fix to the next one. Animating the straight
// chord between two fixes cuts every corner the bus actually turned (through buildings, across
// blocks); walking the route's own trace between them follows the road instead.

// A fix farther than this from every segment isn't treated as "on the route" (GPS drift, a
// detour, a deadhead trip) — the marker falls back to the straight chord.
const SNAP_METERS = 35
// The along-route path may be longer than the chord (it goes around corners), but not
// absurdly so — that means the projection picked the wrong pass of a route that doubles back
// on itself, and the chord is the safer guess.
const MAX_DETOUR_RATIO = 3
const MAX_DETOUR_SLACK_METERS = 150
// A segment whose ends are this close is a closed loop, so "forward" may wrap past its end.
const LOOP_CLOSE_METERS = 30

type Projection = { index: number; t: number; along: number; distance: number }

// Equirectangular meters around a reference latitude — plenty accurate over a few hundred meters.
function toMeters(ref: number) {
  const mPerDegLat = 111_320
  const mPerDegLng = 111_320 * Math.cos((ref * Math.PI) / 180)
  return (lat: number, lng: number): [number, number] => [lng * mPerDegLng, lat * mPerDegLat]
}

// Every edge the point is within SNAP_METERS of, as a candidate position along the trace. A
// route that runs the same street both ways passes a fix twice — the nearest pass alone is a
// coin flip between them, so the caller weighs all of them.
function candidates(p: [number, number], pts: [number, number][], cum: number[]): Projection[] {
  const out: Projection[] = []
  for (let i = 0; i < pts.length - 1; i++) {
    const [ax, ay] = pts[i]
    const [bx, by] = pts[i + 1]
    const dx = bx - ax
    const dy = by - ay
    const len2 = dx * dx + dy * dy
    const t = len2 === 0 ? 0 : Math.max(0, Math.min(1, ((p[0] - ax) * dx + (p[1] - ay) * dy) / len2))
    const distance = Math.hypot(ax + dx * t - p[0], ay + dy * t - p[1])
    if (distance <= SNAP_METERS) out.push({ index: i, t, along: cum[i] + (cum[i + 1] - cum[i]) * t, distance })
  }
  return out
}

// The points a marker should pass through going from `from` to `to` along one of the route's
// segments — both endpoints included as given, so the animation starts exactly where the marker
// is and ends exactly on the new fix. Null when no segment plausibly carries the bus between
// the two, in which case the caller animates the straight chord as before.
export function routePathBetween(segments: [number, number][][], from: LatLng, to: LatLng): [number, number][] | null {
  const m = toMeters(from.lat)
  const a = m(from.lat, from.lng)
  const b = m(to.lat, to.lng)
  const chord = Math.hypot(b[0] - a[0], b[1] - a[1])
  if (chord < 1) return null
  const maxLength = Math.max(chord * MAX_DETOUR_RATIO, chord + MAX_DETOUR_SLACK_METERS)

  let best: { length: number; segment: [number, number][]; start: Projection; end: Projection; wraps: boolean } | null =
    null
  for (const segment of segments) {
    if (segment.length < 2) continue
    const pts = segment.map(([lat, lng]) => m(lat, lng))
    const cum = [0]
    for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]))
    const total = cum[cum.length - 1]
    const starts = candidates(a, pts, cum)
    const ends = candidates(b, pts, cum)
    if (!starts.length || !ends.length) continue
    const first = pts[0]
    const last = pts[pts.length - 1]
    const closed = Math.hypot(first[0] - last[0], first[1] - last[1]) < LOOP_CLOSE_METERS
    for (const start of starts) {
      for (const end of ends) {
        let length = end.along - start.along
        let wraps = false
        if (length < 0) {
          if (!closed) continue
          length += total
          wraps = true
        }
        if (length > maxLength) continue
        if (!best || length < best.length) best = { length, segment, start, end, wraps }
      }
    }
  }
  if (!best) return null

  const { segment, start, end, wraps } = best
  const path: [number, number][] = [[from.lat, from.lng]]
  // vertices strictly after the start projection's edge up to the end projection's edge
  if (wraps) {
    for (let i = start.index + 1; i < segment.length; i++) path.push(segment[i])
    for (let i = 1; i <= end.index; i++) path.push(segment[i])
  } else {
    for (let i = start.index + 1; i <= end.index; i++) path.push(segment[i])
  }
  path.push([to.lat, to.lng])
  return path
}

// Cumulative lengths of a [lat, lng] path, for moving along it at constant speed.
export function pathLengths(path: [number, number][]): number[] {
  const m = toMeters(path[0][0])
  const cum = [0]
  for (let i = 1; i < path.length; i++) {
    const [x0, y0] = m(path[i - 1][0], path[i - 1][1])
    const [x1, y1] = m(path[i][0], path[i][1])
    cum.push(cum[i - 1] + Math.hypot(x1 - x0, y1 - y0))
  }
  return cum
}

// The point a fraction `f` (0..1) of the way along `path` by distance.
export function pointAlongPath(path: [number, number][], cum: number[], f: number): [number, number] {
  const total = cum[cum.length - 1]
  if (total === 0 || f <= 0) return path[0]
  if (f >= 1) return path[path.length - 1]
  const target = total * f
  let i = 1
  while (i < cum.length - 1 && cum[i] < target) i++
  const span = cum[i] - cum[i - 1]
  const t = span === 0 ? 0 : (target - cum[i - 1]) / span
  const [lat0, lng0] = path[i - 1]
  const [lat1, lng1] = path[i]
  return [lat0 + (lat1 - lat0) * t, lng0 + (lng1 - lng0) * t]
}
