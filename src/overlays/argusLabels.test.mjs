import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ARGUS_CORRIDOR_LABELS,
  ARGUS_OVERHEAD_LABELS,
  clearArgusLabels,
  overheadLabel,
  showArgusLabels,
} from './argusLabels.js';
import { getWorldOverlayDiagnostics } from './worldOverlay.js';

const position = { x: 1, y: 2, z: 3 };
const count = () => getWorldOverlayDiagnostics().entryCount;

test('an overhead label never invents an altitude', () => {
  const satellite = { name: 'SARAMAGO', norad_id: 100000, altitude_km: 508.3 };
  assert.equal(
    overheadLabel(satellite, position, true).title,
    'SARAMAGO · 508 km',
  );
  assert.equal(
    overheadLabel({ norad_id: 100057 }, position, false).title,
    'SAT-100057',
  );
});

test('labels are replaced and cleared one group at a time', () => {
  const label = overheadLabel({ name: 'A' }, position, false);
  const before = count();
  showArgusLabels(ARGUS_OVERHEAD_LABELS, [label, label, label]);
  showArgusLabels(ARGUS_CORRIDOR_LABELS, [label]);
  assert.equal(count(), before + 4);
  showArgusLabels(ARGUS_OVERHEAD_LABELS, [label]);
  assert.equal(count(), before + 2);
  clearArgusLabels(ARGUS_OVERHEAD_LABELS);
  assert.equal(count(), before + 1);
  clearArgusLabels(ARGUS_CORRIDOR_LABELS);
  assert.equal(count(), before);
});
