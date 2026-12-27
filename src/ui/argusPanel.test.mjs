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

async function tagFor(t, summary) {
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
  return container.querySelector('#argus-sat-tag').textContent;
}

test('the tag shows the calculated orbit class, not the guess of the model', async (t) => {
  const nvs03 = {
    norad_id: 101228,
    orbit_class: 'IGSO',
    predicted_category: 'GEO',
  };
  assert.equal(await tagFor(t, nvs03), 'IGSO');
});

test('the tag never shows a guess as the orbit class', async (t) => {
  const withoutOrbit = {
    norad_id: 25544,
    orbit_class: null,
    predicted_category: 'LEO',
  };
  assert.equal(await tagFor(t, withoutOrbit), 'NO DATA');
});

test('the tag says so when there is no summary', async (t) => {
  assert.equal(await tagFor(t, null), 'NO DATA');
});
