import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { REGISTERED_LAYER_IDS } from '../data/layerState.js';
import { layerNeedsAttention, layerNote, MENU, VIEWS } from './globeShell.js';
import { LAYER_MEANINGS } from './layerMeanings.js';
import { VIEW_HELP } from './viewHelp.js';

const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8');
const templates =
  readdirSync(new URL('./templates/', import.meta.url))
    .map((name) => read(`./templates/${name}`))
    .join('\n') +
  read('../voice/control.js') +
  read('../app/tools.js');
const hasElement = (id) =>
  templates.includes(`id="${id}"`) || read('../voice/control.js').includes(id);
const entries = MENU.flatMap(([, group]) => group);

test('every entry of the menu leads somewhere, and says what it does', () => {
  for (const [name, meaning, does] of entries) {
    assert.ok(name && meaning, name);
    if (typeof does === 'string')
      assert.ok(VIEWS[does] || hasElement(does), `${name}: ${does}`);
    else
      assert.ok(
        ['ask', 'clean', 'expert'].some((action) => does[action]),
        name,
      );
  }
  assert.equal(new Set(entries.map(([name]) => name)).size, entries.length);
});

test('every view is in the menu and borrows panels that exist', () => {
  const reachable = new Set(entries.map(([, , does]) => does));
  for (const [name, view] of Object.entries(VIEWS)) {
    assert.ok(reachable.has(name), name);
    assert.ok(view.title && view.text, name);
    assert.ok(view.part || view.panels.length, name);
    for (const id of view.panels ?? []) assert.ok(hasElement(id), id);
    if (view.layer) assert.ok(LAYER_MEANINGS[view.layer], view.layer);
  }
});

test('no panel of the expert view is missing in the globe view', () => {
  const borrowed = new Set(
    Object.values(VIEWS).flatMap(({ panels = [] }) => panels),
  );
  const panels = [...templates.matchAll(/data-panel-id="([\w-]+)"/g)]
    .map(([, id]) => id)
    // Its parts are the satellite card, the answers and the view "Scan an area"
    .filter((id) => id !== 'argus-panel');
  assert.ok(panels.length > 5);
  const trays = {
    'control-panel': 'control-panel-popover',
    'location-bar': 'location-bar-popover',
  };
  for (const id of panels) assert.ok(borrowed.has(trays[id] ?? id), id);
});

test('the handles to resize a panel do not cover its buttons in the drawer', () => {
  const handles = [
    ...read('./panelPositionControls.js').matchAll(/'(panel-resize-\w+)'/g),
  ].map(([, name]) => name);
  assert.ok(handles.length >= 2);
  const hidden = [
    ...read('./styles/globe-shell.css').matchAll(
      /#globe-drawer-body\s*:is\(([^)]*)\)\s*\{\s*display: none !important;/g,
    ),
  ]
    .map(([, names]) => names)
    .join();
  for (const name of handles) assert.ok(hidden.includes(`.${name}`), name);
});

test('every layer has a meaning in plain words', () => {
  for (const id of REGISTERED_LAYER_IDS)
    // Not in the list: an event of the past, and what the view “What is nearby” uses
    if (!/bhote-koshi|military-awareness/.test(id))
      assert.ok(LAYER_MEANINGS[id], id);
});

test('the explanations belong to a view', () => {
  for (const [name, words] of Object.entries(VIEW_HELP)) {
    assert.ok(VIEWS[name], name);
    for (const [word, meaning] of words) assert.ok(word && meaning, name);
  }
});

test('a hint stays after the pointer left only while it is needed', () => {
  const needs = (more) =>
    layerNeedsAttention({ id: 'ais-live-vessels', enabled: true, ...more });
  const shown = { count: 5, lastUpdate: Date.now() };
  assert.equal(needs({ stats: shown }), false);
  assert.equal(needs({ enabled: false }), false);
  assert.equal(layerNeedsAttention(undefined), false);
  assert.equal(needs({ enabled: false, lifecycleState: 'enabling' }), true);
  assert.equal(needs({ stats: { loading: true } }), true);
  assert.equal(needs({ stats: { error: 'feed down', count: 0 } }), true);
  assert.equal(
    needs({ stats: { ...shown, status: 'zoom-in', statusMessage: 'zoom in' } }),
    true,
  );
});

test('the hint of a switch says what is shown, or why nothing is', () => {
  const layer = (more) => ({ id: 'flights', enabled: true, ...more });
  const note = (more) => layerNote('Planes', layer(more));
  assert.deepEqual(note({ enabled: false }), {
    text: 'Planes: aircraft in the air right now',
    isProblem: false,
  });
  const lastUpdate = Date.now();
  assert.equal(
    note({ stats: { count: 1234, lastUpdate } }).text,
    'Planes: 1,234 on the globe. Aircraft in the air right now',
  );
  assert.equal(
    note({ lifecycleState: 'enabling' }).text,
    'Planes: one moment…',
  );
  assert.deepEqual(
    note({ stats: { status: 'zoom-in', statusMessage: 'zoom in', count: 0 } }),
    { text: 'Planes: zoom in', isProblem: false },
  );
  for (const stats of [
    { keyRequired: true },
    { error: 'AISSTREAM_API_KEY not set', count: 0 },
  ]) {
    assert.match(note({ stats }).text, /needs a free key/);
    assert.equal(note({ stats }).isProblem, true);
  }
  assert.deepEqual(layerNote('Planes', undefined), {
    text: 'Planes: not available',
    isProblem: true,
  });
});
