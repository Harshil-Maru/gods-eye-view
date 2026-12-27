/**
 * Labels for the pins that ARGUS puts on the globe: satellites overhead, the
 * two airports of a flight corridor, and the observer of a satellite pass.
 */
import { clearOverlaySource, setOverlayEntries } from './worldOverlay.js';

export const ARGUS_OVERHEAD_LABELS = 'argus-overhead';
export const ARGUS_CORRIDOR_LABELS = 'argus-flight-corridor';
export const ARGUS_OVERPASS_LABELS = 'argus-overpass';

/**
 * Replace the labels of one group. The first label wins where two overlap.
 * @param {string} group One of the group names above.
 * @param {Array<{position:object,title:string,details?:string[],accent:string}>} labels
 */
export function showArgusLabels(group, labels) {
  setOverlayEntries(
    group,
    labels.map((label, index) => ({
      id: `${group}:${index}`,
      position: label.position,
      variant: 'label',
      title: label.title,
      details: label.details,
      accent: label.accent,
      priority: labels.length - index,
      placement: 'above',
      gapPx: 12,
    })),
  );
}

/** Remove the labels of one group, together with its pins. */
export function clearArgusLabels(group) {
  clearOverlaySource(group);
}

/** The label of a satellite found overhead. */
export function overheadLabel(satellite, position, isPrime) {
  const altitude = Number.isFinite(satellite.altitude_km)
    ? ` · ${Math.round(satellite.altitude_km)} km`
    : '';
  return {
    position,
    title: `${satellite.name || `SAT-${satellite.norad_id}`}${altitude}`,
    accent: isPrime ? '#facc15' : '#38bdf8',
  };
}
