/**
 * @module argusPanel
 * @description The ARGUS panel in the right rail: one box for every question, the answer on
 * the globe, and the data of one satellite with the origin of every value.
 */
import {
  argusClient,
  escapeHtml,
  orbitChangesText,
  orbitCheckText,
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
  count,
  factsHtml,
  markdownToHtml,
  originText,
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
  [25544, 'ISS (25544)'],
  [48274, 'TIANGONG (48274)'],
  [42945, 'YAOGAN-30 02A (42945)'],
  [44804, 'CARTOSAT-3 (44804)'],
  [44714, 'STARLINK-1008 (44714)'],
];
const EXAMPLES = [
  'When does the ISS pass over Delhi?',
  'Threats over Ladakh',
  'Satellites in the current view',
  'How many satellites does India have?',
];
// The first word is part of the question, so ARGUS has to know it (discovery/places.py)
const PLACES = [
  ['Ladakh', 'Ladakh (LAC Border)'],
  ['Srinagar', 'Srinagar (LoC Border)'],
  ['Siachen', 'Siachen Glacier'],
  ['Delhi', 'New Delhi Command'],
  ['Port Blair', 'Port Blair / Malacca'],
  ['Indian Ocean', 'Central IOR SLOC'],
  ['Mumbai', 'Western Naval Command'],
  ['Vizag', 'Eastern Naval Command'],
];

const TRACK = '🎯 TRACK ON 3D GLOBE';
const REPORT = 'GENERATE AI BRIEFING';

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
      <strong id="argus-${name}-status">NO DATA</strong>
    </div>
    <div id="argus-${name}-explanation" class="argus-note">No result for this object.</div>
  </div>`;

const value = (label, name, isWide = false) => `
  <div${isWide ? ' class="argus-wide"' : ''}>
    <span class="argus-label">${label}</span>
    <div id="argus-sat-${name}" class="argus-value">N/A</div>
  </div>`;

const MARKUP = `
  <div class="argus-container">
    <div class="argus-card argus-state">
      <div class="argus-row">
        <strong id="argus-status" data-state="unknown">CONNECTING…</strong>
        <span id="argus-weather-badge">SW: Loading...</span>
      </div>
      <div class="argus-row">
        <span id="argus-numbers" class="argus-note"></span>
        <button id="argus-log-out" type="button" class="argus-chip" hidden>LOG OUT</button>
      </div>
    </div>

    <div class="argus-card">
      <label class="argus-title" for="argus-search-input">ASK ARGUS</label>
      <div class="argus-row">
        <input id="argus-search-input" type="text" maxlength="2000" autocomplete="off" placeholder="Satellite, place or question" />
        <button id="argus-search-btn" type="button" class="argus-button">ASK</button>
      </div>
      <div class="argus-chips">${chips(PRESETS, 'norad')}</div>
      <div class="argus-chips">${chips(
        EXAMPLES.map((question) => [question, question]),
        'question',
      )}</div>
      <label class="argus-title" for="argus-poi-select">STRATEGIC AIRSPACE SCANNER</label>
      <div class="argus-row">
        <select id="argus-poi-select">${PLACES.map(
          ([place, text]) => `<option value="${place}">${text}</option>`,
        ).join('')}</select>
        <button id="argus-scan-btn" type="button" class="argus-button">SCAN</button>
      </div>
      <div id="argus-answer" aria-live="polite" hidden></div>
      <div id="argus-scan-controls" class="argus-chips" hidden>
        <button id="argus-isolation" type="button" class="argus-chip"></button>
        <button id="argus-clear-scan" type="button" class="argus-chip">REMOVE THE SCAN</button>
      </div>
    </div>

    <div id="argus-target-card" class="argus-card">
      <div class="argus-row">
        <div id="argus-sat-name">NO TARGET</div>
        <span id="argus-sat-tag">NO DATA</span>
      </div>
      <div id="argus-sat-ids">NORAD: —</div>
      <div id="argus-name-origin" class="argus-origin"></div>
      <div id="argus-sat-error" class="argus-conflict" hidden></div>

      <div class="argus-title">ORBIT AND POSITION NOW</div>
      <div id="argus-orbit-origin" class="argus-origin"></div>
      <div id="argus-position-warning" class="argus-conflict" hidden></div>
      <div class="argus-grid-2">
        ${value('ALTITUDE', 'alt')}${value('VELOCITY', 'vel')}
        ${value('POSITION', 'pos', true)}
        ${value('LOWEST POINT', 'perigee')}${value('HIGHEST POINT', 'apogee')}
        ${value('TILT TO EQUATOR', 'tilt')}${value('ONE ORBIT TAKES', 'period')}
      </div>

      <div class="argus-title">ABOUT THE SATELLITE</div>
      <div id="argus-facts"></div>

      ${box('ORBIT CHECK', 'anomaly')}
      ${box('ORBIT CHANGES', 'changes')}
      ${box('SIMILAR ORBITS', 'group')}

      <div class="argus-note">
        SOURCES: <span id="argus-sources">N/A</span> · <span id="argus-conf-badge">CONFIDENCE N/A</span>
      </div>
      <div id="argus-sources-failed" class="argus-conflict" hidden></div>
      <details>
        <summary>What do source, age and confidence mean?</summary>
        <p>The age says when ARGUS asked the source. For the orbit and everything calculated from it, it is the age of the orbit.</p>
        <p>The confidence is a rule of thumb from 0 to 1, not a measured probability: 1.0 for Space-Track, CelesTrak and ESA DISCOS, 0.6 for N2YO, and less where two sources disagree.</p>
      </details>

      <details id="argus-history">
        <summary>STORED HISTORY</summary>
        <div id="argus-history-body"></div>
      </details>

      <button id="argus-track-target-btn" type="button" class="argus-button argus-track">${TRACK}</button>
      <button id="argus-generate-report-btn" type="button" class="argus-button">${REPORT}</button>
      <div id="argus-report-body" class="argus-text" hidden></div>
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
  onFlyToLocation = () => {},
} = {}) {
  if (!container) return null;

  const doc = container.ownerDocument;
  let activeSatelliteId = 25544; // Default to ISS
  let currentSummary = null;
  let isGeneratingReport = false;
  let destroyed = false;

  container.innerHTML = MARKUP;
  const element = (name) => container.querySelector(`#argus-${name}`);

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
  async function refreshStatus() {
    const { status, error } = await argusClient.getStatus();
    if (destroyed) return;
    show('status', status ? 'ARGUS ONLINE' : 'ARGUS OFFLINE');
    element('status').dataset.state = status ? 'online' : 'offline';
    element('log-out').hidden = !status;
    show(
      'numbers',
      status
        ? `${count(status.satellites)} satellites and ${count(status.orbits)} orbits stored, the newest ${ageText(status.newest_orbit)}`
        : error,
    );
  }

  async function refreshWeather() {
    const weather = await argusClient.getSpaceWeather();
    if (!weather || destroyed) return;
    const speed = weather.solar_wind?.speed_kms;
    const wind = Number.isFinite(speed) ? `${Math.round(speed)} km/s` : 'N/A';
    show('weather-badge', `Kp: ${weather.kp_index?.kp ?? 'N/A'} · SW: ${wind}`);
    element('weather-badge').dataset.color = weather.status_color;
  }

  // ── The data of one satellite ──
  function showPosition(summary) {
    const { altitude_km, velocity_km_s, origins } = summary;
    altitudeEl.textContent = altitude_km
      ? `${altitude_km.toFixed(0)} km`
      : 'N/A';
    show('sat-vel', velocity_km_s ? `${velocity_km_s.toFixed(2)} km/s` : 'N/A');
    show('sat-pos', positionText(summary));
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
      Number.isFinite(value) ? `${count(value)}${unit}` : 'N/A';
    show('sat-perigee', number(summary.perigee_km, ' km'));
    show('sat-apogee', number(summary.apogee_km, ' km'));
    show('sat-tilt', number(summary.inclination_deg, '°'));
    show('sat-period', number(summary.period_min, ' min'));
  }

  function showResult(name, text, color, explanation) {
    show(`${name}-status`, text);
    element(`${name}-status`).style.color = color;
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
      `NORAD: ${summary.norad_id} · ${summary.cospar_id || 'N/A'}`,
    );
    show(
      'name-origin',
      summary.origins?.name ? originText(summary.origins.name) : '',
    );
    showIf('sat-error', summary.error);
    showPosition(summary);
    showOrbit(summary);
    element('facts').innerHTML = factsHtml(summary);

    const orbitCheck = orbitCheckText(summary);
    const isWarning = Boolean(summary.is_anomaly || summary.is_threat);
    // A weak check misses most unusual orbits, so it does not get a green light.
    const isSure = summary.is_anomaly === false && !summary.anomaly_weak_check;
    tagEl.textContent = summary.orbit_class || 'NO DATA';
    tagEl.dataset.tone = isWarning ? 'red' : 'green';
    showResult(
      'anomaly',
      summary.is_threat ? `THREAT · ${orbitCheck}` : orbitCheck,
      isWarning ? '#ef4444' : isSure ? '#4ade80' : '#94a3b8',
      summary.anomaly_explanation,
    );
    if (summary.status === 'Decayed') {
      const day = summary.decay_date ? ` on ${summary.decay_date}` : '';
      tagEl.textContent = 'RE-ENTERED';
      tagEl.dataset.tone = 'yellow';
      showResult(
        'anomaly',
        'NOT IN ORBIT',
        '#facc15',
        `This object re-entered the atmosphere${day}. It is no longer in space.`,
      );
    }
    showResult(
      'changes',
      orbitChangesText(summary),
      summary.orbit_changes ? '#facc15' : '#94a3b8',
      summary.orbit_changes_explanation,
    );
    showResult(
      'group',
      orbitGroupText(summary),
      summary.orbit_group_size ? '#f1f5f9' : '#94a3b8',
      summary.orbit_group_explanation,
    );

    show('sources', summary.sources?.join(' · ') || 'N/A');
    showIf(
      'sources-failed',
      summary.sources_failed?.length
        ? `${summary.sources_failed.join(' and ')} gave nothing, so values can be missing.`
        : '',
    );
    show(
      'conf-badge',
      Number.isFinite(summary.confidence_score)
        ? `CONFIDENCE ${summary.confidence_score.toFixed(1)}`
        : 'CONFIDENCE N/A',
    );

    // They belong to the satellite that was shown before
    if (isNew) {
      reportBody.hidden = true;
      reportBody.textContent = '';
      loadHistory();
    }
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
        ? 'SHOW ALL SATELLITES'
        : `SHOW ONLY THE ${count(found?.length ?? 0)} FOUND`,
    );
  }
  function removeScan() {
    clearScan(getViewer());
    found = null;
    isolate(false);
  }
  element('isolation').addEventListener('click', () => isolate(!isIsolated));
  element('clear-scan').addEventListener('click', removeScan);

  function openSatellite(noradId) {
    // Otherwise it stays hidden behind a scan of another place
    if (isIsolated && !found.includes(noradId)) isolate(false);
    loadSatellite(noradId);
    onTrackSatellite(noradId);
  }

  async function showOnGlobe({ kind, place, satellites }) {
    if (dataManager && !dataManager.isEnabled('satellites')) {
      try {
        await dataManager.setEnabled('satellites', true, { origin: 'user' });
      } catch (err) {
        console.warn('[ARGUS] The satellite layer is not available:', err);
      }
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
    found = satellites.map((satellite) => satellite.norad_id);
    isolate(found.length > 0);
    // The globe stays at the place. Following a satellite would leave it at once
    if (kind === 'scan' && found.length) loadSatellite(found[0]);
  }

  async function showAnswer(question, answer) {
    const { kind, text, norad_id: noradId, place } = answer;
    const origin =
      kind === 'satellite'
        ? 'The card below shows where each value comes from.'
        : answer.origin;
    answerEl.hidden = false;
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
  element('log-out').addEventListener('click', argusClient.logOut);

  container.addEventListener('click', ({ target }) => {
    const button = target.closest?.('[data-norad], [data-question]');
    if (button?.dataset.question) ask(button.dataset.question);
    else if (button) openSatellite(Number(button.dataset.norad));
  });

  trackButton.addEventListener('click', async () => {
    const noradId = activeSatelliteId;
    const isTracked = await onTrackSatellite(noradId);
    trackButton.textContent =
      isTracked === false
        ? 'NOT AMONG THE SATELLITES ON THE GLOBE'
        : `✓ TRACKING NORAD ${noradId}`;
    setTimeout(() => {
      if (!destroyed) trackButton.textContent = TRACK;
    }, 3000);
  });

  reportButton.addEventListener('click', async () => {
    if (isGeneratingReport) return;
    isGeneratingReport = true;
    reportButton.textContent = 'WRITING AI BRIEFING...';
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
    updateTarget,
    loadSatellite,
    ask,
    destroy() {
      destroyed = true;
      timers.forEach(clearInterval);
      window.removeEventListener('gev:satellite-tracked', onTracked);
      window.removeEventListener('argus:satellite-selected', onTracked);
      window.removeEventListener('argus:answer', onAnswer);
      window.removeEventListener('argus:clear-scan', removeScan);
    },
  };
}
