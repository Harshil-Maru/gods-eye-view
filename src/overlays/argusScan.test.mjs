import test from 'node:test';
import assert from 'node:assert/strict';
import {
  clearScan,
  isolateSatellites,
  showScan,
  viewedPlace,
} from './argusScan.js';
import { getWorldOverlayDiagnostics } from './worldOverlay.js';

/** Cesium as far as the scan needs it. x, y and z are longitude, latitude and height. */
const Cesium = {
  Cartesian3: { fromDegrees: (x, y, z = 0) => ({ x, y, z }) },
  Color: {
    WHITE: 'white',
    fromCssColorString: (css) => ({
      css,
      withAlpha: (alpha) => ({ css, alpha }),
    }),
  },
  PolylineDashMaterialProperty: class {},
};

function fakeViewer(...others) {
  const values = [...others];
  return {
    entities: {
      values,
      add: (entity) => values.push(entity),
      remove: (entity) => values.splice(values.indexOf(entity), 1),
    },
  };
}

function withCesium(t) {
  const { window } = globalThis;
  globalThis.window = { __CESIUM__: Cesium };
  t.after(() => {
    globalThis.window = window;
  });
}

const satellite = (norad_id, more) => ({
  norad_id,
  name: `S${norad_id}`,
  latitude: 28,
  longitude: 77,
  altitude_km: 500,
  ...more,
});
const DELHI = {
  name: 'Delhi',
  latitude: 28.6,
  longitude: 77.2,
  radius_km: 800,
};

test('the ring is as large as the area that was searched', async (t) => {
  withCesium(t);
  const viewer = fakeViewer();
  await showScan(viewer, [], DELHI);
  const [{ ellipse, polyline }] = viewer.entities.values;
  assert.equal(ellipse.semiMajorAxis, 800_000);
  assert.equal(polyline.clampToGround, true);
  const [north, east, south] = [0, 18, 36].map((i) => polyline.positions[i]);
  // 800 km are 7.19 degrees of latitude, and more of longitude away from the equator
  assert.ok(Math.abs(north.y - 28.6 - 7.195) < 0.01);
  assert.ok(Math.abs(south.y - 28.6 + 7.195) < 0.01);
  assert.ok(Math.abs(east.x - 77.2 - 8.21) < 0.05, String(east.x));
  assert.equal(polyline.positions.at(-1).y.toFixed(6), north.y.toFixed(6));
  clearScan(viewer);
});

test('the nearest satellites get pins, but never at an invented position', async (t) => {
  withCesium(t);
  const other = { name: 'not from ARGUS' };
  const viewer = fakeViewer(other);
  const labels = () => getWorldOverlayDiagnostics().entryCount;
  const before = labels();
  const many = Array.from({ length: 40 }, (_, i) => satellite(i + 1));
  await showScan(viewer, [satellite(0, { latitude: null }), ...many], DELHI);
  const pins = viewer.entities.values.filter((entity) => entity.point);
  assert.equal(pins.length, 25);
  assert.equal(pins[0].name, 'S1');
  assert.deepEqual(pins[0].position, { x: 77, y: 28, z: 500_000 });
  assert.equal(pins[0].polyline.positions[0].y, 28.6);
  assert.equal(labels(), before + 25);

  // The next scan takes its place. A report has no place, so no ring and no lines
  await showScan(viewer, [satellite(9)], null);
  assert.deepEqual(
    viewer.entities.values.map(({ name }) => name),
    ['not from ARGUS', 'S9'],
  );
  assert.equal(viewer.entities.values[1].polyline, undefined);
  clearScan(viewer);
  assert.deepEqual(viewer.entities.values, [other]);
  assert.equal(labels(), before);
});

test('nothing breaks before the globe is there', async () => {
  clearScan(null);
  await showScan(null, [satellite(1)], DELHI);
  isolateSatellites(null, [1]);
  assert.equal(viewedPlace(null), null);
});

test('the satellites are isolated in the layer or in its parameters', () => {
  const calls = [];
  const module = { setAirspaceIsolation: (ids) => calls.push(ids) };
  const layers = new Map([['satellites', { module }]]);
  isolateSatellites({ layers }, [1, 2]);
  isolateSatellites({ setLayerParams: (...args) => calls.push(args) }, null);
  assert.deepEqual(calls, [
    [1, 2],
    ['satellites', { isolatedNorads: null }],
  ]);
});

test('the view is the place in the middle of the picture, or below the camera', () => {
  const radians = (degrees) => (degrees * Math.PI) / 180;
  const place = (latitude, longitude) => ({
    latitude: radians(latitude),
    longitude: radians(longitude),
  });
  const viewer = (hit) => ({
    camera: {
      pickEllipsoid: ({ x, y }) => (x === 400 && y === 300 ? hit : undefined),
      positionCartographic: place(1, 2),
    },
    scene: {
      canvas: { clientWidth: 800, clientHeight: 600 },
      ellipsoid: { cartesianToCartographic: (position) => position },
    },
  });
  assert.deepEqual(viewedPlace(viewer(place(28.6139, 77.209))), {
    latitude: 28.6139,
    longitude: 77.209,
  });
  assert.deepEqual(viewedPlace(viewer(undefined)), {
    latitude: 1,
    longitude: 2,
  });
});
