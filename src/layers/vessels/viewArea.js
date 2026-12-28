/** Smallest area asked for around the view, in kilometres. */
export const VIEW_AREA_MIN_RADIUS_KM = 10;
/** Largest area asked for: a little more than Open Waters gives at once. */
export const VIEW_AREA_MAX_RADIUS_KM = 600;
/**
 * A view from higher up asks for every vessel instead. A search for a place
 * ends 1,800 km above it and must still show its ships.
 */
export const VIEW_AREA_MAX_HEIGHT_KM = 2500;

/**
 * The radius worth asking for from a camera this high, in kilometres: about
 * the height, so the area covers what a camera looking down shows, up to the
 * largest area. Null when the view is so wide that every vessel is wanted.
 */
export function viewAreaRadiusKm(heightM) {
  if (!Number.isFinite(heightM)) return null;
  const heightKm = heightM / 1000;
  if (heightKm > VIEW_AREA_MAX_HEIGHT_KM) return null;
  return Math.min(
    VIEW_AREA_MAX_RADIUS_KM,
    Math.max(VIEW_AREA_MIN_RADIUS_KM, heightKm),
  );
}

/**
 * Whether a view moved far enough from the last area asked for to ask
 * again: its radius changed by a quarter, or its center moved a quarter of
 * the radius. Switching between an area and every vessel always counts.
 */
export function viewAreaMovedEnough(previous, next) {
  if (!previous || !next) return previous !== next;
  if (Math.abs(next.radiusKm - previous.radiusKm) >= previous.radiusKm * 0.25)
    return true;
  const lat = ((previous.lat + next.lat) / 2) * (Math.PI / 180);
  const dLat = (next.lat - previous.lat) * 111.32;
  const dLon = (next.lon - previous.lon) * 111.32 * Math.cos(lat);
  return Math.hypot(dLat, dLon) >= previous.radiusKm * 0.25;
}
