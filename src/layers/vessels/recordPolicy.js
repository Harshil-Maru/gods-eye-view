/** Maximum retention of missing records during an incomplete refresh. */
export const PARTIAL_RETENTION_MS = 5 * 60 * 1000;

/** Complete refreshes a selected-but-missing vessel remains pinned. */
export const SELECTED_PIN_REFRESHES = 3;

export const AIS_FIRST_CONNECT_LABEL = 'awaiting first AIS position…';

/**
 * Statuses that ask for another view instead of reporting a fault: the view is
 * too wide for a provider that answers by area, or its area holds no ships.
 */
export const AIS_GUIDANCE = Object.freeze({
  'zoom-in': 'zoom in to see the ships of a place',
  empty: 'no ships reported here',
});
