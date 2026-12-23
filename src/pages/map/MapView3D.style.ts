import styled from '@emotion/styled'
import { brand } from '../../design-system/colors'
import { radius } from '../../design-system/radius'
import { shadow } from '../../design-system/shadow'
import { spacing } from '../../design-system/spacing'
import { typography } from '../../design-system/typography'
import { zIndex } from '../../design-system/zIndex'

export const S = {
  // Covers the Leaflet map (which stays mounted underneath, so 2D state survives a round trip).
  // MapPage's S.MapContainer is its own stacking context, so `raised` is enough to sit above
  // every Leaflet pane while staying under the corner buttons (`overlay`).
  Container: styled.div`
    position: absolute;
    inset: 0;
    z-index: ${zIndex.raised};
  `,
  // MapLibre's own CSS makes its container position: relative — so it gets a box of its own
  // rather than being the absolutely-positioned Container.
  MapCanvas: styled.div`
    width: 100%;
    height: 100%;
  `,
  // Top of the map: the bottom edge belongs to MapPage's bus sheet, which (above this whole
  // view's stacking context) would cover it. Clear of the corner buttons on the right.
  BusCard: styled.div`
    position: absolute;
    top: ${spacing.base};
    left: ${spacing.base};
    right: calc(${spacing.base} + 44px + ${spacing.base});
    z-index: ${zIndex.overlay};
    display: flex;
    align-items: center;
    gap: ${spacing.md};
    max-width: 420px;
    margin: 0 auto;
    padding: ${spacing.md} ${spacing.base};
    border-radius: ${radius.lg};
    background: var(--bg-elevated);
    box-shadow: ${shadow.card};
  `,
  RouteBadge: styled.span<{ $color: string }>`
    display: inline-flex;
    align-items: center;
    justify-content: center;
    min-width: 32px;
    height: 32px;
    padding: 0 ${spacing.sm};
    flex-shrink: 0;
    border-radius: ${radius.pill};
    background: ${({ $color }) => $color};
    color: ${brand.white};
    font-size: ${typography.size.sm};
    font-weight: ${typography.weight.bold};
  `,
  BusText: styled.div`
    display: flex;
    flex-direction: column;
    gap: 2px;
    flex: 1;
    min-width: 0;
  `,
  RouteName: styled.div`
    font-size: ${typography.size.md};
    font-weight: ${typography.weight.bold};
    color: var(--text);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  `,
  NextStop: styled.div`
    font-size: ${typography.size.sm};
    color: var(--text-muted);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  `,
}
