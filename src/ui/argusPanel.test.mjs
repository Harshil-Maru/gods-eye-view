import test from 'node:test';
import assert from 'node:assert/strict';
import { argusClient } from '../services/argusClient.js';
import { createArgusPanel } from './argusPanel.js';

/** Just enough of a DOM: every selector gets one element of its own. */
function fakeContainer() {
  const elements = new Map();
  const listeners = {};
  return {
    innerHTML: '',
    listeners,
    addEventListener(type, listener) {
      listeners[type] = listener;
    },
    querySelector(selector) {
      if (!elements.has(selector)) {
        elements.set(selector, {
          textContent: '',
          innerHTML: '',
          value: '',
          hidden: false,
          style: {},
          dataset: {},
          listeners: {},
          addEventListener(type, listener) {
            this.listeners[type] = listener;
          },
          querySelector: () => null, // Only the history looks for its curves
        });
      }
      return elements.get(selector);
    },
  };
}

const settle = () => new Promise((resolve) => setImmediate(resolve));

/** A panel in a window of its own. Returns a function that finds its elements. */
async function open(t, options) {
  const { window } = globalThis;
  globalThis.window = new EventTarget();
  t.mock.method(argusClient, 'getSpaceWeather', async () => null);
  if (!argusClient.getStatus.mock)
    t.mock.method(argusClient, 'getStatus', async () => ({ error: 'off' }));
  const container = fakeContainer();
  const panel = createArgusPanel({ container, ...options });
  t.after(() => {
    panel.destroy();
    globalThis.window = window;
  });
  await settle();
  return Object.assign((id) => container.querySelector(id), {
    container,
    panel,
    click: (button) =>
      container.listeners.click({ target: { closest: () => button } }),
  });
}

function panelFor(t, summary, options) {
  t.mock.method(argusClient, 'loadSummary', async () =>
    summary ? { summary } : { error: 'No satellite has this number.' },
  );
  return open(t, options);
}

async function tagFor(t, summary) {
  return (await panelFor(t, summary))('#argus-sat-tag').textContent;
}

test('the tag shows the calculated orbit class', async (t) => {
  const nvs03 = {
    norad_id: 101228,
    orbit_class: 'IGSO',
  };
  assert.equal(await tagFor(t, nvs03), 'IGSO, stays above one region');
});

test('the tag says so when there is no orbit class', async (t) => {
  const withoutOrbit = {
    norad_id: 25544,
    orbit_class: null,
  };
  assert.equal(await tagFor(t, withoutOrbit), 'Not known');
});

test('the tag says so when there is no summary', async (t) => {
  assert.equal(await tagFor(t, null), 'Not known');
});

test('the orbit check shows the result and what it was compared with', async (t) => {
  const element = await panelFor(t, {
    norad_id: 40128,
    is_anomaly: true,
    anomaly_weak_check: false,
    anomaly_explanation: 'Compared with 28 other GALILEO satellites.',
  });
  const status = element('#argus-anomaly-status');
  assert.equal(status.textContent, 'Unusual orbit');
  assert.equal(element('#argus-state').textContent, 'Unusual orbit');
  assert.equal(element('#argus-state').dataset.tone, 'red');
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
  assert.equal(status.textContent, 'Normal (weak check)');
  assert.equal(element('#argus-state').textContent, 'Orbit looks normal');
  assert.equal(element('#argus-state').dataset.tone, 'gray');
});

test('a normal orbit of a satellite with sisters is green', async (t) => {
  const element = await panelFor(t, {
    norad_id: 44713,
    is_anomaly: false,
    anomaly_weak_check: false,
  });
  const status = element('#argus-anomaly-status');
  assert.equal(status.textContent, 'Normal');
  assert.equal(element('#argus-state').dataset.tone, 'green');
});

test('no result is not shown as normal', async (t) => {
  const element = await panelFor(t, { norad_id: 1, is_anomaly: null });
  assert.equal(element('#argus-anomaly-status').textContent, 'No data');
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
  assert.equal(element('#argus-group-status').textContent, '5,620 satellites');
  assert.equal(
    element('#argus-group-explanation').textContent,
    'Group 1: 5,620 satellites with a similar orbit.',
  );
});

test('a satellite without a group is told apart from a missing result', async (t) => {
  const alone = await panelFor(t, { norad_id: 40128, orbit_group_size: 0 });
  assert.equal(alone('#argus-group-status').textContent, 'No group');
});

test('the group says so when there is no result', async (t) => {
  const element = await panelFor(t, { norad_id: 1, orbit_group_size: null });
  assert.equal(element('#argus-group-status').textContent, 'No data');
  assert.equal(
    element('#argus-group-explanation').textContent,
    'No result for this object.',
  );
});

test('the preset buttons open satellites that are in orbit', async (t) => {
  const { container } = await panelFor(t, null);
  const presets = [
    ...container.innerHTML.matchAll(/data-norad="(\d+)"[^>]*>([^<]+)</g),
  ];
  // As listed by CelesTrak on 27 December 2026
  assert.deepEqual(
    presets.map(([, id, name]) => [Number(id), name]),
    [
      [25544, 'ISS'],
      [48274, 'Tiangong'],
      [42945, 'Yaogan-30 02A'],
      [44804, 'Cartosat-3'],
      [44714, 'Starlink-1008'],
    ],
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
  const answers = new Map();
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
  const element = await open(t);

  element.panel.loadSatellite(48274);
  answers.get(48274)({ summary: { norad_id: 48274, name: 'CSS' } });
  await settle();
  answers.get(25544)({ summary: { norad_id: 25544, name: 'ISS' } });
  await settle();
  assert.equal(element('#argus-sat-name').textContent, 'CSS');

  element('#argus-generate-report-btn').listeners.click();
  element.panel.updateTarget({ norad_id: 44804, name: 'CARTOSAT-3' });
  answers.get('report')({ report: 'About the CSS' });
  await settle();
  assert.equal(element('#argus-report-body').innerHTML, '');
  assert.equal(element('#argus-report-body').hidden, true);
});

test('an unknown satellite shows why there is no data', async (t) => {
  const element = await panelFor(t, null);
  assert.equal(
    element('#argus-sat-error').textContent,
    'No satellite has this number.',
  );
  assert.equal(element('#argus-sat-error').hidden, false);
  assert.equal(element('#argus-facts').innerHTML, '');
});

test('a satellite that re-entered is not shown as one in orbit', async (t) => {
  const element = await panelFor(t, {
    norad_id: 43053,
    name: 'LEMUR 2 DUNLOP',
    status: 'Decayed',
    decay_date: '2023-04-11',
    confidence_score: 1,
  });
  assert.equal(element('#argus-anomaly-status').textContent, 'Not in orbit');
  assert.equal(element('#argus-state').textContent, 'No longer in space');
  assert.equal(
    element('#argus-state-text').textContent,
    'It came back into the atmosphere on 11 Apr 2023.',
  );
});

test('the position is refreshed, and removed when ARGUS stops answering', async (t) => {
  t.mock.timers.enable({ apis: ['setInterval'] });
  const iss = { norad_id: 25544, altitude_km: 420, velocity_km_s: 7.66 };
  const element = await panelFor(t, iss);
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
  assert.equal(element('#argus-sat-alt').textContent, 'Not known');
  assert.equal(
    element('#argus-position-warning').textContent,
    'No new position: down',
  );
});

test('the panel shows how many orbit changes were found and the last one', async (t) => {
  const element = await panelFor(t, {
    norad_id: 41335,
    orbit_changes: 5,
    orbit_changes_explanation:
      '5 sudden changes. In the last one it was raised by 8 m.',
  });
  assert.equal(element('#argus-changes-status').textContent, '5 found');
  assert.equal(
    element('#argus-changes-explanation').textContent,
    '5 sudden changes. In the last one it was raised by 8 m.',
  );
});

test('no orbit change is told apart from too few stored orbits', async (t) => {
  const quiet = await panelFor(t, { norad_id: 8820, orbit_changes: 0 });
  assert.equal(quiet('#argus-changes-status').textContent, 'None');
});

test('too few stored orbits are not shown as no change', async (t) => {
  const element = await panelFor(t, {
    norad_id: 44713,
    orbit_changes: null,
    orbit_changes_explanation: 'Not enough orbits yet.',
  });
  assert.equal(element('#argus-changes-status').textContent, 'No data');
  assert.equal(
    element('#argus-changes-explanation').textContent,
    'Not enough orbits yet.',
  );
});

/** What ARGUS answers to each question, one after the other. */
function mockAnswers(t, ...answers) {
  return t.mock.method(argusClient, 'askQuestion', async () => ({
    text: '',
    satellites: [],
    ...answers.shift(),
  }));
}

/** A globe that remembers what it was told. */
function fakeGlobe() {
  const globe = { isolated: [], tracked: [], flights: [], enabled: 0 };
  const module = { setAirspaceIsolation: (ids) => globe.isolated.push(ids) };
  globe.options = {
    dataManager: {
      layers: new Map([['satellites', { module }]]),
      isEnabled: () => globe.enabled > 0,
      setEnabled: async () => {
        globe.enabled += 1;
      },
    },
    onTrackSatellite: async (id) => {
      globe.tracked.push(id);
      return id !== 404;
    },
    onFlyToLocation: (...place) => globe.flights.push(place),
  };
  return globe;
}

const ISS = { norad_id: 25544, name: 'ISS' };
const SCAN = {
  kind: 'scan',
  text: '**2 objects** at most 800 km from New Delhi.',
  origin: 'Calculated with SGP4.',
  place: { name: 'New Delhi', latitude: 28.6, longitude: 77.2, radius_km: 800 },
  satellites: [
    { norad_id: 7, name: 'A', altitude_km: 500.4, distance_km: 34.2 },
    { norad_id: 8, name: '<img src=x onerror=alert(1)>', is_threat: true },
  ],
};

test('every kind of question goes to ARGUS from one box', async (t) => {
  const element = await panelFor(t, ISS);
  const asked = mockAnswers(
    t,
    { kind: 'text', text: '**117** <b>satellites</b>', origin: 'Gemini' },
    { kind: 'error', text: 'Too slow' },
    { kind: 'text', text: 'Yes' },
  );
  const input = element('#argus-search-input');
  const type = async (text) => {
    input.value = text;
    await element('#argus-search-btn').listeners.click();
  };
  await type('  How many satellites does India have? ');
  assert.equal(input.value, '');
  const { innerHTML: html } = element('#argus-answer');
  assert.match(html, /How many satellites does India have\?/);
  assert.match(html, /<strong>117<\/strong> &#60;b&#62;satellites/);
  assert.match(html, /Gemini/);

  await type('');
  await type('and China?');
  assert.match(
    element('#argus-answer').innerHTML,
    /argus-conflict">.*Too slow/,
  );
  await type('more?');
  assert.deepEqual(
    asked.mock.calls.map(({ arguments: [question, history] }) => [
      question,
      history.map(({ content }) => content),
    ]),
    [
      ['How many satellites does India have?', []],
      // An error is not part of the conversation
      ...['and China?', 'more?'].map((question) => [
        question,
        ['How many satellites does India have?', '**117** <b>satellites</b>'],
      ]),
    ],
  );
});

test('a slow answer does not replace the answer to a newer question', async (t) => {
  const element = await panelFor(t, ISS);
  const answers = [];
  t.mock.method(
    argusClient,
    'askQuestion',
    () => new Promise((resolve) => answers.push(resolve)),
  );
  element.panel.ask('slow');
  assert.match(element('#argus-answer').innerHTML, /minute or two/);
  element.panel.ask('fast');
  answers[1]({ kind: 'text', text: 'FAST', satellites: [] });
  await settle();
  answers[0]({ kind: 'text', text: 'SLOW', satellites: [] });
  await settle();
  assert.match(element('#argus-answer').innerHTML, /FAST/);
});

test('a scan is shown on the globe and in a list', async (t) => {
  const globe = fakeGlobe();
  const element = await panelFor(t, ISS, globe.options);
  const asked = mockAnswers(t, SCAN);
  const loaded = argusClient.loadSummary.mock;
  element('#argus-poi-select').value = 'Delhi';
  await element('#argus-scan-btn').listeners.click();
  await settle();

  assert.equal(asked.mock.calls[0].arguments[0], 'Satellites over Delhi');
  assert.equal(globe.enabled, 1);
  assert.deepEqual(globe.isolated, [[7, 8]]);
  // High enough for a ring of 800 km. The camera does not follow the satellite away
  assert.deepEqual(globe.flights, [[28.6, 77.2, 4_000_000]]);
  assert.deepEqual(globe.tracked, []);
  assert.equal(loaded.calls.at(-1).arguments[0], 7);

  const { innerHTML: html } = element('#argus-answer');
  assert.match(html, /500 km high · 34 km away/);
  assert.match(html, /argus-threat" data-norad="8"/);
  assert.match(html, /&#60;img src=x/);
  assert.ok(!html.includes('<img'));

  const controls = element('#argus-scan-controls');
  assert.equal(controls.hidden, false);
  const toggle = element('#argus-isolation');
  assert.equal(toggle.textContent, 'Show all satellites');
  toggle.listeners.click();
  assert.equal(toggle.textContent, 'Show only the 2 found');
  element('#argus-clear-scan').listeners.click();
  assert.deepEqual(globe.isolated, [[7, 8], null, null]);
  assert.equal(controls.hidden, true);
});

test('a satellite is not hidden by a scan of another place', async (t) => {
  const globe = fakeGlobe();
  const element = await panelFor(t, ISS, globe.options);
  mockAnswers(t, SCAN, SCAN, { kind: 'satellite', norad_id: 25544 });
  await element.panel.ask('scan');
  element.click({ dataset: { norad: '8' } });
  assert.deepEqual(globe.isolated.at(-1), [7, 8]); // It is one of those shown
  element.click({ dataset: { norad: '25544' } });
  assert.equal(globe.isolated.at(-1), null);

  await element.panel.ask('scan');
  await element.panel.ask('ISS');
  assert.equal(globe.isolated.at(-1), null);
  assert.equal(element('#argus-scan-controls').hidden, true);
  assert.deepEqual(globe.tracked, [8, 25544, 25544]);
});

test('an empty sky hides nothing on the globe', async (t) => {
  const globe = fakeGlobe();
  const element = await panelFor(t, ISS, globe.options);
  const empty = { ...SCAN, text: '**0 objects**', satellites: [] };
  mockAnswers(t, empty, empty, { kind: 'satellite', norad_id: 25544 });
  await element.panel.ask('scan');
  assert.deepEqual(globe.isolated, [null]);
  assert.match(element('#argus-answer').innerHTML, /0 objects/);

  // Its ring can be removed, by hand and by the next satellite
  const controls = element('#argus-scan-controls');
  assert.equal(controls.hidden, false);
  assert.equal(element('#argus-isolation').hidden, true);
  element('#argus-clear-scan').listeners.click();
  assert.equal(controls.hidden, true);
  await element.panel.ask('scan');
  assert.equal(controls.hidden, false);
  await element.panel.ask('ISS');
  assert.equal(controls.hidden, true);
});

test('a long conversation is cut to what the API takes', async (t) => {
  const element = await panelFor(t, ISS);
  const long = { kind: 'report', text: 'x'.repeat(30_000) };
  const asked = mockAnswers(t, ...Array.from({ length: 12 }, () => long));
  for (let i = 0; i < 12; i++) await element.panel.ask(`Question ${i}`);
  const [, history] = asked.mock.calls.at(-1).arguments;
  assert.equal(history.length, 20);
  assert.equal(history[0].content, 'Question 1');
  assert.equal(history[1].content.length, 20_000);
});

test('each kind of answer does what it should on the globe', async (t) => {
  const globe = fakeGlobe();
  const element = await panelFor(t, ISS, globe.options);
  const place = { name: 'Tokyo', latitude: 35, longitude: 139 };
  mockAnswers(
    t,
    { kind: 'passes', norad_id: 25544, place },
    { kind: 'choice', satellites: [{ norad_id: 5, name: 'V' }] },
    { kind: 'error', norad_id: 6, text: 'No orbit' },
    { kind: 'report', satellites: [] },
    { kind: 'place', place },
  );
  await element.panel.ask('passes');
  assert.equal(argusClient.loadSummary.mock.calls.at(-1).arguments[0], 25544);
  await element.panel.ask('choice');
  assert.match(element('#argus-answer').innerHTML, /data-norad="5"/);
  await element.panel.ask('error');
  await element.panel.ask('report');
  assert.deepEqual([globe.tracked, globe.flights], [[], []]);
  await element.panel.ask('place');
  assert.deepEqual(globe.flights, [[35, 139]]);
});

test('an answer to the voice control appears in the panel', async (t) => {
  const element = await panelFor(t, ISS);
  const late = [];
  t.mock.method(
    argusClient,
    'askQuestion',
    () => new Promise((resolve) => late.push(resolve)),
  );
  element.panel.ask('typed');
  window.dispatchEvent(
    new CustomEvent('argus:answer', {
      detail: {
        question: 'said',
        answer: { kind: 'text', text: 'SPOKEN', satellites: [] },
      },
    }),
  );
  late[0]({ kind: 'text', text: 'TYPED', satellites: [] });
  await settle();
  assert.match(element('#argus-answer').innerHTML, /said[^]*SPOKEN/);
});

test('one button starts and stops following a satellite', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'setInterval'] });
  const globe = fakeGlobe();
  const viewer = {
    trackedEntity: null,
    trackedEntityChanged: {
      addEventListener(listener) {
        this.changed = listener;
        return () => {};
      },
    },
  };
  const follow = (id) => {
    viewer.trackedEntity = id && { gevTrackedId: `satellites:${id}` };
    viewer.trackedEntityChanged.changed();
  };
  const element = await panelFor(
    t,
    { norad_id: 404 },
    { ...globe.options, viewer, onStopTracking: () => follow(null) },
  );
  const button = element('#argus-track-target-btn');
  await button.listeners.click();
  assert.equal(button.textContent, 'Not on the globe');
  t.mock.timers.tick(3000);
  assert.equal(button.textContent, 'Follow');

  element.panel.updateTarget(ISS);
  await button.listeners.click();
  assert.deepEqual(globe.tracked, [404, 25544]);
  follow(48274); // Another one
  assert.equal(button.textContent, 'Follow');
  follow(25544);
  assert.equal(button.textContent, 'Stop following');
  await button.listeners.click();
  assert.equal(viewer.trackedEntity, null);
  assert.equal(button.textContent, 'Follow');
});

test('the details open and close', async (t) => {
  const element = await panelFor(t, ISS);
  element('#argus-details').hidden = true; // As in the markup
  const more = element('#argus-more');
  more.setAttribute = () => {};
  more.listeners.click();
  assert.equal(element('#argus-details').hidden, false);
  assert.equal(more.textContent, 'Show less');
  more.listeners.click();
  assert.equal(element('#argus-details').hidden, true);
});

test('closing an answer removes it and its scan', async (t) => {
  const globe = fakeGlobe();
  const element = await panelFor(t, ISS, globe.options);
  mockAnswers(t, SCAN);
  await element.panel.ask('scan');
  element('#argus-close-answer').listeners.click();
  assert.equal(element('#argus-answer').hidden, true);
  assert.equal(element('#argus-scan-controls').hidden, true);
  assert.equal(globe.isolated.at(-1), null);
});

test('the panel shows whether ARGUS is running and what it has stored', async (t) => {
  t.mock.method(argusClient, 'getStatus', async () => ({
    status: { satellites: 17276, orbits: 84698, newest_orbit: null },
  }));
  const { mock } = t.mock.method(argusClient, 'logOut', async () => {});
  const element = await panelFor(t, ISS);
  assert.equal(element('#argus-status').textContent, 'ARGUS is running');
  assert.equal(element('#argus-log-out').hidden, false);
  element('#argus-log-out').listeners.click();
  assert.equal(mock.callCount(), 1);
  assert.match(
    element('#argus-numbers').textContent,
    /17,276 satellites and 84,698 orbits/,
  );
});

for (const [hours, words] of [
  [80, /for 3 days/],
  [5, /^$/],
])
  test(`the panel warns if the last collection is late: ${hours} h ago`, async (t) => {
    const last_collection = new Date(
      Date.now() - hours * 3_600_000,
    ).toISOString();
    t.mock.method(argusClient, 'getStatus', async () => ({
      status: { satellites: 1, orbits: 1, newest_orbit: null, last_collection },
    }));
    const element = await panelFor(t, ISS);
    assert.match(element.panel.getWarning(), words);
    assert.match(element('#argus-collection').textContent, words);
    assert.equal(element('#argus-collection').hidden, hours === 5);
  });

test('the panel says why ARGUS is offline', async (t) => {
  t.mock.method(argusClient, 'getStatus', async () => ({
    error: 'ARGUS is not running.',
  }));
  const element = await panelFor(t, ISS);
  assert.equal(element('#argus-status').textContent, 'ARGUS is not running');
  assert.equal(element('#argus-status').dataset.state, 'offline');
  assert.equal(element('#argus-numbers').textContent, 'ARGUS is not running.');
  assert.equal(element('#argus-log-out').hidden, true);
});

test('every value shows its source, age and confidence', async (t) => {
  const time = new Date(Date.now() - 3 * 3_600_000).toISOString();
  const orbit = { source: 'CelesTrak', calculated: true, time, confidence: 1 };
  const element = await panelFor(t, {
    ...ISS,
    operator: 'NASA',
    altitude_km: 420,
    velocity_km_s: 7.66,
    latitude: -10.126,
    longitude: 20.5,
    apogee_km: 421,
    sources: ['CelesTrak', 'ESA DISCOS'],
    sources_failed: ['N2YO'],
    confidence_score: 0.9,
    origins: {
      name: { source: 'Space-Track', time, confidence: 1 },
      operator: { source: 'ESA DISCOS', time, confidence: 0.9 },
      altitude_km: orbit,
    },
  });
  const text = (name) => element(`#argus-${name}`).textContent;
  assert.equal(text('name-origin'), 'Space-Track · 3 h old · confidence 1.0');
  assert.equal(
    text('orbit-origin'),
    "Calculated from CelesTrak's orbit · 3 h old · confidence 1.0",
  );
  assert.match(
    element('#argus-facts').innerHTML,
    /NASA<small>ESA DISCOS · 3 h old · confidence 0\.9/,
  );
  assert.equal(text('sat-pos'), '10.13° S, 20.50° E');
  assert.equal(text('sat-apogee'), '421 km');
  assert.equal(text('sat-perigee'), 'Not known');
  assert.equal(text('sources'), 'CelesTrak, ESA DISCOS');
  assert.equal(
    text('sources-failed'),
    'N2YO gave nothing, so values can be missing.',
  );
  assert.equal(text('conf-badge'), 'Confidence 0.9 of 1.');
});

test('the stored history is loaded when it is opened', async (t) => {
  const element = await panelFor(t, ISS);
  const answers = [];
  t.mock.method(
    argusClient,
    'getHistory',
    () => new Promise((resolve) => answers.push(resolve)),
  );
  const asked = () =>
    argusClient.getHistory.mock.calls.map((call) => call.arguments[0]);
  element.panel.updateTarget({ norad_id: 1 });
  assert.deepEqual(asked(), []);

  const section = element('#argus-history');
  section.open = true;
  section.listeners.toggle();
  element.panel.updateTarget({ norad_id: 2 });
  assert.deepEqual(asked(), [1, 2]);
  answers[1]({ error: 'nothing about 2' });
  await settle();
  answers[0]({ error: 'nothing about 1' });
  await settle();
  assert.equal(element('#argus-history-body').textContent, 'nothing about 2');
});

test('a report cannot bring its own HTML', async (t) => {
  const element = await panelFor(t, ISS);
  t.mock.method(argusClient, 'getReport', async () => ({
    report: '## Title\n<script>x</script>',
  }));
  await element('#argus-generate-report-btn').listeners.click();
  assert.equal(
    element('#argus-report-body').innerHTML,
    '<h4>Title</h4><p>&#60;script&#62;x&#60;/script&#62;</p>',
  );
});
