import type { Map as MaplibreMap } from 'maplibre-gl'

// OpenFreeMap's vector "liberty" style: free, keyless, no rate limit. Shared by the Leaflet 2D
// map (through @maplibre/maplibre-gl-leaflet) and the MapLibre 3D view.
export const BASEMAP_STYLE_URL = 'https://tiles.openfreemap.org/styles/liberty'

// Hide the basemap's own bus-stop icons+labels now that our own stop markers cover the same
// spot (with a live-arrivals popup the basemap's static label can't offer). Two separate style
// layers render a bus stop, so both need to be dealt with: "poi_transit" (bus/rail/airport's own
// dedicated label style — turned off outright, since this app has no rail/airport stops to
// preserve it for) AND the generic rank-tiered POI layers poi_r1/poi_r7/poi_r20 (every other POI
// class, restaurants/shops/parks/etc. included — icon-image keys off the same "class" field, so
// "bus" renders there too; a per-layer filter excluding class "bus" removes just that, not the
// whole layer). Call once the style has loaded — setLayoutProperty/setFilter throw before that.
export function hideBasemapBusStops(glMap: MaplibreMap) {
  if (glMap.getLayer('poi_transit')) glMap.setLayoutProperty('poi_transit', 'visibility', 'none')
  ;(['poi_r1', 'poi_r7', 'poi_r20'] as const).forEach((layerId) => {
    const existingFilter = glMap.getFilter(layerId)
    // MapLibre's own FilterSpecification type doesn't allow nesting a filter expression
    // (itself validly typed as FilterSpecification) as an element of a new "all" — the cast
    // works around that type-only restriction; nesting "all" inside "all" is valid at runtime.
    if (existingFilter) {
      glMap.setFilter(
        layerId,
        ['all', existingFilter, ['!=', ['get', 'class'], 'bus']] as unknown as Parameters<typeof glMap.setFilter>[1],
      )
    }
  })
}
