import {
  ISS_NORAD,
  NAMED_SATELLITES,
  DOCKED_SCAN_INTERVAL_MS,
  DOCKED_COMPANION_RADIUS_M,
  ISS_OVERLAY_SOURCE_ID,
  ISS_OVERLAY_SOURCE_OPTIONS,
} from './policy.js';

export function createLabels({ state: layerState, services, parts, source }) {
  /** Build the persistent label of a well-known satellite from its cached point position. */

  function createIssOverlayEntry(position, noradId = ISS_NORAD, title = 'ISS') {
    return {
      id: String(noradId),
      position,
      variant: 'label',
      title,
      accent: '#58e0f0',
      priority: 1000,
      collisionGroup: 'ambient-label',
      paintLane: 'ambient-label',
      interactive: true,
      distanceScale: {
        near: 1_000_000,
        nearValue: 1,
        far: 30_000_000,
        farValue: 0.8,
      },
      gapPx: 14,
      verticalOnly: true,
      placement: 'above',
      edgeFade: 'keyhole',
      horizonCull: true,
      terrainOcclusion: false,
    };
  }

  /** Cached point only; never performs a fresh SGP4 propagation. */

  function _issDisplayCached(noradId = ISS_NORAD) {
    return layerState._points.get(noradId)?.position || null;
  }

  /**
   * Rebuild the docked-companion set for the tracked satellite.
   * @returns {boolean} true when membership changed (callers resync presentation).
   */

  function _refreshDockedCompanions(nowMs) {
    const trackedPosition =
      layerState._trackedNorad === null
        ? null
        : parts.tracking._trackedDisplayCached();
    if (!trackedPosition) {
      if (layerState._dockedCompanions.size === 0) return false;
      layerState._dockedCompanions = new Set();
      return true;
    }
    if (nowMs - layerState._lastDockedScanMs < DOCKED_SCAN_INTERVAL_MS)
      return false;
    layerState._lastDockedScanMs = nowMs;
    const radiusSq = DOCKED_COMPANION_RADIUS_M * DOCKED_COMPANION_RADIUS_M;
    let changed = false;
    let found = 0;
    const next = new Set();
    for (const [noradId, point] of layerState._points) {
      if (noradId === layerState._trackedNorad || !point?.position) continue;
      const dx = point.position.x - trackedPosition.x;
      const dy = point.position.y - trackedPosition.y;
      const dz = point.position.z - trackedPosition.z;
      if (dx * dx + dy * dy + dz * dz > radiusSq) continue;
      next.add(noradId);
      found++;
      if (!layerState._dockedCompanions.has(noradId)) changed = true;
    }
    if (found !== layerState._dockedCompanions.size) changed = true;
    if (changed) layerState._dockedCompanions = next;
    return changed;
  }

  /** Names of the docked companions, stable-sorted so the card text never churns. */

  function _dockedCompanionNames() {
    const names = [];
    for (const noradId of layerState._dockedCompanions) {
      names.push(
        layerState._catalog.get(noradId)?.name?.trim() || `SAT-${noradId}`,
      );
    }
    return names.sort();
  }

  /** Keep the persistent names mutually exclusive with the tracked host card. */

  function _syncIssOverlay() {
    // Hidden when it is the tracked subject, and equally when it is DOCKED to
    // whatever is tracked: its ambient label would otherwise sit underneath the
    // tracked card at the same position. A scan hides what it did not find.
    const shown = NAMED_SATELLITES.filter(
      ([noradId]) =>
        layerState._enabled &&
        layerState._params.showOrbits &&
        layerState._trackedNorad !== noradId &&
        !layerState._dockedCompanions.has(noradId) &&
        (layerState._isolatedNorads?.has(noradId) ?? true) &&
        layerState._catalog.has(noradId) &&
        _issDisplayCached(noradId),
    );
    if (shown.length === 0) {
      layerState._overlayHost.clearSource(ISS_OVERLAY_SOURCE_ID);
      layerState._overlayHost.setVisible(ISS_OVERLAY_SOURCE_ID, false);
      return;
    }
    layerState._overlayHost.setEntries(
      ISS_OVERLAY_SOURCE_ID,
      shown.map(([noradId, title]) =>
        createIssOverlayEntry(() => _issDisplayCached(noradId), noradId, title),
      ),
      ISS_OVERLAY_SOURCE_OPTIONS,
    );
    layerState._overlayHost.setVisible(ISS_OVERLAY_SOURCE_ID, true);
  }
  return {
    createIssOverlayEntry,
    _issDisplayCached,
    _refreshDockedCompanions,
    _dockedCompanionNames,
    _syncIssOverlay,
  };
}
