import { faXmark } from '@fortawesome/free-solid-svg-icons'
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome'
import { useQuery } from '@tanstack/react-query'
import { Map as MaplibreMap, NavigationControl, type GeoJSONSource, type MapLayerMouseEvent } from 'maplibre-gl'
import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { brand, category } from '../../design-system/colors'
import { IconButton } from '../../design-system/IconButton/IconButton'
import { routePathBetween } from '../../lib/busPath'
import { fetchUgaBuses, fetchUgaRoutesAndStops, locateBusOnRoute, type PassioBus, type PassioRoute } from '../../lib/passio'
import { BASEMAP_STYLE_URL, hideBasemapBusStops } from './basemap'
import { S } from './MapView3D.style'

// The 3D view of the map: the same OpenFreeMap basemap as the 2D map, tilted, with its building
// footprints extruded as opaque blocks, the visible bus routes and stops draped on the ground,
// and every live bus as a small extruded bus body (route-coloured body, glass band, roof) that
// buildings hide as it passes behind them. Shown instead of the Leaflet map while the 2D/3D
// toggle is on 3D; the rest of the map's features (directions, popups, the other layers) stay
// 2D-only.

// Center + zoom in Leaflet's terms (256 px tiles), so MapPage can hand them back and forth.
export type MapViewState = { lat: number; lng: number; zoom: number }

type Props = {
  initialView: MapViewState
  onViewChange: (view: MapViewState) => void
  // The 2D bus layer's own visibility rule (hide-all / favourites / disabled / operating-only),
  // so both views show the same routes.
  showRoute: (routeName: string, runningRoutes: Set<string>) => boolean
}

// Same cadence as the 2D map's live layer (MapPage's BUS_POLL_INTERVAL_MS).
const BUS_POLL_INTERVAL_MS = 8000
// A gap this long between polls (a backgrounded tab) snaps buses instead of racing them.
const STALE_JUMP_MS = BUS_POLL_INTERVAL_MS * 2
// MapLibre counts zoom in 512 px tiles, Leaflet in 256 px: the same view is one level lower.
const LEAFLET_ZOOM_OFFSET = 1
const PITCH = 45
// Below this zoom a real-size bus is a few pixels — draw dots instead of bodies.
const EXTRUSION_MIN_ZOOM = 14.5
// Updating the bus source re-tiles it in a worker; ~30 fps is smooth and cheap.
const FRAME_MS = 33

const BUS_LENGTH_M = 12
const BUS_HALF_WIDTH_M = 1.3

type Track = {
  bus: PassioBus
  // [lat, lng] points the bus moves through over this poll interval, and the distance to each
  points: [number, number][]
  cumulative: number[]
  start: number
  duration: number
  // radians clockwise from north
  heading: number
}

const METERS_PER_DEG_LAT = 111_320

function metersBetween(a: [number, number], b: [number, number]) {
  const mPerDegLng = METERS_PER_DEG_LAT * Math.cos((a[0] * Math.PI) / 180)
  return Math.hypot((b[0] - a[0]) * METERS_PER_DEG_LAT, (b[1] - a[1]) * mPerDegLng)
}

function bearing(a: [number, number], b: [number, number]) {
  const mPerDegLng = METERS_PER_DEG_LAT * Math.cos((a[0] * Math.PI) / 180)
  return Math.atan2((b[1] - a[1]) * mPerDegLng, (b[0] - a[0]) * METERS_PER_DEG_LAT)
}

function makeTrack(bus: PassioBus, points: [number, number][], start: number, duration: number, heading: number): Track {
  const cumulative = [0]
  for (let i = 1; i < points.length; i++) cumulative.push(cumulative[i - 1] + metersBetween(points[i - 1], points[i]))
  return { bus, points, cumulative, start, duration, heading }
}

// Where a track's bus is at `now`, and which way it faces.
function positionOf(track: Track, now: number): { at: [number, number]; heading: number } {
  const { points, cumulative } = track
  const total = cumulative[cumulative.length - 1]
  if (points.length < 2 || total < 0.5) return { at: points[points.length - 1], heading: track.heading }
  const k = track.duration > 0 ? Math.min(1, Math.max(0, (now - track.start) / track.duration)) : 1
  const along = total * k
  let i = 1
  while (i < cumulative.length - 1 && cumulative[i] < along) i++
  const a = points[i - 1]
  const b = points[i]
  const span = cumulative[i] - cumulative[i - 1]
  const t = span > 0 ? (along - cumulative[i - 1]) / span : 1
  return { at: [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t], heading: span > 0.5 ? bearing(a, b) : track.heading }
}

// A rectangle in the bus's own frame (metres: x right, y forward) → a GeoJSON ring.
function busRect(at: [number, number], heading: number, back: number, front: number, halfWidth: number): [number, number][] {
  const mPerDegLng = METERS_PER_DEG_LAT * Math.cos((at[0] * Math.PI) / 180)
  const sin = Math.sin(heading)
  const cos = Math.cos(heading)
  const corner = (x: number, y: number): [number, number] => {
    // forward = (east sin, north cos), right = (east cos, north -sin)
    const east = y * sin + x * cos
    const north = y * cos - x * sin
    return [at[1] + east / mPerDegLng, at[0] + north / METERS_PER_DEG_LAT]
  }
  const ring = [corner(-halfWidth, back), corner(halfWidth, back), corner(halfWidth, front), corner(-halfWidth, front)]
  return [...ring, ring[0]]
}

// A bus as stacked extrusions: route-coloured lower body, glass band, route-coloured upper band,
// an inset roof with a rooftop AC unit. `scale` enlarges buses at mid zooms, where a real-size
// bus would be a speck.
function busParts(id: string, color: string, at: [number, number], heading: number, scale: number, selected: boolean) {
  const half = (BUS_LENGTH_M / 2) * scale
  const w = BUS_HALF_WIDTH_M * scale
  const body = selected ? brighten(color) : color
  const part = (ring: [number, number][], base: number, height: number, partColor: string) => ({
    type: 'Feature' as const,
    properties: { id, color: partColor, base: base * scale, height: height * scale },
    geometry: { type: 'Polygon' as const, coordinates: [ring] },
  })
  return [
    part(busRect(at, heading, -half, half, w), 0.35, 1.25, body),
    part(busRect(at, heading, -half + 0.05 * scale, half - 0.05 * scale, w - 0.05 * scale), 1.25, 2.3, category.bus3d.glass),
    part(busRect(at, heading, -half, half, w), 2.3, 2.7, body),
    // the roof stops short of the front, so the windscreen glass shows which way the bus faces
    part(busRect(at, heading, -half + 0.3 * scale, half - 0.9 * scale, w - 0.15 * scale), 2.7, 2.95, category.bus3d.roof),
    part(busRect(at, heading, -half * 0.55, -half * 0.05, w * 0.6), 2.95, 3.25, category.bus3d.roof),
  ]
}

function brighten(hex: string) {
  const v = Number.parseInt(hex.replace('#', ''), 16)
  if (!Number.isFinite(v)) return hex
  const mix = (c: number) => Math.round(c + (255 - c) * 0.35)
  return `rgb(${mix((v >> 16) & 255)}, ${mix((v >> 8) & 255)}, ${mix(v & 255)})`
}

const EMPTY = { type: 'FeatureCollection' as const, features: [] }

export function MapView3D({ initialView, onViewChange, showRoute }: Props) {
  const { t } = useTranslation()
  const containerRef = useRef<HTMLDivElement>(null)
  const mapRef = useRef<MaplibreMap | null>(null)
  const [mapReady, setMapReady] = useState(false)
  const tracksRef = useRef(new Map<string, Track>())
  const [buses, setBuses] = useState<PassioBus[]>([])
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const selectedIdRef = useRef<string | null>(null)
  selectedIdRef.current = selectedId
  const onViewChangeRef = useRef(onViewChange)
  onViewChangeRef.current = onViewChange

  // Same key as MapPage's own fetch, so the routes it already loaded are reused.
  const { data: routeData } = useQuery({ queryKey: ['ugaRoutesAndStops'], queryFn: fetchUgaRoutesAndStops })
  const routes = routeData?.routes ?? []
  const runningRoutes = new Set(buses.map((bus) => bus.route))
  const visibleRoutes = routes.filter((route) => showRoute(route.name, runningRoutes))
  const visibleKey = visibleRoutes.map((route) => route.name).join('|')
  const visibleRef = useRef(new Set<string>())
  visibleRef.current = new Set(visibleRoutes.map((route) => route.name))

  // --- the map itself
  useEffect(() => {
    if (!containerRef.current) return
    const map = new MaplibreMap({
      container: containerRef.current,
      style: BASEMAP_STYLE_URL,
      center: [initialView.lng, initialView.lat],
      zoom: initialView.zoom - LEAFLET_ZOOM_OFFSET,
      pitch: PITCH,
      bearing: -20,
      maxPitch: 75,
      attributionControl: { compact: true },
    })
    mapRef.current = map
    // Top-left: the bottom edge is under MapPage's bus dock, the right edge under its buttons.
    // The compass also tilts (drag it up/down) and resets the view when tapped.
    map.addControl(new NavigationControl({ visualizePitch: true }), 'top-left')

    map.once('load', () => {
      hideBasemapBusStops(map)
      // Opaque buildings: the style draws them at 80% opacity, through which buses behind would
      // show as ghosts instead of being hidden.
      if (map.getLayer('building-3d')) {
        map.setPaintProperty('building-3d', 'fill-extrusion-opacity', 1)
        map.setPaintProperty('building-3d', 'fill-extrusion-color', category.building3d)
      }
      // Routes and stops lie on the ground, under the buildings; buses go above them in the
      // layer order but share the 3D depth buffer, so a building in front still hides a bus.
      const beneath = map.getLayer('building-3d') ? 'building-3d' : undefined
      map.addSource('routes-3d', { type: 'geojson', data: EMPTY })
      map.addLayer(
        {
          id: 'routes-3d',
          type: 'line',
          source: 'routes-3d',
          layout: { 'line-join': 'round', 'line-cap': 'round' },
          paint: {
            'line-color': ['get', 'color'],
            'line-width': ['interpolate', ['linear'], ['zoom'], 13, 2, 17, 6],
            'line-opacity': 0.85,
          },
        },
        beneath,
      )
      map.addSource('stops-3d', { type: 'geojson', data: EMPTY })
      map.addLayer(
        {
          id: 'stops-3d',
          type: 'circle',
          source: 'stops-3d',
          minzoom: 14,
          paint: {
            'circle-color': ['get', 'color'],
            'circle-radius': ['interpolate', ['linear'], ['zoom'], 14, 3, 18, 7],
            'circle-stroke-color': brand.white,
            'circle-stroke-width': 2,
            'circle-pitch-alignment': 'map',
          },
        },
        beneath,
      )
      map.addSource('buses-3d', { type: 'geojson', data: EMPTY })
      map.addLayer({
        id: 'buses-3d',
        type: 'fill-extrusion',
        source: 'buses-3d',
        minzoom: EXTRUSION_MIN_ZOOM,
        paint: {
          'fill-extrusion-color': ['get', 'color'],
          'fill-extrusion-base': ['get', 'base'],
          'fill-extrusion-height': ['get', 'height'],
          'fill-extrusion-opacity': 1,
        },
      })
      map.addSource('bus-dots-3d', { type: 'geojson', data: EMPTY })
      map.addLayer({
        id: 'bus-dots-3d',
        type: 'circle',
        source: 'bus-dots-3d',
        maxzoom: EXTRUSION_MIN_ZOOM + 0.5,
        paint: {
          'circle-color': ['get', 'color'],
          'circle-radius': 6,
          'circle-stroke-color': brand.white,
          'circle-stroke-width': 2,
        },
      })
      const select = (event: MapLayerMouseEvent) => {
        const id = event.features?.[0]?.properties?.id
        if (typeof id === 'string') setSelectedId(id)
      }
      map.on('click', 'buses-3d', select)
      map.on('click', 'bus-dots-3d', select)
      for (const layer of ['buses-3d', 'bus-dots-3d']) {
        map.on('mouseenter', layer, () => (map.getCanvas().style.cursor = 'pointer'))
        map.on('mouseleave', layer, () => (map.getCanvas().style.cursor = ''))
      }
      setMapReady(true)
    })
    map.on('moveend', () => {
      const center = map.getCenter()
      onViewChangeRef.current({ lat: center.lat, lng: center.lng, zoom: map.getZoom() + LEAFLET_ZOOM_OFFSET })
    })

    return () => {
      map.remove()
      mapRef.current = null
    }
    // initialView only seeds the map; later changes come from the map itself
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // --- routes and stops (redrawn when the set of visible routes changes)
  useEffect(() => {
    const map = mapRef.current
    if (!map || !mapReady) return
    const lines = visibleRoutes.flatMap((route: PassioRoute) =>
      route.segments
        .filter((segment) => segment.length > 1)
        .map((segment) => ({
          type: 'Feature' as const,
          properties: { name: route.name, color: route.color },
          geometry: { type: 'LineString' as const, coordinates: segment.map(([lat, lng]) => [lng, lat]) },
        })),
    )
    const seen = new Set<string>()
    const stops = visibleRoutes.flatMap((route) =>
      route.stops
        .filter((stop) => !seen.has(stop.id) && seen.add(stop.id))
        .map((stop) => ({
          type: 'Feature' as const,
          properties: { color: route.color },
          geometry: { type: 'Point' as const, coordinates: [stop.longitude, stop.latitude] },
        })),
    )
    ;(map.getSource('routes-3d') as GeoJSONSource).setData({ type: 'FeatureCollection', features: lines })
    ;(map.getSource('stops-3d') as GeoJSONSource).setData({ type: 'FeatureCollection', features: stops })
    // visibleKey stands in for visibleRoutes, which is a new array every render
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mapReady, visibleKey])

  // --- live buses: poll, and give each one a track to follow until the next fix
  useEffect(() => {
    let cancelled = false
    let lastPoll = 0
    const poll = async () => {
      let list: PassioBus[]
      try {
        list = await fetchUgaBuses()
      } catch {
        return
      }
      if (cancelled) return
      const now = performance.now()
      const stale = lastPoll > 0 && now - lastPoll > STALE_JUMP_MS
      lastPoll = now
      const tracks = tracksRef.current
      const seen = new Set<string>()
      const routeByName = new Map((routeData?.routes ?? []).map((route) => [route.name, route]))
      for (const bus of list) {
        seen.add(bus.id)
        const to: [number, number] = [bus.latitude, bus.longitude]
        const course = (bus.course * Math.PI) / 180
        const previous = tracks.get(bus.id)
        if (!previous || stale) {
          tracks.set(bus.id, makeTrack(bus, [to], now, 0, Number.isFinite(course) ? course : 0))
          continue
        }
        const here = positionOf(previous, now)
        const segments = routeByName.get(bus.route)?.segments
        const along = segments
          ? routePathBetween(segments, { lat: here.at[0], lng: here.at[1] }, { lat: to[0], lng: to[1] })
          : null
        tracks.set(bus.id, makeTrack(bus, along ?? [here.at, to], now, BUS_POLL_INTERVAL_MS, here.heading))
      }
      for (const id of [...tracks.keys()]) if (!seen.has(id)) tracks.delete(id)
      setBuses(list)
    }
    void poll()
    const handle = setInterval(poll, BUS_POLL_INTERVAL_MS)
    return () => {
      cancelled = true
      clearInterval(handle)
    }
  }, [routeData])

  // --- the animation loop: rebuild the bus bodies from their tracks
  useEffect(() => {
    if (!mapReady) return
    let frame = 0
    let last = 0
    const draw = (time: number) => {
      frame = requestAnimationFrame(draw)
      const map = mapRef.current
      if (!map || time - last < FRAME_MS) return
      last = time
      const zoom = map.getZoom()
      const scale = Math.min(4, Math.max(1, 2 ** (16.5 - zoom)))
      const bodies = []
      const dots = []
      for (const track of tracksRef.current.values()) {
        if (!visibleRef.current.has(track.bus.route)) continue
        const { at, heading } = positionOf(track, performance.now())
        bodies.push(...busParts(track.bus.id, track.bus.color, at, heading, scale, track.bus.id === selectedIdRef.current))
        dots.push({
          type: 'Feature' as const,
          properties: { id: track.bus.id, color: track.bus.color },
          geometry: { type: 'Point' as const, coordinates: [at[1], at[0]] },
        })
      }
      ;(map.getSource('buses-3d') as GeoJSONSource | undefined)?.setData({ type: 'FeatureCollection', features: bodies })
      ;(map.getSource('bus-dots-3d') as GeoJSONSource | undefined)?.setData({ type: 'FeatureCollection', features: dots })
    }
    frame = requestAnimationFrame(draw)
    return () => cancelAnimationFrame(frame)
  }, [mapReady])

  const selected = selectedId ? buses.find((bus) => bus.id === selectedId) : undefined
  const selectedRoute = selected ? routes.find((route) => route.name === selected.route) : undefined
  const location = selected && selectedRoute ? locateBusOnRoute(selectedRoute, selected) : null
  const nextStop = location && selectedRoute ? selectedRoute.stops[(location.legIndex + 1) % selectedRoute.stops.length] : null

  return (
    <S.Container>
      <S.MapCanvas ref={containerRef} />
      {selected && (
        <S.BusCard>
          <S.RouteBadge $color={selected.color}>{selectedRoute?.code ?? selected.route.slice(0, 2)}</S.RouteBadge>
          <S.BusText>
            <S.RouteName>{selected.route}</S.RouteName>
            <S.NextStop>{nextStop ? t('map.view3d.nextStop', { stop: nextStop.name }) : t('map.view3d.noNextStop')}</S.NextStop>
          </S.BusText>
          <IconButton aria-label={t('schedule.close')} onClick={() => setSelectedId(null)}>
            <FontAwesomeIcon icon={faXmark} />
          </IconButton>
        </S.BusCard>
      )}
    </S.Container>
  )
}
