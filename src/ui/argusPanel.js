/**
 * @module argusPanel
 * @description The ARGUS panel in the right rail: one box for every question, the answer on
 * the globe, and the data of one satellite with the origin of every value.
 */
import {
  argusClient,
  escapeHtml,
  orbitChangesText,
  orbitGroupText,
  positionText,
} from '../services/argusClient.js';
import {
  clearScan,
  isolateSatellites,
  showScan,
  viewedPlace,
} from '../overlays/argusScan.js';
import { connectCurves, historyHtml } from './argusHistory.js';
import {
  ageText,
  collectionWarning,
  count,
  factsHtml,
  markdownToHtml,
  orbitClassText,
  originText,
  stateOf,
  whatItIs,
} from './argusText.js';

// How often the position of the shown satellite is asked for again
const REFRESH_MS = 15_000;
const STATUS_MS = 60_000;
// The API takes as many messages before a question, each with as many characters
const MOST_MESSAGES = 20;
const MOST_CHARACTERS = 20_000;
const MOST_LISTED = 25;
// Height of the camera over a scan, for each kilometer of its radius
const METERS_ABOVE_KM = 5000;

const PRESETS = [
  [25544, 'ISS'],
  [48274, 'Tiangong'],
  [42945, 'Yaogan-30 02A'],
  [44804, 'Cartosat-3'],
  [44714, 'Starlink-1008'],
];
const EXAMPLES = [
  'When does the ISS pass over Delhi?',
  'Threats over Ladakh',
  'Satellites in the current view',
  'How many satellites does India have?',
];
// The first word is part of the question, so ARGUS has to know it (discovery/places.py)
const PLACES = [
  ['Ladakh', 'Ladakh, border with China'],
  ['Srinagar', 'Srinagar, border with Pakistan'],
  ['Siachen', 'Siachen Glacier'],
  ['Delhi', 'New Delhi'],
  ['Port Blair', 'Port Blair and the Strait of Malacca'],
  ['Indian Ocean', 'Indian Ocean'],
  ['Mumbai', 'Mumbai'],
  ['Vizag', 'Vizag'],
];

// What the colour of the space weather means (data_sources/space_weather)
const SPACE_WEATHER = {
  green: 'Space weather is calm',
  yellow: 'Space weather is restless',
  red: 'There is a solar storm',
};
const UNKNOWN = 'Not known';
const REPORT = 'Write a report with AI';

const chips = (list, name) =>
  list
    .map(
      ([value, text]) =>
        `<button type="button" class="argus-chip" data-${name}="${value}">${text}</button>`,
    )
    .join('');

const box = (label, name) => `
  <div class="argus-box">
    <div class="argus-row">
      <span class="argus-label">${label}</span>
      <strong id="argus-${name}-status">No data</strong>
    </div>
    <div id="argus-${name}-explanation" class="argus-note">No result for this object.</div>
  </div>`;

/** A value, and below it what the value means. */
const value = (meaning, name) => `
  <div>
    <dt>${meaning}</dt>
    <dd id="argus-sat-${name}">Not known</dd>
  </div>`;

const MARKUP = `
  <div class="argus-container">
    <div class="argus-card argus-state">
      <strong id="argus-status" data-state="unknown">Connecting to ARGUS</strong>
      <span id="argus-numbers" class="argus-note"></span>
      <span id="argus-collection" class="argus-conflict" hidden></span>
      <span id="argus-weather-badge"></span>
      <button id="argus-log-out" type="button" class="argus-chip" hidden>Log out</button>
    </div>

    <div class="argus-card argus-ask">
      <div class="argus-only-expert">
        <label class="argus-title" for="argus-search-input">Ask ARGUS</label>
        <div class="argus-row">
          <input id="argus-search-input" type="text" maxlength="2000" autocomplete="off" placeholder="Satellite, place or question" />
          <button id="argus-search-btn" type="button" class="argus-button">Ask</button>
        </div>
      </div>
      <label class="argus-title" for="argus-poi-select">Which satellites are above a place?</label>
      <select id="argus-poi-select">${PLACES.map(
        ([place, text]) => `<option value="${place}">${text}</option>`,
      ).join('')}</select>
      <div class="argus-row argus-scan">
        <button id="argus-scan-btn" type="button" class="argus-button">All satellites</button>
        <button id="argus-threats-btn" type="button" class="argus-button">Possible threats</button>
      </div>
      <div class="argus-title">Open a satellite</div>
      <div class="argus-chips">${chips(PRESETS, 'norad')}</div>
      <div class="argus-title">Questions you can ask</div>
      <div class="argus-chips">${chips(
        EXAMPLES.map((question) => [question, question]),
        'question',
      )}</div>
    </div>

    <div class="argus-card argus-reply">
      <button id="argus-close-answer" type="button" class="argus-close" aria-label="Close the answer">×</button>
      <div id="argus-answer" aria-live="polite" hidden></div>
      <div id="argus-scan-controls" class="argus-chips" hidden>
        <button id="argus-isolation" type="button" class="argus-chip"></button>
        <button id="argus-clear-scan" type="button" class="argus-chip">Remove the scan</button>
      </div>
    </div>

    <div id="argus-target-card" class="argus-card">
      <h2 id="argus-sat-name">No satellite</h2>
      <p id="argus-sat-what"></p>
      <div id="argus-sat-error" class="argus-conflict" hidden></div>
      <div id="argus-position-warning" class="argus-conflict" hidden></div>
      <dl class="argus-values">
        ${value('Height above the ground', 'alt')}
        ${value('Speed', 'vel')}
        ${value('One trip around Earth', 'period')}
      </dl>
      <div class="argus-verdict">
        <strong id="argus-state">No data</strong>
        <p id="argus-state-text"></p>
      </div>
      <div class="argus-row argus-actions">
        <button id="argus-track-target-btn" type="button" class="argus-button argus-main">Follow</button>
        <button id="argus-more" type="button" class="argus-button" aria-expanded="false" aria-controls="argus-details">Show more</button>
      </div>

      <div id="argus-details" hidden>
        <div class="argus-title">Orbit</div>
        <dl class="argus-values">
          ${value('Kind of orbit', 'tag')}
          ${value('Place on Earth below it', 'pos')}
          ${value('Lowest point', 'perigee')}
          ${value('Highest point', 'apogee')}
          ${value('Tilt: how far north and south it flies', 'tilt')}
        </dl>
        <div id="argus-orbit-origin" class="argus-origin"></div>

        <div class="argus-title">About the satellite</div>
        <div id="argus-sat-ids" class="argus-note"></div>
        <div id="argus-name-origin" class="argus-origin"></div>
        <div id="argus-facts"></div>

        ${box('Orbit check', 'anomaly')}
        ${box('Sudden orbit changes', 'changes')}
        ${box('Similar orbits', 'group')}

        <div class="argus-note">
          Sources: <span id="argus-sources">none</span>. <span id="argus-conf-badge"></span>
        </div>
        <div id="argus-sources-failed" class="argus-conflict" hidden></div>
        <details>
          <summary>What do source, age and confidence mean?</summary>
          <p>The age says when ARGUS asked the source. For the orbit and everything calculated from it, it is the age of the orbit.</p>
          <p>The confidence is a rule of thumb from 0 to 1, not a measured probability: 1.0 for Space-Track, CelesTrak and ESA DISCOS, 0.6 for N2YO, and less where two sources disagree.</p>
        </details>

        <details id="argus-history">
          <summary>Stored history</summary>
          <div id="argus-history-body"></div>
        </details>

        <button id="argus-generate-report-btn" type="button" class="argus-button">${REPORT}</button>
        <div id="argus-report-body" class="argus-text" hidden></div>
      </div>
    </div>
  </div>`;

/** The satellites of an answer, as buttons that open them. */
function listHtml({ kind, satellites = [] }, now) {
  if (!satellites.length || kind === 'text') return '';
  const items = satellites.slice(0, MOST_LISTED).map((satellite) => {
    const { norad_id: id, name, altitude_km, distance_km } = satellite;
    const facts = [
      Number.isFinite(altitude_km) && `${Math.round(altitude_km)} km high`,
      Number.isFinite(distance_km) && `${Math.round(distance_km)} km away`,
    ].filter(Boolean);
    return `<button type="button" class="argus-item${satellite.is_threat ? ' argus-threat' : ''}" data-norad="${escapeHtml(id)}">
      <span>${escapeHtml(name || `NORAD ${id}`)}</span><small>${facts.join(' · ') || `NORAD ${escapeHtml(id)}`}</small></button>`;
  });
  const isOnGlobe = kind === 'scan' || kind === 'report';
  const notes = [
    satellites.length > items.length &&
      `The nearest ${items.length} of ${count(satellites.length)}.`,
    isOnGlobe &&
      `The pins stay where the satellites were at ${new Date(now).toISOString().slice(11, 16)} UTC.`,
  ].filter(Boolean);
  return `
    <div class="argus-list">${items.join('')}</div>
    ${notes.length ? `<p class="argus-note">${notes.join(' ')}</p>` : ''}`;
}

export function createArgusPanel({
  container,
  viewer = null,
  dataManager = null,
  onTrackSatellite = () => {},
  onStopTracking = () => {},
  onFlyToLocation = () => {},
} = {}) {
  if (!container) return null;

  const doc = container.ownerDocument;
  let activeSatelliteId = 25544; // Default to ISS
  let currentSummary = null;
  let isGeneratingReport = false;
  let destroyed = false;

  container.innerHTML = MARKUP;
  // The globe view shows these outside of this panel (globeShell.js)
  const parts = {
    state: container.querySelector('.argus-state'),
    ask: container.querySelector('.argus-ask'),
    reply: container.querySelector('.argus-reply'),
    card: container.querySelector('#argus-target-card'),
  };
  const element = (name) => {
    for (const place of [container, ...Object.values(parts)]) {
      const found = place?.querySelector(`#argus-${name}`);
      if (found) return found;
    }
    return null;
  };

  const searchInput = element('search-input');
  const answerEl = element('answer');
  const nameEl = element('sat-name');
  const tagEl = element('sat-tag');
  const altitudeEl = element('sat-alt');
  const historyEl = element('history');
  const historyBody = element('history-body');
  const trackButton = element('track-target-btn');
  const reportButton = element('generate-report-btn');
  const reportBody = element('report-body');

  const getViewer = () => viewer || window.__godsEyeView?.viewer || null;

  function show(name, text) {
    element(name).textContent = text;
  }
  function showIf(name, text) {
    show(name, text || '');
    element(name).hidden = !text;
  }

  // ── Status and space weather ──
  let warning = '';
  async function refreshStatus() {
    const { status, error } = await argusClient.getStatus();
    if (destroyed) return;
    show('status', status ? 'ARGUS is running' : 'ARGUS is not running');
    element('status').dataset.state = status ? 'online' : 'offline';
    element('log-out').hidden = !status;
    show(
      'numbers',
      status
        ? `${count(status.satellites)} satellites and ${count(status.orbits)} orbits stored, the newest ${ageText(status.newest_orbit)}`
        : error,
    );
    warning = collectionWarning(status?.last_collection);
    showIf('collection', warning);
  }

  async function refreshWeather() {
    const weather = await argusClient.getSpaceWeather();
    if (!weather || destroyed) return;
    const speed = weather.solar_wind?.speed_kms;
    const facts = [
      Number.isFinite(weather.kp_index?.kp) && `Kp ${weather.kp_index.kp}`,
      Number.isFinite(speed) && `solar wind ${Math.round(speed)} km/s`,
    ].filter(Boolean);
    const words = SPACE_WEATHER[weather.status_color] ?? 'Space weather';
    show(
      'weather-badge',
      facts.length ? `${words} (${facts.join(', ')})` : `${words}: not known`,
    );
    element('weather-badge').dataset.color = weather.status_color;
  }

  // ── The data of one satellite ──
  function showPosition(summary) {
    const { altitude_km, velocity_km_s, origins } = summary;
    altitudeEl.textContent = altitude_km
      ? `${count(Math.round(altitude_km))} km`
      : UNKNOWN;
    show(
      'sat-vel',
      velocity_km_s ? `${velocity_km_s.toFixed(2)} km/s` : UNKNOWN,
    );
    show('sat-pos', positionText(summary).replace('N/A', UNKNOWN));
    showIf('position-warning', summary.position_warning);
    show(
      'orbit-origin',
      origins?.altitude_km
        ? originText(origins.altitude_km)
        : origins
          ? 'No source gives an orbit.'
          : '',
    );
  }

  function showOrbit(summary) {
    const number = (value, unit) =>
      Number.isFinite(value) ? `${count(value)}${unit}` : UNKNOWN;
    show('sat-perigee', number(summary.perigee_km, ' km'));
    show('sat-apogee', number(summary.apogee_km, ' km'));
    show('sat-tilt', number(summary.inclination_deg, '°'));
    show('sat-period', number(summary.period_min, ' minutes'));
  }

  function showResult(name, text, explanation) {
    show(`${name}-status`, text);
    show(`${name}-explanation`, explanation || 'No result for this object.');
  }

  function updateTarget(summary) {
    if (!summary || destroyed) return;
    const isNew = summary.norad_id !== currentSummary?.norad_id;
    currentSummary = summary;
    activeSatelliteId = summary.norad_id;

    nameEl.textContent = summary.name || `SAT-${summary.norad_id}`;
    show(
      'sat-ids',
      [`NORAD number ${summary.norad_id}`, summary.cospar_id]
        .filter(Boolean)
        .join(', '),
    );
    show('sat-what', whatItIs(summary));
    show(
      'name-origin',
      summary.origins?.name ? originText(summary.origins.name) : '',
    );
    showIf('sat-error', summary.error);
    showPosition(summary);
    showOrbit(summary);
    element('facts').innerHTML = factsHtml(summary);

    tagEl.textContent = orbitClassText(summary);
    const state = stateOf(summary);
    show('state', state.title);
    show('state-text', state.text);
    element('state').dataset.tone = state.tone;
    showResult('anomaly', state.check, summary.anomaly_explanation);
    showResult(
      'changes',
      orbitChangesText(summary),
      summary.orbit_changes_explanation,
    );
    showResult(
      'group',
      orbitGroupText(summary),
      summary.orbit_group_explanation,
    );

    show('sources', summary.sources?.join(', ') || 'none');
    showIf(
      'sources-failed',
      summary.sources_failed?.length
        ? `${summary.sources_failed.join(' and ')} gave nothing, so values can be missing.`
        : '',
    );
    show(
      'conf-badge',
      Number.isFinite(summary.confidence_score)
        ? `Confidence ${summary.confidence_score.toFixed(1)} of 1.`
        : '',
    );

    // They belong to the satellite that was shown before
    if (isNew) {
      reportBody.hidden = true;
      reportBody.textContent = '';
      loadHistory();
    }
    syncFollowed();
  }

  let latestRequest = 0;
  async function loadSatellite(noradId) {
    const request = ++latestRequest;
    const { summary, error } = await argusClient.loadSummary(noradId);
    // A slow answer must not replace the satellite that was chosen after it
    if (destroyed || request !== latestRequest) return;
    // Without a summary, clear the card instead of leaving the previous satellite's data.
    updateTarget(summary ?? { norad_id: noradId, error });
  }

  // Only the position changes. The report and what the user types stay as they are.
  async function refreshPosition() {
    if (doc?.hidden || currentSummary?.altitude_km == null) return;
    const request = latestRequest;
    const { summary, error } = await argusClient.loadSummary(activeSatelliteId);
    if (destroyed || request !== latestRequest) return;
    // Without a new answer the old position is wrong, so it is not shown any longer
    showPosition(summary ?? { position_warning: `No new position: ${error}` });
  }

  async function loadHistory() {
    if (!historyEl.open) return;
    const askedId = activeSatelliteId;
    historyBody.textContent = 'Reading the stored orbits...';
    const { history, error } = await argusClient.getHistory(askedId);
    if (destroyed || askedId !== activeSatelliteId) return;
    if (history) {
      historyBody.innerHTML = historyHtml(history);
      connectCurves(historyBody, history);
    } else {
      historyBody.textContent = error;
    }
  }
  historyEl.addEventListener('toggle', loadHistory);

  // ── Questions and their answers ──
  let found = null; // The satellites of the scan on the globe, or null without a scan
  let isIsolated = false;
  function isolate(isWanted) {
    isIsolated = isWanted;
    isolateSatellites(dataManager, isWanted ? found : null);
    element('scan-controls').hidden = !found;
    element('isolation').hidden = !found?.length;
    show(
      'isolation',
      isWanted
        ? 'Show all satellites'
        : `Show only the ${count(found?.length ?? 0)} found`,
    );
  }
  function removeScan() {
    clearScan(getViewer());
    found = null;
    isolate(false);
  }
  element('isolation').addEventListener('click', () => isolate(!isIsolated));
  element('clear-scan').addEventListener('click', removeScan);
  element('close-answer').addEventListener('click', () => {
    answerEl.hidden = true;
    latestQuestion += 1; // An answer that is still coming is not wanted any more
    removeScan();
  });

  function openSatellite(noradId) {
    // Otherwise it stays hidden behind a scan of another place
    if (isIsolated && !found.includes(noradId)) isolate(false);
    loadSatellite(noradId);
    onTrackSatellite(noradId);
    window.dispatchEvent(new CustomEvent('argus:satellite-opened'));
  }

  async function showOnGlobe({ kind, place, satellites }) {
    if (dataManager && !dataManager.isEnabled('satellites')) {
      try {
        await dataManager.setEnabled('satellites', true, { origin: 'user' });
      } catch (err) {
        console.warn('[ARGUS] The satellite layer is not available:', err);
      }
      if (answerEl.hidden) return; // Closed in the meantime
    }
    // High enough to see the whole ring and the satellites above it
    if (place)
      onFlyToLocation(
        place.latitude,
        place.longitude,
        place.radius_km ? place.radius_km * METERS_ABOVE_KM : undefined,
      );
    try {
      await showScan(getViewer(), satellites, place);
    } catch (err) {
      console.warn('[ARGUS] Cannot draw on the globe:', err);
    }
    if (answerEl.hidden) return removeScan();
    found = satellites.map((satellite) => satellite.norad_id);
    isolate(found.length > 0);
    // The globe stays at the place. Following a satellite would leave it at once
    if (kind === 'scan' && found.length) loadSatellite(found[0]);
  }

  async function showAnswer(question, answer) {
    const { kind, text, norad_id: noradId, place } = answer;
    const origin =
      kind === 'satellite'
        ? '“Show more” on its card says where each value comes from.'
        : answer.origin;
    answerEl.hidden = false;
    answerEl.dataset.kind = kind;
    answerEl.innerHTML = `
      <div class="argus-question">${escapeHtml(question)}</div>
      <div class="argus-text${kind === 'error' ? ' argus-conflict' : ''}">${markdownToHtml(text)}</div>
      ${origin ? `<div class="argus-origin">${escapeHtml(origin)}</div>` : ''}
      ${listHtml(answer, Date.now())}`;

    if (kind === 'scan' || (kind === 'report' && answer.satellites.length)) {
      await showOnGlobe(answer);
    } else if (kind === 'passes') {
      loadSatellite(noradId);
    } else if (kind !== 'error' && noradId) {
      if (found) removeScan();
      openSatellite(noradId);
    } else if (place) {
      onFlyToLocation(place.latitude, place.longitude);
    }
  }

  // With these, "And what does it do?" is understood
  const conversation = [];
  let latestQuestion = 0;
  async function ask(question) {
    const request = ++latestQuestion;
    showAnswer(question, {
      kind: 'waiting',
      text: 'Looking for the answer. A question for the language model can take a minute or two...',
    });
    const answer = await argusClient.askQuestion(
      question,
      conversation.slice(-MOST_MESSAGES),
      viewedPlace(getViewer()),
    );
    if (destroyed || request !== latestQuestion) return;
    if (answer.kind !== 'error')
      conversation.push(
        { role: 'user', content: question },
        {
          role: 'assistant',
          content: answer.text.slice(0, MOST_CHARACTERS),
        },
      );
    await showAnswer(question, answer);
  }

  async function handleSearch() {
    const question = searchInput.value.trim();
    searchInput.value = '';
    if (question) await ask(question);
  }
  element('search-btn').addEventListener('click', handleSearch);
  searchInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') handleSearch();
  });
  element('scan-btn').addEventListener('click', () =>
    ask(`Satellites over ${element('poi-select').value}`),
  );
  element('threats-btn').addEventListener('click', () =>
    ask(`Threats over ${element('poi-select').value}`),
  );
  element('log-out').addEventListener('click', argusClient.logOut);

  const onChosen = (event) => {
    const button = event.target.closest?.('[data-norad], [data-question]');
    if (!button) return;
    event.stopPropagation?.(); // It is heard on the part and on the panel
    if (button.dataset.question) ask(button.dataset.question);
    else openSatellite(Number(button.dataset.norad));
  };
  container.addEventListener('click', onChosen);
  parts.ask.addEventListener('click', onChosen);
  parts.reply.addEventListener('click', onChosen);

  // ── Following it on the globe ──
  const isFollowed = () =>
    getViewer()?.trackedEntity?.gevTrackedId ===
    `satellites:${activeSatelliteId}`;
  function syncFollowed() {
    trackButton.textContent = isFollowed() ? 'Stop following' : 'Follow';
  }
  trackButton.addEventListener('click', async () => {
    if (isFollowed()) {
      onStopTracking();
      syncFollowed();
    } else if ((await onTrackSatellite(activeSatelliteId)) === false) {
      trackButton.textContent = 'Not on the globe';
      setTimeout(() => {
        if (!destroyed) syncFollowed();
      }, 3000);
    }
  });
  const removeTrackingListener =
    getViewer()?.trackedEntityChanged?.addEventListener(syncFollowed);

  const details = element('details');
  const moreButton = element('more');
  moreButton.addEventListener('click', () => {
    details.hidden = !details.hidden;
    moreButton.textContent = details.hidden ? 'Show more' : 'Show less';
    moreButton.setAttribute('aria-expanded', String(!details.hidden));
  });

  reportButton.addEventListener('click', async () => {
    if (isGeneratingReport) return;
    isGeneratingReport = true;
    reportButton.textContent = 'Writing the report…';
    reportBody.hidden = false;
    reportBody.textContent =
      'Collecting the data, calculating the position, and asking a language model for the text. Its numbers are checked before you see them...';

    const askedId = activeSatelliteId;
    const { report, error } = await argusClient.getReport(askedId);
    isGeneratingReport = false;
    reportButton.textContent = REPORT;

    // The report belongs to the satellite it was asked for, not to one chosen since
    if (destroyed || askedId !== activeSatelliteId) return;
    if (report) reportBody.innerHTML = markdownToHtml(report);
    else reportBody.textContent = `No report: ${error}`;
  });

  // ── The panel itself ──
  const panel = container.closest?.('#argus-panel');
  const header = panel?.querySelector('.panel-header');
  function expand() {
    if (panel?.classList.contains('collapsed'))
      panel.querySelector('[data-collapse-target="argus-panel"]')?.click();
  }
  if (header) {
    // Allow clicking anywhere on the header when collapsed to expand
    header.style.cursor = 'pointer';
    header.addEventListener('click', (e) => {
      if (!e.target.closest('.panel-collapse-btn')) expand();
    });
  }

  const onTracked = ({ detail }) => {
    const noradId = detail?.noradId || detail?.id;
    if (!noradId) return;
    loadSatellite(noradId);
    expand();
  };
  // The voice control asks its questions itself and shows the answers here
  const onAnswer = ({ detail }) => {
    latestQuestion += 1;
    expand();
    showAnswer(detail.question, detail.answer);
  };
  window.addEventListener('gev:satellite-tracked', onTracked);
  window.addEventListener('argus:satellite-selected', onTracked);
  window.addEventListener('argus:answer', onAnswer);
  window.addEventListener('argus:clear-scan', removeScan);

  const timers = [
    setInterval(refreshStatus, STATUS_MS),
    setInterval(refreshWeather, STATUS_MS),
    setInterval(refreshPosition, REFRESH_MS),
  ];
  refreshStatus();
  refreshWeather();
  loadSatellite(activeSatelliteId);

  return {
    parts,
    updateTarget,
    loadSatellite,
    ask,
    getWarning: () => warning,
    destroy() {
      destroyed = true;
      timers.forEach(clearInterval);
      removeTrackingListener?.();
      window.removeEventListener('gev:satellite-tracked', onTracked);
      window.removeEventListener('argus:satellite-selected', onTracked);
      window.removeEventListener('argus:answer', onAnswer);
      window.removeEventListener('argus:clear-scan', removeScan);
    },
  };
}
