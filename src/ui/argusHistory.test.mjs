import test from 'node:test';
import assert from 'node:assert/strict';
import { connectCurves, historyHtml, nearestPoint } from './argusHistory.js';

const DAY = 86_400_000;
const START = Date.parse('2026-01-01T00:00:00Z');
const point = (day, height_km, tilt_deg = 51.63) => ({
  time: new Date(START + day * DAY).toISOString().slice(0, 19) + 'Z',
  height_km,
  tilt_deg,
});

function history({ points = [], count = points.length, ...more } = {}) {
  return {
    norad_id: 1,
    orbits: { count, points },
    recent: { changes: null, orbits: 0, explanation: '' },
    values: { since: '2026-08-27T00:00:00Z', checked: 0, changed: [] },
    analyses: [],
    ...more,
  };
}
const curves = (html) =>
  [...html.matchAll(/class="argus-line" d="([^"]+)"/g)].map(([, d]) => d);

test('two curves show height and tilt over time', () => {
  const points = [0, 10, 20, 30].map((day) => point(day, 400 + day));
  const html = historyHtml(history({ points, count: 2352 }));
  assert.match(html, /2,352 stored orbits, 1 Jan 2026 to 31 Jan 2026/);
  assert.match(html, /The curves show 4 of them/);
  assert.match(html, /mean height from 400 to 430 km, 1 Jan 2026/);
  const [height, tilt] = curves(html).map((d) =>
    d.match(/[ML][^ML]+/g).map((step) => step.slice(1).split(' ').map(Number)),
  );
  assert.equal(height.length, 4);
  assert.deepEqual([height[0][0], height[3][0]], [42, 270]);
  assert.ok(height[3][1] < height[0][1]); // Higher is up
  // A tilt that does not change is a straight line in the middle
  assert.equal(new Set(tilt.map(([, y]) => y)).size, 1);
  // The numbers on the axis are round, and there are enough of them
  const numbers = [...html.matchAll(/text-anchor="end">([\d.,]+)</g)];
  assert.ok(numbers.some(([, text]) => text === '420'));
  assert.ok(numbers.length >= 4);
  // The same as a table
  assert.equal(html.match(/<tr>/g).length, 5);
  assert.match(html, /<td>1 Jan 2026, 00:00<\/td><td>400<\/td><td>51.63<\/td>/);
});

test('a long time without orbits is a gap in the curve', () => {
  const days = [0, 1, 2, 3, 4, 5, 60, 61, 62];
  const html = historyHtml(history({ points: days.map((d) => point(d, 400)) }));
  for (const d of curves(html)) assert.equal(d.match(/M/g).length, 2);
});

test('too few orbits get no curve', () => {
  assert.match(historyHtml(history()), /has not stored an orbit of it yet/);
  const one = historyHtml(history({ points: [point(0, 400)] }));
  assert.match(one, /1 stored orbit, of 1 Jan 2026, 00:00 UTC\. Too few/);
  assert.match(one, /400 km, 51.63°/);
  assert.equal(curves(one).length, 0);
});

test('sudden changes are marked in the curves and told in words', () => {
  const points = Array.from({ length: 30 }, (_, day) => point(day, 400));
  const change = {
    after: points[10].time,
    before: points[11].time,
    kind: 'raised',
    size_change_m: 1234.4,
    tilt_change_deg: 0,
  };
  const html = historyHtml(
    history({
      points,
      recent: {
        changes: [
          change,
          { ...change, kind: 'lowered', size_change_m: -87.2 },
          { ...change, kind: 'tilted', tilt_change_deg: -0.02 },
        ],
      },
    }),
  );
  assert.match(html, /raised by 1,234 m/);
  assert.match(html, /lowered by 87 m/);
  assert.match(html, /tilted by 0\.02°/);
  assert.equal(html.match(/class="argus-mark"/g).length, 6);
  assert.ok(!historyHtml(history({ points })).includes('argus-mark'));
});

test('changed values and analyses are listed, and cannot bring HTML', () => {
  const html = historyHtml(
    history({
      values: {
        since: '2026-08-27T00:00:00Z',
        checked: 17,
        changed: [
          {
            field: 'identity.object_type',
            source: 'N2YO',
            values: [
              { value: '<img src=x>', until: '2026-10-01T00:00:00Z' },
              { value: 'PAYLOAD', until: '2026-12-01T00:00:00Z' },
            ],
          },
        ],
      },
      analyses: [
        {
          first: '2026-12-01T00:00:00Z',
          last: '2026-12-20T00:00:00Z',
          orbit_class: 'LEO',
          is_anomaly: true,
          confidence: 0.9,
          sources_failed: ['N2YO'],
        },
        {
          first: '2026-11-01T00:00:00Z',
          last: '2026-11-01T00:00:00Z',
          orbit_class: null,
          is_anomaly: null,
          confidence: null,
          sources_failed: [],
        },
      ],
    }),
  );
  assert.match(html, /1 of 17 values changed since 27 Aug 2026/);
  assert.match(
    html,
    /object type, N2YO: &#60;img src=x&#62; \(until 1 Oct 2026\), now PAYLOAD/,
  );
  assert.match(
    html,
    /1 Dec 2026 to 20 Dec 2026: LEO, unusual orbit, confidence 0\.9, without N2YO/,
  );
  assert.match(html, /<li>1 Nov 2026: no orbit, orbit not checked<\/li>/);
});

test('the nearest point is found', () => {
  assert.equal(nearestPoint([0, 10, 20], -5), 0);
  assert.equal(nearestPoint([0, 10, 20], 14), 1);
  assert.equal(nearestPoint([0, 10, 20], 99), 2);
});

test('the pointer and the arrow keys read the values', () => {
  const shape = () => ({
    values: {},
    setAttribute(name, value) {
      this.values[name] = Number(value);
    },
  });
  const listening = (more) => ({
    listeners: {},
    addEventListener(type, listener) {
      this.listeners[type] = listener;
    },
    ...more,
  });
  const charts = [0, 1].map(() => {
    const parts = { '.argus-cross': shape(), '.argus-dot': shape() };
    return listening({
      parts,
      querySelector: (name) => parts[name],
      getBoundingClientRect: () => ({ left: 100, width: 552 }), // Twice as wide
    });
  });
  const readout = { textContent: '' };
  const area = listening({
    querySelector: () => readout,
    querySelectorAll: () => charts,
  });
  const points = [0, 10, 20].map((day) => point(day, 400 + day));
  connectCurves({ querySelector: () => area }, history({ points }));

  const last = '21 Jan 2026, 00:00 UTC: 420 km, 51.63°';
  assert.equal(readout.textContent, last);
  const press = (key) => {
    let used = false;
    const event = { key, preventDefault: () => (used = true) };
    area.listeners.keydown({ ...event, stopPropagation() {} });
    return used;
  };
  assert.equal(press('ArrowLeft'), true);
  assert.match(readout.textContent, /^11 Jan 2026.*410 km/);
  press('Home');
  press('ArrowLeft'); // There is nothing before the first point
  assert.match(readout.textContent, /^1 Jan 2026/);
  assert.equal(press('Tab'), false);

  // The middle of the plot is at 156 of 276, so at 412 pixels here
  charts[1].listeners.pointermove({ clientX: 412 });
  assert.match(readout.textContent, /^11 Jan 2026/);
  for (const { parts } of charts) {
    assert.equal(parts['.argus-cross'].values.x1, 156);
    assert.equal(parts['.argus-dot'].values.cx, 156);
  }
  area.listeners.pointerleave();
  assert.equal(readout.textContent, last);
});
