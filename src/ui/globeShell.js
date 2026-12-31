/**
 * The globe view: the globe fills the screen, with one search bar, five switches and a menu.
 *
 * It has no features of its own. Everything it opens is a panel of the expert view, moved
 * into a drawer while it is open and put back afterwards, so both views always do the same.
 * The cockpit and the expert view use the old places of the panels.
 * @module ui/globeShell
 */
import { layerFeedState } from '../data/feedState.js';
import { LAYER_MEANINGS } from './layerMeanings.js';
import { createSurfaceKeyboard } from './surfaceKeyboard.js';
import { VIEW_HELP } from './viewHelp.js';

export const GLOBE_VIEW_CLASS = 'globe-view';
const CHOICE_KEY = 'argus:view:v1';
const SYNC_MS = 1000;
// A panel that opens this soon after a click on the globe was opened by the click
const CLICK_MS = 3000;

const SWITCHES = [
  ['satellites', 'Satellites'],
  ['flights', 'Planes'],
  ['ais-live-vessels', 'Ships'],
  ['weather-satellite', 'Clouds'],
  ['earthquakes', 'Quakes'],
];

const IDEAS = [
  ['Where is the ISS?', 'Find any satellite by its name'],
  ['What is above Ladakh?', 'See every satellite over a place'],
  ['When does the ISS pass over Delhi?', 'Pass times for your city'],
  [
    'Which threats are over Ladakh?',
    'Satellites of countries on the ARGUS list of possible threats',
  ],
];

/**
 * What the drawer can show. `panels` are the ids of the elements it borrows, `layer` or
 * `mode` is what has to be on for them to work, `groups` the groups of layers it lists.
 */
export const VIEWS = Object.freeze({
  scan: {
    title: 'Scan an area',
    text: 'Choose a place to see which satellites are above it now. In the search bar you can name any other place.',
    part: 'ask',
  },
  missions: {
    title: 'Space missions',
    text: 'Rocket launches and spacecraft of these weeks. Choose one to see its path.',
    panels: ['global-context-panel'],
    mode: 'space-missions',
  },
  contacts: {
    title: 'What is nearby',
    text: 'The planes, ships and sites closest to the middle of the screen. Choose a plane to fly along in its cockpit.',
    panels: ['global-context-panel'],
    mode: 'flights',
  },
  cameras: {
    title: 'Public cameras',
    text: 'Live pictures from streets. Click a camera on the globe, or go to the nearest one.',
    panels: ['cctv-panel'],
    layer: 'cctv',
  },
  street: {
    title: 'Street photos',
    text: 'Zoom in to a city, then click a coloured line to stand there.',
    panels: ['street-level-panel'],
    layer: 'street-level',
  },
  photos: {
    title: 'New satellite photos',
    text: 'Draw a box on the globe to get recent pictures of it from space.',
    panels: ['recent-imagery-panel'],
    layer: 'recent-imagery',
  },
  layers: {
    title: 'All map layers',
    text: 'Everything that ARGUS can show on the globe.',
    panels: ['data-panel'],
  },
  infrastructure: {
    title: 'Infrastructure',
    text: 'Undersea cables, dams, data centres and military sites.',
    panels: ['data-panel'],
    groups: ['Infrastructure'],
  },
  weather: {
    title: 'Weather',
    text: 'Switch on what you want to see. Its settings appear below.',
    panels: ['data-panel', 'weather-panel'],
    groups: ['Weather'],
  },
  radio: {
    title: 'Radio',
    text: 'Listen to stations around the world. Click one on the globe, or press next.',
    panels: ['global-context-panel', 'radio-panel'],
    layer: 'radio',
  },
  places: {
    title: 'Go to a place',
    text: 'Choose a city or a landmark, or search for any address.',
    panels: ['location-bar-popover'],
  },
  voice: {
    title: 'Voice',
    text: 'Press the microphone, or hold the space bar, and talk to ARGUS.',
    panels: ['gev-voice-control'],
  },
  style: {
    title: 'Map style',
    text: 'Choose the map below, and a filter if you like.',
    panels: ['control-panel-popover'],
  },
  display: {
    title: 'Display settings',
    text: 'Labels, 3D planes, light effects and drawing on the map.',
    panels: ['pp-toggles'],
  },
  scenes: {
    title: 'Scenes',
    text: 'Save views as shots and play them one after the other, like a film.',
    panels: ['scene-panel'],
  },
});

/** The menu: group, then name, meaning and what it does. */
export const MENU = Object.freeze([
  [
    'Satellites',
    [
      ['Scan an area', 'See which satellites are above a place', 'scan'],
      [
        'Satellites to watch',
        'Possible threats over Ladakh right now',
        { ask: 'Threats over Ladakh' },
      ],
      ['Space missions', 'Rocket launches and spacecraft', 'missions'],
    ],
  ],
  [
    'Pictures and sound',
    [
      ['Public cameras', 'Live pictures from streets', 'cameras'],
      ['Street photos', 'Look around at ground level', 'street'],
      ['New satellite photos', 'Recent pictures of an area', 'photos'],
      ['Radio', 'Listen to stations around the world', 'radio'],
    ],
  ],
  [
    'On the globe',
    [
      [
        'What is nearby',
        'Closest planes, ships and sites, and the cockpit',
        'contacts',
      ],
      ['Weather', 'Rain, clouds, wind, lightning and storms', 'weather'],
      [
        'Infrastructure',
        'Undersea cables, dams and data centres',
        'infrastructure',
      ],
      ['All map layers', 'Every layer, also roads, fires and trains', 'layers'],
      ['Clear the globe', 'Switch everything off', 'clear-selected-layers'],
    ],
  ],
  [
    'Move around',
    [
      ['Go to a place', 'Cities, landmarks and addresses', 'places'],
      ['Whole Earth', 'Go back to the full globe', 'reset-globe-view'],
      [
        'Look from the side',
        'Tilt the map, or look down again',
        'tilt-map-view',
      ],
      ['North up', 'Turn the map the usual way round', 'north-up-view'],
    ],
  ],
  [
    'Tools',
    [
      ['Voice', 'Talk to ARGUS instead of typing', 'voice'],
      ['Map style', 'Satellite photo, street map or 3D cities', 'style'],
      ['Display settings', 'Labels, effects and drawing', 'display'],
      ['Scenes', 'Record camera moves and play them', 'scenes'],
      ['Copy a link', 'Share exactly what you see now', 'share-btn'],
      [
        'Only the picture',
        'Hide all buttons, for a screenshot',
        { clean: true },
      ],
      ['Expert view', 'All panels on one screen', { expert: true }],
    ],
  ],
]);

// If one of these opens by itself, for example after a click on a camera, it has to be seen
const OPENED_BY = {
  'cctv-panel': 'cameras',
  'street-level-panel': 'street',
  'radio-panel': 'radio',
  'data-panel': 'layers',
  'scene-panel': 'scenes',
  'pp-toggles': 'display',
  'weather-panel': 'weather',
  'recent-imagery-panel': 'photos',
};

const make = (doc, tag, properties = {}, ...children) => {
  const node = Object.assign(doc.createElement(tag), properties);
  node.append(...children);
  return node;
};

/**
 * What a layer shows, or why it shows nothing.
 * @param {string} name
 * @param {Object} [layer] From `dataManager.getAll()`
 * @returns {{text: string, isProblem: boolean}}
 */
export function layerNote(name, layer) {
  const meaning = LAYER_MEANINGS[layer?.id] ?? '';
  const say = (text, isProblem = false) => ({
    text: `${name}: ${text}`,
    isProblem,
  });
  if (!layer) return say('not available', true);
  const stats = layer.stats ?? {};
  const reason = stats.error || stats.lastError || stats.managerRefreshError;
  if (
    stats.keyRequired ||
    (layer.enabled && /[A-Z]_(?:KEY|TOKEN)\b/.test(String(reason ?? '')))
  )
    return say(
      'needs a free key in the file .env. The file .env.example says which',
      true,
    );
  if (['enabling', 'disabling'].includes(layer.lifecycleState))
    return say('one moment…');
  if (!layer.enabled) return say(meaning.toLowerCase());
  const state = layerFeedState(stats);
  if (state === 'loading') return say('loading…');
  if (state === 'unavailable')
    return say(
      `no data right now (${reason || 'the source does not answer'})`,
      true,
    );
  if (stats.statusMessage) return say(stats.statusMessage);
  const { count } = stats;
  return say(
    `${Number.isFinite(count) && count > 1 ? `${count.toLocaleString('en-US')} on the globe. ` : ''}${meaning}`,
  );
}

/** Whether the hint of a switch must stay: a problem, a request, or no answer yet. */
export function layerNeedsAttention(layer) {
  if (!layer?.enabled) return layer?.lifecycleState === 'enabling';
  const stats = layer.stats ?? {};
  return (
    layer.lifecycleState === 'enabling' ||
    layerNote('', layer).isProblem ||
    layerFeedState(stats) === 'loading' ||
    Boolean(stats.statusMessage)
  );
}

/**
 * Starts the globe view, or the expert view if that was the last choice.
 * @param {Object} options
 * @param {Object} options.styleManager The controls of the application
 * @param {Object} options.dataManager The layers
 * @param {() => Object|null} options.getArgusPanel The panel with the questions and answers
 */
export function createGlobeShell({
  styleManager,
  dataManager,
  getArgusPanel,
  documentRef: doc = globalThis.document,
  storage = globalThis.localStorage,
}) {
  const root = doc?.getElementById('globe-shell');
  const argus = getArgusPanel();
  if (!root || !argus) return null;
  const { body, defaultView: view } = doc;
  const $ = (id) => doc.getElementById(id);
  const drawer = $('globe-drawer');
  const drawerBody = $('globe-drawer-body');
  const card = $('globe-card');
  const menu = $('globe-menu');
  const ideas = $('globe-ideas');
  const question = $('globe-question');
  const lifetime = new AbortController();
  const listen = (target, type, listener, options) =>
    target?.addEventListener(type, listener, {
      ...options,
      signal: lifetime.signal,
    });

  let isGlobe = false; // The globe view is on the screen now
  let isWanted = true; // The user wants it. A cockpit replaces it for a while
  let opened = null; // Name of the view in the drawer
  let noted = null; // The switch the hint is about
  let isLeft = false; // The pointer left the switches, the hint stays only while needed
  let isStarted = false; // Panels that open before that are being restored
  let clickedAt = -Infinity; // Last click on the globe itself

  // ── Borrowed elements ──
  const homes = new Map();
  function borrow(node, place) {
    if (!node || homes.has(node)) return;
    const home = doc.createComment('home');
    node.before(home);
    homes.set(node, home);
    place.append(node);
  }
  function giveBack(node) {
    const home = homes.get(node);
    homes.delete(node);
    home?.replaceWith(node);
  }

  // ── Layers ──
  const layerOf = (id) => dataManager.getAll().find((layer) => layer.id === id);
  const nameOf = (id) => SWITCHES.find(([layer]) => layer === id)?.[1];
  // The button of the list does more than the layer itself, so it is the one that is used
  const pressLayer = (id) =>
    doc
      .querySelector(`#data-toggles [data-layer-id="${id}"] .data-toggle-btn`)
      ?.click();

  function sync() {
    if (!isGlobe || doc.hidden) return;
    for (const button of $('globe-switches').children) {
      const layer = layerOf(button.dataset.layer);
      const isOn = Boolean(layer?.enabled);
      button.setAttribute('aria-pressed', String(isOn));
      button.classList.toggle(
        'globe-problem',
        isOn && layerNote('', layer).isProblem,
      );
    }
    if (isLeft && !layerNeedsAttention(layerOf(noted))) {
      noted = null;
      isLeft = false;
    }
    const hint = noted
      ? layerNote(nameOf(noted), layerOf(noted)).text
      : argus.getWarning();
    if ($('globe-hint').textContent !== hint)
      $('globe-hint').textContent = hint;
    syncDrawer();
  }

  // ── The drawer ──
  function syncDrawer() {
    const { layer, mode } = VIEWS[opened] ?? {};
    const button = $('globe-drawer-switch');
    button.hidden = !layer && !mode;
    if (button.hidden) return;
    const isOn = layer
      ? Boolean(layerOf(layer)?.enabled)
      : styleManager.getContextModeState?.().mode === mode;
    button.setAttribute('aria-checked', String(isOn));
    const isLoading =
      button.getAttribute('aria-busy') === 'true' ||
      (layer && layerOf(layer)?.lifecycleState === 'enabling');
    button.textContent = isLoading
      ? 'Loading…'
      : isOn
        ? 'Shown on the globe'
        : 'Off. Show it on the globe';
    const note = layer && layerNote('', layerOf(layer));
    const text = note?.isProblem ? note.text.replace(/^: /, '') : '';
    if ($('globe-drawer-note').textContent !== text)
      $('globe-drawer-note').textContent =
        text && text[0].toUpperCase() + text.slice(1);
  }

  async function switchDrawer(isOn) {
    const { layer, mode } = VIEWS[opened] ?? {};
    const button = $('globe-drawer-switch');
    if (button.getAttribute('aria-busy') === 'true') return;
    button.setAttribute('aria-busy', 'true');
    syncDrawer();
    try {
      if (layer && Boolean(layerOf(layer)?.enabled) !== isOn)
        await dataManager.setEnabled(layer, isOn, { origin: 'user' });
      if (mode) await styleManager.setContextMode(isOn ? mode : null);
    } catch (error) {
      console.warn('[ARGUS] The layer could not be switched:', error);
    }
    button.setAttribute('aria-busy', 'false');
    sync();
  }

  function showHelp(entries = []) {
    const help = $('globe-drawer-help');
    help.hidden = !entries.length;
    help.open = false;
    help
      .querySelector('dl')
      .replaceChildren(
        ...entries.flatMap(([word, meaning]) => [
          make(doc, 'dt', { textContent: word }),
          make(doc, 'dd', { textContent: meaning }),
        ]),
      );
  }

  /** @param {{switchOn?: boolean}} [options] A panel that opened by itself is on already */
  function openView(name, { switchOn = true } = {}) {
    if (!isGlobe || !VIEWS[name]) return;
    if (opened === name) return;
    closeDrawer();
    showCard(false);
    closeIdeas();
    opened = name;
    const { title, text, panels = [], part, groups, layer, mode } = VIEWS[name];
    drawer.dataset.view = name;
    $('globe-drawer-title').textContent = title;
    $('globe-drawer-text').textContent = text;
    $('globe-drawer-note').textContent = '';
    if (part) borrow(argus.parts[part], drawerBody);
    for (const id of panels) {
      // Radio is a part of another panel, so it only has to be opened there
      if (id !== 'radio-panel') borrow($(id), drawerBody);
      setCollapsed(id, false);
    }
    for (const row of doc.querySelectorAll('#data-toggles > *'))
      row.classList.toggle(
        'globe-other-group',
        Boolean(groups) && !groups.includes(row.dataset.group),
      );
    showHelp(VIEW_HELP[name]);
    drawer.hidden = false;
    drawerBody.scrollTop = 0;
    body.classList.add('globe-drawer-open');
    syncDrawer();
    if (switchOn && (layer || mode)) void switchDrawer(true);
    $('globe-drawer-title').focus({ preventScroll: true });
  }

  /** @param {{keepMode?: boolean}} [options] The cockpit needs the mode it was started from */
  function closeDrawer({ keepMode = false } = {}) {
    if (!opened) return;
    const { panels = [], part, mode } = VIEWS[opened];
    opened = null;
    drawer.hidden = true;
    body.classList.remove('globe-drawer-open');
    if (part) giveBack(argus.parts[part]);
    for (const id of [...panels].reverse()) {
      setCollapsed(id, true);
      if (id !== 'radio-panel') giveBack($(id));
    }
    if (mode && !keepMode)
      Promise.resolve(styleManager.setContextMode(null)).catch(() => {});
  }

  const setCollapsed = (id, isCollapsed) =>
    styleManager.setPanelCollapsed(id, isCollapsed, {
      persist: false,
      syncShare: false,
    });

  // ── The satellite card, questions and answers ──
  function showCard(isShown) {
    if (isShown) closeDrawer();
    card.hidden = !isShown;
    body.classList.toggle('globe-card-open', isShown);
  }
  function closeCard() {
    showCard(false);
    dataManager.layers
      .get('satellites')
      ?.module?.stopTracking?.({ origin: 'user' });
  }

  function closeIdeas() {
    ideas.hidden = true;
  }
  function ask(text) {
    closeIdeas();
    closeDrawer();
    showCard(false); // The answer may be about something else
    question.value = '';
    question.blur();
    void argus.ask(text);
  }
  const closeReply = () => $('argus-close-answer')?.click();
  const hasReply = () => $('argus-answer')?.hidden === false;

  /** Ends the search and brings the globe back to where it started. Layers stay on. */
  function resetGlobe() {
    closeIdeas();
    closeDrawer();
    closeCard();
    closeReply();
    question.value = '';
    void styleManager.resetToGlobeView({ toStart: true });
  }

  // ── The menu ──
  const menuKeys = createSurfaceKeyboard({
    root: menu,
    documentRef: doc,
    isActive: () => !menu.hidden,
    onEscape: () => closeMenu(),
    fallbackFocus: () => $('globe-menu-button'),
  });
  function openMenu() {
    if (!menu.hidden) return;
    closeIdeas();
    menuKeys.activate();
    menu.hidden = false;
    menu.scrollTop = 0;
    menu.querySelector('.globe-x').focus({ preventScroll: true });
  }
  function closeMenu() {
    if (menu.hidden) return;
    menu.hidden = true;
    menuKeys.deactivate({ restoreFocus: true });
  }

  const actions = new Map();
  const actionId = (does) =>
    typeof does === 'string' ? does : Object.keys(does)[0];
  function run(does) {
    closeMenu();
    if (does.ask) ask(does.ask);
    else if (does.clean) styleManager.setCleanView(true);
    else if (does.expert) setWanted(false);
    else if (VIEWS[does]) openView(does);
    else $(does)?.click();
  }

  // ── The two views ──
  function setWanted(isGlobeWanted) {
    isWanted = isGlobeWanted;
    try {
      storage?.setItem(CHOICE_KEY, isWanted ? 'globe' : 'expert');
    } catch {
      // Without storage the choice is not remembered
    }
    syncView();
  }
  let openBefore = new Set();
  /** Closes the panels of the expert view, so that it can be seen when one opens. */
  function closePanels() {
    for (const id of Object.keys(OPENED_BY)) {
      if (!$(id) || $(id).classList.contains('collapsed')) continue;
      openBefore.add(id);
      setCollapsed(id, true);
    }
    panelObserver.takeRecords();
  }
  function syncView() {
    const isNext = isWanted && !body.classList.contains('cockpit-mode');
    if (isNext === isGlobe) return;
    if (isNext) {
      isGlobe = true;
      body.classList.add(GLOBE_VIEW_CLASS);
      root.hidden = false;
      borrow(argus.parts.card, card);
      borrow(argus.parts.reply, $('globe-reply'));
      borrow(argus.parts.state, $('globe-menu-state'));
      closePanels();
    } else {
      closeMenu();
      closeDrawer({ keepMode: true });
      showCard(false);
      closeIdeas();
      isGlobe = false;
      for (const part of ['card', 'reply', 'state'])
        giveBack(argus.parts[part]);
      body.classList.remove(GLOBE_VIEW_CLASS);
      root.hidden = true;
      if (!isWanted) {
        for (const id of openBefore) setCollapsed(id, false);
        openBefore = new Set();
      }
    }
    // Back from the cockpit. Its mode is still on, so the way to end it has to be there
    if (
      isGlobe &&
      isStarted &&
      styleManager.getContextModeState?.().mode === 'flights'
    )
      openView('contacts', { switchOn: false });
    // The old view measures its space again
    view.dispatchEvent(new view.Event('resize'));
    sync();
  }

  const panelObserver = new view.MutationObserver((changes) => {
    if (!isGlobe || !isStarted) return;
    for (const { target, oldValue } of changes) {
      const name = OPENED_BY[target.id];
      if (
        /(^| )collapsed( |$)/.test(oldValue ?? '') &&
        !/auto-collapsed|accordion-collapsed/.test(oldValue) &&
        !target.classList.contains('collapsed') &&
        !(VIEWS[opened]?.panels ?? []).includes(target.id)
      ) {
        // Layers open their panels also when they load. That must not replace what the
        // user looks at, only a click on the globe or a spoken wish may
        if (opened === 'voice' || view.performance.now() - clickedAt < CLICK_MS)
          openView(name, { switchOn: false });
        else setCollapsed(target.id, true);
      }
    }
  });
  const bodyObserver = new view.MutationObserver(() => syncView());

  // ── Building it ──
  $('globe-switches').replaceChildren(
    ...SWITCHES.map(([id, name]) => {
      const button = make(doc, 'button', { type: 'button', textContent: name });
      button.dataset.layer = id;
      return button;
    }),
  );
  ideas.replaceChildren(
    ...IDEAS.map(([text, meaning]) => {
      const button = make(
        doc,
        'button',
        { type: 'button' },
        text,
        make(doc, 'small', { textContent: meaning }),
      );
      button.dataset.question = text;
      return button;
    }),
  );
  $('globe-menu-groups').replaceChildren(
    ...MENU.map(([group, entries]) =>
      make(
        doc,
        'section',
        {},
        make(doc, 'h3', { textContent: group }),
        ...entries.map(([name, meaning, does]) => {
          const button = make(
            doc,
            'button',
            { type: 'button' },
            name,
            make(doc, 'small', { textContent: meaning }),
          );
          button.dataset.does = actionId(does);
          actions.set(button, does);
          return button;
        }),
      ),
    ),
  );
  const back = make(doc, 'button', {
    id: 'globe-view-back',
    type: 'button',
    textContent: 'Simple view',
    title: 'Back to only the globe',
  });
  $('top-center-actions')?.append(back);

  // ── Input ──
  const tell = (id) => {
    noted = id;
    isLeft = false;
    sync();
  };
  const switchAt = (event) =>
    event.target.closest?.('[data-layer]')?.dataset.layer ?? null;
  const switches = $('globe-switches');
  listen(switches, 'click', (event) => {
    const id = switchAt(event);
    if (!id) return;
    // The clouds of the whole world. The layer itself starts with North America
    if (id === 'weather-satellite' && !layerOf(id)?.enabled)
      dataManager.setLayerParams(
        id,
        { product: 'clouds', infrared: 'full' },
        { origin: 'user' },
      );
    pressLayer(id);
    tell(id);
  });
  listen(switches, 'pointerover', (event) => tell(switchAt(event) ?? noted));
  listen(switches, 'focusin', (event) => tell(switchAt(event)));
  listen(switches, 'pointerleave', () => {
    isLeft = Boolean(noted);
    sync();
  });

  listen(question, 'focus', () => {
    ideas.hidden = false;
  });
  listen(ideas, 'pointerdown', (event) => event.preventDefault()); // Keeps the focus
  listen(ideas, 'click', (event) => {
    const button = event.target.closest?.('[data-question]');
    if (button) ask(button.dataset.question);
  });
  listen($('globe-dock'), 'focusout', (event) => {
    if (
      !$('globe-bar').contains(event.relatedTarget) &&
      !ideas.contains(event.relatedTarget)
    )
      closeIdeas();
  });
  listen($('globe-bar'), 'submit', (event) => {
    event.preventDefault();
    const text = question.value.trim();
    if (text) ask(text);
    else question.focus();
  });

  listen($('globe-reset-button'), 'click', resetGlobe);
  listen($('globe-menu-button'), 'click', openMenu);
  listen($('globe-menu-groups'), 'click', (event) => {
    const does = actions.get(event.target.closest?.('button'));
    if (does) run(does);
  });
  listen($('globe-drawer-switch'), 'click', (event) =>
    switchDrawer(event.currentTarget.getAttribute('aria-checked') !== 'true'),
  );
  const closers = {
    card: closeCard,
    drawer: () => closeDrawer(),
    menu: closeMenu,
  };
  listen(root, 'click', (event) => {
    const button = event.target.closest?.('[data-globe-close]');
    if (button) closers[button.dataset.globeClose]();
  });
  listen(back, 'click', () => setWanted(true));

  listen(
    $('cesiumContainer'),
    'pointerup',
    () => {
      clickedAt = view.performance.now();
    },
    { capture: true },
  );
  // Escape ends the film of a scene. The scene is still wanted then
  let isFilm = false;
  listen(
    doc,
    'keydown',
    () => {
      isFilm = body.classList.contains('scene-playback-mode');
    },
    { capture: true },
  );
  listen(doc, 'keydown', (event) => {
    if (
      !isGlobe ||
      isFilm ||
      event.defaultPrevented ||
      body.classList.contains('ui-clean-view')
    )
      return;
    const isTyping = event.target?.matches?.('select, input, textarea');
    if (event.key.toLowerCase() === 'f' && !isTyping && !event.ctrlKey) {
      if (opened === 'layers') closeDrawer();
      else openView('layers');
    }
    if (event.key !== 'Escape') return;
    if (!ideas.hidden) {
      closeIdeas();
      question.blur();
    } else if (opened) closeDrawer();
    // The card covers the answer, for example a list the satellite was chosen from
    else if (!card.hidden) closeCard();
    else if (hasReply()) closeReply();
  });

  // Chosen on the globe, in a list or by voice
  const onSatellite = () => {
    if (isGlobe) showCard(true);
  };
  listen(view, 'argus:satellite-selected', onSatellite);
  listen(view, 'argus:satellite-opened', onSatellite);
  // An answer by voice. Before the panel shows it, because it may open a satellite
  listen(view, 'argus:answer', () => isGlobe && showCard(false), {
    capture: true,
  });

  const voice = $('gev-voice-control');
  const voiceObserver = new view.MutationObserver(() => {
    if (isGlobe && !['idle', 'off'].includes(voice.dataset.status))
      openView('voice');
  });
  if (voice)
    voiceObserver.observe(voice, {
      attributes: true,
      attributeFilter: ['data-status'],
    });
  for (const id of Object.keys(OPENED_BY))
    if ($(id))
      panelObserver.observe($(id), {
        attributes: true,
        attributeFilter: ['class'],
        attributeOldValue: true,
      });
  bodyObserver.observe(body, {
    attributes: true,
    attributeFilter: ['class'],
  });
  const timer = view.setInterval(sync, SYNC_MS);

  try {
    isWanted = storage?.getItem(CHOICE_KEY) !== 'expert';
  } catch {
    // Without storage the globe view is the start
  }
  syncView();

  // A first look: satellites and a few names, nothing else. A link brings its own view
  void Promise.resolve(styleManager.initialRestorePromise)
    .catch(() => {})
    .then(() => {
      if (lifetime.signal.aborted) return;
      if (isGlobe) closePanels();
      isStarted = true;
      if (!isGlobe || styleManager._hasShareState) return;
      const scope = $('scope-toggle');
      if (scope?.getAttribute('aria-pressed') === 'true') scope.click();
      styleManager.setDetection({ enabled: false, outsideOpacityPct: 100 });
      if (!layerOf('satellites')?.enabled) pressLayer('satellites');
    });

  return {
    openView,
    closeDrawer,
    isGlobeView: () => isGlobe,
    destroy() {
      lifetime.abort();
      view.clearInterval(timer);
      for (const observer of [panelObserver, voiceObserver, bodyObserver])
        observer.disconnect();
      menuKeys.destroy();
      for (const node of [...homes.keys()]) giveBack(node);
      body.classList.remove(
        GLOBE_VIEW_CLASS,
        'globe-drawer-open',
        'globe-card-open',
      );
      root.hidden = true;
      back.remove();
    },
  };
}
