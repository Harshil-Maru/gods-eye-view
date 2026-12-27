import test from 'node:test';
import assert from 'node:assert/strict';
import { twoline2satrec } from 'satellite.js';
import {
  parseCatalogNumber,
  parseTleText,
  tleCatalogNumber,
  tleTextFromGpRecords,
} from './tle.js';

const ISS = {
  OBJECT_NAME: 'ISS (ZARYA)',
  OBJECT_ID: '1998-067A',
  EPOCH: '2026-12-26T11:25:49.172784',
  MEAN_MOTION: 15.50004872,
  ECCENTRICITY: 0.0006659,
  INCLINATION: 51.6329,
  RA_OF_ASC_NODE: 68.348,
  ARG_OF_PERICENTER: 169.8161,
  MEAN_ANOMALY: 190.2963,
  CLASSIFICATION_TYPE: 'U',
  NORAD_CAT_ID: 25544,
  ELEMENT_SET_NO: 999,
  REV_AT_EPOCH: 60156,
  BSTAR: 0.000099115,
  MEAN_MOTION_DOT: 0.00005206,
  MEAN_MOTION_DDOT: 0,
};
const lines = (record) => parseTleText(tleTextFromGpRecords([record]))[0];

test('catalog numbers above 99999 are read from their letter', () => {
  for (const [text, number] of [
    ['25544', 25544],
    ['00005', 5],
    ['    5', 5],
    ['A0000', 100000],
    ['H9999', 179999],
    ['J0000', 180000],
    ['P0000', 230000],
    ['Z9999', 339999],
  ])
    assert.equal(parseCatalogNumber(text), number, text);
  for (const text of ['', 'I0000', 'O0000', 'a0000', 'A000', 'A00000', '1A000'])
    assert.equal(parseCatalogNumber(text), null, text);
});

test('a GP record becomes the TLE that CelesTrak publishes for it', () => {
  assert.deepEqual(lines(ISS), {
    name: 'ISS (ZARYA)',
    line1:
      '1 25544U 98067A   26360.47626357  .00005206  00000+0  99115-4 0  9998',
    line2:
      '2 25544  51.6329  68.3480 0006659 169.8161 190.2963 15.50004872601565',
  });
});

test('every number and sign keeps its TLE column', () => {
  for (const change of [
    { NORAD_CAT_ID: 5 },
    { NORAD_CAT_ID: 101782 },
    { NORAD_CAT_ID: 339999 },
    { OBJECT_ID: '' },
    { MEAN_MOTION: 1.0027, INCLINATION: 0.0123, MEAN_ANOMALY: 0 },
    { MEAN_MOTION_DOT: -0.00000097, BSTAR: -0.0123, MEAN_MOTION_DDOT: 1e-6 },
    { BSTAR: 0.999999, EPOCH: '2026-01-01T00:00:00' },
  ]) {
    const { line1, line2 } = lines({ ...ISS, ...change });
    const label = JSON.stringify(change);
    assert.equal(line1.length, 69, label);
    assert.equal(line2.length, 69, label);
    const id = change.NORAD_CAT_ID ?? 25544;
    assert.equal(tleCatalogNumber(line1), id);
    assert.equal(tleCatalogNumber(line2), id);
    const satrec = twoline2satrec(line1, line2);
    assert.equal(satrec.error, 0, label);
    assert.equal(parseCatalogNumber(satrec.satnum), id);
    const { BSTAR, INCLINATION } = { ...ISS, ...change };
    assert.ok(Math.abs(satrec.bstar - BSTAR) <= Math.abs(BSTAR) * 1e-4, label);
    assert.ok(
      Math.abs(satrec.inclo - (INCLINATION * Math.PI) / 180) < 1e-9,
      label,
    );
  }
});

test('records without a usable orbit are skipped', () => {
  const text = tleTextFromGpRecords([
    { ...ISS, MEAN_MOTION: undefined },
    { ...ISS, EPOCH: null },
    { ...ISS, NORAD_CAT_ID: 340000 },
    ISS,
  ]);
  assert.deepEqual(
    parseTleText(text).map((entry) => entry.name),
    ['ISS (ZARYA)'],
  );
});
