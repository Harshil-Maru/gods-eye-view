/**
 * Satellites that ARGUS found, on the globe: a ring as large as the area it searched, and
 * a pin with a label and a line to the place for each of the nearest ones.
 */
import { projectPoint } from '../data/cctvFootprint.js';
import {
  ARGUS_OVERHEAD_LABELS,
  clearArgusLabels,
  overheadLabel,
  showArgusLabels,
} from './argusLabels.js';

const MOST_PINS = 25;
const BLUE = '#38bdf8';
const YELLOW = '#facc15';

async function loadCesium() {
  const own = globalThis.window?.__CESIUM__;
  if (own) return own;
  const module = await import('cesium');
  return module.default ?? module;
}

const satelliteLayer = (dataManager) =>
  dataManager?.layers?.get?.('satellites')?.module ??
  dataManager?.getLayer?.('satellites')?.module;

/**
 * Show only these satellites on the globe, or all of them again with null.
 * @param {Object|null} dataManager
 * @param {number[]|null} noradIds
 */
export function isolateSatellites(dataManager, noradIds) {
  const layer = satelliteLayer(dataManager);
  if (layer?.setAirspaceIsolation) layer.setAirspaceIsolation(noradIds);
  else
    dataManager?.setLayerParams?.('satellites', { isolatedNorads: noradIds });
}

/** Remove the ring, the pins and the labels of the last scan. */
export function clearScan(viewer) {
  if (!viewer?.entities) return;
  for (const entity of [...viewer.entities.values]) {
    if (entity._argusRadarEntity) viewer.entities.remove(entity);
  }
  clearArgusLabels(ARGUS_OVERHEAD_LABELS);
}

/**
 * Draw what was found, in place of the last scan.
 * @param {Object|null} viewer
 * @param {Object[]} satellites Nearest first
 * @param {{name: string, latitude: number, longitude: number, radius_km?: number}|null} place
 *   Without one there is no ring and no lines
 */
export async function showScan(viewer, satellites, place = null) {
  if (!viewer?.entities) return;
  const Cesium = await loadCesium();
  clearScan(viewer);
  const color = (css) => Cesium.Color.fromCssColorString(css);
  const ground = place
    ? Cesium.Cartesian3.fromDegrees(place.longitude, place.latitude, 0)
    : null;

  if (ground && place.radius_km) {
    const radius = place.radius_km * 1000;
    // Cesium draws no outline around an area on the terrain, so the ring is a line
    const ring = Array.from({ length: 73 }, (_, i) =>
      projectPoint(place.latitude, place.longitude, i * 5, radius),
    );
    viewer.entities.add({
      name: `ARGUS scan: ${place.name}`,
      position: ground,
      ellipse: {
        semiMajorAxis: radius,
        semiMinorAxis: radius,
        material: color('rgba(56, 189, 248, 0.08)'),
      },
      polyline: {
        positions: ring.map(({ lat, lon }) =>
          Cesium.Cartesian3.fromDegrees(lon, lat),
        ),
        width: 2,
        material: color('rgba(56, 189, 248, 0.85)'),
        clampToGround: true,
      },
      _argusRadarEntity: true,
    });
  }

  const labels = [];
  const known = satellites.filter((satellite) =>
    [satellite.latitude, satellite.longitude, satellite.altitude_km].every(
      Number.isFinite,
    ),
  );
  for (const satellite of known.slice(0, MOST_PINS)) {
    const position = Cesium.Cartesian3.fromDegrees(
      satellite.longitude,
      satellite.latitude,
      satellite.altitude_km * 1000,
    );
    const isNearest = Boolean(ground) && satellite === satellites[0];
    labels.push(overheadLabel(satellite, position, isNearest));
    viewer.entities.add({
      name: satellite.name || `NORAD ${satellite.norad_id}`,
      position,
      point: {
        pixelSize: isNearest ? 12 : 9,
        color: color(isNearest ? YELLOW : BLUE),
        outlineColor: Cesium.Color.WHITE,
        outlineWidth: 2,
        disableDepthTestDistance: Number.POSITIVE_INFINITY,
      },
      ...(ground && {
        polyline: {
          positions: [ground, position],
          width: isNearest ? 2.5 : 1.5,
          material: new Cesium.PolylineDashMaterialProperty({
            color: color(isNearest ? YELLOW : BLUE).withAlpha(
              isNearest ? 0.75 : 0.45,
            ),
            dashLength: 16,
          }),
        },
      }),
      _argusRadarEntity: true,
    });
  }
  showArgusLabels(ARGUS_OVERHEAD_LABELS, labels);
}

/**
 * The place in the middle of the view, or below the camera if the middle is sky.
 * @param {Object|null} viewer
 * @returns {{latitude: number, longitude: number}|null}
 */
export function viewedPlace(viewer) {
  const { camera, scene } = viewer ?? {};
  const ellipsoid = scene?.ellipsoid ?? scene?.globe?.ellipsoid;
  const { clientWidth, clientHeight } = scene?.canvas ?? {};
  const hit =
    ellipsoid && clientWidth && clientHeight
      ? camera?.pickEllipsoid?.(
          { x: clientWidth / 2, y: clientHeight / 2 },
          ellipsoid,
        )
      : null;
  const place = hit
    ? ellipsoid.cartesianToCartographic(hit)
    : camera?.positionCartographic;
  if (!place) return null;
  const degrees = (radians) => Number(((radians * 180) / Math.PI).toFixed(4));
  return {
    latitude: degrees(place.latitude),
    longitude: degrees(place.longitude),
  };
}
