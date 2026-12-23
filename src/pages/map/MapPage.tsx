import {
  Fragment,
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from 'react'
import { flushSync } from 'react-dom'
import { useLocation, useNavigate } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { useQuery } from '@tanstack/react-query'
import L from 'leaflet'
import 'leaflet/dist/leaflet.css'
import 'maplibre-gl/dist/maplibre-gl.css'
import '@maplibre/maplibre-gl-leaflet'
import markerIcon2x from 'leaflet/dist/images/marker-icon-2x.png'
import markerIcon from 'leaflet/dist/images/marker-icon.png'
import markerShadow from 'leaflet/dist/images/marker-shadow.png'
import {
  icon as renderFaIcon,
  library,
  findIconDefinition,
  type IconDefinition,
} from '@fortawesome/fontawesome-svg-core'
import {
  faArrowsUpDown,
  faBookOpenReader,
  faBus,
  faChevronLeft,
  faChevronRight,
  faClockRotateLeft,
  faDumbbell,
  faEye,
  faEyeSlash,
  faGear,
  faGraduationCap,
  faHouse,
  faCube,
  faLayerGroup,
  faMap,
  faLocationCrosshairs,
  faMagnifyingGlass,
  faMapPin,
  faPersonWalking,
  faPlay,
  faRoute,
  faStar,
  faUtensils,
  faXmark,
} from '@fortawesome/free-solid-svg-icons'
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome'
import { Button } from '../../design-system/Button/Button'
import { IconButton } from '../../design-system/IconButton/IconButton'
import { Input } from '../../design-system/Input/Input'
import { Modal } from '../../design-system/Modal/Modal'
import { useFavorites } from '../../lib/useFavorites'
import {
  MAP_ATHENS_TRANSIT_FAVORITES_KEY,
  MAP_DINING_FAVORITES_KEY,
  MAP_GYM_FAVORITES_KEY,
  MAP_LIBRARY_FAVORITES_KEY,
  useBusLayerPrefs,
} from '../../lib/mapLayerPrefs'
import { pathLengths, pointAlongPath, routePathBetween } from '../../lib/busPath'
import { computeStopArrivals, fetchUgaBuses, fetchUgaRoutesAndStops, type PassioBus, type PassioRoute } from '../../lib/passio'
import { formatClockTime, formatMinuteOfDay } from '../../lib/busStats'
import { CONFIDENT_CYCLES_FOR_WINDOW, fetchRouteScheduleStats } from '../../lib/busScheduleStats'
import { DAYS } from '../../lib/scheduleGrid'
import {
  campusRelevantAthensRouteIds as computeCampusRelevantAthensRouteIds,
  fetchAthensBuses,
  fetchAthensRoutesAndStops,
  orderStopsAlongRoute,
  type AthensBus,
  type AthensRoute,
  type AthensStop,
} from '../../lib/athensTransit'
import { haversineDistanceMeters } from '../../lib/geo'
import {
  planTrip,
  type DirectionsPoint,
  type LatLng,
  type TripLeg,
  type TripOption,
  type TripPlan,
} from '../../lib/directions'
import {
  DINING_BUILDING_NAMES,
  GYM_BUILDING_NAMES,
  LIBRARY_BUILDING_NAMES,
  fetchUgaBuildings,
  findBuildingByName,
  type UgaBuilding,
} from '../../lib/ugaBuildings'
import {
  fetchGeorgiaFootballSchedule,
  getCurrentFootballSeasonYear,
  isFootballGameDay,
  pickRelevantGame,
  type FootballGame,
} from '../../lib/footballSchedule'
import { fetchLibraryHoursToday } from '../../lib/libraryHours'
import { getGymHoursTodayByBuildingName } from '../../lib/gymHours'
import { getDiningHallByBuildingName } from '../../lib/diningHours'
import type { MapLocationState } from '../../lib/mapNavigation'
import { UGA_CAMPUS_BOUNDARIES } from '../../lib/campusBoundary'
import { fetchMapPreference, updateMapPreference } from '../../lib/mapPreferences'
import { client } from '../../lib/amplifyClient'
import { queryClient } from '../../lib/queryClient'
import { CLASS_ENTRIES_KEY } from '../../lib/queryKeys'
import { BASEMAP_STYLE_URL, hideBasemapBusStops } from './basemap'
import type { MapViewState } from './MapView3D'

// Code-split: MapLibre's own map (beyond the basemap the 2D map already loads) is only needed
// once someone switches to 3D.
const MapView3D = lazy(() => import('./MapView3D').then((m) => ({ default: m.MapView3D })))
import i18n from '../../i18n'
import { bindReactPopup } from './reactPopup'
import { BuildingAutocomplete } from './BuildingAutocomplete'
import { BusRouteStopTimeline } from './BusRouteStopTimeline'
import { MapInfoPopup } from './popups/MapInfoPopup'
import { MapDiningPopup } from './popups/MapDiningPopup'
import { MapDormPopup } from './popups/MapDormPopup'
import { MapAcademicPopup, type MapAcademicClass } from './popups/MapAcademicPopup'
import { MapFootballPopup } from './popups/MapFootballPopup'
import { MapStopPopup } from './popups/MapStopPopup'
import { brand, category } from '../../design-system/colors'
import { S } from './MapPage.style'

library.add(faBookOpenReader, faDumbbell, faUtensils)

delete (L.Icon.Default.prototype as { _getIconUrl?: unknown })._getIconUrl
L.Icon.Default.mergeOptions({
  iconRetinaUrl: markerIcon2x,
  iconUrl: markerIcon,
  shadowUrl: markerShadow,
})

const UGA_CENTER: [number, number] = [33.948, -83.3773]
// Verified via Nominatim (OSM way 598413258) rather than assumed.
const SANFORD_STADIUM_COORDS: [number, number] = [33.9497855, -83.3732093]
const FOOTBALL_POLL_INTERVAL_MS = 15000
const BASE_ZOOM = 15
// Close enough to read a single building clearly without the tiles pixelating (map's maxZoom is 19).
const FOCUS_ZOOM = 18
const FOCUS_FLY_DURATION_S = 1.2
const SEARCH_MAX_RESULTS = 20
// A little over two ripple cycles (see .dawghub-ripple in GlobalStyles.tsx) so the marker is
// removed on a clean fade-out beat rather than mid-pulse.
const RIPPLE_DURATION_MS = 2900
const MIN_ICON_SCALE = 0.6
const MAX_ICON_SCALE = 1.6
const BUS_POLL_INTERVAL_MS = 8000
// Background tabs get their setInterval throttled by the browser, so the gap since the last
// poll can end up far longer than BUS_POLL_INTERVAL_MS once the tab is foregrounded again —
// animating a marker across however far the bus actually moved in that gap over the usual
// BUS_POLL_INTERVAL_MS would look like it's racing across campus. Past this gap, snap instead.
const BUS_STALE_JUMP_THRESHOLD_MS = BUS_POLL_INTERVAL_MS * 2

// A stable empty-array fallback for athensRoutesQuery.data?.routes — `?? []` alone would
// create a brand-new array every render before the query resolves, which then makes any
// effect depending on that value (see the busSheetFocus-mirroring effect below) re-run every
// render instead of only when the actual route list changes.
const EMPTY_ATHENS_ROUTES: AthensRoute[] = []
const EMPTY_ATHENS_STOPS: AthensStop[] = []

function iconScaleForZoom(zoom: number) {
  const scale = 2 ** (zoom - BASE_ZOOM)
  return Math.min(MAX_ICON_SCALE, Math.max(MIN_ICON_SCALE, scale))
}

// How relevant a route is to a location, for the bus sheet's list sort — the closest the
// route's real path ever comes to that point, not the nearest stop (works identically for
// UGA's PassioRoute and Athens's AthensRoute, both just [number, number][][] segments, so one
// function covers the merged list without needing Athens's per-route stop data it doesn't have).
function nearestDistanceToRouteMeters(point: LatLng, segments: [number, number][][]): number {
  let best = Infinity
  segments.forEach((segment) => {
    segment.forEach(([lat, lng]) => {
      const distance = haversineDistanceMeters(point, { lat, lng })
      if (distance < best) best = distance
    })
  })
  return best
}

type LayerKey = 'bus' | 'library' | 'dining' | 'gym' | 'housing' | 'academics' | 'athensTransit'

const HOUSING_DOT_COLOR = category.housing
const ACADEMICS_DOT_COLOR = category.academics
const BUILDING_DOT_RADIUS = 2
const MY_DORM_COLOR = category.myDorm.fill
const MY_ACADEMIC_COLOR = category.myAcademic.fill

const BOOK_OPEN_READER_ICON = findIconDefinition({ prefix: 'fas', iconName: 'book-open-reader' })
const DUMBBELL_ICON_DEF = findIconDefinition({ prefix: 'fas', iconName: 'dumbbell' })
const UTENSILS_ICON_DEF = findIconDefinition({ prefix: 'fas', iconName: 'utensils' })

// Icon in its category color, on a faint off-white disc with a hairline border in that same
// color — the disc's own box-shadow (not a filter on the glyph) keeps it legible over busy
// map tiles.
function themedIcon(definition: IconDefinition, color: string) {
  const glyphSize = 11
  const discSize = 20
  const svgHtml = renderFaIcon(definition, {
    styles: { color, width: `${glyphSize}px`, height: `${glyphSize}px` },
  }).html[0]
  return L.divIcon({
    html: `<div style="display:flex;align-items:center;justify-content:center;width:${discSize}px;height:${discSize}px;border-radius:50%;background:#f5f5f7;border:0.1px solid ${color};box-shadow:0 1px 3px rgba(0,0,0,0.3);">${svgHtml}</div>`,
    className: '',
    iconSize: [discSize, discSize],
    iconAnchor: [discSize / 2, discSize / 2],
  })
}

function dotMarkerIcon(background: string) {
  return L.divIcon({
    html: `<div style="width:8px;height:8px;border-radius:50%;background:${background};box-shadow:0 0 0 2px rgba(255,255,255,0.85);"></div>`,
    className: '',
    iconSize: [8, 8],
    iconAnchor: [4, 4],
  })
}

const LIBRARY_ICON = themedIcon(BOOK_OPEN_READER_ICON, category.library)
const LIBRARY_DOT = dotMarkerIcon(category.library)
const DINING_ICON = themedIcon(UTENSILS_ICON_DEF, category.dining)
const DINING_DOT = dotMarkerIcon(category.dining)
const GYM_ICON = themedIcon(DUMBBELL_ICON_DEF, category.gym)
const GYM_DOT = dotMarkerIcon(category.gym)
const HOUSE_ICON = themedIcon(faHouse, MY_DORM_COLOR)
const MY_ACADEMIC_ICON = themedIcon(faGraduationCap, MY_ACADEMIC_COLOR)
const MY_ACADEMIC_DOT = dotMarkerIcon(MY_ACADEMIC_COLOR)

function userLocationIcon(heading: number | null) {
  const cone =
    heading !== null
      ? `<div style="position:absolute;inset:0;transform:rotate(${heading}deg);">
          <svg width="36" height="36" viewBox="0 0 36 36">
            <path d="M18 18 L9 3 A 10 10 0 0 1 27 3 Z" fill="${category.userLocation}59" />
          </svg>
        </div>`
      : ''
  return L.divIcon({
    html: `<div style="position:relative;width:36px;height:36px;">
      ${cone}
      <div style="position:absolute;top:11px;left:11px;width:14px;height:14px;border-radius:50%;background:${category.userLocation};border:2.5px solid ${brand.white};box-shadow:0 0 0 1px rgba(0,0,0,0.25);"></div>
    </div>`,
    className: '',
    iconSize: [36, 36],
    iconAnchor: [18, 18],
  })
}

// fa-bus (not fa-bus-side) is front-on and symmetric, so it never needs flipping — direction
// of travel is shown separately as a small arrow that swings around the badge's rim.
function busHeadingIcon(color: string, course: number) {
  const heading = Number.isFinite(course) ? course : 0
  const busSvgHtml = renderFaIcon(faBus, {
    styles: { color: brand.white, width: '11px', height: '11px' },
  }).html[0]
  return L.divIcon({
    html: `<div style="position:relative;width:32px;height:32px;">
      <div style="position:absolute;inset:0;transform:rotate(${heading}deg);">
        <svg width="10" height="8" viewBox="0 0 10 8" style="position:absolute;top:0;left:50%;transform:translateX(-50%);filter:drop-shadow(0 1px 1px rgba(0,0,0,0.35));">
          <path d="M5 0 L10 8 L0 8 Z" fill="${color}" stroke="${brand.white}" stroke-width="1" stroke-linejoin="round" />
        </svg>
      </div>
      <div style="position:absolute;top:6px;left:6px;width:20px;height:20px;border-radius:50%;background:${color};display:flex;align-items:center;justify-content:center;box-shadow:0 0 0 2px ${brand.white},0 1px 3px rgba(0,0,0,0.35);">
        ${busSvgHtml}
      </div>
    </div>`,
    className: '',
    iconSize: [32, 32],
    iconAnchor: [16, 16],
  })
}

// Bare bus glyph in the stop's route color — same "icon, no background chip" language as
// themedIcon (library/dining/gym). `scale` comes from iconScaleForZoom so it grows/shrinks
// continuously with the map's zoom level, matching how OSM's own bus-stop icon scales on the
// raster basemap.
function stopMarkerIcon(color: string, scale: number) {
  const size = Math.round(7 * scale)
  const svgHtml = renderFaIcon(faBus, {
    styles: { color, width: `${size}px`, height: `${size}px`, filter: 'drop-shadow(0 1px 2px rgba(0,0,0,0.45))' },
  }).html[0]
  return L.divIcon({
    html: `<div style="display:flex;align-items:center;justify-content:center;width:${size}px;height:${size}px;">${svgHtml}</div>`,
    className: '',
    iconSize: [size, size],
    iconAnchor: [size / 2, size / 2],
  })
}

// A plain colored circle with the route's own letter/code, dropped at the midpoint of a
// trip's bus leg — the leg's polyline color alone doesn't tell riders which route it is
// (they'd have to already know every route's color by heart), so this reuses the same
// code badge language as the bus dock's own S.LayerChipIcon.
function routeCodeMarkerIcon(color: string, code: string) {
  return L.divIcon({
    html: `<div style="display:flex;align-items:center;justify-content:center;width:22px;height:22px;border-radius:50%;background:${color};box-shadow:0 0 0 2px ${brand.white},0 1px 3px rgba(0,0,0,0.4);">
      <span style="color:${brand.white};font-size:10px;font-weight:700;text-shadow:0 1px 1px rgba(0,0,0,0.35);">${code}</span>
    </div>`,
    className: '',
    iconSize: [22, 22],
    iconAnchor: [11, 11],
  })
}

// The same bulldog mark as design-system/Brand/Logo.tsx (inlined as raw markup — a divIcon
// only takes an HTML string, not a React component). `background` is the only thing that
// varies: white normally, brand red on a game day, so this doubles as the marker's own badge
// rather than needing a separate wrapping disc.
function bulldogLogoMarkSvg(background: string) {
  return `<svg width="100%" height="100%" viewBox="0 0 512 512" role="img" aria-hidden="true">
    <rect width="512" height="512" rx="120" fill="${background}" />
    <ellipse cx="184" cy="198" rx="42" ry="60" transform="rotate(-30 184 198)" fill="${brand.white}" stroke="${brand.black}" stroke-width="10" />
    <ellipse cx="328" cy="198" rx="42" ry="60" transform="rotate(30 328 198)" fill="${brand.white}" stroke="${brand.black}" stroke-width="10" />
    <ellipse cx="256" cy="302" rx="158" ry="118" fill="${brand.white}" stroke="${brand.black}" stroke-width="11" />
    <path d="M192,235 Q256,213 320,235" fill="none" stroke="${brand.black}" stroke-width="7" stroke-linecap="round" />
    <path d="M202,256 Q256,240 310,256" fill="none" stroke="${brand.black}" stroke-width="7" stroke-linecap="round" />
    <circle cx="201" cy="282" r="15" fill="${brand.black}" />
    <circle cx="311" cy="282" r="15" fill="${brand.black}" />
    <ellipse cx="256" cy="360" rx="108" ry="58" fill="${brand.white}" stroke="${brand.black}" stroke-width="10" />
    <ellipse cx="256" cy="342" rx="26" ry="19" fill="${brand.black}" />
    <path d="M232,354 Q206,378 180,384" fill="none" stroke="${brand.black}" stroke-width="7" stroke-linecap="round" />
    <path d="M280,354 Q306,378 332,384" fill="none" stroke="${brand.black}" stroke-width="7" stroke-linecap="round" />
  </svg>`
}

// White normally; flips to brand red + a "Game Day!" tag underneath once isFootballGameDay
// is true.
function footballIcon(gameDay: boolean) {
  const badgeSize = 22
  const badgeColor = gameDay ? brand.primary : brand.white
  const label = gameDay
    ? `<div style="margin-top:2px;background:${brand.primary};color:${brand.white};font-size:9px;font-weight:700;padding:2px 6px;border-radius:8px;white-space:nowrap;box-shadow:0 1px 2px rgba(0,0,0,0.3);">${i18n.t('map.football.gameDayBadge')}</div>`
    : ''
  return L.divIcon({
    html: `<div style="display:flex;flex-direction:column;align-items:center;">
      <div style="width:${badgeSize}px;height:${badgeSize}px;border-radius:50%;overflow:hidden;border:2px solid ${brand.primary};box-shadow:0 1px 3px rgba(0,0,0,0.35);">${bulldogLogoMarkSvg(badgeColor)}</div>
      ${label}
    </div>`,
    className: '',
    iconSize: [80, badgeSize + 20],
    iconAnchor: [40, badgeSize / 2],
  })
}

function directionsPinIcon(color: string, letter: string) {
  return L.divIcon({
    html: `<div style="display:flex;align-items:center;justify-content:center;width:20px;height:20px;border-radius:50% 50% 50% 0;transform:rotate(-45deg);background:${color};box-shadow:0 0 0 2px ${brand.white},0 1px 3px rgba(0,0,0,0.4);">
      <span style="transform:rotate(45deg);color:${brand.white};font-size:10px;font-weight:700;">${letter}</span>
    </div>`,
    className: '',
    iconSize: [20, 20],
    iconAnchor: [10, 20],
  })
}

// Two staggered pulses (.dawghub-ripple in GlobalStyles.tsx) drawing attention to wherever
// "See Location" just flew the map to — the div itself is a zero-size anchor, so the icon's
// on-screen footprint is purely the animated spans inside it.
const RIPPLE_ICON = L.divIcon({
  html: '<div class="dawghub-ripple"><span></span><span></span></div>',
  className: '',
  iconSize: [1, 1],
  iconAnchor: [0, 0],
})

const SEARCH_RESULT_ICON = themedIcon(faMapPin, category.search)

// Buildings don't carry a dedicated "is this a library/dining hall/gym" field — those are each
// their own curated name list (see LIBRARY/DINING/GYM_BUILDING_NAMES) layered on top of the
// coarser buildingUse the GIS data actually has. Mirrors the icon/color choices drawerRows
// already uses per layer, so a search result reads as the same place the Layers drawer would
// show it as.
function categorizeBuilding(building: UgaBuilding): { icon: IconDefinition; color: string; labelKey: string } {
  if ((LIBRARY_BUILDING_NAMES as readonly string[]).includes(building.name)) {
    return { icon: BOOK_OPEN_READER_ICON, color: category.library, labelKey: 'map.search.categoryLibrary' }
  }
  if ((DINING_BUILDING_NAMES as readonly string[]).includes(building.name)) {
    return { icon: UTENSILS_ICON_DEF, color: category.dining, labelKey: 'map.search.categoryDining' }
  }
  if ((GYM_BUILDING_NAMES as readonly string[]).includes(building.name)) {
    return { icon: DUMBBELL_ICON_DEF, color: category.gym, labelKey: 'map.search.categoryGym' }
  }
  if (building.buildingUse === 'Housing') {
    return { icon: faHouse, color: HOUSING_DOT_COLOR, labelKey: 'map.search.categoryHousing' }
  }
  if (building.buildingUse === 'Academics') {
    return { icon: faGraduationCap, color: ACADEMICS_DOT_COLOR, labelKey: 'map.search.categoryAcademic' }
  }
  return { icon: faMapPin, color: category.search, labelKey: 'map.search.categoryOther' }
}

// How close (in meters) GPS has to get to a leg's endpoint before live navigation advances to
// the next leg. Buses stop at a defined point but people don't board/alight from the exact
// GPS coordinate of the stop, and GPS accuracy itself is coarser outdoors on foot too — a
// tight threshold would leave navigation stuck a leg behind where the rider actually is.
const WALK_LEG_ADVANCE_THRESHOLD_METERS = 20
const BUS_LEG_ADVANCE_THRESHOLD_METERS = 40
const NAVIGATION_ZOOM = 18

function legEndPoint(leg: TripLeg): LatLng | null {
  if (leg.kind === 'bus') return { lat: leg.toStop.latitude, lng: leg.toStop.longitude }
  const last = leg.route.coordinates[leg.route.coordinates.length - 1]
  return last ?? null
}

function legTotals(leg: TripLeg): { distanceMeters: number; durationSeconds: number } {
  return leg.kind === 'walk'
    ? { distanceMeters: leg.route.distanceMeters, durationSeconds: leg.route.durationSeconds }
    : { distanceMeters: leg.distanceMeters, durationSeconds: leg.durationSeconds + leg.waitSeconds }
}

// The animation currently driving each bus marker — a new fix cancels the previous one so two
// animations never fight over the same marker when a poll lands before the last one finished.
const markerAnimation = new WeakMap<L.Marker, number>()

// Moves the marker to `target` at constant speed over `durationMs`, along the route's own trace
// when one plausibly carries the bus there (routePathBetween), else along the straight chord.
// Linear rather than eased, and as long as the poll interval, so each leg runs straight into the
// next without the stop-and-go an eased animation shorter than the interval had.
function animateMarkerTo(
  marker: L.Marker,
  target: L.LatLng,
  durationMs: number,
  isCancelled: () => boolean,
  segments?: [number, number][][],
) {
  const start = marker.getLatLng()
  const path = (segments && routePathBetween(segments, start, target)) ?? [
    [start.lat, start.lng],
    [target.lat, target.lng],
  ]
  const lengths = pathLengths(path)
  const startTime = performance.now()
  const token = (markerAnimation.get(marker) ?? 0) + 1
  markerAnimation.set(marker, token)

  function step(now: number) {
    if (isCancelled() || markerAnimation.get(marker) !== token) return
    const t = Math.min((now - startTime) / durationMs, 1)
    marker.setLatLng(pointAlongPath(path, lengths, t))
    if (t < 1) requestAnimationFrame(step)
  }

  requestAnimationFrame(step)
}

// An empty `selected` list means "show everything" (see MapPage.md). So unchecking one
// item out of that implicit "all" state has to first expand it into an explicit list of
// everyone else, not just toggle membership in an empty array (which would flip the
// meaning to "show only this one item").
function toggleInEffectiveList(name: string, allNames: string[], selected: string[]): string[] {
  const effective = selected.length > 0 ? selected : allNames
  return effective.includes(name) ? effective.filter((item) => item !== name) : [...effective, name]
}

type LayerChecklistModalProps = {
  title: string
  active: boolean
  onToggleActive: () => void
  names: string[]
  selected: string[]
  onToggleName: (name: string) => void
  onClose: () => void
  emptyMessage: string
  showLabel: string
}

function LayerChecklistModal({
  title,
  active,
  onToggleActive,
  names,
  selected,
  onToggleName,
  onClose,
  emptyMessage,
  showLabel,
}: LayerChecklistModalProps) {
  return (
    <Modal onClose={onClose}>
      <S.ModalHeader>
        <S.ModalTitle>{title}</S.ModalTitle>
        <IconButton aria-label={title} onClick={onClose}>
          <FontAwesomeIcon icon={faXmark} />
        </IconButton>
      </S.ModalHeader>
      <S.ModalBody>
        <S.MasterToggleRow>
          <S.MasterToggleLabel>{showLabel}</S.MasterToggleLabel>
          <S.Switch type="button" $checked={active} aria-pressed={active} onClick={onToggleActive} />
        </S.MasterToggleRow>
        <S.ModalSection>
          {names.length === 0 ? (
            <S.ChecklistEmpty>{emptyMessage}</S.ChecklistEmpty>
          ) : (
            <S.ChecklistGroup>
              {names.map((name) => (
                <S.ChecklistRow key={name}>
                  <input
                    type="checkbox"
                    checked={selected.length === 0 || selected.includes(name)}
                    onChange={() => onToggleName(name)}
                  />
                  {name}
                </S.ChecklistRow>
              ))}
            </S.ChecklistGroup>
          )}
        </S.ModalSection>
      </S.ModalBody>
    </Modal>
  )
}

export function MapPage() {
  const { t, i18n } = useTranslation()
  const navRouteLocation = useLocation()
  const navRouteNavigate = useNavigate()
  // Captured once at mount — the Dining tab's "See Location"/"Get Directions" buttons navigate
  // here with this in router state (see mapNavigation.ts). A ref (not state) because it's only
  // ever read once, inside the mount-only map effect below.
  const pendingMapIntentRef = useRef((navRouteLocation.state as MapLocationState | null)?.mapIntent ?? null)
  // Same one-shot-at-mount pattern as pendingMapIntentRef, for the "pick a point and
  // return it" flow (see mapNavigation.ts) — e.g. Schedule's "set location" button.
  const pendingPickIntentRef = useRef((navRouteLocation.state as MapLocationState | null)?.pickIntent ?? null)
  const containerRef = useRef<HTMLDivElement>(null)
  const mapRef = useRef<L.Map | null>(null)
  const layersRef = useRef<Record<LayerKey, L.LayerGroup> | null>(null)
  // Read at fitBounds time so a drawn trip isn't centered under the docked bottom sheet — the
  // ref is stable across renders, so the mount-only map effect can close over it and still see
  // its current rendered height.
  const bottomSheetRef = useRef<HTMLDivElement>(null)
  // Same idea, for the Directions origin/destination top bar's own docked height.
  const topBarRef = useRef<HTMLDivElement>(null)
  // Same idea, for the bus sheet's own docked height — read when a route/stop is focused so
  // the fitted/flown-to bounds aren't centered under the sheet.
  const busSheetRef = useRef<HTMLDivElement>(null)
  const [visible, setVisible] = useState<Record<LayerKey, boolean>>({
    bus: true,
    library: true,
    dining: true,
    gym: true,
    housing: true,
    academics: true,
    // Off by default, unlike the others — this is a separate city agency's whole bus system
    // (18 routes, 500+ stops) layered on top of an already-dense UGA bus view, and its data
    // isn't even fetched until a user opts in (see setAthensTransitActive).
    athensTransit: false,
  })
  const [drawerOpen, setDrawerOpen] = useState(false)
  const [activeModal, setActiveModal] = useState<LayerKey | null>(null)

  const libraryPrefs = useFavorites(MAP_LIBRARY_FAVORITES_KEY)
  const diningPrefs = useFavorites(MAP_DINING_FAVORITES_KEY)
  const gymPrefs = useFavorites(MAP_GYM_FAVORITES_KEY)
  const busPrefs = useBusLayerPrefs()
  // 2D (the Leaflet map, every feature) or 3D (MapView3D: tilted, extruded buildings and buses).
  // The Leaflet map stays mounted under the 3D view, and the two hand their center/zoom over.
  const [viewMode, setViewMode] = useState<'2d' | '3d'>('2d')
  const [view3dStart, setView3dStart] = useState<MapViewState | null>(null)
  const view3dRef = useRef<MapViewState | null>(null)
  const athensTransitPrefs = useFavorites(MAP_ATHENS_TRANSIT_FAVORITES_KEY)
  const [athensRouteNames, setAthensRouteNames] = useState<string[]>([])

  const [myDormBuilding, setMyDormBuildingState] = useState<string | null>(null)
  const [housingBuildingNames, setHousingBuildingNames] = useState<string[]>([])
  const [dormInputValue, setDormInputValue] = useState('')
  const [academicCandidates, setAcademicCandidates] = useState<string[]>([])
  const [selectedAcademicBuildings, setSelectedAcademicBuildings] = useState<string[]>([])
  const [busRoutes, setBusRoutes] = useState<{ name: string; code: string; color: string }[]>([])
  const [runningRoutes, setRunningRoutes] = useState<Set<string>>(new Set())
  const [busSettingsOpen, setBusSettingsOpen] = useState(false)
  const [showBusScheduleModal, setShowBusScheduleModal] = useState(false)
  // Whether the chip row has been dragged open into the full vertical route list — a third
  // dock state alongside "nothing selected" (peek chips) and "a route selected" (detail).
  const [busDockExpanded, setBusDockExpanded] = useState(false)
  const busDockDragStartY = useRef<number | null>(null)
  // The dock's own on-screen height (getBoundingClientRect, not a fixed constant) at the moment
  // the current drag started — base for the live height-follow math, since a drag can start from
  // peek, expanded, or a route's detail view, each a different starting height.
  const busDockDragBaseHeightPx = useRef<number | null>(null)
  // Last pointermove's (y, timestamp), for a simple px/ms velocity estimate — lets a quick flick
  // commit to a direction on release even if the total distance dragged was small, instead of
  // forcing every open/close through the same fixed distance threshold.
  const busDockDragLastMove = useRef<{ y: number; t: number } | null>(null)
  const busDockDragVelocity = useRef(0)
  // Only toggled at drag start/end (not per pointermove) — drives whether BusDock's transform
  // transition is on (snapping back after release) or off (tracking the finger 1:1 while held).
  const [busDockDragging, setBusDockDragging] = useState(false)
  const [routes, setRoutes] = useState<PassioRoute[]>([])
  const [liveBuses, setLiveBuses] = useState<PassioBus[]>([])
  const [athensLiveBuses, setAthensLiveBuses] = useState<AthensBus[]>([])
  // Which UGA route's detail view is open inside the bus sheet — null shows the merged list.
  // Not persisted: transient browsing state, unlike favoriteRoutes.
  const [selectedBusRoute, setSelectedBusRoute] = useState<string | null>(null)
  // Which routes the 3D view draws. A route open in the dock wins, like the 2D preview. Otherwise
  // the 2D layer's prefs rule (prefsShowRoute in the map effect) — except that with no favourites
  // it falls back to every running route instead of an empty map: the 3D view exists to watch
  // buses, and 2D's opt-in default left it showing nothing at all.
  const showRouteIn3d = useCallback(
    (name: string, running: Set<string>) => {
      if (selectedBusRoute != null) return name === selectedBusRoute
      if (busPrefs.hideAll || busPrefs.disabledRoutes.includes(name)) return false
      if (busPrefs.favoriteRoutes.length === 0) return running.has(name)
      return busPrefs.favoriteRoutes.includes(name) && (!busPrefs.operatingOnly || running.has(name))
    },
    [selectedBusRoute, busPrefs.hideAll, busPrefs.favoriteRoutes, busPrefs.disabledRoutes, busPrefs.operatingOnly],
  )
  const [selectedAthensRoute, setSelectedAthensRoute] = useState<string | null>(null)
  // Set when a stop row is tapped inside a route's detail view — flies the map there and shows
  // every route serving that stop (see focusStop in the map-mount effect), not just the one
  // currently selected. Cleared on going back to the list or closing the sheet.
  const [focusedStopId, setFocusedStopId] = useState<string | null>(null)
  const [allBuildingNames, setAllBuildingNames] = useState<string[]>([])
  // Full building records (not just names) so search results can show a category badge and
  // resolve straight to coordinates without an extra fetchUgaBuildings() round trip on select.
  const [allBuildings, setAllBuildings] = useState<UgaBuilding[]>([])
  const [searchPanelOpen, setSearchPanelOpen] = useState(false)
  const [searchQuery, setSearchQuery] = useState('')

  const [directionsPanelOpen, setDirectionsPanelOpen] = useState(false)
  const [originPoint, setOriginPoint] = useState<DirectionsPoint | null>(null)
  const [destinationPoint, setDestinationPoint] = useState<DirectionsPoint | null>(null)
  const [originInputValue, setOriginInputValue] = useState('')
  const [destinationInputValue, setDestinationInputValue] = useState('')
  const [pickingFor, setPickingFor] = useState<'origin' | 'destination' | 'return' | null>(null)
  const [tripPlan, setTripPlan] = useState<TripPlan | null>(null)
  const [selectedOptionKind, setSelectedOptionKind] = useState<'walk-only' | 'walk-bus'>('walk-only')
  const [isPlanningTrip, setIsPlanningTrip] = useState(false)
  const [tripError, setTripError] = useState<string | null>(null)
  const [currentUserLocation, setCurrentUserLocation] = useState<LatLng | null>(null)
  const [autoSearchPending, setAutoSearchPending] = useState(false)
  const [navigating, setNavigating] = useState(false)
  // Whether the map should keep auto-panning to the user's GPS position while navigating.
  // Dragging the map manually turns this off (see the `dragstart` listener) so the view
  // doesn't keep snapping back to the user the instant they let go — Recenter turns it back on.
  const [isFollowingUser, setIsFollowingUser] = useState(true)
  const [activeLegIndex, setActiveLegIndex] = useState(0)
  // Bumped once when the map effect's own fetchUgaBuildings() resolves, so the effect below
  // re-runs applyAcademicMarkers as soon as buildings are ready even if classEntriesQuery's
  // data was already sitting in cache before that (see the effect for why that race matters).
  const [buildingsLoadedTick, setBuildingsLoadedTick] = useState(0)

  // Reactive (not a one-off fetch) specifically so that adding/removing a class on the
  // Schedule page — which writes straight into this same query's cache — is reflected here
  // the moment this page is next rendered, instead of whatever ClassEntry snapshot existed
  // when the map's own setup effect happened to run.
  const classEntriesQuery = useQuery({
    queryKey: CLASS_ENTRIES_KEY,
    queryFn: async () => {
      const { data } = await client.models.ClassEntry.list()
      return data
    },
  })

  // Schedule is stable once published, so a long staleTime is enough on its own — but during
  // a live game the score/clock inside that same payload need to stay fresh, so refetchInterval
  // switches to a short poll only while `gameState === 'live'` shows up in the cached data, and
  // turns back off (no interval) the rest of the time.
  const footballScheduleQuery = useQuery({
    queryKey: ['footballSchedule', getCurrentFootballSeasonYear(Date.now())],
    queryFn: () => fetchGeorgiaFootballSchedule(getCurrentFootballSeasonYear(Date.now())),
    staleTime: 60 * 60 * 1000,
    refetchInterval: (query) => {
      const games = query.state.data as FootballGame[] | undefined
      return games?.some((g) => g.gameState === 'live') ? FOOTBALL_POLL_INTERVAL_MS : false
    },
  })

  // Route metadata for the bus sheet's merged UGA+Athens list — decoupled from
  // loadAthensTransit (the imperative Leaflet setup in the map-mount effect, which also builds
  // route/stop markers and starts live polling): that stays lazy until a route is actually
  // shown on the map, but the *list* needs route names/colors the moment the sheet opens, or
  // there'd be nothing to tap to trigger that activation in the first place. Cheap either way —
  // fetchAthensRoutesAndStops is a local dynamic import, not a network call.
  const athensRoutesQuery = useQuery({
    queryKey: ['athensRoutesAndStops'],
    queryFn: fetchAthensRoutesAndStops,
    staleTime: 30 * 60_000,
    // The bus dock's route chip row is always visible once there's any UGA route data at all
    // (see busSheetRows below) — no separate "panel opened" gate anymore, so this just tracks
    // that same readiness signal.
    enabled: busRoutes.length > 0,
  })
  const athensRoutes = athensRoutesQuery.data?.routes ?? EMPTY_ATHENS_ROUTES
  const athensStops = athensRoutesQuery.data?.stops ?? EMPTY_ATHENS_STOPS

  // RouteScheduleStat only exists for UGA's Passio-logged routes (log-bus-arrivals never
  // touches Athens Transit) — only fetched once a UGA route's detail view is actually open
  // (the "typical schedule" modal below), not for every route up front.
  const busScheduleStatsQuery = useQuery({
    queryKey: ['routeScheduleStats', selectedBusRoute],
    queryFn: () => fetchRouteScheduleStats(selectedBusRoute as string),
    enabled: selectedBusRoute != null && showBusScheduleModal,
    staleTime: 30 * 60_000,
  })

  // Which Athens Transit routes actually reach campus — real point-in-polygon membership against
  // the surveyed OpenStreetMap campus boundary, not an approximated radius (see
  // campusRelevantAthensRouteIds in athensTransit.ts, unit-tested there directly since it's pure
  // data, not something a Playwright/mocked-map test can exercise). A route that qualifies is
  // kept whole — every stop it serves city-wide, not just its campus-adjacent stops — since a
  // rider needs the real route to know where it actually goes. Recomputed only when the
  // underlying route/stop data actually changes, not every render.
  const campusRelevantAthensRouteIds = useMemo(
    () => computeCampusRelevantAthensRouteIds(athensRoutes, athensStops),
    [athensRoutes, athensStops],
  )

  const mapActionsRef = useRef<{
    applyLibraryFilter: (selected: string[]) => void
    applyDiningFilter: (selected: string[]) => void
    applyGymFilter: (selected: string[]) => void
    applyAcademicMarkers: (
      entries: {
        location?: string | null
        locationLat?: number | null
        locationLng?: number | null
        courseCode: string
        day: string
        startTime: string
        endTime: string
      }[],
      selected: string[],
    ) => void
    applyBusFilter: (disabledRoutes: string[], hideAll: boolean, operatingOnly: boolean, favoriteRoutes: string[]) => void
    setBusSheetFocus: (routeName: string | null) => void
    focusRouteBounds: (routeName: string) => void
    focusStop: (stopId: string) => void
    setStopFocus: (routeNames: string[] | null) => void
    applyAthensTransitFilter: (selected: string[]) => void
    setAthensTransitActive: (active: boolean) => void
    focusAthensRoute: (routeLabel: string | null) => void
    setMyDorm: (buildingName: string | null) => void
    setDirectionsMarkers: (origin: LatLng | null, destination: LatLng | null) => void
    drawTripPlan: (plan: TripPlan | null, selected: 'walk-only' | 'walk-bus') => void
    setPickMode: (mode: 'origin' | 'destination' | 'return' | null) => void
    startDirectionsTo: (point: { lat: number; lng: number; label: string }) => void
    focusOnPoint: (point: { lat: number; lng: number }) => void
    focusOnBuilding: (building: UgaBuilding) => void
    applyFootballMarker: (games: FootballGame[]) => void
    // Live bus positions, for handleGetDirections to pass into planTrip (near-term wait
    // accuracy on a trip's first boarding leg) — latestBuses itself is a plain closure
    // variable inside the map-mount effect (see pollBuses), not reachable from outside it
    // otherwise, same reason setMyDorm/startDirectionsTo/etc. are exposed this way too.
    getLatestBuses: () => PassioBus[]
  } | null>(null)

  // See the matching .dawghub-no-overscroll-refresh rule in GlobalStyles.tsx — only suppresses
  // the browser/PWA's native pull-to-refresh while this page is actually mounted.
  useEffect(() => {
    document.documentElement.classList.add('dawghub-no-overscroll-refresh')
    return () => document.documentElement.classList.remove('dawghub-no-overscroll-refresh')
  }, [])

  useEffect(() => {
    mapActionsRef.current?.applyLibraryFilter(libraryPrefs.favorites)
  }, [libraryPrefs.favorites])

  useEffect(() => {
    mapActionsRef.current?.applyDiningFilter(diningPrefs.favorites)
  }, [diningPrefs.favorites])

  useEffect(() => {
    mapActionsRef.current?.applyGymFilter(gymPrefs.favorites)
  }, [gymPrefs.favorites])

  useEffect(() => {
    mapActionsRef.current?.applyBusFilter(
      busPrefs.disabledRoutes,
      busPrefs.hideAll,
      busPrefs.operatingOnly,
      busPrefs.favoriteRoutes,
    )
  }, [busPrefs.disabledRoutes, busPrefs.hideAll, busPrefs.operatingOnly, busPrefs.favoriteRoutes])

  useEffect(() => {
    mapActionsRef.current?.applyAthensTransitFilter(athensTransitPrefs.favorites)
  }, [athensTransitPrefs.favorites])

  useEffect(() => {
    mapActionsRef.current?.setAthensTransitActive(visible.athensTransit)
  }, [visible.athensTransit])

  // Tapping a route in the bus dock always previews it (favorited or not, running or not),
  // overriding the normal favorites-based visibility — mirrors how directionsBusFocus already
  // overrides it for a shown trip. Clears once the user backs out to the chip row. Entering a
  // route's detail view also fits the map to its full loop.
  useEffect(() => {
    mapActionsRef.current?.setBusSheetFocus(selectedBusRoute)
    if (selectedBusRoute) mapActionsRef.current?.focusRouteBounds(selectedBusRoute)
  }, [selectedBusRoute])

  // Same idea for Athens Transit, on its own separate layer/visibility system — re-runs once
  // athensRoutes finishes loading too, since the very first selection can fire before that
  // lazy fetch resolves (focusAthensRoute itself no-ops the bounds-fit until then).
  useEffect(() => {
    mapActionsRef.current?.focusAthensRoute(selectedAthensRoute)
  }, [selectedAthensRoute, athensRoutes])

  // Entering Directions always clears any bus-route selection, regardless of which of the
  // several places that can open Directions triggered it (the top-right button, a popup's
  // "Directions" button, a Dining-tab deep link, etc.) — a single structural reset here instead
  // of a closeBusSheet()-style call needing to be remembered at every current and future entry
  // point. (A prior version of this page only had that call at some entry points and not
  // others, which let the bus dock silently reopen itself once Directions closed.)
  useEffect(() => {
    if (directionsPanelOpen) {
      setSelectedBusRoute(null)
      setSelectedAthensRoute(null)
      setFocusedStopId(null)
      setBusDockExpanded(false)
    }
  }, [directionsPanelOpen])

  useEffect(() => {
    if (focusedStopId) {
      mapActionsRef.current?.focusStop(focusedStopId)
    } else {
      mapActionsRef.current?.setStopFocus(null)
    }
  }, [focusedStopId])

  useEffect(() => {
    mapActionsRef.current?.applyAcademicMarkers(classEntriesQuery.data ?? [], selectedAcademicBuildings)
    // buildingsLoadedTick: fetchUgaBuildings() resolves independently of this query — without
    // it, if classEntriesQuery's data was already cached (e.g. arriving from the Schedule
    // page) before the map's own building fetch finished, this effect would fire once too
    // early with no buildings to match against and never get a second chance to run.
  }, [classEntriesQuery.data, selectedAcademicBuildings, buildingsLoadedTick])

  useEffect(() => {
    mapActionsRef.current?.applyFootballMarker(footballScheduleQuery.data ?? [])
  }, [footballScheduleQuery.data])

  useEffect(() => {
    mapActionsRef.current?.setDirectionsMarkers(originPoint, destinationPoint)
  }, [originPoint, destinationPoint])

  useEffect(() => {
    mapActionsRef.current?.drawTripPlan(tripPlan, selectedOptionKind)
  }, [tripPlan, selectedOptionKind])

  useEffect(() => {
    mapActionsRef.current?.setPickMode(pickingFor)
  }, [pickingFor])

  // Same option the map is currently drawing (see drawTripPlan) — recomputed here too since
  // live navigation needs it outside that imperative closure (to read the active leg and
  // advance/follow from plain component state instead of plumbing GPS updates through
  // mapActionsRef).
  const activeOption: TripOption | null =
    tripPlan && selectedOptionKind === 'walk-bus' && tripPlan.walkBus ? tripPlan.walkBus : (tripPlan?.walkOnly ?? null)
  const activeLeg = activeOption && activeLegIndex < activeOption.legs.length ? activeOption.legs[activeLegIndex] : null
  const arrived = navigating && activeOption != null && activeLegIndex >= activeOption.legs.length
  // For the walk+bus row's own badge/label in the results list — independent of which option
  // is currently selected/drawn, since both rows render together before you pick one. One
  // entry for a direct trip, two (back to back, same transfer stop) for a one-transfer trip.
  const walkBusLegs = tripPlan?.walkBus?.legs.filter((leg): leg is Extract<TripLeg, { kind: 'bus' }> => leg.kind === 'bus') ?? []

  // The bus sheet's merged list — one row per UGA route, plus every Athens Transit route that
  // actually reaches campus (campusRelevantAthensRouteIds — everything else is left out
  // entirely, not just sorted lower, since a route through the opposite side of Athens isn't
  // useful here). System is the primary sort key — every UGA route before any Athens Transit
  // route (confirmed with the user: city buses belong below the UGA list, not interleaved with
  // it by raw distance) — and within each system, distance to currentUserLocation (live GPS,
  // not the map's pan center) ascending, alphabetical as the tiebreak (and the fallback before a
  // GPS fix exists).
  type BusSheetRow = {
    key: string
    system: 'uga' | 'athens'
    code: string
    label: string
    // Identity used for selecting/favoriting — route.name for UGA, but the combined
    // "shortName · longName" string for Athens (matching athensRouteLabel in the map-mount
    // effect, since that's what athensRouteMarkers/athensTransitPrefs.favorites are keyed by).
    routeId: string
    color: string
    operating: boolean
    distanceMeters: number | null
  }
  const busSheetRows: BusSheetRow[] = [
    ...busRoutes.map((route) => ({
      key: `uga:${route.name}`,
      system: 'uga' as const,
      code: route.code,
      label: route.name,
      routeId: route.name,
      color: route.color,
      operating: runningRoutes.has(route.name),
      distanceMeters: currentUserLocation
        ? nearestDistanceToRouteMeters(
            currentUserLocation,
            routes.find((candidate) => candidate.name === route.name)?.segments ?? [],
          )
        : null,
    })),
    ...athensRoutes.filter((route) => campusRelevantAthensRouteIds.has(route.id)).map((route) => ({
      key: `athens:${route.id}`,
      system: 'athens' as const,
      code: route.shortName,
      label: route.longName,
      routeId: `${route.shortName} · ${route.longName}`,
      color: route.color,
      // Athens doesn't expose a "which routes are running right now" signal the way UGA's
      // currentRunningRoutes does, so every Athens row is treated as potentially operating —
      // no "Not currently running" subtitle for that system.
      operating: true,
      distanceMeters: currentUserLocation ? nearestDistanceToRouteMeters(currentUserLocation, route.segments) : null,
    })),
  ].sort((a, b) => {
    if (a.system !== b.system) return a.system === 'uga' ? -1 : 1
    if (a.distanceMeters != null && b.distanceMeters != null) return a.distanceMeters - b.distanceMeters
    if (a.distanceMeters != null) return -1
    if (b.distanceMeters != null) return 1
    return a.label.localeCompare(b.label)
  })

  function isRowFavorited(row: BusSheetRow) {
    return row.system === 'uga' ? busPrefs.favoriteRoutes.includes(row.routeId) : athensTransitPrefs.isFavorite(row.routeId)
  }

  function selectBusSheetRow(row: BusSheetRow) {
    if (row.system === 'uga') {
      setSelectedBusRoute(row.routeId)
      setSelectedAthensRoute(null)
    } else {
      setSelectedAthensRoute(row.routeId)
      setSelectedBusRoute(null)
      // Reuses the drawer's own activation path (not a direct setVisible) so the Athens layer
      // group actually gets attached to the map, not just flagged "on" in state — toggleLayer
      // does both.
      if (!visible.athensTransit) toggleLayer('athensTransit')
    }
    setFocusedStopId(null)
  }

  // Shown when the chip row is dragged open — UGA routes before Athens Transit routes (same
  // system-first priority as busSheetRows; without this, Athens rows — always treated as
  // "operating" since that system has no real running/not-running signal — would float above
  // every currently-not-running UGA route instead of staying below the whole UGA list), then
  // within UGA: operating routes first, favorited routes first within those, and the existing
  // GPS-relevance order as the stable tiebreak within each group (Array#sort is stable, so this
  // just re-groups busSheetRows without losing that ordering).
  const expandedBusRows = [...busSheetRows].sort((a, b) => {
    if (a.system !== b.system) return a.system === 'uga' ? -1 : 1
    if (a.operating !== b.operating) return a.operating ? -1 : 1
    const aFav = isRowFavorited(a)
    const bFav = isRowFavorited(b)
    if (aFav !== bFav) return aFav ? -1 : 1
    return 0
  })

  // The expanded list's section header above each row — Athens gets its own single section
  // (not split into operating/not-operating, since that distinction isn't meaningful for a
  // system with no real running-right-now signal) instead of merging into whichever UGA bucket
  // its always-true `operating` flag would otherwise match.
  function expandedSectionKey(row: BusSheetRow): 'operating' | 'notOperating' | 'athens' {
    if (row.system === 'athens') return 'athens'
    return row.operating ? 'operating' : 'notOperating'
  }

  const selectedRouteData = selectedBusRoute ? (routes.find((route) => route.name === selectedBusRoute) ?? null) : null
  const selectedRouteBuses = selectedBusRoute ? liveBuses.filter((bus) => bus.route === selectedBusRoute) : []
  const selectedAthensRouteData = selectedAthensRoute
    ? (athensRoutes.find((route) => `${route.shortName} · ${route.longName}` === selectedAthensRoute) ?? null)
    : null
  const selectedAthensRouteBuses = selectedAthensRouteData
    ? athensLiveBuses.filter((bus) => bus.routeId === selectedAthensRouteData.id)
    : []
  // Approximate travel order (see orderStopsAlongRoute) — this is the one thing that used to
  // leave an Athens route's detail view almost empty next to a UGA route's full stop timeline.
  const selectedAthensRouteStops = selectedAthensRouteData ? orderStopsAlongRoute(selectedAthensRouteData, athensStops) : []

  // Advances to the next leg once GPS gets close enough to the current leg's endpoint —
  // walking legs end at a stop or the destination, bus legs end at the alighting stop.
  useEffect(() => {
    if (!navigating || !activeLeg || !currentUserLocation) return
    const endPoint = legEndPoint(activeLeg)
    if (!endPoint) return
    const threshold = activeLeg.kind === 'bus' ? BUS_LEG_ADVANCE_THRESHOLD_METERS : WALK_LEG_ADVANCE_THRESHOLD_METERS
    if (haversineDistanceMeters(currentUserLocation, endPoint) < threshold) {
      setActiveLegIndex((index) => index + 1)
    }
  }, [navigating, activeLeg, currentUserLocation])

  // Zooms in once when navigation starts (a nav-appropriate close-in view), separate from the
  // plain pan-along-with-GPS effect below so later position updates don't keep fighting
  // whatever zoom level the user manually sets while navigating.
  useEffect(() => {
    if (!navigating) return
    setIsFollowingUser(true)
    const map = mapRef.current
    if (map && currentUserLocation) {
      map.setView([currentUserLocation.lat, currentUserLocation.lng], Math.max(map.getZoom(), NAVIGATION_ZOOM))
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- intentionally only on the false->true transition, see above
  }, [navigating])

  useEffect(() => {
    if (!navigating || !currentUserLocation || !isFollowingUser) return
    mapRef.current?.panTo([currentUserLocation.lat, currentUserLocation.lng], { animate: true })
  }, [navigating, currentUserLocation, isFollowingUser])

  // startDirectionsTo (triggered from a popup's Directions button) sets both points and
  // flips this flag in one go — it can't call handleGetDirections directly since it lives in
  // the mount-only map effect and would only ever see stale origin/destination/stops/routes.
  useEffect(() => {
    if (autoSearchPending && originPoint && destinationPoint) {
      setAutoSearchPending(false)
      handleGetDirections()
    }
  }, [autoSearchPending, originPoint, destinationPoint])

  useEffect(() => {
    if (!containerRef.current || mapRef.current) return

    const map = L.map(containerRef.current, { zoomControl: false, maxZoom: 19 }).setView(UGA_CENTER, BASE_ZOOM)
    // Vector basemap (OpenFreeMap's "liberty" style, free/keyless) instead of a raster tile
    // provider — lets us selectively show/hide individual style layers (footpaths, roads,
    // building/POI labels) client-side, which a pre-rendered raster image can't do.
    const basemapLayer = L.maplibreGL({ style: BASEMAP_STYLE_URL }).addTo(map)
    // `once('load', ...)` because the style loads asynchronously (see hideBasemapBusStops)
    basemapLayer.getMaplibreMap().once('load', (event) => hideBasemapBusStops(event.target))

    UGA_CAMPUS_BOUNDARIES.forEach((campus) => {
      // interactive: true (unlike every other decorative-only layer here) so hovering the
      // outline shows which campus it is — needed now that most of these are far from Athens,
      // where a stray dashed line has no other context to explain itself.
      L.polygon(campus.rings, {
        color: category.campusBoundary,
        weight: 2,
        opacity: 0.6,
        fill: false,
        dashArray: '6 4',
        interactive: true,
      })
        .bindTooltip(campus.name, { sticky: true })
        .addTo(map)
    })

    L.control.zoom({ position: 'bottomright' }).addTo(map)

    const ZoomLevelControl = L.Control.extend({
      onAdd() {
        const div = L.DomUtil.create('div', 'leaflet-bar dawghub-zoom-level')
        Object.assign(div.style, {
          background: 'var(--bg)',
          color: 'var(--text)',
          padding: '4px 6px',
          fontSize: '11px',
          fontWeight: '700',
          textAlign: 'center',
          minWidth: '38px',
        })
        return div
      },
    })
    const zoomLevelControl = new ZoomLevelControl({ position: 'bottomright' })
    zoomLevelControl.addTo(map)

    const updateZoomLabel = () => {
      const el = zoomLevelControl.getContainer()
      if (el) el.textContent = `${Math.round(iconScaleForZoom(map.getZoom()) * 100)}%`
    }
    updateZoomLabel()
    map.on('zoom', updateZoomLabel)

    // See isFollowingUser's declaration — a manual drag (any time, not just while navigating;
    // harmless when not navigating since nothing reads this flag then) pauses auto-recentering.
    map.on('dragstart', () => setIsFollowingUser(false))

    let userMarker: L.Marker | null = null
    let accuracyCircle: L.Circle | null = null
    let currentHeading: number | null = null
    let watchId: number | null = null
    let hasCentered = false
    let tracking = false
    // Plain closure variable, not React state — startDirectionsTo (defined once, at mount,
    // in this same effect) needs the latest GPS fix, and a state read there would be frozen
    // at whatever currentUserLocation was when the effect first ran (almost always null).
    let latestUserLocation: LatLng | null = null
    // Set when the Dining tab's "Get Directions" intent opens the panel before GPS has a fix
    // yet — startDirectionsTo already leaves the origin field blank in that case (same as the
    // popup-triggered flow), but here the panel opens immediately at mount, before geolocation
    // has had any real time to resolve, so it's worth backfilling the moment a fix does arrive
    // instead of leaving the user to notice and fill it in by hand.
    let awaitingGpsForDirections = false

    function fillOriginFromGpsIfAwaiting() {
      if (!awaitingGpsForDirections || !latestUserLocation) return
      awaitingGpsForDirections = false
      const label = i18n.t('map.directions.originGpsLabel')
      setOriginPoint({ ...latestUserLocation, label, source: 'gps' })
      setOriginInputValue(label)
      setAutoSearchPending(true)
    }

    function updateUserMarker(lat: number, lng: number, accuracy: number) {
      latestUserLocation = { lat, lng }
      fillOriginFromGpsIfAwaiting()
      setCurrentUserLocation({ lat, lng })
      if (!userMarker) {
        userMarker = L.marker([lat, lng], {
          icon: userLocationIcon(currentHeading),
          zIndexOffset: 1000,
        }).addTo(map)
        accuracyCircle = L.circle([lat, lng], {
          radius: accuracy,
          color: category.userLocation,
          fillColor: category.userLocation,
          fillOpacity: 0.08,
          weight: 1,
        }).addTo(map)
      } else {
        userMarker.setLatLng([lat, lng])
        accuracyCircle?.setLatLng([lat, lng])
        accuracyCircle?.setRadius(accuracy)
      }
    }

    function updateHeading(heading: number) {
      currentHeading = heading
      userMarker?.setIcon(userLocationIcon(currentHeading))
    }

    function handleOrientation(event: DeviceOrientationEvent) {
      const webkitHeading = (event as DeviceOrientationEvent & { webkitCompassHeading?: number })
        .webkitCompassHeading
      if (typeof webkitHeading === 'number') {
        updateHeading(webkitHeading)
      } else if (event.absolute && event.alpha !== null) {
        updateHeading((360 - event.alpha) % 360)
      }
    }

    async function requestOrientationPermission() {
      const DeviceOrientationEventTyped = window.DeviceOrientationEvent as unknown as {
        requestPermission?: () => Promise<'granted' | 'denied'>
      }
      if (typeof DeviceOrientationEventTyped?.requestPermission === 'function') {
        try {
          const result = await DeviceOrientationEventTyped.requestPermission()
          if (result === 'granted') window.addEventListener('deviceorientation', handleOrientation)
        } catch {
          // iOS denied or unsupported — fall back to GPS course only.
        }
      } else {
        window.addEventListener('deviceorientationabsolute', handleOrientation)
        window.addEventListener('deviceorientation', handleOrientation)
      }
    }

    function stopTracking(button: HTMLElement) {
      tracking = false
      hasCentered = false
      button.style.background = ''
      if (watchId !== null) {
        navigator.geolocation.clearWatch(watchId)
        watchId = null
      }
      window.removeEventListener('deviceorientationabsolute', handleOrientation)
      window.removeEventListener('deviceorientation', handleOrientation)
      if (userMarker) {
        map.removeLayer(userMarker)
        userMarker = null
      }
      if (accuracyCircle) {
        map.removeLayer(accuracyCircle)
        accuracyCircle = null
      }
      currentHeading = null
    }

    function startTracking(button: HTMLElement) {
      if (!navigator.geolocation) return
      tracking = true
      button.style.background = category.locateActiveBg

      watchId = navigator.geolocation.watchPosition(
        (position) => {
          const { latitude, longitude, accuracy, heading } = position.coords
          updateUserMarker(latitude, longitude, accuracy)
          if (typeof heading === 'number' && !Number.isNaN(heading)) updateHeading(heading)
          if (!hasCentered) {
            map.setView([latitude, longitude], Math.max(map.getZoom(), BASE_ZOOM))
            hasCentered = true
          }
        },
        () => {
          awaitingGpsForDirections = false
          stopTracking(button)
        },
        { enableHighAccuracy: true, maximumAge: 2000, timeout: 10000 },
      )

      requestOrientationPermission()
    }

    let locateButton: HTMLElement | null = null

    const LocateControl = L.Control.extend({
      onAdd() {
        const container = L.DomUtil.create('div', 'leaflet-bar dawghub-locate-control')
        const button = L.DomUtil.create('a', '', container) as HTMLAnchorElement
        button.href = '#'
        button.title = i18n.t('map.locate')
        button.innerHTML = '📍'
        Object.assign(button.style, {
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          fontSize: '15px',
        })
        L.DomEvent.disableClickPropagation(container)
        L.DomEvent.on(button, 'click', (event: Event) => {
          L.DomEvent.preventDefault(event)
          if (tracking) stopTracking(button)
          else startTracking(button)
        })
        locateButton = button
        return container
      },
    })
    new LocateControl({ position: 'bottomleft' }).addTo(map)

    // Start tracking as soon as the map mounts, same as tapping the button — the iOS
    // compass-cone permission still can't be requested here (needs a real user gesture,
    // see requestOrientationPermission), so the heading cone just won't show until the
    // user taps the button themselves; the GPS dot itself doesn't have that restriction.
    if (locateButton) startTracking(locateButton)

    const zoomAwareMarkers: { marker: L.Marker; fullIcon: L.DivIcon; dotIcon: L.DivIcon }[] = []

    const updateMarkerDetail = () => {
      const showFull = map.getZoom() >= BASE_ZOOM
      zoomAwareMarkers.forEach(({ marker, fullIcon, dotIcon }) => {
        marker.setIcon(showFull ? fullIcon : dotIcon)
      })
    }
    map.on('zoomend', updateMarkerDetail)

    const routesLayer = L.layerGroup()
    const stopsLayer = L.layerGroup()
    const liveBusLayer = L.layerGroup()
    const busGroup = L.layerGroup([routesLayer, stopsLayer, liveBusLayer]).addTo(map)

    // Athens Transit (the city's own bus system — see athensTransit.ts) — NOT added to the
    // map here, unlike every other layer group below, because visible.athensTransit starts
    // false. It's populated lazily by setAthensTransitActive the first time a user actually
    // turns it on (see mapActionsRef.current below), not at mount.
    const athensRoutesLayer = L.layerGroup()
    const athensStopsLayer = L.layerGroup()
    const athensLiveBusLayer = L.layerGroup()
    const athensTransitGroup = L.layerGroup([athensRoutesLayer, athensStopsLayer, athensLiveBusLayer])

    const libraryLayer = L.layerGroup().addTo(map)
    const diningLayer = L.layerGroup().addTo(map)
    const gymLayer = L.layerGroup().addTo(map)
    const housingLayer = L.layerGroup().addTo(map)
    const academicsLayer = L.layerGroup().addTo(map)
    // Ephemeral directions search overlay (pins + drawn route) — not a persistent toggleable
    // layer like the others, so it's not part of layersRef/the Layers drawer.
    const directionsLayer = L.layerGroup().addTo(map)

    layersRef.current = {
      bus: busGroup,
      library: libraryLayer,
      dining: diningLayer,
      gym: gymLayer,
      housing: housingLayer,
      academics: academicsLayer,
      athensTransit: athensTransitGroup,
    }

    mapRef.current = map

    const housingMarkers: { name: string; marker: L.CircleMarker }[] = []
    const academicMarkers: { name: string; marker: L.Marker }[] = []
    const libraryMarkers: { name: string; marker: L.Marker }[] = []
    const diningMarkers: { name: string; marker: L.Marker }[] = []
    const gymMarkers: { name: string; marker: L.Marker }[] = []
    const routeEntries: { name: string; polylines: L.Polyline[] }[] = []
    const stopMarkers: { id: string; routeNames: string[]; marker: L.Marker; color: string }[] = []
    const athensRouteMarkers: { name: string; marker: L.Layer }[] = []
    map.on('zoom', () => {
      const scale = iconScaleForZoom(map.getZoom())
      stopMarkers.forEach(({ marker, color }) => marker.setIcon(stopMarkerIcon(color, scale)))
    })

    let footballMarker: L.Marker | null = null

    // Not part of the layer drawer / layersRef toggle system — this is a single fixed landmark
    // (same "always on" treatment as the campus boundary polygon), not a whole category of
    // markers a user would want to hide.
    function applyFootballMarker(games: FootballGame[]) {
      const now = Date.now()
      const gameDay = isFootballGameDay(games, now)
      const relevantGame = pickRelevantGame(games, now)
      if (!footballMarker) {
        footballMarker = L.marker(SANFORD_STADIUM_COORDS, { icon: footballIcon(gameDay) }).addTo(map)
      } else {
        footballMarker.setIcon(footballIcon(gameDay))
      }
      bindReactPopup(
        footballMarker,
        <MapFootballPopup
          game={relevantGame}
          onDirections={() =>
            startDirectionsTo({
              lat: SANFORD_STADIUM_COORDS[0],
              lng: SANFORD_STADIUM_COORDS[1],
              label: i18n.t('map.football.stadiumName'),
            })
          }
        />,
      )
    }

    let dormMarker: L.Marker | null = null

    function refreshDormHighlight(dorm: string | null) {
      housingMarkers.forEach(({ marker }) => {
        marker.setStyle({
          radius: BUILDING_DOT_RADIUS,
          color: HOUSING_DOT_COLOR,
          fillColor: HOUSING_DOT_COLOR,
          weight: 0,
          fillOpacity: 0.5,
        })
      })
      if (dormMarker) {
        housingLayer.removeLayer(dormMarker)
        dormMarker = null
      }
      if (!dorm) return
      const entry = housingMarkers.find((m) => m.name === dorm)
      if (!entry) return
      dormMarker = L.marker(entry.marker.getLatLng(), { icon: HOUSE_ICON, zIndexOffset: 500 }).addTo(housingLayer)
      bindReactPopup(
        dormMarker,
        <MapDormPopup
          buildingName={dorm}
          initialIsMyDorm
          onToggle={(next) => {
            const nextDorm = next ? dorm : null
            updateMapPreference({ myDormBuilding: nextDorm }).then((pref) => {
              refreshDormHighlight(pref.myDormBuilding)
            })
            setMyDormBuildingState(nextDorm)
          }}
          onDirections={() => {
            const { lat, lng } = entry.marker.getLatLng()
            startDirectionsTo({ lat, lng, label: dorm })
          }}
        />,
      )
    }

    // Only "my" academic buildings are ever created as markers (see the Academics fetch
    // below), so any academic marker that exists is always styled as "mine" — no separate
    // gray/highlighted distinction needed like the other categories have.
    function applyBuildingFilter(markers: { name: string; marker: L.Layer }[], layer: L.LayerGroup, selected: string[]) {
      const onlySelected = selected.length > 0 ? new Set(selected) : null
      markers.forEach(({ name, marker }) => {
        const shouldShow = !onlySelected || onlySelected.has(name)
        if (shouldShow) {
          if (!layer.hasLayer(marker)) marker.addTo(layer)
        } else {
          layer.removeLayer(marker)
        }
      })
    }

    function applyLibraryFilter(selected: string[]) {
      applyBuildingFilter(libraryMarkers, libraryLayer, selected)
    }
    function applyDiningFilter(selected: string[]) {
      applyBuildingFilter(diningMarkers, diningLayer, selected)
    }
    function applyGymFilter(selected: string[]) {
      applyBuildingFilter(gymMarkers, gymLayer, selected)
    }
    function applyAcademicsFilter(selected: string[]) {
      applyBuildingFilter(academicMarkers, academicsLayer, selected)
    }

    // Mirrors currentDisabledRoutes' pattern above — applyAthensTransitFilter is called with
    // the current selection every time it changes (see the useEffect on athensTransitPrefs.favorites),
    // and this closure variable lets loadAthensTransit re-apply that same current selection to
    // routes that don't exist yet at the time of that call (data loads lazily, after mount).
    let currentAthensSelected: string[] = []
    // Set by the bus sheet (mirrors UGA's busSheetFocus) while an Athens route's detail view
    // is open — overrides the normal favorites-checklist selection down to just that one route
    // (by its athensRouteLabel), the same way tapping any UGA route always previews it too.
    let athensSheetFocus: string | null = null
    const athensBusRouteLabelById = new Map<string, string>()
    // Athens stops aren't tracked immediately-added like before — see athensStopMarkers below.

    function applyAthensTransitFilter(selected: string[]) {
      currentAthensSelected = selected
      const effectiveSelected = athensSheetFocus ? [athensSheetFocus] : selected
      // Deliberately not applyBuildingFilter (whose "empty selected = show all" convention
      // fits library/dining/gym's small, curated lists) — Athens Transit is opt-in like the
      // bus sheet's UGA favorites: an empty list means nothing shows, not everything.
      athensRouteMarkers.forEach(({ name, marker }) => {
        const shouldShow = effectiveSelected.includes(name)
        if (shouldShow) {
          if (!athensRoutesLayer.hasLayer(marker)) marker.addTo(athensRoutesLayer)
        } else {
          athensRoutesLayer.removeLayer(marker)
        }
      })
      refreshAthensStopVisibility()
      refreshAthensBusVisibility()
    }

    function refreshAthensBusVisibility() {
      athensBusMarkers.forEach((marker, id) => {
        const routeLabel = athensBusRouteLabelById.get(id)
        // With a route focused, only its own buses show. Otherwise fall through to the
        // opt-in favorites list (currentAthensSelected) — not "show every bus", which would
        // undo the whole point of hiding everything until a route is favorited or opened.
        const shouldShow = athensSheetFocus
          ? routeLabel === athensSheetFocus
          : routeLabel != null && currentAthensSelected.includes(routeLabel)
        if (shouldShow) {
          if (!athensLiveBusLayer.hasLayer(marker)) marker.addTo(athensLiveBusLayer)
        } else {
          athensLiveBusLayer.removeLayer(marker)
        }
      })
    }

    // Real per-route stop membership from GTFS stop_times.txt/trips.txt (see AthensRoute.stopIds
    // and scripts/fetch-athens-transit-data.mjs) — replaces an earlier proximity-to-the-route's-
    // line approximation, which could both miss real stops (routes that loop back near their own
    // line elsewhere) and wrongly include stops that just happen to sit close to a route they
    // don't actually serve (routes bundled tightly downtown). With no route(s) in view (focused
    // or favorited), stops are hidden entirely: showing all 509 of them across every route with
    // no way to tell which belongs to what is just noise, not information.
    function refreshAthensStopVisibility() {
      const visibleRoutes = athensSheetFocus
        ? athensRoutesData.filter((route) => athensRouteLabel(route) === athensSheetFocus)
        : athensRoutesData.filter((route) => currentAthensSelected.includes(athensRouteLabel(route)))
      const visibleStopIds = new Set(visibleRoutes.flatMap((route) => route.stopIds))
      athensStopMarkers.forEach(({ id, marker }) => {
        const shouldShow = visibleStopIds.has(id)
        if (shouldShow) {
          if (!athensStopsLayer.hasLayer(marker)) marker.addTo(athensStopsLayer)
        } else {
          athensStopsLayer.removeLayer(marker)
        }
      })
    }

    function setAthensSheetFocus(routeLabel: string | null) {
      athensSheetFocus = routeLabel
      // applyAthensTransitFilter also refreshes stop/bus visibility, so this one call re-syncs
      // all three (routes, stops, live buses) to the new focus.
      applyAthensTransitFilter(currentAthensSelected)
    }

    // Exposed to the bus sheet: focuses the map on one Athens route (activating/loading the
    // layer first if this is the first time anything Athens-related has been touched) or clears
    // back to the normal favorites-checklist view when passed null.
    function focusAthensRoute(routeLabel: string | null) {
      setAthensSheetFocus(routeLabel)
      if (!routeLabel) return
      setAthensTransitActive(true)
      const route = athensRoutesData.find((candidate) => athensRouteLabel(candidate) === routeLabel)
      if (!route) return // Not loaded yet — the React effect re-calls this once athensRoutes populates.
      const bounds: L.LatLngExpression[] = []
      route.segments.forEach((segment) => bounds.push(...segment.map(([lat, lng]) => [lat, lng] as [number, number])))
      if (bounds.length === 0) return
      const basePadding = 24
      const busSheetHeight = busSheetRef.current?.getBoundingClientRect().height ?? 0
      map.fitBounds(L.latLngBounds(bounds), {
        paddingTopLeft: [basePadding, basePadding],
        paddingBottomRight: [basePadding, busSheetHeight + basePadding],
      })
    }

    function athensRouteLabel(route: AthensRoute) {
      return `${route.shortName} · ${route.longName}`
    }

    // Route/stop shapes barely change and are fetched once, lazily, the first time a user
    // actually turns this layer on (see setAthensTransitActive below) — not at mount like
    // every other layer's data, since most students riding only the UGA campus buses will
    // never load this ~190KB snapshot at all.
    let athensLoaded = false
    let athensRoutesData: AthensRoute[] = []
    const athensBusMarkers = new Map<string, L.Marker>()
    // Not added to athensStopsLayer at creation — refreshAthensStopVisibility decides which
    // (if any) actually show, based on the currently focused route.
    const athensStopMarkers: { id: string; marker: L.CircleMarker }[] = []
    let athensPollHandle: ReturnType<typeof setInterval> | null = null
    let lastAthensPollAt: number | null = null

    async function loadAthensTransit() {
      if (athensLoaded) return
      athensLoaded = true
      try {
        const { routes, stops } = await fetchAthensRoutesAndStops()
        if (cancelled) return
        athensRoutesData = routes

        routes.forEach((route) => {
          const label = athensRouteLabel(route)
          route.segments.forEach((segment) => {
            const polyline = L.polyline(segment, { color: route.color, weight: 3, opacity: 0.6 }).bindPopup(label)
            athensRouteMarkers.push({ name: label, marker: polyline })
          })
        })
        stops.forEach((stop) => {
          const marker = L.circleMarker([stop.latitude, stop.longitude], {
            radius: 3,
            color: category.athensTransit,
            fillColor: category.athensTransit,
            fillOpacity: 0.8,
            weight: 1,
            bubblingMouseEvents: false,
          }).bindPopup(stop.name)
          athensStopMarkers.push({ id: stop.id, marker })
        })

        setAthensRouteNames(routes.map(athensRouteLabel))
        applyAthensTransitFilter(currentAthensSelected)
        startAthensPolling()
      } catch {
        athensLoaded = false // Let a future toggle-on retry instead of failing silently forever.
      }
    }

    async function pollAthensBuses() {
      try {
        const buses = await fetchAthensBuses()
        if (cancelled) return

        const now = Date.now()
        const shouldAnimate = lastAthensPollAt != null && now - lastAthensPollAt < BUS_STALE_JUMP_THRESHOLD_MS
        lastAthensPollAt = now

        const seenIds = new Set<string>()
        buses.forEach((bus) => {
          seenIds.add(bus.id)
          const route = athensRoutesData.find((candidate) => candidate.id === bus.routeId)
          const routeLabel = route ? athensRouteLabel(route) : 'Athens Transit'
          const color = route?.color ?? category.athensTransit
          athensBusRouteLabelById.set(bus.id, routeLabel)
          const target = L.latLng(bus.latitude, bus.longitude)
          const existing = athensBusMarkers.get(bus.id)

          if (existing) {
            existing.setIcon(busHeadingIcon(color, bus.bearing))
            existing.setPopupContent(routeLabel)
            if (shouldAnimate) {
              animateMarkerTo(existing, target, BUS_POLL_INTERVAL_MS, () => cancelled, route?.segments)
            } else {
              existing.setLatLng(target)
            }
          } else {
            const marker = L.marker(target, { icon: busHeadingIcon(color, bus.bearing) }).bindPopup(routeLabel)
            athensBusMarkers.set(bus.id, marker)
          }
        })

        athensBusMarkers.forEach((marker, id) => {
          if (!seenIds.has(id)) {
            athensLiveBusLayer.removeLayer(marker)
            athensBusMarkers.delete(id)
            athensBusRouteLabelById.delete(id)
          }
        })

        refreshAthensBusVisibility()
        setAthensLiveBuses(buses)
      } catch {
        // Transient failure — keep the last known bus positions on screen.
      }
    }

    function startAthensPolling() {
      if (athensPollHandle) return
      pollAthensBuses()
      athensPollHandle = setInterval(pollAthensBuses, BUS_POLL_INTERVAL_MS)
    }

    function stopAthensPolling() {
      if (athensPollHandle) {
        clearInterval(athensPollHandle)
        athensPollHandle = null
      }
    }

    // A hidden layer's bus positions going stale doesn't matter, so polling simply pauses
    // while off instead of tracking anything to resume precisely — turning it back on jumps
    // straight to a fresh poll.
    function setAthensTransitActive(active: boolean) {
      if (active) {
        loadAthensTransit()
        startAthensPolling()
      } else {
        stopAthensPolling()
      }
    }

    // Set once fetchUgaBuildings() resolves in the Promise.all below — kept outside React
    // state since it only ever feeds this imperative Leaflet code, never rendered directly.
    let loadedBuildings: UgaBuilding[] = []
    // Candidate building set from the previous applyAcademicMarkers call — null until the
    // first call with buildings actually loaded, so that first call only seeds the baseline
    // instead of treating every already-persisted candidate as "newly added" (see below).
    let previousAcademicBuildingNames: Set<string> | null = null

    // Rebuilds "my academic buildings" markers from scratch every time it's called — driven
    // reactively by classEntriesQuery (see the useEffect above), not a one-off computation at
    // mount, so adding/removing a class on the Schedule page (which writes into that same
    // query's cache) is reflected here without needing to fully reload the map.
    // A "Set location" tap on the map (see SchedulePage's handlePickLocationOnMap) saves real
    // coordinates but a generic location label ("Selected location", not a building name) —
    // findBuildingByName alone would never match that text, so a class added this way silently
    // never got a marker. Snapping the tapped point to whichever building is actually closest
    // (within a building-footprint-sized radius, not campus-wide) covers that path in addition
    // to the free-text/autocomplete one.
    const PINNED_LOCATION_MAX_BUILDING_DISTANCE_METERS = 200
    function findBuildingForEntry(entry: {
      location?: string | null
      locationLat?: number | null
      locationLng?: number | null
    }): UgaBuilding | undefined {
      if (entry.locationLat != null && entry.locationLng != null) {
        let nearest: UgaBuilding | undefined
        let nearestDistance = Infinity
        loadedBuildings.forEach((building) => {
          const distance = haversineDistanceMeters(
            { lat: entry.locationLat!, lng: entry.locationLng! },
            { lat: building.latitude, lng: building.longitude },
          )
          if (distance < nearestDistance) {
            nearestDistance = distance
            nearest = building
          }
        })
        if (nearest && nearestDistance <= PINNED_LOCATION_MAX_BUILDING_DISTANCE_METERS) return nearest
      }
      return entry.location ? findBuildingByName(loadedBuildings, entry.location) : undefined
    }

    function applyAcademicMarkers(
      entries: {
        location?: string | null
        locationLat?: number | null
        locationLng?: number | null
        courseCode: string
        day: string
        startTime: string
        endTime: string
      }[],
      selected: string[],
    ) {
      const stalePreviousMarkers = new Set(academicMarkers.map(({ marker }) => marker))
      academicMarkers.forEach(({ marker }) => academicsLayer.removeLayer(marker))
      academicMarkers.length = 0
      const survivingZoomAwareMarkers = zoomAwareMarkers.filter((entry) => !stalePreviousMarkers.has(entry.marker))
      zoomAwareMarkers.length = 0
      zoomAwareMarkers.push(...survivingZoomAwareMarkers)
      if (loadedBuildings.length === 0) return

      const entriesByBuilding = new Map<string, MapAcademicClass[]>()
      entries.forEach((entry) => {
        const building = findBuildingForEntry(entry)
        if (!building) return
        const list = entriesByBuilding.get(building.name) ?? []
        list.push({ courseCode: entry.courseCode, day: entry.day, startTime: entry.startTime, endTime: entry.endTime })
        entriesByBuilding.set(building.name, list)
      })

      // Keep the "my academic buildings" checklist itself in sync with the schedule, not just
      // the markers on screen: once the user has ever unchecked one building, `selected` turns
      // from "empty = show everything" into an explicit whitelist (see applyBuildingFilter) —
      // a whitelist that never grows/shrinks again would silently hide a class added afterward,
      // and leave a stale, marker-less entry checked after its last class is removed. Diffing
      // against the candidate set from the *previous* call (not against `selected` itself, so a
      // building the user deliberately unchecked stays unchecked) adds newly-appeared buildings
      // and prunes ones that no longer have any class.
      const newBuildingNames = new Set(entriesByBuilding.keys())
      let effectiveSelected = selected
      if (previousAcademicBuildingNames === null) {
        previousAcademicBuildingNames = newBuildingNames
      } else {
        const added = Array.from(newBuildingNames).filter((name) => !previousAcademicBuildingNames!.has(name))
        previousAcademicBuildingNames = newBuildingNames
        if (selected.length > 0) {
          const pruned = selected.filter((name) => newBuildingNames.has(name))
          const next = [...pruned, ...added.filter((name) => !pruned.includes(name))]
          const changed = next.length !== selected.length || next.some((name, index) => name !== selected[index])
          if (changed) {
            effectiveSelected = next
            setSelectedAcademicBuildings(next)
            updateMapPreference({ myAcademicBuildings: next })
          }
        }
      }

      // Only buildings where the user actually has a class are ever created here — the "my
      // academic buildings" checklist filters which of those are visible, but every marker
      // that exists is by definition "mine", so it's always styled as highlighted.
      loadedBuildings
        .filter((building) => entriesByBuilding.has(building.name))
        .forEach((building) => {
          const marker = L.marker([building.latitude, building.longitude], { icon: MY_ACADEMIC_ICON })
          bindReactPopup(
            marker,
            <MapAcademicPopup
              buildingName={building.name}
              classes={entriesByBuilding.get(building.name) ?? []}
              onDirections={() =>
                startDirectionsTo({ lat: building.latitude, lng: building.longitude, label: building.name })
              }
            />,
          )
          academicMarkers.push({ name: building.name, marker })
          zoomAwareMarkers.push({ marker, fullIcon: MY_ACADEMIC_ICON, dotIcon: MY_ACADEMIC_DOT })
        })

      setAcademicCandidates(Array.from(entriesByBuilding.keys()).sort())
      applyAcademicsFilter(effectiveSelected)
      updateMarkerDetail()
    }

    let currentDisabledRoutes: string[] = busPrefs.disabledRoutes
    let currentHideAll: boolean = busPrefs.hideAll
    let currentOperatingOnly: boolean = busPrefs.operatingOnly
    let currentFavoriteRoutes: string[] = busPrefs.favoriteRoutes
    const currentRunningRoutes = new Set<string>()
    const busRouteById = new Map<string, string>()
    // Read by each stop popup's getArrivals (see MapStopPopup) to compute a live ETA —
    // updated at the top of every pollBuses tick, so a popup left open keeps tracking real
    // bus movement without needing its own separate fetch.
    let latestBuses: PassioBus[] = []

    // Overrides the normal layer-prefs visibility while a trip is on screen: 'hide-all' for a
    // walk-only option (no bus should be visible at all — nothing to disambiguate), or the
    // ridden route name(s) for a walk+bus option (a direct trip focuses one route, a one-
    // transfer trip focuses both — see planTrip/TripLeg — only those route(s)' lines, stops,
    // and live buses stay visible; every other route is hidden outright, not dimmed, so they
    // don't read as "you could also catch this one here"). Null outside of directions mode,
    // where the user's own layer prefs (currentHideAll/currentDisabledRoutes/currentOperatingOnly/
    // currentFavoriteRoutes) apply. A direct trip focuses one route, a one-transfer trip
    // focuses both — see planTrip/TripLeg.
    let directionsBusFocus: 'hide-all' | { routeNames: string[] } | null = null
    // Set by the bus sheet while a route's detail view is open — shows only that route
    // regardless of favorites/disabled/operatingOnly, so tapping any route in the list always
    // previews it immediately.
    let busSheetFocus: string | null = null
    // Set by tapping a stop row inside a route's detail view (see focusStop below) — shows
    // every route that actually serves that stop, not just the one currently selected.
    let stopFocus: string[] | null = null

    function refreshBusVisibility() {
      // Opt-in, not opt-out: a route is part of the default visible set only once it's
      // favorited (so a fresh install shows nothing until the user favorites or opens a route)
      // — currentDisabledRoutes/currentHideAll/currentOperatingOnly still layer on top exactly
      // as before, from the existing settings modal.
      const prefsShowRoute = (name: string) =>
        !currentHideAll &&
        currentFavoriteRoutes.includes(name) &&
        !currentDisabledRoutes.includes(name) &&
        (!currentOperatingOnly || currentRunningRoutes.has(name))

      const routeVisible = (name: string) => {
        if (directionsBusFocus === 'hide-all') return false
        if (directionsBusFocus) return directionsBusFocus.routeNames.includes(name)
        if (busSheetFocus) return name === busSheetFocus
        if (stopFocus) return stopFocus.includes(name)
        return prefsShowRoute(name)
      }
      // A stop is shown if any route that actually serves it (per PassioRoute.stops
      // membership — see stopMarkers.push below, not the unreliable PassioStop.routeName tag)
      // is currently visible — so it follows hideAll/per-route disable/operating-only exactly
      // like the routes themselves, just OR'd across every route touching that stop.
      const stopVisible = (routeNames: string[]) => {
        if (directionsBusFocus === 'hide-all') return false
        // Captured into a const before the closure below — TS can't narrow a mutable outer
        // `let` inside a nested callback, since it can't prove directionsBusFocus wasn't
        // reassigned by the time that callback runs.
        const focus = directionsBusFocus
        if (focus) return routeNames.some((name) => focus.routeNames.includes(name))
        if (busSheetFocus) return routeNames.includes(busSheetFocus)
        if (stopFocus) return routeNames.some((name) => stopFocus!.includes(name))
        return routeNames.some((name) => prefsShowRoute(name))
      }
      const focusedRoutes = directionsBusFocus && directionsBusFocus !== 'hide-all' ? directionsBusFocus.routeNames : null

      routeEntries.forEach(({ name, polylines }) => {
        const shouldShow = routeVisible(name)
        // The ridden route's own full line is drawn dashed — drawTripPlan then paints the
        // actual bus-leg segment as a solid line right on top of it (directionsLayer renders
        // above routesLayer), so only the part of that route NOT part of this trip reads as
        // dashed, and the ridden segment reads solid. Not "other routes are dashed" — other
        // routes aren't shown at all (shouldShow above already hides them entirely).
        const dashedForTrip = focusedRoutes !== null && focusedRoutes.includes(name)
        polylines.forEach((polyline) => {
          if (shouldShow) {
            if (!routesLayer.hasLayer(polyline)) polyline.addTo(routesLayer)
          } else {
            routesLayer.removeLayer(polyline)
          }
          polyline.setStyle(
            dashedForTrip
              ? { weight: 3, opacity: 0.55, dashArray: '4 8' }
              : { weight: 3, opacity: 0.6, dashArray: undefined },
          )
        })
      })

      stopMarkers.forEach(({ routeNames, marker }) => {
        const shouldShow = stopVisible(routeNames)
        if (shouldShow) {
          if (!stopsLayer.hasLayer(marker)) marker.addTo(stopsLayer)
        } else {
          stopsLayer.removeLayer(marker)
        }
      })

      busMarkers.forEach((marker, id) => {
        const busRoute = busRouteById.get(id)
        const shouldShow = !busRoute || routeVisible(busRoute)
        if (shouldShow) {
          if (!liveBusLayer.hasLayer(marker)) marker.addTo(liveBusLayer)
        } else {
          liveBusLayer.removeLayer(marker)
        }
      })
    }

    function applyBusFilter(disabledRoutes: string[], hideAll: boolean, operatingOnly: boolean, favoriteRoutes: string[]) {
      currentDisabledRoutes = disabledRoutes
      currentHideAll = hideAll
      currentOperatingOnly = operatingOnly
      currentFavoriteRoutes = favoriteRoutes
      refreshBusVisibility()
    }

    function setDirectionsBusFocus(focus: 'hide-all' | { routeNames: string[] } | null) {
      directionsBusFocus = focus
      refreshBusVisibility()
    }

    function setBusSheetFocus(routeName: string | null) {
      busSheetFocus = routeName
      refreshBusVisibility()
    }

    function setStopFocus(routeNames: string[] | null) {
      stopFocus = routeNames
      refreshBusVisibility()
    }

    // Fits the map to a route's full real trace (not just its stops) so its whole loop is
    // visible when the bus sheet's detail view opens for it — same asymmetric-padding idea as
    // drawTripPlan's fitBounds, but padded for the bus sheet's own docked height instead.
    function focusRouteBounds(routeName: string) {
      const entry = routeEntries.find((route) => route.name === routeName)
      if (!entry) return
      const bounds: L.LatLngExpression[] = []
      entry.polylines.forEach((polyline) => bounds.push(...(polyline.getLatLngs() as L.LatLng[])))
      if (bounds.length === 0) return

      const basePadding = 24
      const busSheetHeight = busSheetRef.current?.getBoundingClientRect().height ?? 0
      map.fitBounds(L.latLngBounds(bounds), {
        paddingTopLeft: [basePadding, basePadding],
        paddingBottomRight: [basePadding, busSheetHeight + basePadding],
      })
    }

    // Tapping a stop row inside a route's detail view: flies to that stop, opens its existing
    // MapStopPopup (already lists every route serving it with a live ETA — no need to rebuild
    // that here), and shows every one of those routes together on the map.
    function focusStop(stopId: string) {
      const entry = stopMarkers.find((candidate) => candidate.id === stopId)
      if (!entry) return
      setStopFocus(entry.routeNames)
      map.flyTo(entry.marker.getLatLng(), FOCUS_ZOOM, { duration: FOCUS_FLY_DURATION_S })
      entry.marker.openPopup()
    }

    let originMarker: L.Marker | null = null
    let destinationMarker: L.Marker | null = null
    let tripPolylines: L.Polyline[] = []
    let tripMarkers: L.Marker[] = []

    function setDirectionsMarkers(origin: LatLng | null, destination: LatLng | null) {
      if (originMarker) {
        directionsLayer.removeLayer(originMarker)
        originMarker = null
      }
      if (destinationMarker) {
        directionsLayer.removeLayer(destinationMarker)
        destinationMarker = null
      }
      if (origin) {
        originMarker = L.marker([origin.lat, origin.lng], {
          icon: directionsPinIcon(category.directionsOrigin, 'A'),
          zIndexOffset: 900,
        }).addTo(directionsLayer)
      }
      if (destination) {
        destinationMarker = L.marker([destination.lat, destination.lng], {
          icon: directionsPinIcon(category.directionsDestination, 'B'),
          zIndexOffset: 900,
        }).addTo(directionsLayer)
      }
    }

    function drawTripPlan(plan: TripPlan | null, selected: 'walk-only' | 'walk-bus') {
      tripPolylines.forEach((polyline) => directionsLayer.removeLayer(polyline))
      tripPolylines = []
      tripMarkers.forEach((marker) => directionsLayer.removeLayer(marker))
      tripMarkers = []

      const option = plan && selected === 'walk-bus' && plan.walkBus ? plan.walkBus : plan?.walkOnly
      const busLegs = option?.legs.filter((leg): leg is Extract<TripLeg, { kind: 'bus' }> => leg.kind === 'bus') ?? []
      // No plan yet → back to the user's own layer prefs. A plan with no bus leg (walk-only
      // selected, or no bus option exists at all) → hide every bus route/stop/live bus, since
      // none of them are part of this trip. Bus leg(s) → focus down to just the ridden route(s)
      // (one for a direct trip, two for a one-transfer trip — see TripLeg/planTrip).
      setDirectionsBusFocus(
        !plan || !option ? null : busLegs.length > 0 ? { routeNames: [...new Set(busLegs.map((leg) => leg.routeName))] } : 'hide-all',
      )

      if (!plan || !option) return
      // A route about to cover the map is more useful than whatever popup happens to still be
      // open from before the search — close it instead of leaving it obstructing the view.
      map.closePopup()
      const bounds: L.LatLngExpression[] = []

      option.legs.forEach((leg) => {
        if (leg.kind === 'walk') {
          const latlngs = leg.route.coordinates.map((point) => [point.lat, point.lng] as [number, number])
          if (latlngs.length < 2) return
          tripPolylines.push(
            L.polyline(latlngs, {
              color: category.directionsWalk,
              weight: 4,
              opacity: 0.85,
              dashArray: '2 8',
              lineCap: 'round',
            }).addTo(directionsLayer),
          )
          bounds.push(...latlngs)
        } else {
          const latlngs = leg.coordinates.map((point) => [point.lat, point.lng] as [number, number])
          if (latlngs.length < 2) return
          // A dark halo underneath, wider than the colored line itself, so the ridden segment
          // reads as unmistakably "the thing to follow" against a busy basemap regardless of
          // the route's own color (a light yellow/green route line has very little contrast
          // against light basemap terrain without one) — the same technique Google Maps' own
          // transit line rendering uses.
          tripPolylines.push(
            L.polyline(latlngs, { color: '#000', weight: 10, opacity: 0.35, lineCap: 'round' }).addTo(directionsLayer),
          )
          tripPolylines.push(
            L.polyline(latlngs, { color: leg.routeColor, weight: 7, opacity: 1, lineCap: 'round' }).addTo(directionsLayer),
          )
          // The line's color alone doesn't say which route it is — drop the route's own
          // letter/code at the midpoint of the ridden segment so it's identifiable without
          // having to click through to a popup.
          const midpoint = latlngs[Math.floor(latlngs.length / 2)]
          tripMarkers.push(
            L.marker(midpoint, { icon: routeCodeMarkerIcon(leg.routeColor, leg.routeCode), zIndexOffset: 950 }).addTo(
              directionsLayer,
            ),
          )
          bounds.push(...latlngs)
        }
      })

      if (bounds.length > 0) {
        // Asymmetric padding, not a flat [48, 48] — the top bar (origin/destination fields)
        // and bottom sheet (results/nav HUD) each cover real screen space, so fitBounds needs
        // to know their actual rendered heights or it'll happily center part of the route
        // right underneath one of them.
        const basePadding = 24
        const topBarHeight = topBarRef.current?.getBoundingClientRect().height ?? 0
        const bottomSheetHeight = bottomSheetRef.current?.getBoundingClientRect().height ?? 0
        map.fitBounds(L.latLngBounds(bounds), {
          paddingTopLeft: [basePadding, topBarHeight + basePadding],
          paddingBottomRight: [basePadding, bottomSheetHeight + basePadding],
        })
      }
    }

    let pickMode: 'origin' | 'destination' | 'return' | null = null

    // Setters from useState are stable across renders (same pattern as setMyDormBuildingState
    // being called directly from this closure elsewhere), so they're safe to close over here
    // without needing to flow through mapActionsRef.
    map.on('click', (event: L.LeafletMouseEvent) => {
      if (!pickMode) return
      if (pickMode === 'return') {
        const pick = pendingPickIntentRef.current
        setPickingFor(null)
        if (pick) {
          navRouteNavigate(pick.returnTo, {
            replace: true,
            state: { draft: pick.draft, pickedLocation: { lat: event.latlng.lat, lng: event.latlng.lng, label: pick.pointLabel } },
          })
        }
        return
      }
      const label = i18n.t('map.directions.pickedPointLabel')
      const point: DirectionsPoint = { lat: event.latlng.lat, lng: event.latlng.lng, label, source: 'map' }
      if (pickMode === 'origin') {
        setOriginPoint(point)
        setOriginInputValue(label)
      } else {
        setDestinationPoint(point)
        setDestinationInputValue(label)
      }
      setPickingFor(null)
    })

    // The "Directions" button inside every non-bus popup calls this (see startDirectionsTo
    // in mapActionsRef) — matches the Google Maps flow of tapping a place then Directions:
    // destination is that place, origin defaults to wherever the GPS dot currently is.
    function startDirectionsTo(point: { lat: number; lng: number; label: string }) {
      setDestinationPoint({ lat: point.lat, lng: point.lng, label: point.label, source: 'building' })
      setDestinationInputValue(point.label)
      if (latestUserLocation) {
        const label = i18n.t('map.directions.originGpsLabel')
        setOriginPoint({ ...latestUserLocation, label, source: 'gps' })
        setOriginInputValue(label)
      } else {
        setOriginPoint(null)
        setOriginInputValue('')
      }
      setTripPlan(null)
      setTripError(null)
      setNavigating(false)
      setActiveLegIndex(0)
      setDirectionsPanelOpen(true)
      setAutoSearchPending(true)
    }

    let rippleMarker: L.Marker | null = null
    let rippleTimeout: ReturnType<typeof setTimeout> | null = null

    function focusOnPoint(point: { lat: number; lng: number }) {
      map.flyTo([point.lat, point.lng], FOCUS_ZOOM, { duration: FOCUS_FLY_DURATION_S })

      if (rippleTimeout) clearTimeout(rippleTimeout)
      if (rippleMarker) map.removeLayer(rippleMarker)
      rippleMarker = L.marker([point.lat, point.lng], { icon: RIPPLE_ICON, interactive: false, zIndexOffset: 1000 }).addTo(
        map,
      )
      rippleTimeout = setTimeout(() => {
        if (rippleMarker) map.removeLayer(rippleMarker)
        rippleMarker = null
      }, RIPPLE_DURATION_MS)
    }

    // Jumping to a search result from the search panel. A plain focusOnPoint ripple works for
    // a quick glance, but a search result is usually someone trying to actually identify a
    // building by name — so this also drops a real, labeled, popup-bound marker (replacing
    // whichever one the last search selected), same as tapping an existing library/dining/gym
    // marker would show, even for buildings (most academic ones) that have no marker of their
    // own on the map otherwise.
    let searchResultMarker: L.Marker | null = null

    function focusOnBuilding(building: UgaBuilding) {
      map.flyTo([building.latitude, building.longitude], FOCUS_ZOOM, { duration: FOCUS_FLY_DURATION_S })

      if (searchResultMarker) map.removeLayer(searchResultMarker)
      searchResultMarker = L.marker([building.latitude, building.longitude], { icon: SEARCH_RESULT_ICON }).addTo(map)
      bindReactPopup(
        searchResultMarker,
        <MapInfoPopup
          name={building.name}
          onDirections={() =>
            startDirectionsTo({ lat: building.latitude, lng: building.longitude, label: building.name })
          }
        />,
      )
      searchResultMarker.openPopup()
    }

    mapActionsRef.current = {
      applyLibraryFilter,
      applyDiningFilter,
      applyGymFilter,
      applyAcademicMarkers,
      applyBusFilter,
      setBusSheetFocus,
      focusRouteBounds,
      focusStop,
      setStopFocus,
      applyAthensTransitFilter,
      setAthensTransitActive,
      focusAthensRoute,
      setMyDorm: (buildingName) => {
        updateMapPreference({ myDormBuilding: buildingName }).then((pref) => {
          refreshDormHighlight(pref.myDormBuilding)
        })
        setMyDormBuildingState(buildingName)
      },
      setDirectionsMarkers,
      drawTripPlan,
      setPickMode: (mode) => {
        pickMode = mode
      },
      startDirectionsTo,
      focusOnPoint,
      focusOnBuilding,
      applyFootballMarker,
      getLatestBuses: () => latestBuses,
    }

    applyFootballMarker([])

    // Apply the Dining tab's pending "See Location"/"Get Directions" navigation intent (if
    // any) now that startDirectionsTo/focusOnPoint exist, then scrub it from router state so
    // navigating back to /map later (or refreshing) doesn't replay it. Deliberately NOT nulled
    // out on the ref itself — this effect has a `[]` dep array, so in dev StrictMode it mounts,
    // cleans up (tearing down this exact map instance), and mounts again; nulling the ref here
    // would make the intent fire only on the first, immediately-discarded map and never on the
    // second one that actually survives and reaches the screen.
    const pendingIntent = pendingMapIntentRef.current
    if (pendingIntent) {
      // The GPS watch above centers the map on the user's own position the first time a fix
      // arrives (see the `!hasCentered` branch in startTracking) — without this, that auto-center
      // can land moments after focusOnPoint's flyTo and silently drag the view back to the
      // user, undoing the very thing "See Location"/"Get Directions" just did.
      hasCentered = true
      if (pendingIntent.type === 'directions') {
        startDirectionsTo(pendingIntent)
        // This runs synchronously at mount, well before geolocation.watchPosition's first
        // callback has any real chance to land — flag it so fillOriginFromGpsIfAwaiting can
        // backfill "My current location" (and retrigger the search) the moment a fix arrives.
        if (!latestUserLocation) awaitingGpsForDirections = true
      } else {
        focusOnPoint(pendingIntent)
      }
      navRouteNavigate(navRouteLocation.pathname, { replace: true, state: null })
    } else if (pendingPickIntentRef.current) {
      setPickingFor('return')
      navRouteNavigate(navRouteLocation.pathname, { replace: true, state: null })
    }

    let cancelled = false

    Promise.all([fetchUgaBuildings(), fetchLibraryHoursToday(), fetchMapPreference()])
      .then(([buildings, libraryHours, mapPreference]) => {
        if (cancelled) return

        loadedBuildings = buildings
        setBuildingsLoadedTick((tick) => tick + 1)

        const addNamedMarkers = (
          names: string[],
          markerIcon: L.DivIcon,
          dotIcon: L.DivIcon,
          trackArray: { name: string; marker: L.Marker }[],
          popupContent: (building: UgaBuilding) => ReactNode,
        ) => {
          names.forEach((name) => {
            const building = findBuildingByName(buildings, name)
            if (!building) return
            const marker = L.marker([building.latitude, building.longitude], { icon: markerIcon })
            bindReactPopup(marker, popupContent(building))
            zoomAwareMarkers.push({ marker, fullIcon: markerIcon, dotIcon })
            trackArray.push({ name: building.name, marker })
          })
        }

        const directionsToBuilding = (building: UgaBuilding) => () =>
          startDirectionsTo({ lat: building.latitude, lng: building.longitude, label: building.name })

        addNamedMarkers(LIBRARY_BUILDING_NAMES, LIBRARY_ICON, LIBRARY_DOT, libraryMarkers, (building) => (
          <MapInfoPopup
            name={building.name}
            hours={libraryHours[building.name]}
            onDirections={directionsToBuilding(building)}
          />
        ))
        addNamedMarkers(DINING_BUILDING_NAMES, DINING_ICON, DINING_DOT, diningMarkers, (building) => {
          const hall = getDiningHallByBuildingName(building.name)
          return hall ? (
            <MapDiningPopup hall={hall} label={building.name} onDirections={directionsToBuilding(building)} />
          ) : (
            <MapInfoPopup name={building.name} onDirections={directionsToBuilding(building)} />
          )
        })
        addNamedMarkers(GYM_BUILDING_NAMES, GYM_ICON, GYM_DOT, gymMarkers, (building) => {
          const label = building.name === 'Pound Hall' ? 'Pound Hall & Wheeler Gym' : building.name
          const hours = getGymHoursTodayByBuildingName(building.name)
          return <MapInfoPopup name={label} hours={hours} onDirections={directionsToBuilding(building)} />
        })

        // Tiny dots for now — barely visible until you zoom in, just enough to click.
        // Tapping one lets you flag it as "my dorm" / shows your classes there.
        buildings
          .filter((building) => building.buildingUse === 'Housing')
          .forEach((building) => {
            const marker = L.circleMarker([building.latitude, building.longitude], {
              radius: BUILDING_DOT_RADIUS,
              color: HOUSING_DOT_COLOR,
              fillColor: HOUSING_DOT_COLOR,
              fillOpacity: 0.5,
              weight: 0,
              // Path defaults to bubbling clicks up to the map — without this, tapping a dot
              // while picking a directions point would both open its popup AND drop a pin.
              bubblingMouseEvents: false,
            }).addTo(housingLayer)
            bindReactPopup(marker, (
              <MapDormPopup
                buildingName={building.name}
                initialIsMyDorm={mapPreference.myDormBuilding === building.name}
                onToggle={(next) => {
                  updateMapPreference({ myDormBuilding: next ? building.name : null }).then((pref) => {
                    refreshDormHighlight(pref.myDormBuilding)
                  })
                  setMyDormBuildingState(next ? building.name : null)
                }}
                onDirections={() =>
                  startDirectionsTo({ lat: building.latitude, lng: building.longitude, label: building.name })
                }
              />
            ))
            housingMarkers.push({ name: building.name, marker })
          })

        refreshDormHighlight(mapPreference.myDormBuilding)
        applyLibraryFilter(libraryPrefs.favorites)
        applyDiningFilter(diningPrefs.favorites)
        applyGymFilter(gymPrefs.favorites)
        updateMarkerDetail()

        setMyDormBuildingState(mapPreference.myDormBuilding)
        setHousingBuildingNames(
          buildings
            .filter((building) => building.buildingUse === 'Housing')
            .map((building) => building.name)
            .sort(),
        )
        setSelectedAcademicBuildings(mapPreference.myAcademicBuildings)
        setAllBuildingNames(buildings.map((building) => building.name).sort())
        setAllBuildings(buildings)
      })
      .catch(() => {
        // Campus building/class layers are a nice-to-have — ignore transient failures.
      })

    // Route traces by name, so a live bus marker can animate along its own route's roads.
    const ugaRouteSegmentsByName = new Map<string, [number, number][][]>()

    queryClient
      .fetchQuery({
        queryKey: ['ugaRoutesAndStops'],
        queryFn: fetchUgaRoutesAndStops,
        staleTime: 30 * 60_000,
      })
      .then(({ routes, stops }) => {
        if (cancelled) return

        routes.forEach((route) => {
          ugaRouteSegmentsByName.set(route.name, route.segments)
          const polylines = route.segments.map((segment) =>
            L.polyline(segment, {
              color: route.color,
              weight: 3,
              opacity: 0.6,
            }).bindPopup(route.name),
          )
          routeEntries.push({ name: route.name, polylines })
        })

        stops.forEach((stop) => {
          const marker = L.marker([stop.latitude, stop.longitude], {
            icon: stopMarkerIcon(stop.color, iconScaleForZoom(map.getZoom())),
            bubblingMouseEvents: false,
          })
          bindReactPopup(
            marker,
            <MapStopPopup stopName={stop.name} getArrivals={() => computeStopArrivals(stop, routes, latestBuses)} />,
          )
          const routeNames = routes.filter((route) => route.stops.some((rs) => rs.id === stop.id)).map((route) => route.name)
          stopMarkers.push({ id: stop.id, routeNames, marker, color: stop.color })
        })

        applyBusFilter(currentDisabledRoutes, currentHideAll, currentOperatingOnly, currentFavoriteRoutes)
        setBusRoutes(routes.map((route) => ({ name: route.name, code: route.code, color: route.color })))
        setRoutes(routes)
      })
      .catch(() => {
        // Routes/stops are a nice-to-have layer — ignore transient failures.
      })

    const busMarkers = new Map<string, L.Marker>()
    let lastUgaPollAt: number | null = null

    async function pollBuses() {
      try {
        const buses = await fetchUgaBuses()
        if (cancelled) return
        latestBuses = buses

        const now = Date.now()
        const shouldAnimate = lastUgaPollAt != null && now - lastUgaPollAt < BUS_STALE_JUMP_THRESHOLD_MS
        lastUgaPollAt = now

        const seenIds = new Set<string>()
        currentRunningRoutes.clear()

        buses.forEach((bus) => {
          seenIds.add(bus.id)
          if (bus.route) currentRunningRoutes.add(bus.route)
          busRouteById.set(bus.id, bus.route)
          const target = L.latLng(bus.latitude, bus.longitude)
          const existing = busMarkers.get(bus.id)

          if (existing) {
            existing.setIcon(busHeadingIcon(bus.color, bus.course))
            existing.setPopupContent(bus.route || 'DawgHub Bus')
            if (shouldAnimate) {
              animateMarkerTo(
                existing,
                target,
                BUS_POLL_INTERVAL_MS,
                () => cancelled,
                ugaRouteSegmentsByName.get(bus.route),
              )
            } else {
              existing.setLatLng(target)
            }
          } else {
            const marker = L.marker(target, { icon: busHeadingIcon(bus.color, bus.course) }).bindPopup(
              bus.route || 'DawgHub Bus',
            )
            busMarkers.set(bus.id, marker)
          }
        })

        busMarkers.forEach((marker, id) => {
          if (!seenIds.has(id)) {
            liveBusLayer.removeLayer(marker)
            busMarkers.delete(id)
            busRouteById.delete(id)
          }
        })

        setRunningRoutes(new Set(currentRunningRoutes))
        setLiveBuses(buses)
        applyBusFilter(currentDisabledRoutes, currentHideAll, currentOperatingOnly, currentFavoriteRoutes)
      } catch {
        // Transient failure — keep the last known bus positions on screen.
      }
    }

    pollBuses()
    const interval = setInterval(pollBuses, BUS_POLL_INTERVAL_MS)

    // Coming back from a backgrounded tab shouldn't wait up to BUS_POLL_INTERVAL_MS for the
    // next scheduled tick — poll immediately so the snap-instead-of-animate gap check above
    // sees a fresh position right away instead of the map sitting on stale ones a while longer.
    function handleVisibilityChange() {
      if (document.visibilityState !== 'visible') return
      pollBuses()
      if (athensPollHandle) pollAthensBuses()
    }
    document.addEventListener('visibilitychange', handleVisibilityChange)

    return () => {
      cancelled = true
      clearInterval(interval)
      stopAthensPolling()
      document.removeEventListener('visibilitychange', handleVisibilityChange)
      if (rippleTimeout) clearTimeout(rippleTimeout)
      if (watchId !== null) navigator.geolocation.clearWatch(watchId)
      window.removeEventListener('deviceorientationabsolute', handleOrientation)
      window.removeEventListener('deviceorientation', handleOrientation)
      map.remove()
      mapRef.current = null
      layersRef.current = null
    }
  }, [])

  function toggleLayer(key: LayerKey) {
    setVisible((prev) => {
      const next = { ...prev, [key]: !prev[key] }
      const map = mapRef.current
      const layer = layersRef.current?.[key]
      if (map && layer) {
        if (next[key]) layer.addTo(map)
        else map.removeLayer(layer)
      }
      return next
    })
  }

  const librarySubtitle =
    libraryPrefs.favorites.length === 0
      ? t('map.showAll')
      : t('map.selectedCount', { count: libraryPrefs.favorites.length })
  const diningSubtitle =
    diningPrefs.favorites.length === 0
      ? t('map.showAll')
      : t('map.selectedCount', { count: diningPrefs.favorites.length })
  const gymSubtitle =
    gymPrefs.favorites.length === 0 ? t('map.showAll') : t('map.selectedCount', { count: gymPrefs.favorites.length })
  const housingSubtitle = myDormBuilding ?? t('map.notSet')
  const academicsSubtitle =
    academicCandidates.length === 0
      ? t('map.noAcademicCandidates')
      : selectedAcademicBuildings.length === 0
        ? t('map.showAll')
        : t('map.selectedCount', { count: selectedAcademicBuildings.length })
  // Opt-in like the bus sheet's UGA favorites, not "empty = show all" like the other
  // drawer checklists (library/dining/gym) — Athens Transit is a whole separate city system
  // (18 routes, 500+ stops), so nothing shows until a route is favorited or opened.
  const athensTransitSubtitle =
    athensTransitPrefs.favorites.length === 0
      ? t('map.showNone')
      : t('map.selectedCount', { count: athensTransitPrefs.favorites.length })

  const drawerRows: { key: LayerKey; icon: IconDefinition; color: string; label: string; subtitle: string }[] = [
    {
      key: 'library',
      icon: BOOK_OPEN_READER_ICON,
      color: category.library,
      label: t('map.legend.library'),
      subtitle: librarySubtitle,
    },
    {
      key: 'dining',
      icon: UTENSILS_ICON_DEF,
      color: category.dining,
      label: t('map.legend.dining'),
      subtitle: diningSubtitle,
    },
    { key: 'gym', icon: DUMBBELL_ICON_DEF, color: category.gym, label: t('map.legend.gym'), subtitle: gymSubtitle },
    {
      key: 'housing',
      icon: faHouse,
      color: HOUSING_DOT_COLOR,
      label: t('map.legend.housing'),
      subtitle: housingSubtitle,
    },
    {
      key: 'academics',
      icon: BOOK_OPEN_READER_ICON,
      color: ACADEMICS_DOT_COLOR,
      label: t('map.legend.academics'),
      subtitle: academicsSubtitle,
    },
    {
      key: 'athensTransit',
      icon: faBus,
      color: category.athensTransit,
      label: t('map.legend.athensTransit'),
      subtitle: athensTransitSubtitle,
    },
  ]

  function openRow(key: LayerKey) {
    if (key === 'housing') setDormInputValue(myDormBuilding ?? '')
    setActiveModal(key)
  }

  function handleOriginInputChange(value: string) {
    setOriginInputValue(value)
    setOriginPoint(null)
  }
  function handleDestinationInputChange(value: string) {
    setDestinationInputValue(value)
    setDestinationPoint(null)
  }

  function handleSwapPoints() {
    const nextOriginPoint = destinationPoint
    const nextOriginInput = destinationInputValue
    setDestinationPoint(originPoint)
    setDestinationInputValue(originInputValue)
    setOriginPoint(nextOriginPoint)
    setOriginInputValue(nextOriginInput)
  }

  function useMyLocationForOrigin() {
    if (!currentUserLocation) return
    const label = t('map.directions.originGpsLabel')
    setOriginPoint({ ...currentUserLocation, label, source: 'gps' })
    setOriginInputValue(label)
  }
  function useMyLocationForDestination() {
    if (!currentUserLocation) return
    const label = t('map.directions.originGpsLabel')
    setDestinationPoint({ ...currentUserLocation, label, source: 'gps' })
    setDestinationInputValue(label)
  }

  // Backs out of a route's detail view to the always-visible chip row — there's no "closed"
  // state for the dock itself anymore, only "nothing selected" vs. "a route selected".
  function clearBusSelection() {
    setSelectedBusRoute(null)
    setSelectedAthensRoute(null)
    setFocusedStopId(null)
    setShowBusScheduleModal(false)
  }

  // Dragging the handle resizes the dock's own height live (height mutated directly on
  // busSheetRef, not via transform, and not max-height either — see below) between its collapsed
  // peek height and the expanded height, matching how Toss/당근마켓-style bottom sheets behave
  // (the sheet's bottom edge always stays glued to the screen edge; only its top edge moves with
  // the finger). An earlier version of this gesture translateY'd the whole dock and, since it's
  // bottom-anchored, opened a visible gap underneath revealing the map/attribution behind it —
  // the literal bug behind "바텀시트 하단 UI도 좀 이상하게 작동하네". A version after that used
  // max-height instead of transform (no more gap), but max-height is only a ceiling — since the
  // collapsed chip row's own content is shorter than that ceiling, the box never actually grew
  // on screen until the ceiling finally exceeded the box's natural content size, so the drag still
  // read as unresponsive for the first chunk of movement. height forces the box to exactly that
  // size regardless of its content, which is why the content swap below (commit) has to happen
  // almost immediately — otherwise a growing box would just reveal blank space under whichever
  // content it started with instead of being filled by it. This is a CEILING in the CSS (the
  // collapsed chip row's real content is usually shorter, ~96px), not the box's actual resting
  // height — using it directly as the drag's lower bound meant a drag (or even a plain tap, once
  // the handle's hit area was big enough to reliably register pointermove at all) starting from
  // the real ~96px would read as "already past the bound", triggering rubber-band resistance that
  // yanked the box up toward 110px on touch alone — a visible, unintended jump on a mere click
  // ("손잡이를 클릭만 해도 바텀시트가 점프하는게 있네"). See peekFloorPx below for the fix.
  const BUS_DOCK_PEEK_PX = 110
  const BUS_DOCK_EXPANDED_VH_FRACTION = 0.42
  // Past this much vertical movement (either direction), the dock commits to showing that
  // direction's content (chip row vs. expanded list) for the rest of the drag — small enough
  // that the "wrong content clipped to a tiny sliver" window right at drag start is imperceptible,
  // but large enough to ignore pointer jitter. Re-evaluated on every pointermove (not a one-time
  // latch), so changing your mind mid-drag and dragging back the other way is handled the same way.
  const BUS_DOCK_COMMIT_PX = 6
  // Separate, larger threshold for "was the whole gesture actually a drag, or just a tap?" at
  // release — a real drag almost always ends up well past BUS_DOCK_COMMIT_PX, so this only
  // matters for telling a genuine tap-to-toggle apart from a very short deliberate drag.
  const BUS_DOCK_DRAG_THRESHOLD_PX = 16
  // A flick past this speed (px/ms) commits to that direction on release regardless of distance
  // dragged — without it, a fast short flick (very natural, very common on a real phone) would
  // fall back to "whichever content is already committed", which can be wrong for a flick that
  // reverses direction right at the end.
  const BUS_DOCK_FLICK_VELOCITY_PX_MS = 0.5
  // Fraction of any movement past the peek/expanded bounds that's still let through, diminishing
  // the further past the bound you go — a plain Math.max/min hard-clamps the height the instant
  // you reach either end, which stops the drag dead like hitting a wall. Letting it keep moving a
  // little, with resistance, is what makes the gesture feel soft/springy instead of rigid
  // ("아직도 바텀시트 드래그가 너무 불편해... 야들야들하게" feedback) — paired with
  // sheetSnapEasing's overshoot-then-settle animation in MapPage.style.ts for the release side of
  // the same feel.
  const BUS_DOCK_RUBBER_BAND_RESISTANCE = 0.35

  function busDockExpandedHeightPx() {
    return window.innerHeight * BUS_DOCK_EXPANDED_VH_FRACTION
  }

  // Must match MapPage.style.ts's own BusDock settle transition duration (motion.duration.slow) —
  // this is when the explicit inline height set by settleBusDock below gets released back to
  // flexible max-height-based sizing.
  const BUS_DOCK_SETTLE_DURATION_MS = 320

  // Runs once per release, after the final state (busDockExpanded/clearBusSelection/
  // busDockDragging) has already committed to the DOM via flushSync. Transitioning max-height
  // itself (the earlier approach) meant the transition animated from whatever max-height value
  // was in effect *during* the drag (80vh, a value with no real meaning — just large enough to
  // never clamp the live inline height) to the real settled ceiling, so the box visibly ballooned
  // out to ~80% of the viewport before correcting back down to the actual target — a real, glaring
  // glitch, not just a cosmetic "lacks spring" issue. This instead measures the box's true natural
  // height under the now-committed content/ceiling (briefly clearing the inline height to read it,
  // then restoring it with no visible effect since nothing paints between those two synchronous
  // writes) and transitions the `height` property directly from where the drag left off to that
  // real target — a property whose start and end values are both fully known, so there's no
  // phantom intermediate value for the animation to pass through.
  // fromHeightPx is measured by the caller BEFORE the final state commits: when nothing set an
  // inline height (a drag too short to reach pointermove), the box already sits at its new
  // natural size by the time this runs, and measuring here would animate from the target to itself.
  function settleBusDock(fromHeightPx: number) {
    const el = busSheetRef.current
    if (!el) return
    el.style.height = ''
    const targetHeightPx = el.getBoundingClientRect().height
    el.style.height = `${fromHeightPx}px`
    // Forces the browser to acknowledge fromHeightPx as the element's current style before the
    // next line changes it again — without this, the two synchronous writes to `height` could be
    // coalesced into just the final value, with nothing left for the transition to animate from.
    void el.offsetHeight
    el.style.height = `${targetHeightPx}px`
    window.setTimeout(() => {
      if (busSheetRef.current === el) el.style.height = ''
    }, BUS_DOCK_SETTLE_DURATION_MS)
  }

  // The real lower bound for a given drag — whichever is smaller, the nominal constant or the
  // box's own actual height where this drag started. A drag starting from the real (shorter)
  // collapsed content never reads as "already past the floor" this way; a drag starting from the
  // expanded state still floors out at the nominal peek height like before.
  function busDockPeekFloorPx(baseHeight: number) {
    return Math.min(BUS_DOCK_PEEK_PX, baseHeight)
  }

  function applyBusDockRubberBand(rawHeight: number, min: number, max: number) {
    if (rawHeight < min) return min - (min - rawHeight) * BUS_DOCK_RUBBER_BAND_RESISTANCE
    if (rawHeight > max) return max + (rawHeight - max) * BUS_DOCK_RUBBER_BAND_RESISTANCE
    return rawHeight
  }

  function handleBusDockDragStart(event: ReactPointerEvent<HTMLDivElement>) {
    busDockDragStartY.current = event.clientY
    busDockDragBaseHeightPx.current = busSheetRef.current?.getBoundingClientRect().height ?? BUS_DOCK_PEEK_PX
    // Pin the box at its current height before $dragging lifts the max-height ceiling to 80vh:
    // an open list or detail view is taller than its 42vh ceiling, so lifting the ceiling alone
    // let the box spring up to its full content height on a mere press, before any pointermove.
    if (busSheetRef.current) busSheetRef.current.style.height = `${busDockDragBaseHeightPx.current}px`
    busDockDragLastMove.current = { y: event.clientY, t: event.timeStamp }
    busDockDragVelocity.current = 0
    setBusDockDragging(true)
    event.currentTarget.setPointerCapture(event.pointerId)
  }

  function handleBusDockDragMove(event: ReactPointerEvent<HTMLDivElement>) {
    const startY = busDockDragStartY.current
    const baseHeight = busDockDragBaseHeightPx.current
    if (startY == null || baseHeight == null || !busSheetRef.current) return

    const draggedUp = startY - event.clientY
    const expandedPx = busDockExpandedHeightPx()
    const liveHeight = applyBusDockRubberBand(baseHeight + draggedUp, busDockPeekFloorPx(baseHeight), expandedPx)
    busSheetRef.current.style.height = `${liveHeight}px`

    if (selectedBusRoute == null && selectedAthensRoute == null && Math.abs(draggedUp) > BUS_DOCK_COMMIT_PX) {
      const past = draggedUp > 0
      setBusDockExpanded((current) => (current === past ? current : past))
    }

    const last = busDockDragLastMove.current
    if (last) {
      const dt = event.timeStamp - last.t
      if (dt > 0) busDockDragVelocity.current = (last.y - event.clientY) / dt
    }
    busDockDragLastMove.current = { y: event.clientY, t: event.timeStamp }
  }

  function handleBusDockDragEnd(event: ReactPointerEvent<HTMLDivElement>) {
    const startY = busDockDragStartY.current
    const baseHeight = busDockDragBaseHeightPx.current
    busDockDragStartY.current = null
    busDockDragBaseHeightPx.current = null
    const velocity = busDockDragVelocity.current
    busDockDragVelocity.current = 0
    const releaseHeightPx = busSheetRef.current?.getBoundingClientRect().height ?? 0

    if (startY == null || baseHeight == null) {
      flushSync(() => setBusDockDragging(false))
      settleBusDock(releaseHeightPx)
      return
    }

    const inDetail = selectedBusRoute != null || selectedAthensRoute != null
    const draggedUp = startY - event.clientY
    const flickedUp = velocity > BUS_DOCK_FLICK_VELOCITY_PX_MS
    const flickedDown = velocity < -BUS_DOCK_FLICK_VELOCITY_PX_MS
    const isTap = Math.abs(draggedUp) < BUS_DOCK_DRAG_THRESHOLD_PX && !flickedUp && !flickedDown

    // Barely any movement (and no flick) is a plain tap, not a drag, and leaves the dock as it
    // was — only a drag or flick resizes it. A tap used to toggle peek/expanded, which read as the
    // sheet jumping up on its own whenever the handle was merely touched ("핸들 클릭시 모달이
    // 갑자기 높아지는 버그").
    let dismissDetail = false
    let nextExpanded: boolean | null = null
    if (!isTap) {
      // Past the tap threshold, the decision is "which of the two states is this drag actually
      // closer to" (the live height at release vs. the midpoint between peek and expanded) rather
      // than a small fixed distance — a small fixed threshold meant almost any real drag committed
      // immediately in whichever direction it started, with no "I changed my mind, let go without
      // really committing" zone. That was especially costly for detail, where even a short,
      // accidental downward drag threw away the whole route view ("바텀시트 닫으면 선택한 버스
      // 목록도 초기화되고") — dismissing it now takes either a real flick or dragging more than
      // halfway back towards the peek height, the same bar a real bottom sheet would require
      // before treating a drag as a deliberate dismiss instead of an in-place resize attempt.
      const expandedPx = busDockExpandedHeightPx()
      const peekFloorPx = busDockPeekFloorPx(baseHeight)
      const liveHeight = applyBusDockRubberBand(baseHeight + draggedUp, peekFloorPx, expandedPx)
      const pastMidpoint = liveHeight > (peekFloorPx + expandedPx) / 2
      if (inDetail) {
        // A route's detail view is always at the expanded height — dragging it down far enough
        // (or flicking down) dismisses back to the chip row, same destination the back button
        // goes to, rather than just toggling a hidden "expanded" flag that detail doesn't render.
        dismissDetail = flickedDown || (!flickedUp && !pastMidpoint)
      } else {
        nextExpanded = flickedUp || flickedDown ? flickedUp : pastMidpoint
      }
    }

    // busDockDragging=false has to land in the SAME commit as whatever actually changes the
    // dock's target height (busDockExpanded, or clearBusSelection's detail-exit), via flushSync
    // rather than React's normal (batched, next-tick) update — settleBusDock below needs the DOM
    // to already reflect the final content/ceiling before it measures anything.
    flushSync(() => {
      setBusDockDragging(false)
      if (dismissDetail) clearBusSelection()
      if (nextExpanded != null) setBusDockExpanded(nextExpanded)
    })
    settleBusDock(releaseHeightPx)
  }

  function closeDirectionsPanel() {
    setDirectionsPanelOpen(false)
    setPickingFor(null)
    setOriginPoint(null)
    setDestinationPoint(null)
    setOriginInputValue('')
    setDestinationInputValue('')
    setTripPlan(null)
    setTripError(null)
    setSelectedOptionKind('walk-only')
    setNavigating(false)
    setActiveLegIndex(0)
  }

  function startNavigation() {
    setActiveLegIndex(0)
    setNavigating(true)
  }

  function endNavigation() {
    setNavigating(false)
    setActiveLegIndex(0)
  }

  function enter3d() {
    const map = mapRef.current
    if (!map) return
    const center = map.getCenter()
    setView3dStart({ lat: center.lat, lng: center.lng, zoom: map.getZoom() })
    setViewMode('3d')
  }

  // Back to the Leaflet map, looking where the 3D view was left.
  function exit3d() {
    const view = view3dRef.current
    if (mapRef.current && view) mapRef.current.setView([view.lat, view.lng], view.zoom, { animate: false })
    setViewMode('2d')
  }

  function handleRecenter() {
    setIsFollowingUser(true)
    if (mapRef.current && currentUserLocation) {
      mapRef.current.panTo([currentUserLocation.lat, currentUserLocation.lng], { animate: true })
    }
  }

  const searchResults = useMemo(() => {
    const query = searchQuery.trim().toLowerCase()
    if (!query) return []
    return allBuildings.filter((building) => building.name.toLowerCase().includes(query)).slice(0, SEARCH_MAX_RESULTS)
  }, [searchQuery, allBuildings])

  function handleSelectSearchResult(building: UgaBuilding) {
    mapActionsRef.current?.focusOnBuilding(building)
    setSearchPanelOpen(false)
    setSearchQuery('')
  }

  async function resolveDirectionsPoint(point: DirectionsPoint | null, inputValue: string): Promise<DirectionsPoint | null> {
    if (point) return point
    const trimmed = inputValue.trim()
    if (!trimmed) return null
    const buildings = await fetchUgaBuildings()
    const building = findBuildingByName(buildings, trimmed)
    return building ? { lat: building.latitude, lng: building.longitude, label: building.name, source: 'building' } : null
  }

  async function handleGetDirections() {
    setTripError(null)
    setIsPlanningTrip(true)
    setNavigating(false)
    setActiveLegIndex(0)
    try {
      const [origin, destination] = await Promise.all([
        resolveDirectionsPoint(originPoint, originInputValue),
        resolveDirectionsPoint(destinationPoint, destinationInputValue),
      ])
      if (!origin || !destination) {
        setTripPlan(null)
        setTripError(t('map.directions.errorGeneric'))
        return
      }
      setOriginPoint(origin)
      setDestinationPoint(destination)
      const plan = await planTrip(origin, destination, routes, mapActionsRef.current?.getLatestBuses() ?? [])
      setTripPlan(plan)
      setSelectedOptionKind('walk-only')
    } catch {
      setTripPlan(null)
      setTripError(t('map.directions.errorGeneric'))
    } finally {
      setIsPlanningTrip(false)
    }
  }

  function handleCancelPick() {
    const pick = pendingPickIntentRef.current
    setPickingFor(null)
    if (pick) navRouteNavigate(pick.returnTo, { replace: true, state: { draft: pick.draft } })
  }

  function formatDistance(meters: number): string {
    return meters >= 1000 ? `${(meters / 1000).toFixed(1)}km` : `${Math.round(meters)}m`
  }
  function formatDuration(seconds: number): string {
    return t('map.directions.minutes', { count: Math.max(1, Math.round(seconds / 60)) })
  }
  // A trip option's totalDurationSeconds is already "from right now," so the absolute arrival
  // time is just the rider's own device clock plus that duration — no Athens-timezone handling
  // needed (see formatClockTime's own comment on why).
  function formatArriveAt(totalDurationSeconds: number): string {
    return t('map.directions.arriveAt', { time: formatClockTime(new Date(Date.now() + totalDurationSeconds * 1000), i18n.language) })
  }

  // The step text shown in the navigation HUD for whichever leg is currently active. A walk
  // leg's target differs depending on what follows it — the upcoming stop if a bus leg is
  // next, otherwise the trip's actual destination — so it needs the full legs array, not just
  // the leg in isolation.
  function legInstruction(legs: TripLeg[], index: number): string {
    const leg = legs[index]
    if (leg.kind === 'bus') {
      // A one-transfer trip has no walking leg between its two bus legs (same physical stop —
      // see TripLeg/planTrip), so the previous leg being 'bus' too is exactly "this is the
      // second boarding," worth announcing differently from the initial one.
      const previousLeg = legs[index - 1]
      return previousLeg?.kind === 'bus'
        ? t('map.directions.navTransferBus', { route: leg.routeName, stop: leg.toStop.name })
        : t('map.directions.navBoardBus', { route: leg.routeName, stop: leg.toStop.name })
    }
    const nextLeg = legs[index + 1]
    if (nextLeg && nextLeg.kind === 'bus') {
      return t('map.directions.navWalkToStop', { stop: nextLeg.fromStop.name })
    }
    return t('map.directions.navWalkToDestination', {
      destination: destinationPoint?.label ?? t('map.directions.toLabel'),
    })
  }

  // Remaining distance/time for the nav HUD's meta row: the current leg's remaining portion
  // (GPS distance to its endpoint, scaled by that leg's own average pace) plus every leg after
  // it in full — recomputed each render straight from plain state, not memoized, since it's a
  // handful of arithmetic ops gated behind `navigating` anyway.
  const navRemaining = (() => {
    if (!activeOption || !activeLeg || !currentUserLocation || arrived) return null
    const endPoint = legEndPoint(activeLeg)
    if (!endPoint) return null
    const legRemainingDistance = haversineDistanceMeters(currentUserLocation, endPoint)
    const activeLegTotals = legTotals(activeLeg)
    const legRemainingDuration =
      activeLegTotals.distanceMeters > 0
        ? (legRemainingDistance / activeLegTotals.distanceMeters) * activeLegTotals.durationSeconds
        : 0
    const laterLegsTotals = activeOption.legs.slice(activeLegIndex + 1).reduce(
      (sum, leg) => {
        const totals = legTotals(leg)
        return {
          distanceMeters: sum.distanceMeters + totals.distanceMeters,
          durationSeconds: sum.durationSeconds + totals.durationSeconds,
        }
      },
      { distanceMeters: 0, durationSeconds: 0 },
    )
    return {
      distanceMeters: legRemainingDistance + laterLegsTotals.distanceMeters,
      durationSeconds: legRemainingDuration + laterLegsTotals.durationSeconds,
    }
  })()

  return (
    <S.Root>
      <S.MapContainer ref={containerRef} />
      {viewMode === '3d' && view3dStart && (
        <Suspense fallback={null}>
          <MapView3D
            initialView={view3dStart}
            onViewChange={(view) => (view3dRef.current = view)}
            showRoute={showRouteIn3d}
          />
        </Suspense>
      )}
      {pickingFor === 'return' && pendingPickIntentRef.current && (
        <S.PickToast>
          {pendingPickIntentRef.current.hint}
          <S.PickToastCancel type="button" onClick={handleCancelPick}>
            {pendingPickIntentRef.current.cancelLabel}
          </S.PickToastCancel>
        </S.PickToast>
      )}
      {(pickingFor === 'origin' || pickingFor === 'destination') && (
        <S.PickToast>
          {t('map.directions.pickHint')}
          <S.PickToastCancel type="button" onClick={() => setPickingFor(null)}>
            {t('map.directions.cancelPick')}
          </S.PickToastCancel>
        </S.PickToast>
      )}
      {!directionsPanelOpen && (
        <>
          <S.LayersButtonSlot>
            <IconButton
              size="lg"
              aria-pressed={drawerOpen}
              aria-label={t('map.layers')}
              onClick={() => setDrawerOpen(true)}
            >
              <FontAwesomeIcon icon={faLayerGroup} />
            </IconButton>
          </S.LayersButtonSlot>
          <S.DirectionsButtonSlot>
            <IconButton
              size="lg"
              aria-pressed={directionsPanelOpen}
              aria-label={t('map.directions.button')}
              onClick={() => {
                // directions draw on the 2D map
                if (viewMode === '3d') exit3d()
                setDirectionsPanelOpen(true)
              }}
            >
              <FontAwesomeIcon icon={faRoute} />
            </IconButton>
          </S.DirectionsButtonSlot>
          <S.SearchButtonSlot>
            <IconButton
              size="lg"
              aria-pressed={searchPanelOpen}
              aria-label={t('map.search.button')}
              onClick={() => {
                // a search result flies the 2D map to the building
                if (viewMode === '3d') exit3d()
                setSearchPanelOpen(true)
              }}
            >
              <FontAwesomeIcon icon={faMagnifyingGlass} />
            </IconButton>
          </S.SearchButtonSlot>
          <S.ViewModeButtonSlot>
            <IconButton
              size="lg"
              aria-pressed={viewMode === '3d'}
              aria-label={viewMode === '3d' ? t('map.view3d.show2d') : t('map.view3d.show3d')}
              onClick={viewMode === '3d' ? exit3d : enter3d}
            >
              <FontAwesomeIcon icon={viewMode === '3d' ? faMap : faCube} />
            </IconButton>
          </S.ViewModeButtonSlot>
        </>
      )}

      {searchPanelOpen && (
        <>
          <S.DrawerBackdrop onClick={() => setSearchPanelOpen(false)} />
          <S.Drawer>
            <S.DrawerHeader>
              <S.DrawerTitle>{t('map.search.title')}</S.DrawerTitle>
              <IconButton aria-label={t('schedule.close')} onClick={() => setSearchPanelOpen(false)}>
                <FontAwesomeIcon icon={faXmark} />
              </IconButton>
            </S.DrawerHeader>
            <S.SearchInputWrap>
              <Input
                autoFocus
                value={searchQuery}
                onChange={(event) => setSearchQuery(event.target.value)}
                placeholder={t('map.search.placeholder')}
                aria-label={t('map.search.placeholder')}
              />
            </S.SearchInputWrap>
            {searchQuery.trim() && searchResults.length === 0 && (
              <S.SearchEmptyState>{t('map.search.empty')}</S.SearchEmptyState>
            )}
            <S.DrawerList>
              {searchResults.map((building) => {
                const { icon, color, labelKey } = categorizeBuilding(building)
                return (
                  <S.DrawerRow
                    key={building.name}
                    type="button"
                    onClick={() => handleSelectSearchResult(building)}
                  >
                    <S.LayerChipIcon $background={color}>
                      <FontAwesomeIcon icon={icon} />
                    </S.LayerChipIcon>
                    <S.DrawerRowText>
                      <S.DrawerRowLabel $active>{building.name}</S.DrawerRowLabel>
                      <S.DrawerRowSubtitle>{t(labelKey)}</S.DrawerRowSubtitle>
                    </S.DrawerRowText>
                  </S.DrawerRow>
                )
              })}
            </S.DrawerList>
          </S.Drawer>
        </>
      )}

      {/* Reuses LayersButtonSlot's top-right position — safe since Layers/Directions (above)
          are only ever shown when directionsPanelOpen is false, and this only shows while
          navigating (which implies directionsPanelOpen is true), so the two never overlap. */}
      {navigating && !isFollowingUser && (
        <S.LayersButtonSlot>
          <IconButton size="lg" aria-label={t('map.directions.recenter')} onClick={handleRecenter}>
            <FontAwesomeIcon icon={faLocationCrosshairs} />
          </IconButton>
        </S.LayersButtonSlot>
      )}

      {directionsPanelOpen && !navigating && (
        <S.DirectionsTopBar ref={topBarRef}>
          <S.DirectionsFieldsWrap>
            <S.DirectionsFieldsColumn>
              <S.DirectionsFieldRow>
                <S.DirectionsFieldDot $color={category.directionsOrigin} />
                <BuildingAutocomplete
                  value={originInputValue}
                  onChange={handleOriginInputChange}
                  buildingNames={allBuildingNames}
                  placeholder={t('map.directions.fromPlaceholder')}
                  ariaLabel={t('map.directions.fromLabel')}
                />
                <S.DirectionsIconButton
                  type="button"
                  aria-label={t('map.directions.useMyLocation')}
                  title={t('map.directions.useMyLocation')}
                  onClick={useMyLocationForOrigin}
                >
                  <FontAwesomeIcon icon={faLocationCrosshairs} />
                </S.DirectionsIconButton>
                <S.DirectionsIconButton
                  type="button"
                  aria-label={t('map.directions.pickOnMap')}
                  title={t('map.directions.pickOnMap')}
                  onClick={() => setPickingFor('origin')}
                >
                  <FontAwesomeIcon icon={faMapPin} />
                </S.DirectionsIconButton>
              </S.DirectionsFieldRow>

              <S.DirectionsFieldRow>
                <S.DirectionsFieldDot $color={category.directionsDestination} $shape="square" />
                <BuildingAutocomplete
                  value={destinationInputValue}
                  onChange={handleDestinationInputChange}
                  buildingNames={allBuildingNames}
                  placeholder={t('map.directions.toPlaceholder')}
                  ariaLabel={t('map.directions.toLabel')}
                />
                <S.DirectionsIconButton
                  type="button"
                  aria-label={t('map.directions.useMyLocation')}
                  title={t('map.directions.useMyLocation')}
                  onClick={useMyLocationForDestination}
                >
                  <FontAwesomeIcon icon={faLocationCrosshairs} />
                </S.DirectionsIconButton>
                <S.DirectionsIconButton
                  type="button"
                  aria-label={t('map.directions.pickOnMap')}
                  title={t('map.directions.pickOnMap')}
                  onClick={() => setPickingFor('destination')}
                >
                  <FontAwesomeIcon icon={faMapPin} />
                </S.DirectionsIconButton>
              </S.DirectionsFieldRow>
            </S.DirectionsFieldsColumn>

            <S.DirectionsActionsColumn>
              <S.DirectionsSwapButton type="button" aria-label={t('map.directions.swap')} onClick={handleSwapPoints}>
                <FontAwesomeIcon icon={faArrowsUpDown} />
              </S.DirectionsSwapButton>
              <S.DirectionsCloseButton
                type="button"
                aria-label={t('map.directions.title')}
                onClick={closeDirectionsPanel}
              >
                <FontAwesomeIcon icon={faXmark} />
              </S.DirectionsCloseButton>
            </S.DirectionsActionsColumn>
          </S.DirectionsFieldsWrap>

          <S.DirectionsSearchButton
            type="button"
            disabled={isPlanningTrip || (!originPoint && !originInputValue.trim()) || (!destinationPoint && !destinationInputValue.trim())}
            onClick={handleGetDirections}
          >
            <FontAwesomeIcon icon={faMagnifyingGlass} />
            {isPlanningTrip ? t('map.directions.planning') : t('map.directions.getDirections')}
          </S.DirectionsSearchButton>
        </S.DirectionsTopBar>
      )}

      {directionsPanelOpen && (tripError || tripPlan) && (
        <S.DirectionsBottomSheet ref={bottomSheetRef}>
          <S.BottomSheetHandle />

          {tripError && <S.TripEmptyState>{tripError}</S.TripEmptyState>}

          {tripPlan && !navigating && (
            <S.TripOptionList>
              <S.TripOptionRow $selected={selectedOptionKind === 'walk-only'}>
                <S.TripOptionRowContent type="button" onClick={() => setSelectedOptionKind('walk-only')}>
                  <S.TripOptionIconBadge $color={category.directionsWalk}>
                    <FontAwesomeIcon icon={faPersonWalking} />
                  </S.TripOptionIconBadge>
                  <S.TripOptionText>
                    <S.TripOptionDuration>{formatDuration(tripPlan.walkOnly.totalDurationSeconds)}</S.TripOptionDuration>
                    <S.TripOptionMeta>
                      {t('map.directions.walkOnly')} · {formatDistance(tripPlan.walkOnly.totalDistanceMeters)} ·{' '}
                      {formatArriveAt(tripPlan.walkOnly.totalDurationSeconds)}
                    </S.TripOptionMeta>
                  </S.TripOptionText>
                </S.TripOptionRowContent>
                {selectedOptionKind === 'walk-only' && (
                  <S.GoButton type="button" onClick={startNavigation}>
                    <FontAwesomeIcon icon={faPlay} />
                    {t('map.directions.go')}
                  </S.GoButton>
                )}
              </S.TripOptionRow>

              {tripPlan.walkBus ? (
                <S.TripOptionRow $selected={selectedOptionKind === 'walk-bus'}>
                  <S.TripOptionRowContent type="button" onClick={() => setSelectedOptionKind('walk-bus')}>
                    <S.TripOptionIconBadgeGroup>
                      {walkBusLegs.length > 0 ? (
                        walkBusLegs.map((leg, index) => (
                          <S.TripOptionIconBadge key={`${leg.routeName}-${index}`} $color={leg.routeColor}>
                            {leg.routeCode}
                          </S.TripOptionIconBadge>
                        ))
                      ) : (
                        <S.TripOptionIconBadge $color={category.directionsWalk}>
                          <FontAwesomeIcon icon={faBus} />
                        </S.TripOptionIconBadge>
                      )}
                    </S.TripOptionIconBadgeGroup>
                    <S.TripOptionText>
                      <S.TripOptionDuration>{formatDuration(tripPlan.walkBus.totalDurationSeconds)}</S.TripOptionDuration>
                      <S.TripOptionMeta>
                        {walkBusLegs.length === 2
                          ? t('map.directions.walkAndBusTransferRoute', {
                              routeA: walkBusLegs[0].routeName,
                              routeB: walkBusLegs[1].routeName,
                            })
                          : walkBusLegs.length === 1
                            ? t('map.directions.walkAndBusRoute', { route: walkBusLegs[0].routeName })
                            : t('map.directions.walkAndBus')}{' '}
                        · {formatDistance(tripPlan.walkBus.totalDistanceMeters)} · {formatArriveAt(tripPlan.walkBus.totalDurationSeconds)}
                      </S.TripOptionMeta>
                      <S.TripOptionApproxNote>{t('map.directions.busEtaApprox')}</S.TripOptionApproxNote>
                    </S.TripOptionText>
                  </S.TripOptionRowContent>
                  {selectedOptionKind === 'walk-bus' && (
                    <S.GoButton type="button" onClick={startNavigation}>
                      <FontAwesomeIcon icon={faPlay} />
                      {t('map.directions.go')}
                    </S.GoButton>
                  )}
                </S.TripOptionRow>
              ) : (
                <S.TripEmptyState>{t('map.directions.noBusOption')}</S.TripEmptyState>
              )}
            </S.TripOptionList>
          )}

          {navigating && activeOption && (
            <S.NavHud>
              <S.NavHudTopRow>
                <S.NavHudLegIcon
                  $color={
                    arrived
                      ? category.directionsDestination
                      : activeLeg?.kind === 'bus'
                        ? activeLeg.routeColor
                        : category.directionsWalk
                  }
                >
                  {arrived ? (
                    <FontAwesomeIcon icon={faMapPin} />
                  ) : activeLeg?.kind === 'bus' ? (
                    activeLeg.routeCode
                  ) : (
                    <FontAwesomeIcon icon={faPersonWalking} />
                  )}
                </S.NavHudLegIcon>
                <S.NavHudInstruction>
                  {arrived ? t('map.directions.arrived') : activeLeg ? legInstruction(activeOption.legs, activeLegIndex) : ''}
                </S.NavHudInstruction>
                <S.DirectionsCloseButton
                  type="button"
                  aria-label={t('map.directions.endNavigation')}
                  onClick={endNavigation}
                >
                  <FontAwesomeIcon icon={faXmark} />
                </S.DirectionsCloseButton>
              </S.NavHudTopRow>

              {navRemaining && (
                <S.NavHudMeta>
                  {formatDistance(navRemaining.distanceMeters)} ·{' '}
                  {t('map.directions.navTotalRemaining', { duration: formatDuration(navRemaining.durationSeconds) })} ·{' '}
                  {formatArriveAt(navRemaining.durationSeconds)}
                </S.NavHudMeta>
              )}

              <S.NavProgressTrack>
                {activeOption.legs.map((leg, index) => (
                  <S.NavProgressSegment
                    key={index}
                    $weight={Math.max(legTotals(leg).distanceMeters, 20)}
                    $color={leg.kind === 'bus' ? leg.routeColor : category.directionsWalk}
                    $state={index < activeLegIndex || arrived ? 'done' : index === activeLegIndex ? 'active' : 'upcoming'}
                  />
                ))}
              </S.NavProgressTrack>
            </S.NavHud>
          )}
        </S.DirectionsBottomSheet>
      )}

      {/* A single dock replaces the old separate bus button + always-on badge strip + sheet: the
          chip row below IS the "button" (every route is one tap away, all the time) and tapping
          a chip opens that same route's detail in place, instead of needing a dedicated open
          button before you can reach the thing it opens. There's no closed state to get stuck
          in anymore — only "nothing selected" (chip row) vs. "a route selected" (detail). */}
      {!directionsPanelOpen && busSheetRows.length > 0 && (
        <S.BusDock
          ref={busSheetRef}
          $tall={selectedBusRoute != null || selectedAthensRoute != null || busDockExpanded}
          $dragging={busDockDragging}
        >
          <S.BusDockHandleRow
            onPointerDown={handleBusDockDragStart}
            onPointerMove={handleBusDockDragMove}
            onPointerUp={handleBusDockDragEnd}
            onPointerCancel={handleBusDockDragEnd}
          >
            <S.BottomSheetHandle />
            <S.BusDockSettingsButton
              aria-label={t('map.bus.settings')}
              title={t('map.bus.settings')}
              onClick={() => setBusSettingsOpen(true)}
              // Stops the drag handlers on the row this sits inside from also firing a
              // tap-to-toggle — otherwise opening Settings would also flip the dock's
              // peek/expanded state out from under it.
              onPointerDown={(event) => event.stopPropagation()}
              onPointerUp={(event) => event.stopPropagation()}
            >
              <FontAwesomeIcon icon={faGear} />
            </S.BusDockSettingsButton>
          </S.BusDockHandleRow>

          {selectedRouteData ? (
            <>
              <S.BusSheetDetailHeader>
                <IconButton aria-label={t('map.bus.back')} onClick={clearBusSelection}>
                  <FontAwesomeIcon icon={faChevronLeft} />
                </IconButton>
                <S.LayerChipIcon $background={selectedRouteData.color}>{selectedRouteData.code}</S.LayerChipIcon>
                <S.BusSheetDetailTitle>{selectedRouteData.name}</S.BusSheetDetailTitle>
                <S.BusFavoriteButton
                  type="button"
                  $active={busPrefs.favoriteRoutes.includes(selectedRouteData.name)}
                  aria-pressed={busPrefs.favoriteRoutes.includes(selectedRouteData.name)}
                  aria-label={t('map.bus.favorite')}
                  onClick={() => busPrefs.toggleFavorite(selectedRouteData.name)}
                >
                  <FontAwesomeIcon icon={faStar} />
                </S.BusFavoriteButton>
              </S.BusSheetDetailHeader>

              <S.BusSheetStatusLine>
                {selectedRouteBuses.length > 0
                  ? t('map.bus.busesActive', { count: selectedRouteBuses.length })
                  : t('map.bus.notOperating')}
              </S.BusSheetStatusLine>

              <BusRouteStopTimeline route={selectedRouteData} buses={liveBuses} onSelectStop={setFocusedStopId} />

              {selectedRouteBuses.length > 0 && (
                <S.TripOptionApproxNote>{t('map.directions.busEtaApprox')}</S.TripOptionApproxNote>
              )}

              <S.BusScheduleLink type="button" onClick={() => setShowBusScheduleModal(true)}>
                <FontAwesomeIcon icon={faClockRotateLeft} />
                {t('map.bus.viewSchedule')}
              </S.BusScheduleLink>
            </>
          ) : selectedAthensRouteData ? (
            <>
              <S.BusSheetDetailHeader>
                <IconButton aria-label={t('map.bus.back')} onClick={clearBusSelection}>
                  <FontAwesomeIcon icon={faChevronLeft} />
                </IconButton>
                <S.LayerChipIcon $background={selectedAthensRouteData.color}>{selectedAthensRouteData.shortName}</S.LayerChipIcon>
                <S.BusSheetDetailTitle>{selectedAthensRouteData.longName}</S.BusSheetDetailTitle>
                <S.BusFavoriteButton
                  type="button"
                  $active={athensTransitPrefs.isFavorite(selectedAthensRoute!)}
                  aria-pressed={athensTransitPrefs.isFavorite(selectedAthensRoute!)}
                  aria-label={t('map.bus.favorite')}
                  onClick={() => athensTransitPrefs.toggleFavorite(selectedAthensRoute!)}
                >
                  <FontAwesomeIcon icon={faStar} />
                </S.BusFavoriteButton>
              </S.BusSheetDetailHeader>

              <S.BusSheetStatusLine>
                {selectedAthensRouteBuses.length > 0
                  ? t('map.bus.busesActive', { count: selectedAthensRouteBuses.length })
                  : t('map.bus.notOperating')}
              </S.BusSheetStatusLine>

              {selectedAthensRouteStops.length > 0 && (
                <S.AthensStopList>
                  {selectedAthensRouteStops.map((stop) => (
                    <S.AthensStopRow
                      key={stop.id}
                      type="button"
                      onClick={() => mapActionsRef.current?.focusOnPoint({ lat: stop.latitude, lng: stop.longitude })}
                    >
                      <S.AthensStopDot />
                      <span>{stop.name}</span>
                    </S.AthensStopRow>
                  ))}
                </S.AthensStopList>
              )}
            </>
          ) : busDockExpanded ? (
            <S.BusExpandedList>
              {expandedBusRows.map((row, index) => {
                const favorited = isRowFavorited(row)
                const systemLabel = row.system === 'uga' ? t('map.legend.bus') : t('map.legend.athensTransit')
                const label = row.operating ? `${systemLabel} · ${row.label}` : `${systemLabel} · ${row.label} (${t('map.bus.notOperating')})`
                // expandedBusRows is already grouped system-first then operating-first (see its
                // own sort) — a plain "did the section key change since the previous row" check
                // is enough to find each group's starting edge without a separate grouping pass.
                const sectionKey = expandedSectionKey(row)
                const isSectionStart = index === 0 || expandedSectionKey(expandedBusRows[index - 1]) !== sectionKey
                return (
                  <Fragment key={row.key}>
                    {isSectionStart && (
                      <S.BusSectionTitle $first={index === 0}>
                        {sectionKey === 'operating'
                          ? t('map.bus.operatingSectionTitle')
                          : sectionKey === 'notOperating'
                            ? t('map.bus.notOperatingSectionTitle')
                            : t('map.legend.athensTransit')}
                      </S.BusSectionTitle>
                    )}
                    <S.BusListRow>
                    <S.DrawerRow type="button" aria-label={label} onClick={() => selectBusSheetRow(row)}>
                      <S.LayerChipIcon $background={row.color}>{row.code}</S.LayerChipIcon>
                      <S.DrawerRowText>
                        <S.DrawerRowLabel $active={row.operating}>{row.label}</S.DrawerRowLabel>
                        <S.DrawerRowSubtitle>
                          {row.operating ? systemLabel : `${systemLabel} · ${t('map.bus.notOperating')}`}
                        </S.DrawerRowSubtitle>
                      </S.DrawerRowText>
                      <S.DrawerRowChevron>
                        <FontAwesomeIcon icon={faChevronRight} />
                      </S.DrawerRowChevron>
                    </S.DrawerRow>
                    <S.BusFavoriteButton
                      type="button"
                      $active={favorited}
                      aria-pressed={favorited}
                      aria-label={t('map.bus.favorite')}
                      onClick={() => {
                        if (row.system === 'uga') busPrefs.toggleFavorite(row.routeId)
                        else athensTransitPrefs.toggleFavorite(row.routeId)
                      }}
                    >
                      <FontAwesomeIcon icon={faStar} />
                    </S.BusFavoriteButton>
                  </S.BusListRow>
                  </Fragment>
                )
              })}
            </S.BusExpandedList>
          ) : (
            <S.BusChipRow>
              {busSheetRows.map((row) => {
                const favorited = isRowFavorited(row)
                const systemLabel = row.system === 'uga' ? t('map.legend.bus') : t('map.legend.athensTransit')
                const label = row.operating ? `${systemLabel} · ${row.label}` : `${systemLabel} · ${row.label} (${t('map.bus.notOperating')})`
                return (
                  <S.BusChip
                    key={row.key}
                    type="button"
                    $operating={row.operating}
                    aria-label={label}
                    title={label}
                    onClick={() => selectBusSheetRow(row)}
                  >
                    <S.LayerChipIcon $background={row.color}>{row.code}</S.LayerChipIcon>
                    <span>{row.label}</span>
                    {favorited && (
                      <S.BusChipFavoriteMark>
                        <FontAwesomeIcon icon={faStar} />
                      </S.BusChipFavoriteMark>
                    )}
                  </S.BusChip>
                )
              })}
            </S.BusChipRow>
          )}
        </S.BusDock>
      )}

      {showBusScheduleModal && selectedRouteData && (
        <Modal onClose={() => setShowBusScheduleModal(false)}>
          <S.ModalHeader>
            <S.ModalTitle>{selectedRouteData.name}</S.ModalTitle>
            <IconButton aria-label={t('schedule.close')} onClick={() => setShowBusScheduleModal(false)}>
              <FontAwesomeIcon icon={faXmark} />
            </IconButton>
          </S.ModalHeader>
          <S.ModalBody>
            {busScheduleStatsQuery.isLoading ? (
              <S.ChecklistEmpty>{t('map.bus.scheduleLoading')}</S.ChecklistEmpty>
            ) : !busScheduleStatsQuery.data ? (
              <S.ChecklistEmpty>{t('map.bus.scheduleEmpty')}</S.ChecklistEmpty>
            ) : (
              <>
                <S.ModalSection>
                  <S.ModalSectionTitle>{t('map.bus.scheduleByDay')}</S.ModalSectionTitle>
                  {busScheduleStatsQuery.data.weekday.map((dayWindow) => (
                    <S.ScheduleRow key={dayWindow.weekday}>
                      <S.ScheduleRowLabel>{t(`schedule.daysShort.${DAYS[dayWindow.weekday]}`)}</S.ScheduleRowLabel>
                      <S.ScheduleRowValue>
                        {dayWindow.firstDepartureMinute != null && dayWindow.lastArrivalMinute != null
                          ? t('map.bus.scheduleWindow', {
                              first: formatMinuteOfDay(dayWindow.firstDepartureMinute),
                              last: formatMinuteOfDay(dayWindow.lastArrivalMinute),
                            })
                          : dayWindow.cycleCount > 0
                            ? t('map.bus.scheduleNotEnoughData')
                            : t('map.bus.scheduleNoService')}
                        {/* Mirrors busScheduleStats.ts's own getServiceState "confident" check —
                            a window built from just barely enough days to compute at all is
                            still shown, just flagged. */}
                        {dayWindow.firstDepartureMinute != null && dayWindow.cycleCount < CONFIDENT_CYCLES_FOR_WINDOW && (
                          <S.ScheduleLowConfidence> · {t('map.bus.scheduleLowConfidence')}</S.ScheduleLowConfidence>
                        )}
                      </S.ScheduleRowValue>
                    </S.ScheduleRow>
                  ))}
                </S.ModalSection>

                {busScheduleStatsQuery.data.hour.length > 0 && (
                  <S.ModalSection>
                    <S.ModalSectionTitle>{t('map.bus.scheduleByHour')}</S.ModalSectionTitle>
                    {busScheduleStatsQuery.data.hour.map((hourStat) => (
                      <S.ScheduleRow key={hourStat.hour}>
                        <S.ScheduleRowLabel>{formatMinuteOfDay(hourStat.hour * 60)}</S.ScheduleRowLabel>
                        <S.ScheduleRowValue>
                          {hourStat.medianHeadwayMinutes != null
                            ? t('map.bus.scheduleHeadway', { minutes: Math.round(hourStat.medianHeadwayMinutes) })
                            : '—'}
                        </S.ScheduleRowValue>
                      </S.ScheduleRow>
                    ))}
                  </S.ModalSection>
                )}
              </>
            )}
          </S.ModalBody>
        </Modal>
      )}

      {busSettingsOpen && (
        <Modal onClose={() => setBusSettingsOpen(false)}>
          <S.ModalHeader>
            <S.ModalTitle>{t('map.legend.bus')}</S.ModalTitle>
            <IconButton aria-label={t('map.legend.bus')} onClick={() => setBusSettingsOpen(false)}>
              <FontAwesomeIcon icon={faXmark} />
            </IconButton>
          </S.ModalHeader>
          <S.ModalBody>
            <S.MasterToggleRow>
              <S.MasterToggleLabel>{t('map.showLayer')}</S.MasterToggleLabel>
              <S.Switch
                type="button"
                $checked={!busPrefs.hideAll}
                aria-pressed={!busPrefs.hideAll}
                onClick={() => busPrefs.setHideAll(!busPrefs.hideAll)}
              />
            </S.MasterToggleRow>
            <S.MasterToggleRow>
              <S.MasterToggleLabel>{t('map.bus.operatingOnly')}</S.MasterToggleLabel>
              <S.Switch
                type="button"
                $checked={busPrefs.operatingOnly}
                aria-pressed={busPrefs.operatingOnly}
                onClick={() => busPrefs.setOperatingOnly(!busPrefs.operatingOnly)}
              />
            </S.MasterToggleRow>
            <S.ModalSection>
              <S.ModalSectionTitle>{t('map.bus.perRoute')}</S.ModalSectionTitle>
              {busRoutes.length > 0 && (
                <S.BusQuickActionsRow>
                  <Button type="button" variant="secondary" onClick={() => busPrefs.setDisabledRoutes([])}>
                    <FontAwesomeIcon icon={faEye} /> {t('map.bus.allOn')}
                  </Button>
                  <Button
                    type="button"
                    variant="secondary"
                    onClick={() => busPrefs.setDisabledRoutes(busRoutes.map((route) => route.name))}
                  >
                    <FontAwesomeIcon icon={faEyeSlash} /> {t('map.bus.allOff')}
                  </Button>
                </S.BusQuickActionsRow>
              )}
              {busRoutes.length === 0 ? (
                <S.ChecklistEmpty>{t('map.noRoutesYet')}</S.ChecklistEmpty>
              ) : (
                <S.ChecklistGroup>
                  {[...busRoutes]
                    .sort((a, b) => a.name.localeCompare(b.name))
                    .map((route) => (
                      <S.ChecklistRow key={route.name}>
                        <input
                          type="checkbox"
                          checked={!busPrefs.disabledRoutes.includes(route.name)}
                          onChange={() => busPrefs.toggleRoute(route.name)}
                        />
                        <S.LayerChipIcon $background={route.color}>{route.code}</S.LayerChipIcon>
                        {route.name}
                      </S.ChecklistRow>
                    ))}
                </S.ChecklistGroup>
              )}
            </S.ModalSection>
          </S.ModalBody>
        </Modal>
      )}

      {drawerOpen && (
        <>
          <S.DrawerBackdrop onClick={() => setDrawerOpen(false)} />
          <S.Drawer>
            <S.DrawerHeader>
              <S.DrawerTitle>{t('map.layers')}</S.DrawerTitle>
              <IconButton aria-label={t('schedule.close')} onClick={() => setDrawerOpen(false)}>
                <FontAwesomeIcon icon={faXmark} />
              </IconButton>
            </S.DrawerHeader>
            <S.DrawerList>
              {drawerRows.map((row) => (
                <S.DrawerRow key={row.key} type="button" onClick={() => openRow(row.key)}>
                  <S.LayerChipIcon $background={row.color}>
                    <FontAwesomeIcon icon={row.icon} />
                  </S.LayerChipIcon>
                  <S.DrawerRowText>
                    <S.DrawerRowLabel $active={visible[row.key]}>{row.label}</S.DrawerRowLabel>
                    <S.DrawerRowSubtitle>{row.subtitle}</S.DrawerRowSubtitle>
                  </S.DrawerRowText>
                  <S.DrawerRowChevron>
                    <FontAwesomeIcon icon={faChevronRight} />
                  </S.DrawerRowChevron>
                </S.DrawerRow>
              ))}
            </S.DrawerList>
          </S.Drawer>
        </>
      )}

      {activeModal === 'library' && (
        <LayerChecklistModal
          title={t('map.legend.library')}
          active={visible.library}
          onToggleActive={() => toggleLayer('library')}
          names={LIBRARY_BUILDING_NAMES}
          selected={libraryPrefs.favorites}
          onToggleName={(name) =>
            libraryPrefs.setFavorites(toggleInEffectiveList(name, LIBRARY_BUILDING_NAMES, libraryPrefs.favorites))
          }
          onClose={() => setActiveModal(null)}
          emptyMessage={t('map.showAll')}
          showLabel={t('map.showLayer')}
        />
      )}

      {activeModal === 'dining' && (
        <LayerChecklistModal
          title={t('map.legend.dining')}
          active={visible.dining}
          onToggleActive={() => toggleLayer('dining')}
          names={DINING_BUILDING_NAMES}
          selected={diningPrefs.favorites}
          onToggleName={(name) =>
            diningPrefs.setFavorites(toggleInEffectiveList(name, DINING_BUILDING_NAMES, diningPrefs.favorites))
          }
          onClose={() => setActiveModal(null)}
          emptyMessage={t('map.showAll')}
          showLabel={t('map.showLayer')}
        />
      )}

      {activeModal === 'gym' && (
        <LayerChecklistModal
          title={t('map.legend.gym')}
          active={visible.gym}
          onToggleActive={() => toggleLayer('gym')}
          names={GYM_BUILDING_NAMES}
          selected={gymPrefs.favorites}
          onToggleName={(name) =>
            gymPrefs.setFavorites(toggleInEffectiveList(name, GYM_BUILDING_NAMES, gymPrefs.favorites))
          }
          onClose={() => setActiveModal(null)}
          emptyMessage={t('map.showAll')}
          showLabel={t('map.showLayer')}
        />
      )}

      {activeModal === 'academics' && (
        <LayerChecklistModal
          title={t('map.legend.academics')}
          active={visible.academics}
          onToggleActive={() => toggleLayer('academics')}
          names={academicCandidates}
          selected={selectedAcademicBuildings}
          onToggleName={(name) => {
            const next = toggleInEffectiveList(name, academicCandidates, selectedAcademicBuildings)
            setSelectedAcademicBuildings(next)
            updateMapPreference({ myAcademicBuildings: next })
          }}
          onClose={() => setActiveModal(null)}
          emptyMessage={t('map.noAcademicCandidates')}
          showLabel={t('map.showLayer')}
        />
      )}

      {activeModal === 'athensTransit' && (
        <LayerChecklistModal
          title={t('map.legend.athensTransit')}
          active={visible.athensTransit}
          onToggleActive={() => toggleLayer('athensTransit')}
          names={athensRouteNames}
          selected={athensTransitPrefs.favorites}
          onToggleName={(name) =>
            athensTransitPrefs.setFavorites(toggleInEffectiveList(name, athensRouteNames, athensTransitPrefs.favorites))
          }
          onClose={() => setActiveModal(null)}
          emptyMessage={t('map.noRoutesYet')}
          showLabel={t('map.showLayer')}
        />
      )}

      {activeModal === 'housing' && (
        <Modal onClose={() => setActiveModal(null)}>
          <S.ModalHeader>
            <S.ModalTitle>{t('map.legend.housing')}</S.ModalTitle>
            <IconButton aria-label={t('map.legend.housing')} onClick={() => setActiveModal(null)}>
              <FontAwesomeIcon icon={faXmark} />
            </IconButton>
          </S.ModalHeader>
          <S.ModalBody>
            <S.MasterToggleRow>
              <S.MasterToggleLabel>{t('map.showLayer')}</S.MasterToggleLabel>
              <S.Switch
                type="button"
                $checked={visible.housing}
                aria-pressed={visible.housing}
                onClick={() => toggleLayer('housing')}
              />
            </S.MasterToggleRow>
            <S.ModalSection>
              <S.ModalSectionTitle>{t('map.myDorm')}</S.ModalSectionTitle>
              <Input
                list="dawghub-housing-names"
                placeholder={t('map.myDormPlaceholder')}
                value={dormInputValue}
                onChange={(event) => setDormInputValue(event.target.value)}
              />
              <datalist id="dawghub-housing-names">
                {housingBuildingNames.map((name, index) => (
                  <option key={`${name}-${index}`} value={name} />
                ))}
              </datalist>
              <Button
                type="button"
                disabled={!housingBuildingNames.includes(dormInputValue)}
                onClick={() => {
                  mapActionsRef.current?.setMyDorm(dormInputValue)
                  setActiveModal(null)
                }}
              >
                {t('schedule.save')}
              </Button>
              {myDormBuilding && (
                <Button
                  type="button"
                  variant="secondary"
                  onClick={() => {
                    mapActionsRef.current?.setMyDorm(null)
                    setDormInputValue('')
                    setActiveModal(null)
                  }}
                >
                  {t('map.myDormSet')}
                </Button>
              )}
            </S.ModalSection>
          </S.ModalBody>
        </Modal>
      )}
    </S.Root>
  )
}
