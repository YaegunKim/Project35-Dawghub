import styled from '@emotion/styled'
import { keyframes } from '@emotion/react'
import { brand, category, state } from '../../design-system/colors'
import { radius } from '../../design-system/radius'
import { shadow } from '../../design-system/shadow'
import { spacing } from '../../design-system/spacing'
import { motion } from '../../design-system/motion'
import { zIndex } from '../../design-system/zIndex'

const fadeIn = keyframes`
  from { opacity: 0; }
  to { opacity: 1; }
`

const slideIn = keyframes`
  from { transform: translateX(100%); }
  to { transform: translateX(0); }
`

const dropIn = keyframes`
  from { opacity: 0; transform: translateY(-8px); }
  to { opacity: 1; transform: translateY(0); }
`

const slideUp = keyframes`
  from { transform: translateY(100%); }
  to { transform: translateY(0); }
`

// A bouncier "ease-out-back" curve (slight overshoot past the target, then settles back) used
// only for the bus dock's own open/close snap — motion.easing.standard (Material's flat,
// no-overshoot ease) is the right choice for modals/drawers elsewhere in the app, but on a
// drag-driven bottom sheet it reads as stiff/mechanical by comparison ("야들야들하게" feedback —
// wanting the settle to feel soft/springy, not a rigid stop).
const sheetSnapEasing = 'cubic-bezier(0.34, 1.56, 0.64, 1)'

export const S = {
  Root: styled.div`
    position: relative;
    flex: 1;
    min-height: 0;
  `,
  MapContainer: styled.div`
    position: absolute;
    inset: 0;
    /* its own stacking context, so Leaflet's panes (z-index 400–700) stay inside it and the 3D
       view (MapView3D, zIndex.raised) can cover the whole map */
    z-index: 0;
  `,
  // Positioning-only wrapper — the button's own visuals come from IconButton size="lg".
  LayersButtonSlot: styled.div`
    position: absolute;
    top: ${spacing.base};
    right: ${spacing.base};
    z-index: ${zIndex.overlay};
  `,
  // Top-anchored, viewport-relative pick-mode hint — used for every "tap a spot on the map"
  // flow (Schedule's "set location" via the 'return' pickingFor case, and Directions' own
  // origin/destination picking). Deliberately not nested inside DirectionsBottomSheet: that
  // sheet is bottom-docked with overflow-y:auto, so an absolutely-positioned child trying to
  // float above it would get clipped by the sheet's own scroll container — anchoring to the
  // top of the screen instead avoids that entirely.
  PickToast: styled.div`
    position: absolute;
    top: max(${spacing.base}, env(safe-area-inset-top));
    left: 50%;
    transform: translateX(-50%);
    z-index: ${zIndex.overlay + 50};
    display: flex;
    align-items: center;
    gap: ${spacing.sm};
    padding: ${spacing.sm} ${spacing.md};
    border-radius: ${radius.pill};
    background: var(--text);
    color: var(--bg);
    font-size: 13px;
    font-weight: 600;
    white-space: nowrap;
    box-shadow: ${shadow.md};
    animation: ${dropIn} ${motion.duration.base} ${motion.easing.standard};
  `,
  PickToastCancel: styled.button`
    border: none;
    background: none;
    padding: 0;
    color: inherit;
    font: inherit;
    font-weight: 700;
    text-decoration: underline;
    cursor: pointer;
    flex-shrink: 0;
  `,
  // One dock replaces the old separate top-left button + always-on badge strip + sheet —
  // docked to the bottom edge like DirectionsBottomSheet, but with no closed state: it's always
  // showing the chip row (BusChipRow below) once there's route data, and swaps to a taller
  // scrollable detail view in place when a route is selected (see the $detail prop).
  // $tall covers both a route's detail view and the dragged-open expanded list — anything
  // other than the default slim chip-row peek.
  BusDock: styled.div<{ $tall: boolean; $dragging: boolean }>`
    position: absolute;
    left: 0;
    right: 0;
    bottom: 0;
    z-index: ${zIndex.overlay + 50};
    // Tall enough that it never clips the one-line chip row itself. While a drag is live this is
    // raised to a generous constant instead (80vh, comfortably above the real expanded height) so
    // it never conflicts with the exact inline height handleBusDockDragMove sets on every
    // pointermove for 1:1 finger tracking — height and max-height both apply simultaneously, and
    // max-height wins when they conflict, so leaving this at the settled 110px/42vh during a drag
    // would have silently clamped the live height back down regardless of what the drag math
    // computed, undoing the whole point of tracking the finger. Never itself transitioned (see
    // the height transition below for why) — an earlier version transitioned this property
    // instead of height, which meant the transition animated from whatever value was in effect
    // *during* the drag (80vh — a number with no real meaning, just large enough to never clamp
    // the live inline height) to the real settled ceiling, visibly ballooning the box out to ~80%
    // of the viewport before correcting back down — a real glitch, not just a missing-spring issue.
    max-height: ${({ $dragging, $tall }) => ($dragging ? '80vh' : $tall ? '42vh' : '110px')};
    display: flex;
    flex-direction: column;
    gap: ${spacing.sm};
    padding: ${spacing.sm} ${spacing.base};
    padding-bottom: max(${spacing.sm}, env(safe-area-inset-bottom));
    border-top-left-radius: ${radius.lg};
    border-top-right-radius: ${radius.lg};
    background: var(--bg);
    box-shadow: ${shadow.sheetUp};
    animation: ${slideUp} ${motion.duration.base} ${motion.easing.standard};
    // Hidden (clipped), not the settled auto/visible, while a drag is live — the inline height
    // set directly on this element during the drag (see handleBusDockDragMove) can land at any
    // value between peek and expanded, and without a hard clip here the rendered content (sized
    // for whichever state it already committed to) would spill out past that edge instead of
    // appearing to grow into the space the drag is opening up.
    overflow-y: ${({ $dragging, $tall }) => ($dragging ? 'hidden' : $tall ? 'auto' : 'visible')};
    // height (not max-height) is mutated directly on this element on every pointermove for 1:1
    // tracking during an active drag — a transition would lag a frame behind the finger, so it's
    // switched off for the duration. On release, settleBusDock (MapPage.tsx) measures the box's
    // true natural height under the now-committed content/ceiling and transitions height
    // directly from where the drag left off to that real target — see its own comment for why
    // that measure-then-transition dance is needed instead of just letting max-height itself
    // animate. Spring overshoot (sheetSnapEasing) over the app's "slow" duration (not "base") so
    // it has room to actually read instead of being over before it's noticeable.
    transition: ${({ $dragging }) => ($dragging ? 'none' : `height ${motion.duration.slow} ${sheetSnapEasing}`)};
  `,
  // touch-action: none keeps touchmove from also scrolling the page behind it while a drag on
  // the handle is in progress. The visual handle bar itself is a thin 4px pill, but the row's own
  // touch target was only ~16px tall (4px padding each side, the absolutely-positioned settings
  // button doesn't add to its flex height) — well under any real touch-target guideline, and a
  // very plausible reason the drag kept reading as "unresponsive"/"uncomfortable" across several
  // rounds of fixing the gesture's own physics: a lot of real taps/drags were simply landing
  // outside the actual hit area. Padding alone (not changing the handle bar's own visual size)
  // brings the real hit area close to the ~40-44px a thumb can reliably land on.
  BusDockHandleRow: styled.div`
    position: relative;
    display: flex;
    align-items: center;
    justify-content: center;
    padding: 14px 0;
    cursor: grab;
    touch-action: none;
    user-select: none;
  `,
  BusExpandedList: styled.div`
    display: flex;
    flex-direction: column;
    gap: 2px;
  `,
  BusSectionTitle: styled.div<{ $first: boolean }>`
    margin-top: ${({ $first }) => ($first ? 0 : '8px')};
    padding: 4px 2px;
    font-size: 11px;
    font-weight: 700;
    color: var(--text-muted);
    text-transform: uppercase;
    letter-spacing: 0.04em;
  `,
  BusListRow: styled.div`
    display: flex;
    align-items: center;
    gap: ${spacing.sm};
  `,
  BusDockSettingsButton: styled.button`
    position: absolute;
    right: 0;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 28px;
    height: 28px;
    border: none;
    background: transparent;
    color: var(--text-muted);
    font-size: 15px;
    cursor: pointer;
    transition: color ${motion.duration.fast} ${motion.easing.standard};

    &:hover {
      color: var(--text);
    }
  `,
  BusChipRow: styled.div`
    display: flex;
    align-items: center;
    gap: ${spacing.sm};
    overflow-x: auto;
    padding-bottom: 2px;
    -webkit-overflow-scrolling: touch;
    scrollbar-width: none;

    &::-webkit-scrollbar {
      display: none;
    }
  `,
  BusChip: styled.button<{ $operating: boolean }>`
    display: inline-flex;
    align-items: center;
    gap: ${spacing.xs};
    flex-shrink: 0;
    padding: 6px ${spacing.sm} 6px 6px;
    border-radius: ${radius.pill};
    border: 1px solid var(--border);
    background: var(--bg-elevated);
    color: var(--text);
    font: inherit;
    font-size: 13px;
    font-weight: 600;
    white-space: nowrap;
    opacity: ${({ $operating }) => ($operating ? 1 : 0.55)};
    cursor: pointer;
    transition: transform ${motion.duration.fast} ${motion.easing.standard};

    &:active {
      transform: scale(0.96);
    }
  `,
  BusChipFavoriteMark: styled.span`
    display: inline-flex;
    color: var(--accent);
    font-size: 10px;
  `,
  BusQuickActionsRow: styled.div`
    display: flex;
    gap: ${spacing.sm};
    margin-bottom: ${spacing.sm};

    > button {
      flex: 1;
    }
  `,
  BusSheetDetailHeader: styled.div`
    display: flex;
    align-items: center;
    gap: ${spacing.sm};
  `,
  BusSheetDetailTitle: styled.h2`
    flex: 1;
    min-width: 0;
    margin: 0;
    font-family: var(--font-display);
    font-size: 16px;
    font-weight: 700;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  `,
  // Reused for both the chip row's favorited-indicator and the detail view's header star —
  // filled accent color once favorited, muted otherwise.
  BusFavoriteButton: styled.button<{ $active: boolean }>`
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 32px;
    height: 32px;
    flex-shrink: 0;
    border: none;
    background: transparent;
    color: ${({ $active }) => ($active ? 'var(--accent)' : 'var(--text-muted)')};
    font-size: 16px;
    cursor: pointer;
    transition: color ${motion.duration.fast} ${motion.easing.standard};
  `,
  BusSheetStatusLine: styled.div`
    font-size: 13px;
    color: var(--text-muted);
  `,
  // Athens routes have no live per-stop ETA (no ordered GTFS trip sequence to walk the way
  // UGA's BusRouteStopTimeline does) — this is deliberately simpler: just the stops this route
  // serves, in their approximate travel order, each tappable to fly the map there.
  AthensStopList: styled.div`
    display: flex;
    flex-direction: column;
  `,
  AthensStopRow: styled.button`
    display: flex;
    align-items: center;
    gap: ${spacing.sm};
    padding: 7px 2px;
    border: none;
    background: transparent;
    color: var(--text);
    font: inherit;
    font-size: 13px;
    text-align: left;
    cursor: pointer;
    border-radius: ${radius.sm};

    &:hover {
      background: var(--bg-elevated);
    }
  `,
  AthensStopDot: styled.span`
    flex-shrink: 0;
    width: 6px;
    height: 6px;
    border-radius: 50%;
    background: ${category.athensTransit};
  `,
  BusScheduleLink: styled.button`
    display: inline-flex;
    align-items: center;
    gap: ${spacing.xs};
    align-self: flex-start;
    padding: ${spacing.xs} 2px;
    border: none;
    background: transparent;
    color: var(--accent);
    font: inherit;
    font-size: 13px;
    font-weight: 600;
    cursor: pointer;

    svg {
      width: 13px;
      height: 13px;
    }
  `,
  ScheduleRow: styled.div`
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: ${spacing.sm};
    padding: 6px 0;
    border-bottom: 1px solid var(--border);

    &:last-child {
      border-bottom: none;
    }
  `,
  ScheduleRowLabel: styled.div`
    flex-shrink: 0;
    font-size: 13px;
    font-weight: 700;
    color: var(--text);
  `,
  ScheduleRowValue: styled.div`
    text-align: right;
    font-size: 13px;
    color: var(--text);
  `,
  ScheduleLowConfidence: styled.span`
    color: var(--text-muted);
    font-size: 12px;
  `,
  DrawerBackdrop: styled.div`
    position: fixed;
    inset: 0;
    z-index: ${zIndex.drawer};
    background: ${state.scrim};
    animation: ${fadeIn} ${motion.duration.base} ${motion.easing.standard};
  `,
  Drawer: styled.div`
    position: fixed;
    top: 0;
    right: 0;
    bottom: 0;
    z-index: ${zIndex.drawer + 1};
    width: min(340px, 88vw);
    display: flex;
    flex-direction: column;
    background: var(--bg);
    box-shadow: ${shadow.drawerRight};
    animation: ${slideIn} ${motion.duration.base} ${motion.easing.standard};
    overflow-y: auto;
  `,
  DrawerHeader: styled.div`
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: ${spacing.sm};
    padding: ${spacing.base};
    border-bottom: 1px solid var(--border);
  `,
  DrawerTitle: styled.h2`
    margin: 0;
    font-family: var(--font-display);
    font-size: 16px;
    font-weight: 700;
  `,
  DrawerList: styled.div`
    display: flex;
    flex-direction: column;
    padding: ${spacing.sm};
  `,
  DrawerRow: styled.button`
    display: flex;
    align-items: center;
    flex: 1;
    min-width: 0;
    gap: ${spacing.md};
    padding: ${spacing.md};
    border: none;
    border-radius: ${radius.md};
    background: transparent;
    color: var(--text);
    font: inherit;
    text-align: left;
    cursor: pointer;
    transition: background-color ${motion.duration.fast} ${motion.easing.standard};

    &:hover {
      background: var(--bg-elevated);
    }
  `,
  DrawerRowText: styled.div`
    display: flex;
    flex-direction: column;
    gap: 2px;
    min-width: 0;
    flex: 1;
  `,
  DrawerRowLabel: styled.span<{ $active: boolean }>`
    font-size: 14px;
    font-weight: 600;
    color: ${({ $active }) => ($active ? 'var(--text)' : 'var(--text-muted)')};
  `,
  DrawerRowSubtitle: styled.span`
    font-size: 12px;
    color: var(--text-muted);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  `,
  DrawerRowChevron: styled.span`
    flex-shrink: 0;
    color: var(--text-muted);
    font-size: 13px;
  `,
  ModalHeader: styled.div`
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: ${spacing.sm};
    padding: ${spacing.base};
    border-bottom: 1px solid var(--border);
    flex-shrink: 0;
  `,
  ModalTitle: styled.h2`
    margin: 0;
    font-family: var(--font-display);
    font-size: 16px;
    font-weight: 700;
  `,
  ModalBody: styled.div`
    display: flex;
    flex-direction: column;
    gap: ${spacing.lg};
    padding: ${spacing.base};
    overflow-y: auto;
  `,
  ModalSection: styled.div`
    display: flex;
    flex-direction: column;
    gap: ${spacing.sm};
  `,
  ModalSectionTitle: styled.div`
    font-size: 11px;
    font-weight: 700;
    color: var(--text-muted);
    text-transform: uppercase;
    letter-spacing: 0.04em;
  `,
  MasterToggleRow: styled.div`
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: ${spacing.sm};
  `,
  MasterToggleLabel: styled.span`
    font-size: 14px;
    font-weight: 600;
  `,
  Switch: styled.button<{ $checked: boolean }>`
    position: relative;
    width: 44px;
    height: 26px;
    flex-shrink: 0;
    border: none;
    border-radius: ${radius.pill};
    background: ${({ $checked }) => ($checked ? 'var(--accent)' : 'var(--border)')};
    cursor: pointer;
    transition: background-color ${motion.duration.fast} ${motion.easing.standard};

    &::after {
      content: '';
      position: absolute;
      top: 3px;
      left: ${({ $checked }) => ($checked ? '21px' : '3px')};
      width: 20px;
      height: 20px;
      border-radius: 50%;
      background: ${brand.white};
      box-shadow: ${shadow.knob};
      transition: left ${motion.duration.fast} ${motion.easing.standard};
    }
  `,
  RadioGroup: styled.div`
    display: flex;
    flex-direction: column;
    gap: 2px;
  `,
  RadioRow: styled.label`
    display: flex;
    align-items: center;
    gap: ${spacing.sm};
    padding: 8px 4px;
    font-size: 14px;
    color: var(--text);
    cursor: pointer;

    input {
      accent-color: var(--accent);
      width: 16px;
      height: 16px;
    }
  `,
  ChecklistGroup: styled.div`
    display: flex;
    flex-direction: column;
    max-height: 220px;
    overflow-y: auto;
  `,
  ChecklistRow: styled.label`
    display: flex;
    align-items: center;
    gap: ${spacing.sm};
    padding: 6px 4px;
    font-size: 14px;
    color: var(--text);
    cursor: pointer;

    input {
      accent-color: var(--accent);
      width: 16px;
      height: 16px;
      flex-shrink: 0;
    }
  `,
  ChecklistEmpty: styled.div`
    font-size: 13px;
    color: var(--text-muted);
  `,
  LayerChipIcon: styled.span<{ $background: string }>`
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 20px;
    height: 20px;
    border-radius: 50%;
    font-size: 11px;
    color: ${brand.white};
    background: ${({ $background }) => $background};
    flex-shrink: 0;
  `,
  DirectionsButtonSlot: styled.div`
    position: absolute;
    top: calc(${spacing.base} + 44px + ${spacing.sm});
    right: ${spacing.base};
    z-index: ${zIndex.overlay};
  `,
  SearchButtonSlot: styled.div`
    position: absolute;
    top: calc(${spacing.base} + 44px + ${spacing.sm} + 44px + ${spacing.sm});
    right: ${spacing.base};
    z-index: ${zIndex.overlay};
  `,
  ViewModeButtonSlot: styled.div`
    position: absolute;
    top: calc(${spacing.base} + (44px + ${spacing.sm}) * 3);
    right: ${spacing.base};
    z-index: ${zIndex.overlay};
  `,
  SearchInputWrap: styled.div`
    padding: ${spacing.base};
    border-bottom: 1px solid var(--border);
  `,
  SearchEmptyState: styled.div`
    padding: ${spacing.base};
    color: var(--text-muted);
    font-size: 14px;
    text-align: center;
  `,
  // Pinned to the top, like Google/Naver Maps' own directions panels — the origin/destination
  // fields are what a rider looks for first and re-checks most often (swap, retype a stop),
  // so they stay anchored in the same spot regardless of how tall the results below get.
  DirectionsTopBar: styled.div`
    position: absolute;
    top: 0;
    left: 0;
    right: 0;
    z-index: ${zIndex.overlay + 50};
    display: flex;
    flex-direction: column;
    gap: ${spacing.sm};
    padding: ${spacing.sm} ${spacing.base};
    padding-top: max(${spacing.sm}, env(safe-area-inset-top));
    border-bottom-left-radius: ${radius.lg};
    border-bottom-right-radius: ${radius.lg};
    background: var(--bg);
    box-shadow: ${shadow.md};
    animation: ${dropIn} ${motion.duration.base} ${motion.easing.standard};
  `,
  // Docked to the bottom edge, like the bus sheet — the search results list and nav HUD, once
  // a search actually runs (the fields themselves live in DirectionsTopBar above).
  DirectionsBottomSheet: styled.div`
    position: absolute;
    left: 0;
    right: 0;
    bottom: 0;
    z-index: ${zIndex.overlay + 50};
    max-height: 45vh;
    display: flex;
    flex-direction: column;
    gap: ${spacing.sm};
    padding: ${spacing.base};
    padding-bottom: max(${spacing.base}, env(safe-area-inset-bottom));
    border-top-left-radius: ${radius.lg};
    border-top-right-radius: ${radius.lg};
    background: var(--bg);
    box-shadow: ${shadow.sheetUp};
    animation: ${slideUp} ${motion.duration.base} ${motion.easing.standard};
    overflow-y: auto;
  `,
  // Row layout: fields column (flex: 1) + a fixed-width actions column (swap/close) — the
  // actions column's own height (two 28px buttons + gap) sits well inside the fields
  // column's height (two 40px input rows + gap), so it centers for free with no separate
  // header row or hardcoded pixel offsets needed.
  DirectionsFieldsWrap: styled.div`
    display: flex;
    align-items: center;
    gap: ${spacing.sm};
  `,
  DirectionsFieldsColumn: styled.div`
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: ${spacing.sm};
  `,
  DirectionsActionsColumn: styled.div`
    flex-shrink: 0;
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: ${spacing.xs};
  `,
  DirectionsSwapButton: styled.button`
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 28px;
    height: 28px;
    flex-shrink: 0;
    border: 1px solid var(--border);
    border-radius: 50%;
    background: var(--bg);
    color: var(--text-muted);
    font-size: 12px;
    cursor: pointer;
    transition: color ${motion.duration.fast} ${motion.easing.standard};

    &:hover {
      color: var(--accent);
    }
  `,
  DirectionsCloseButton: styled.button`
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 28px;
    height: 28px;
    flex-shrink: 0;
    border: 1px solid var(--border);
    border-radius: ${radius.sm};
    background: var(--bg);
    color: var(--text-muted);
    font-size: 14px;
    cursor: pointer;
    transition: color ${motion.duration.fast} ${motion.easing.standard};

    &:hover {
      color: var(--text);
    }
  `,
  // Small circle for the origin, small square for the destination — same shorthand Google
  // Maps uses so the from/to rows read at a glance without needing "FROM"/"TO" labels
  // (those were dropped to save vertical space; the placeholder text still says it).
  DirectionsFieldDot: styled.span<{ $color: string; $shape?: 'circle' | 'square' }>`
    width: 8px;
    height: 8px;
    flex-shrink: 0;
    border-radius: ${({ $shape }) => ($shape === 'square' ? '2px' : '50%')};
    background: ${({ $color }) => $color};
  `,
  DirectionsFieldRow: styled.div`
    display: flex;
    align-items: center;
    gap: ${spacing.xs};
  `,
  DirectionsIconButton: styled.button`
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 36px;
    height: 36px;
    flex-shrink: 0;
    border: 1px solid var(--border);
    border-radius: ${radius.md};
    background: var(--bg);
    color: var(--text);
    font-size: 14px;
    cursor: pointer;
    transition: color ${motion.duration.fast} ${motion.easing.standard};

    &:hover {
      color: var(--accent);
    }
  `,
  // Compact primary action, deliberately not the shared Button (fixed 40px height) — this
  // bar is trying to stay as short as possible, so it gets its own slimmer local button.
  DirectionsSearchButton: styled.button`
    display: flex;
    align-items: center;
    justify-content: center;
    gap: ${spacing.xs};
    height: 32px;
    border: none;
    border-radius: ${radius.md};
    background: var(--accent);
    color: var(--accent-contrast);
    font-size: 13px;
    font-weight: 600;
    cursor: pointer;
    transition:
      opacity ${motion.duration.fast} ${motion.easing.standard},
      transform ${motion.duration.fast} ${motion.easing.standard};

    &:active {
      opacity: 0.8;
      transform: scale(0.98);
    }

    &:disabled {
      opacity: 0.5;
      cursor: not-allowed;
    }
  `,
  // A small centered bar at the top of the sheet — purely decorative (the sheet itself
  // doesn't drag), but it's the visual shorthand people already read as "bottom sheet" from
  // every native app, so it's cheap polish for very little markup.
  // Visible enough to read as grabbable at a glance (var(--border) alone, used before, is barely
  // perceptible against the sheet's own background — Toss/당근마켓-style handles lean on a
  // clearly-visible muted gray rather than a near-invisible hairline for exactly this reason).
  BottomSheetHandle: styled.div`
    align-self: center;
    width: 36px;
    height: 4px;
    border-radius: ${radius.pill};
    background: var(--text-muted);
    opacity: 0.5;
    margin-bottom: ${spacing.xs};
  `,
  TripOptionList: styled.div`
    display: flex;
    flex-direction: column;
    gap: ${spacing.sm};
  `,
  // A row, not a button — it now holds two independently-clickable things (the
  // select-this-option content and, only when already selected, the Go button), so only
  // TripOptionRowContent is the actual button.
  TripOptionRow: styled.div<{ $selected: boolean }>`
    display: flex;
    align-items: center;
    gap: ${spacing.sm};
    padding: ${spacing.sm};
    border: 1px solid ${({ $selected }) => ($selected ? 'var(--accent)' : 'var(--border)')};
    border-radius: ${radius.md};
    background: ${({ $selected }) => ($selected ? 'var(--bg-elevated)' : 'var(--bg)')};
    transition: border-color ${motion.duration.fast} ${motion.easing.standard};
  `,
  TripOptionRowContent: styled.button`
    flex: 1;
    min-width: 0;
    display: flex;
    align-items: center;
    gap: ${spacing.sm};
    border: none;
    background: none;
    padding: 0;
    color: var(--text);
    text-align: left;
    font: inherit;
    cursor: pointer;
  `,
  // Holds one badge for a direct trip, or two (one per ridden route) for a one-transfer trip —
  // a plain row is enough since TripOptionIconBadge is already a fixed 36px circle.
  TripOptionIconBadgeGroup: styled.span`
    flex-shrink: 0;
    display: inline-flex;
    align-items: center;
    gap: 4px;
  `,
  // Reuses the same colored-circle badge language as LayerChipIcon elsewhere on this page —
  // walk gets the fixed teal directionsWalk color, bus gets that specific route's own color
  // so the badge previews which route you'd actually be boarding before you even select it.
  TripOptionIconBadge: styled.span<{ $color: string }>`
    flex-shrink: 0;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 36px;
    height: 36px;
    border-radius: 50%;
    background: ${({ $color }) => $color};
    color: ${brand.white};
    font-size: 15px;
    font-weight: 700;
  `,
  TripOptionText: styled.div`
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 1px;
  `,
  // Duration leads (Google Maps-style) instead of the mode label — it's what actually
  // differentiates the two options at a glance.
  TripOptionDuration: styled.div`
    font-size: 17px;
    font-weight: 700;
    line-height: 1.2;
  `,
  TripOptionMeta: styled.div`
    font-size: 12px;
    color: var(--text-muted);
  `,
  TripOptionApproxNote: styled.div`
    font-size: 11px;
    color: var(--text-muted);
    font-style: italic;
  `,
  GoButton: styled.button`
    flex-shrink: 0;
    display: inline-flex;
    align-items: center;
    gap: ${spacing.xs};
    height: 36px;
    padding: 0 ${spacing.md};
    border: none;
    border-radius: ${radius.pill};
    background: var(--accent);
    color: var(--accent-contrast);
    font-size: 13px;
    font-weight: 700;
    cursor: pointer;
    transition:
      opacity ${motion.duration.fast} ${motion.easing.standard},
      transform ${motion.duration.fast} ${motion.easing.standard};

    &:active {
      opacity: 0.8;
      transform: scale(0.96);
    }
  `,
  TripEmptyState: styled.div`
    font-size: 13px;
    color: var(--text-muted);
  `,
  // Replaces the trip option list while live navigation is running — same bottom sheet, just
  // different content, so it keeps the sheet's own dimensions/animation instead of needing a
  // separate docked element.
  NavHud: styled.div`
    display: flex;
    flex-direction: column;
    gap: ${spacing.sm};
  `,
  NavHudTopRow: styled.div`
    display: flex;
    align-items: center;
    gap: ${spacing.sm};
  `,
  NavHudLegIcon: styled.span<{ $color: string }>`
    flex-shrink: 0;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 40px;
    height: 40px;
    border-radius: 50%;
    background: ${({ $color }) => $color};
    color: ${brand.white};
    font-size: 16px;
    font-weight: 700;
  `,
  NavHudInstruction: styled.div`
    flex: 1;
    min-width: 0;
    font-size: 16px;
    font-weight: 700;
    line-height: 1.3;
  `,
  NavHudMeta: styled.div`
    font-size: 13px;
    color: var(--text-muted);
  `,
  // Segmented progress bar, one piece per leg, each sized proportionally to that leg's
  // distance ($weight below feeds flex-grow) — not equal-width segments, so a short bus hop
  // between two long walks reads as the short middle piece it actually is.
  NavProgressTrack: styled.div`
    display: flex;
    gap: 2px;
    height: 6px;
    border-radius: ${radius.pill};
    overflow: hidden;
  `,
  NavProgressSegment: styled.div<{ $color: string; $weight: number; $state: 'done' | 'active' | 'upcoming' }>`
    flex-grow: ${({ $weight }) => $weight};
    flex-basis: 0;
    border-radius: ${radius.pill};
    background: ${({ $color }) => $color};
    opacity: ${({ $state }) => ($state === 'upcoming' ? 0.25 : 1)};
    box-shadow: ${({ $state }) => ($state === 'active' ? '0 0 0 1px var(--bg), 0 0 0 2px var(--accent)' : 'none')};
    transition: opacity ${motion.duration.base} ${motion.easing.standard};
  `,
}
