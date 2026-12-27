import test from 'node:test';
import assert from 'node:assert/strict';
import { argusClient } from '../services/argusClient.js';
import { createArgusPanel } from './argusPanel.js';

/** Just enough of a DOM: every selector gets one element of its own. */
function fakeContainer() {
  const elements = new Map();
  return {
    innerHTML: '',
    querySelector(selector) {
      if (!elements.has(selector)) {
        elements.set(selector, {
          textContent: '',
          value: '',
          style: {},
          addEventListener() {},
        });
      }
      return elements.get(selector);
    },
    querySelectorAll: () => [],
  };
}

async function panelFor(t, summary) {
  const { window } = globalThis;
  globalThis.window = new EventTarget();
  t.mock.method(argusClient, 'getSummary', async () => summary);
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
