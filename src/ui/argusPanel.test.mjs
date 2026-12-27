import test from 'node:test';
import assert from 'node:assert/strict';
import { argusClient } from '../services/argusClient.js';
import { createArgusPanel } from './argusPanel.js';

/** Just enough of a DOM: every selector gets one element of its own. */
function fakeContainer() {
  const elements = new Map();
  const api = {
    innerHTML: '',
    querySelector(selector) {
      if (!elements.has(selector)) {
        elements.set(selector, {
          textContent: '',
          value: '',
          style: {},
          listeners: {},
          addEventListener(type, listener) {
            this.listeners[type] = listener;
          },
          querySelectorAll: () => [],
          querySelector: (inner) => api.querySelector(`${selector} ${inner}`),
        });
      }
      return elements.get(selector);
    },
    querySelectorAll: () => [],
  };
  return api;
}

async function panelFor(t, summary) {
  const { window } = globalThis;
  globalThis.window = new EventTarget();
  t.mock.method(argusClient, 'loadSummary', async () =>
    summary ? { summary } : { error: 'No satellite has this number.' },
  );
  t.mock.method(argusClient, 'getSpaceWeather', async () => null);
  const container = fakeContainer();
  const panel = createArgusPanel({ container });
  t.after(() => {
    panel.destroy();
    globalThis.window = window;
  });
  await new Promise((resolve) => setImmediate(resolve));
  return (id) => container.querySelector(id);
}

async function tagFor(t, summary) {
  return (await panelFor(t, summary))('#argus-sat-tag').textContent;
}

test('the tag shows the calculated orbit class', async (t) => {
  const nvs03 = {
    norad_id: 101228,
    orbit_class: 'IGSO',
  };
  assert.equal(await tagFor(t, nvs03), 'IGSO');
});

test('the tag says so when there is no orbit class', async (t) => {
  const withoutOrbit = {
    norad_id: 25544,
    orbit_class: null,
  };
  assert.equal(await tagFor(t, withoutOrbit), 'NO DATA');
});

test('the tag says so when there is no summary', async (t) => {
  assert.equal(await tagFor(t, null), 'NO DATA');
});

test('the orbit check shows the result and what it was compared with', async (t) => {
  const element = await panelFor(t, {
    norad_id: 40128,
    is_anomaly: true,
    anomaly_weak_check: false,
    anomaly_explanation: 'Compared with 28 other GALILEO satellites.',
  });
  const status = element('#argus-anomaly-status');
  assert.equal(status.textContent, 'UNUSUAL ORBIT');
  assert.equal(status.style.color, '#ef4444');
  assert.equal(
    element('#argus-anomaly-explanation').textContent,
    'Compared with 28 other GALILEO satellites.',
  );
});

test('a weak check says so and does not get a green light', async (t) => {
  const element = await panelFor(t, {
    norad_id: 25544,
    is_anomaly: false,
    anomaly_weak_check: true,
  });
  const status = element('#argus-anomaly-status');
  assert.equal(status.textContent, 'NORMAL (WEAK CHECK)');
  assert.equal(status.style.color, '#94a3b8');
});

test('a normal orbit of a satellite with sisters is green', async (t) => {
  const element = await panelFor(t, {
    norad_id: 44713,
    is_anomaly: false,
    anomaly_weak_check: false,
  });
  const status = element('#argus-anomaly-status');
  assert.equal(status.textContent, 'NORMAL');
  assert.equal(status.style.color, '#4ade80');
});

test('no result is not shown as normal', async (t) => {
  const element = await panelFor(t, { norad_id: 1, is_anomaly: null });
  assert.equal(element('#argus-anomaly-status').textContent, 'NO DATA');
  assert.equal(
    element('#argus-anomaly-explanation').textContent,
    'No result for this object.',
  );
});

test('the panel shows how many satellites have a similar orbit', async (t) => {
  const element = await panelFor(t, {
    norad_id: 25544,
    orbit_group_size: 5620,
    orbit_group_explanation: 'Group 1: 5,620 satellites with a similar orbit.',
  });
  assert.equal(element('#argus-group-status').textContent, '5,620 SATELLITES');
  assert.equal(
    element('#argus-group-explanation').textContent,
    'Group 1: 5,620 satellites with a similar orbit.',
  );
});

test('a satellite without a group is told apart from a missing result', async (t) => {
  const alone = await panelFor(t, { norad_id: 40128, orbit_group_size: 0 });
  assert.equal(alone('#argus-group-status').textContent, 'NO GROUP');
});

test('the group says so when there is no result', async (t) => {
  const element = await panelFor(t, { norad_id: 1, orbit_group_size: null });
  assert.equal(element('#argus-group-status').textContent, 'NO DATA');
  assert.equal(
    element('#argus-group-explanation').textContent,
    'No result for this object.',
  );
});

test('the preset buttons open satellites that are in orbit', () => {
  const container = fakeContainer();
  const { window } = globalThis;
  globalThis.window = new EventTarget();
  createArgusPanel({ container }).destroy();
  globalThis.window = window;
  const presets = [
    ...container.innerHTML.matchAll(/data-norad="(\d+)"[^>]*>([^<]+)</g),
  ];
  // As listed by CelesTrak on 27 December 2026
  assert.deepEqual(
    presets.map(([, id, name]) => [Number(id), name]),
    [
      [25544, 'ISS (25544)'],
      [48274, 'TIANGONG (48274)'],
      [42945, 'YAOGAN-30 02A (42945)'],
      [44804, 'CARTOSAT-3 (44804)'],
      [44714, 'STARLINK-1008 (44714)'],
    ],
  );
});

async function scanMessage(t, answer) {
  const element = await panelFor(t, { norad_id: 25544 });
  t.mock.method(argusClient, 'discoverStrategicLocation', async () => answer);
  await element('#argus-scan-btn').listeners.click();
  assert.equal(element('#argus-scan-btn').disabled, false);
  return element('#argus-poi-results div').textContent;
}

test('a failed scan says why and does not look like an empty sky', async (t) => {
  assert.equal(
    await scanMessage(t, {
      success: false,
      error: 'N2YO timed out',
      satellites: [],
    }),
    'Scan failed: N2YO timed out',
  );
});

test('an empty sky is shown as one', async (t) => {
  assert.equal(
    await scanMessage(t, { success: true, satellites: [], norad_ids: [] }),
    'No satellites detected in overhead corridor.',
  );
});

test('a missing report shows the reason', async (t) => {
  const element = await panelFor(t, { norad_id: 25544 });
  t.mock.method(argusClient, 'getReport', async () => ({
    error: 'ARGUS is not running.',
  }));
  await element('#argus-generate-report-btn').listeners.click();
  assert.equal(
    element('#argus-report-body').textContent,
    'No report: ARGUS is not running.',
  );
});

test('a slow answer does not replace the satellite chosen after it', async (t) => {
  const { window } = globalThis;
  globalThis.window = new EventTarget();
  const answers = new Map();
  t.mock.method(argusClient, 'getSpaceWeather', async () => null);
  t.mock.method(
    argusClient,
    'loadSummary',
    (id) => new Promise((resolve) => answers.set(id, resolve)),
  );
  t.mock.method(
    argusClient,
    'getReport',
    () => new Promise((resolve) => answers.set('report', resolve)),
  );
  const container = fakeContainer();
  const panel = createArgusPanel({ container });
  t.after(() => {
    panel.destroy();
    globalThis.window = window;
  });
  const element = (id) => container.querySelector(id);
  const settle = () => new Promise((resolve) => setImmediate(resolve));

  panel.loadSatellite(48274);
  answers.get(48274)({ summary: { norad_id: 48274, name: 'CSS' } });
  await settle();
  answers.get(25544)({ summary: { norad_id: 25544, name: 'ISS' } });
  await settle();
  assert.equal(element('#argus-sat-name').textContent, 'CSS');

  element('#argus-generate-report-btn').listeners.click();
  panel.updateTarget({ norad_id: 44804, name: 'CARTOSAT-3' });
  answers.get('report')({ report: 'About the CSS' });
  await settle();
  assert.notEqual(element('#argus-report-body').textContent, 'About the CSS');
});

test('an unknown satellite shows why there is no data', async (t) => {
  const element = await panelFor(t, null);
  assert.equal(
    element('#argus-anomaly-explanation').textContent,
    'No satellite has this number.',
  );
});

test('a satellite that re-entered is not shown as one in orbit', async (t) => {
  const element = await panelFor(t, {
    norad_id: 43053,
    name: 'LEMUR 2 DUNLOP',
    status: 'Decayed',
    decay_date: '2023-04-11',
    confidence_score: 1,
  });
  assert.equal(element('#argus-sat-tag').textContent, 'RE-ENTERED');
  assert.equal(element('#argus-anomaly-status').textContent, 'NOT IN ORBIT');
  assert.match(
    element('#argus-anomaly-explanation').textContent,
    /re-entered the atmosphere on 2023-04-11/,
  );
});

test('the position is refreshed, and removed when ARGUS stops answering', async (t) => {
  t.mock.timers.enable({ apis: ['setInterval'] });
  const iss = { norad_id: 25544, altitude_km: 420, velocity_km_s: 7.66 };
  const element = await panelFor(t, iss);
  const settle = () => new Promise((resolve) => setImmediate(resolve));
  assert.equal(element('#argus-sat-alt').textContent, '420 km');

  element('#argus-report-body').textContent = 'The report';
  element('#argus-search-input').value = '487'; // being typed
  t.mock.method(argusClient, 'loadSummary', async () => ({
    summary: { ...iss, altitude_km: 425 },
  }));
  t.mock.timers.tick(15_000);
  await settle();
  assert.equal(element('#argus-sat-alt').textContent, '425 km');
  assert.equal(element('#argus-report-body').textContent, 'The report');
  assert.equal(element('#argus-search-input').value, '487');

  t.mock.method(argusClient, 'loadSummary', async () => ({ error: 'down' }));
  t.mock.timers.tick(15_000);
  await settle();
  assert.equal(element('#argus-sat-alt').textContent, 'N/A');
});

test('a manipulated satellite name does not become part of the page', async (t) => {
  const element = await panelFor(t, { norad_id: 25544 });
  t.mock.method(argusClient, 'discoverStrategicLocation', async () => ({
    success: true,
    norad_ids: [1],
    satellites: [{ norad_id: 1, name: '<img src=x onerror=alert(1)>' }],
  }));
  await element('#argus-scan-btn').listeners.click();
  const html = element('#argus-poi-results').innerHTML;
  assert.match(html, /&#60;img src=x/);
  assert.ok(!html.includes('<img'));
});

test('the panel shows how many orbit changes were found and the last one', async (t) => {
  const element = await panelFor(t, {
    norad_id: 41335,
    orbit_changes: 5,
    orbit_changes_explanation: '5 sudden changes. In the last one it was raised by 8 m.',
  });
  assert.equal(element('#argus-changes-status').textContent, '5 FOUND');
  assert.equal(
    element('#argus-changes-explanation').textContent,
    '5 sudden changes. In the last one it was raised by 8 m.',
  );
});

test('no orbit change is told apart from too few stored orbits', async (t) => {
  const quiet = await panelFor(t, { norad_id: 8820, orbit_changes: 0 });
  assert.equal(quiet('#argus-changes-status').textContent, 'NONE');
});

test('too few stored orbits are not shown as no change', async (t) => {
  const element = await panelFor(t, {
    norad_id: 44713,
    orbit_changes: null,
    orbit_changes_explanation: 'Not enough orbits yet.',
  });
  assert.equal(element('#argus-changes-status').textContent, 'NO DATA');
  assert.equal(
    element('#argus-changes-explanation').textContent,
    'Not enough orbits yet.',
  );
});

test('the panel shows the mission of a source as it is', async (t) => {
  const element = await panelFor(t, {
    norad_id: 41866,
    mission: 'Civil Weather',
    mission_estimate: null,
  });
  assert.equal(element('#argus-sat-mission').textContent, 'Civil Weather');
  assert.equal(element('#argus-mission-explanation').textContent, '');
});

test('an estimated mission is marked as an estimate', async (t) => {
  const element = await panelFor(t, {
    norad_id: 101268,
    mission: null,
    mission_estimate: 'Communication',
    mission_estimate_explanation: 'No source gives its mission.',
  });
  assert.equal(
    element('#argus-sat-mission').textContent,
    'Communication (estimate)',
  );
  assert.equal(
    element('#argus-mission-explanation').textContent,
    'No source gives its mission.',
  );
});
