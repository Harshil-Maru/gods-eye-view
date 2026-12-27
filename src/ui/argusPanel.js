import {
  argusClient,
  escapeHtml,
  missionText,
  orbitChangesText,
  orbitCheckText,
  orbitGroupText,
} from '../services/argusClient.js';
import {
  ARGUS_OVERHEAD_LABELS,
  clearArgusLabels,
  overheadLabel,
  showArgusLabels,
} from '../overlays/argusLabels.js';

/**
 * @module argusPanel
 * @description UI controller for the ARGUS Satellite Intelligence panel in the right rail.
 */

// How often the position of the shown satellite is asked for again
const REFRESH_MS = 15_000;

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

  // Build the panel markup
  container.innerHTML = `
    <div class="argus-container" style="display: flex; flex-direction: column; gap: 10px; font-family: 'JetBrains Mono', monospace; font-size: 11px; color: #cbd5e1; padding: 6px; pointer-events: auto !important;">
      
      <!-- Top Status & Space Weather -->
      <div class="argus-weather-strip" style="display: flex; justify-content: space-between; align-items: center; background: rgba(15, 23, 42, 0.7); border: 1px solid rgba(103, 232, 249, 0.2); border-radius: 6px; padding: 6px 10px; pointer-events: auto;">
        <span style="display: flex; align-items: center; gap: 6px;">
          <span class="argus-pulse-dot" style="width: 7px; height: 7px; border-radius: 50%; background: #22c55e; box-shadow: 0 0 6px #22c55e;"></span>
          <strong style="color: #67e8f9; font-size: 11px;">ARGUS ONLINE</strong>
        </span>
        <span id="argus-weather-badge" style="color: #94a3b8; font-size: 10px;">SW: Loading...</span>
      </div>

      <!-- Target Search & Quick Presets -->
      <div class="argus-search-section" style="background: rgba(15, 23, 42, 0.6); border: 1px solid rgba(100, 200, 255, 0.2); border-radius: 6px; padding: 8px; pointer-events: auto;">
        <div style="color: #38bdf8; font-weight: 600; margin-bottom: 6px; letter-spacing: 1px; font-size: 10px;">TARGET RECONNAISSANCE</div>
        <div style="display: flex; gap: 6px;">
          <input id="argus-search-input" type="text" placeholder="NORAD ID (e.g. 25544)" value="25544" style="flex: 1; background: #0b1120; border: 1px solid rgba(100, 200, 255, 0.3); color: #f8fafc; border-radius: 4px; padding: 4px 8px; font-family: inherit; font-size: 11px; outline: none; pointer-events: auto;" />
          <button id="argus-search-btn" type="button" style="background: rgba(56, 189, 248, 0.25); border: 1px solid #38bdf8; color: #67e8f9; border-radius: 4px; padding: 4px 10px; font-weight: 600; cursor: pointer; font-family: inherit; font-size: 10px; pointer-events: auto;">ANALYZE</button>
        </div>
        <div class="argus-preset-chips" style="display: flex; gap: 4px; margin-top: 6px; flex-wrap: wrap;">
          <button type="button" class="argus-chip-btn" data-norad="25544" style="background: rgba(15, 23, 42, 0.8); border: 1px solid rgba(100, 200, 255, 0.25); color: #94a3b8; border-radius: 3px; font-size: 9px; padding: 2px 6px; cursor: pointer; pointer-events: auto;">ISS (25544)</button>
          <button type="button" class="argus-chip-btn" data-norad="48274" style="background: rgba(15, 23, 42, 0.8); border: 1px solid rgba(100, 200, 255, 0.25); color: #94a3b8; border-radius: 3px; font-size: 9px; padding: 2px 6px; cursor: pointer; pointer-events: auto;">TIANGONG (48274)</button>
          <button type="button" class="argus-chip-btn" data-norad="42945" style="background: rgba(15, 23, 42, 0.8); border: 1px solid rgba(100, 200, 255, 0.25); color: #94a3b8; border-radius: 3px; font-size: 9px; padding: 2px 6px; cursor: pointer; pointer-events: auto;">YAOGAN-30 02A (42945)</button>
          <button type="button" class="argus-chip-btn" data-norad="44804" style="background: rgba(15, 23, 42, 0.8); border: 1px solid rgba(100, 200, 255, 0.25); color: #94a3b8; border-radius: 3px; font-size: 9px; padding: 2px 6px; cursor: pointer; pointer-events: auto;">CARTOSAT-3 (44804)</button>
          <button type="button" class="argus-chip-btn" data-norad="44714" style="background: rgba(15, 23, 42, 0.8); border: 1px solid rgba(100, 200, 255, 0.25); color: #94a3b8; border-radius: 3px; font-size: 9px; padding: 2px 6px; cursor: pointer; pointer-events: auto;">STARLINK-1008 (44714)</button>
        </div>
      </div>

      <!-- Strategic Airspace & POI Scanner -->
      <div class="argus-poi-section" style="background: rgba(15, 23, 42, 0.5); border: 1px solid rgba(100, 200, 255, 0.15); border-radius: 6px; padding: 8px; pointer-events: auto;">
        <div style="color: #38bdf8; font-weight: 600; margin-bottom: 6px; letter-spacing: 1px; font-size: 10px;">STRATEGIC AIRSPACE SCANNER</div>
        <div style="display: flex; gap: 6px;">
          <select id="argus-poi-select" style="flex: 1; background: #0f172a; border: 1px solid rgba(100, 200, 255, 0.3); color: #f8fafc; border-radius: 4px; padding: 4px 6px; font-family: inherit; font-size: 10px; pointer-events: auto; outline: none;">
            <option value="ladakh">Ladakh (LAC Border)</option>
            <option value="loc">Srinagar (LoC Border)</option>
            <option value="siachen">Siachen Glacier</option>
            <option value="delhi">New Delhi Command</option>
            <option value="andaman">Port Blair / Malacca</option>
            <option value="indian_ocean">Central IOR SLOC</option>
            <option value="mumbai">Western Naval Command</option>
            <option value="vizag">Eastern Naval Command</option>
          </select>
          <button id="argus-scan-btn" type="button" style="background: rgba(56, 189, 248, 0.25); border: 1px solid #38bdf8; color: #67e8f9; border-radius: 4px; padding: 4px 10px; font-weight: 600; cursor: pointer; font-family: inherit; font-size: 10px; pointer-events: auto;">SCAN</button>
        </div>
        <div id="argus-poi-results" style="margin-top: 6px; max-height: 120px; overflow-y: auto; display: none; pointer-events: auto;"></div>
      </div>

      <!-- Active Target Telemetry & Satellite DNA -->
      <div id="argus-target-card" style="background: rgba(15, 23, 42, 0.85); border: 1px solid rgba(100, 200, 255, 0.25); border-radius: 6px; padding: 10px; pointer-events: auto;">
        <div style="display: flex; justify-content: space-between; align-items: flex-start; margin-bottom: 8px;">
          <div>
            <div id="argus-sat-name" style="color: #67e8f9; font-weight: 700; font-size: 13px; letter-spacing: 0.5px;">NO TARGET</div>
            <div id="argus-sat-ids" style="color: #94a3b8; font-size: 10px;">NORAD: —</div>
          </div>
          <span id="argus-sat-tag" style="padding: 2px 6px; border-radius: 4px; font-size: 9px; font-weight: 600; background: rgba(34, 197, 94, 0.2); color: #4ade80; border: 1px solid rgba(34, 197, 94, 0.4);">NO DATA</span>
        </div>

        <!-- Astrodynamics Grid -->
        <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 6px; background: rgba(10, 14, 23, 0.5); padding: 8px; border-radius: 4px; border: 1px solid rgba(100, 200, 255, 0.1);">
          <div>
            <span style="color: #64748b; font-size: 9px;">ALTITUDE</span>
            <div id="argus-sat-alt" style="color: #f1f5f9; font-weight: 600;">N/A</div>
          </div>
          <div>
            <span style="color: #64748b; font-size: 9px;">VELOCITY</span>
            <div id="argus-sat-vel" style="color: #f1f5f9; font-weight: 600;">N/A</div>
          </div>
          <div>
            <span style="color: #64748b; font-size: 9px;">DRY MASS</span>
            <div id="argus-sat-mass" style="color: #f1f5f9; font-weight: 600;">N/A</div>
          </div>
          <div>
            <span style="color: #64748b; font-size: 9px;">ORIGIN / NATION</span>
            <div id="argus-sat-country" style="color: #f1f5f9; font-weight: 600;">N/A</div>
          </div>
          <div style="grid-column: 1 / -1;">
            <span style="color: #64748b; font-size: 9px;">MISSION</span>
            <div id="argus-sat-mission" style="color: #f1f5f9; font-weight: 600;">N/A</div>
            <div id="argus-mission-explanation" style="font-size: 9px; color: #94a3b8; line-height: 1.4;"></div>
          </div>
        </div>

        <!-- Orbit compared with sister satellites, or with the orbit class -->
        <div style="margin-top: 10px; padding: 6px; background: rgba(10, 14, 23, 0.4); border-radius: 4px; border: 1px solid rgba(100, 200, 255, 0.1);">
          <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 4px;">
            <span style="font-size: 10px; color: #38bdf8;">ORBIT CHECK</span>
            <strong id="argus-anomaly-status" style="color: #94a3b8; font-size: 10px;">NO DATA</strong>
          </div>
          <div id="argus-anomaly-explanation" style="font-size: 9px; color: #94a3b8; line-height: 1.4;">No result for this object.</div>
        </div>

        <!-- Sudden changes, such as manoeuvres, in the stored orbits -->
        <div style="margin-top: 6px; padding: 6px; background: rgba(10, 14, 23, 0.4); border-radius: 4px; border: 1px solid rgba(100, 200, 255, 0.1);">
          <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 4px;">
            <span style="font-size: 10px; color: #38bdf8;">ORBIT CHANGES</span>
            <strong id="argus-changes-status" style="color: #94a3b8; font-size: 10px;">NO DATA</strong>
          </div>
          <div id="argus-changes-explanation" style="font-size: 9px; color: #94a3b8; line-height: 1.4;">No result for this object.</div>
        </div>

        <!-- Group of satellites that share the orbit -->
        <div style="margin-top: 6px; padding: 6px; background: rgba(10, 14, 23, 0.4); border-radius: 4px; border: 1px solid rgba(100, 200, 255, 0.1);">
          <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 4px;">
            <span style="font-size: 10px; color: #38bdf8;">SIMILAR ORBITS</span>
            <strong id="argus-group-status" style="color: #94a3b8; font-size: 10px;">NO DATA</strong>
          </div>
          <div id="argus-group-explanation" style="font-size: 9px; color: #94a3b8; line-height: 1.4;">No result for this object.</div>
        </div>

        <!-- Multi-Source Verification -->
        <div style="margin-top: 8px; display: flex; justify-content: space-between; font-size: 9px; color: #94a3b8;">
          <span>SOURCES: <span id="argus-sources" style="color: #67e8f9;">N/A</span></span>
          <span id="argus-conf-badge" style="color: #4ade80; font-weight: 600;">CONFIDENCE N/A</span>
        </div>

        <!-- 3D Globe Track Action -->
        <div style="margin-top: 10px; display: flex; gap: 6px;">
          <button id="argus-track-target-btn" type="button" style="width: 100%; background: linear-gradient(135deg, rgba(34, 197, 94, 0.25), rgba(16, 185, 129, 0.25)); border: 1px solid #22c55e; color: #4ade80; border-radius: 5px; padding: 6px 10px; font-weight: 700; font-family: inherit; font-size: 10px; cursor: pointer; display: flex; justify-content: center; align-items: center; gap: 6px; letter-spacing: 0.5px; pointer-events: auto;">
            <span>🎯 TRACK ON 3D GLOBE</span>
          </button>
        </div>
      </div>

      <!-- Intelligence Briefing Button & Container -->
      <div class="argus-report-section" style="display: flex; flex-direction: column; gap: 6px; pointer-events: auto;">
        <button id="argus-generate-report-btn" type="button" style="width: 100%; background: linear-gradient(135deg, rgba(6, 182, 212, 0.3), rgba(59, 130, 246, 0.3)); border: 1px solid #38bdf8; border-radius: 6px; padding: 7px; color: #e0f2fe; font-family: inherit; font-size: 10px; font-weight: 700; cursor: pointer; letter-spacing: 1px; display: flex; justify-content: center; align-items: center; gap: 6px; pointer-events: auto;">
          <span>GENERATE AI BRIEFING</span>
        </button>

        <div id="argus-report-body" style="background: rgba(10, 14, 23, 0.95); border: 1px solid rgba(100, 200, 255, 0.25); border-radius: 6px; padding: 10px; max-height: 240px; overflow-y: auto; display: none; line-height: 1.5; font-size: 10px; white-space: pre-wrap; pointer-events: auto;">
        </div>
      </div>

    </div>
  `;

  // Grab elements
  const weatherBadge = container.querySelector('#argus-weather-badge');
  const searchInput = container.querySelector('#argus-search-input');
  const searchBtn = container.querySelector('#argus-search-btn');
  const trackTargetBtn = container.querySelector('#argus-track-target-btn');

  const poiSelect = container.querySelector('#argus-poi-select');
  const scanBtn = container.querySelector('#argus-scan-btn');
  const poiResults = container.querySelector('#argus-poi-results');

  const satNameEl = container.querySelector('#argus-sat-name');
  const satIdsEl = container.querySelector('#argus-sat-ids');
  const satTagEl = container.querySelector('#argus-sat-tag');
  const satAltEl = container.querySelector('#argus-sat-alt');
  const satVelEl = container.querySelector('#argus-sat-vel');
  const satMassEl = container.querySelector('#argus-sat-mass');
  const satCountryEl = container.querySelector('#argus-sat-country');
  const satMissionEl = container.querySelector('#argus-sat-mission');
  const missionExplanationEl = container.querySelector(
    '#argus-mission-explanation',
  );

  const anomStatusEl = container.querySelector('#argus-anomaly-status');
  const anomExplanationEl = container.querySelector('#argus-anomaly-explanation');
  const changesStatusEl = container.querySelector('#argus-changes-status');
  const changesExplanationEl = container.querySelector(
    '#argus-changes-explanation',
  );
  const groupStatusEl = container.querySelector('#argus-group-status');
  const groupExplanationEl = container.querySelector('#argus-group-explanation');
  const confBadgeEl = container.querySelector('#argus-conf-badge');
  const sourcesEl = container.querySelector('#argus-sources');

  const reportBtn = container.querySelector('#argus-generate-report-btn');
  const reportBody = container.querySelector('#argus-report-body');

  // Refresh space weather
  async function refreshWeather() {
    try {
      const w = await argusClient.getSpaceWeather();
      if (w && !destroyed && weatherBadge) {
        const kp = w.kp_index?.kp ?? 'N/A';
        const speed = w.solar_wind?.speed_kms;
        const wind = Number.isFinite(speed) ? `${Math.round(speed)} km/s` : 'N/A';
        weatherBadge.textContent = `Kp: ${kp} · SW: ${wind}`;
        weatherBadge.style.color = w.status_color === 'red' ? '#f87171' : (w.status_color === 'yellow' ? '#facc15' : (w.status_color === 'green' ? '#4ade80' : '#94a3b8'));
      }
    } catch {
      // Graceful fallback
    }
  }
  refreshWeather();
  const weatherInterval = setInterval(refreshWeather, 60_000);

  function showPosition(summary) {
    satAltEl.textContent = summary.altitude_km ? `${summary.altitude_km.toFixed(0)} km` : 'N/A';
    satVelEl.textContent = summary.velocity_km_s ? `${summary.velocity_km_s.toFixed(2)} km/s` : 'N/A';
  }

  // Update target display
  function updateTarget(summary) {
    if (!summary || destroyed) return;
    currentSummary = summary;
    activeSatelliteId = summary.norad_id;

    if (searchInput) {
      searchInput.value = summary.norad_id;
    }

    satNameEl.textContent = summary.name || `SAT-${summary.norad_id}`;
    satIdsEl.textContent = `NORAD: ${summary.norad_id} · ${summary.cospar_id || 'N/A'}`;
    satTagEl.textContent = summary.orbit_class || 'NO DATA';

    showPosition(summary);
    satMassEl.textContent = summary.mass_kg ? `${Math.round(summary.mass_kg).toLocaleString()} kg` : 'N/A';
    satCountryEl.textContent = summary.country || 'N/A';
    satMissionEl.textContent = missionText(summary);
    missionExplanationEl.textContent =
      summary.mission_estimate_explanation || '';

    const orbitCheck = orbitCheckText(summary);
    const isAnomaly = Boolean(summary.is_anomaly);
    const isThreat = summary.is_threat;
    anomExplanationEl.textContent = summary.anomaly_explanation || 'No result for this object.';

    if (isAnomaly || isThreat) {
      anomStatusEl.textContent = isThreat ? `THREAT · ${orbitCheck}` : orbitCheck;
      anomStatusEl.style.color = '#ef4444';
      satTagEl.style.background = 'rgba(239, 68, 68, 0.2)';
      satTagEl.style.color = '#ef4444';
      satTagEl.style.border = '1px solid rgba(239, 68, 68, 0.4)';
    } else {
      anomStatusEl.textContent = orbitCheck;
      // A weak check misses most unusual orbits, so it does not get a green light.
      const isSure = summary.is_anomaly === false && !summary.anomaly_weak_check;
      anomStatusEl.style.color = isSure ? '#4ade80' : '#94a3b8';
      satTagEl.style.background = 'rgba(34, 197, 94, 0.2)';
      satTagEl.style.color = '#4ade80';
      satTagEl.style.border = '1px solid rgba(34, 197, 94, 0.4)';
    }

    const hasReentered = summary.status === 'Decayed';
    if (hasReentered) {
      const day = summary.decay_date ? ` on ${summary.decay_date}` : '';
      satTagEl.textContent = 'RE-ENTERED';
      satTagEl.style.background = 'rgba(250, 204, 21, 0.15)';
      satTagEl.style.color = '#facc15';
      satTagEl.style.border = '1px solid rgba(250, 204, 21, 0.4)';
      anomStatusEl.textContent = 'NOT IN ORBIT';
      anomStatusEl.style.color = '#facc15';
      anomExplanationEl.textContent = `This object re-entered the atmosphere${day}. It is no longer in space.`;
    }

    changesStatusEl.textContent = orbitChangesText(summary);
    changesStatusEl.style.color = summary.orbit_changes ? '#facc15' : '#94a3b8';
    changesExplanationEl.textContent =
      summary.orbit_changes_explanation || 'No result for this object.';

    groupStatusEl.textContent = orbitGroupText(summary);
    groupStatusEl.style.color = summary.orbit_group_size ? '#f1f5f9' : '#94a3b8';
    groupExplanationEl.textContent =
      summary.orbit_group_explanation || 'No result for this object.';

    sourcesEl.textContent = summary.sources?.length ? summary.sources.join(' · ') : 'N/A';
    confBadgeEl.textContent = Number.isFinite(summary.confidence_score)
      ? `${Math.round(summary.confidence_score * 100)}% CONFIDENCE`
      : 'CONFIDENCE N/A';

    // Clear old report when target switches
    if (reportBody) {
      reportBody.style.display = 'none';
      reportBody.textContent = '';
    }
  }

  // Load satellite profile
  let latestRequest = 0;
  async function loadSatellite(noradId) {
    const request = ++latestRequest;
    const { summary, error } = await argusClient.loadSummary(noradId);
    // A slow answer must not replace the satellite that was chosen after it
    if (destroyed || request !== latestRequest) return;
    // Without a summary, clear the card instead of leaving the previous satellite's data.
    updateTarget(
      summary ?? {
        norad_id: noradId,
        anomaly_explanation: error,
        orbit_changes_explanation: error,
        orbit_group_explanation: error,
      },
    );
  }
  loadSatellite(25544);

  // Only the position changes. The report and what the user types stay as they are.
  async function refreshPosition() {
    if (doc?.hidden || !satAltEl || currentSummary?.altitude_km == null) return;
    const request = latestRequest;
    const { summary } = await argusClient.loadSummary(activeSatelliteId);
    if (destroyed || request !== latestRequest) return;
    // Without a new answer the old position is wrong, so it is not shown any longer
    showPosition(summary ?? {});
  }
  const positionInterval = setInterval(refreshPosition, REFRESH_MS);

  // Allow clicking anywhere on the header when collapsed to expand
  const panel = container.closest?.('#argus-panel');
  if (panel) {
    const header = panel.querySelector('.panel-header');
    if (header) {
      header.style.cursor = 'pointer';
      header.addEventListener('click', (e) => {
        if (e.target.closest('.panel-collapse-btn')) return;
        if (panel.classList.contains('collapsed')) {
          panel.querySelector('[data-collapse-target="argus-panel"]')?.click();
        }
      });
    }
  }

  // Handle direct NORAD Search / Analyze
  async function handleSearch() {
    const raw = searchInput.value.trim();
    const noradId = parseInt(raw, 10);
    if (!noradId || isNaN(noradId)) {
      searchInput.style.borderColor = '#ef4444';
      setTimeout(() => { searchInput.style.borderColor = 'rgba(100, 200, 255, 0.3)'; }, 1500);
      return;
    }
    searchBtn.textContent = '...';
    searchBtn.disabled = true;
    await loadSatellite(noradId);
    searchBtn.textContent = 'ANALYZE';
    searchBtn.disabled = false;
  }

  searchBtn.addEventListener('click', handleSearch);
  searchInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') handleSearch();
  });

  // Preset chips click
  container.querySelectorAll('.argus-chip-btn').forEach((chip) => {
    chip.addEventListener('click', () => {
      const nid = Number(chip.dataset.norad);
      if (searchInput) searchInput.value = nid;
      loadSatellite(nid);
    });
  });

  // Direct 3D Globe Track Button on target card
  trackTargetBtn.addEventListener('click', () => {
    if (activeSatelliteId) {
      onTrackSatellite(activeSatelliteId);
      trackTargetBtn.textContent = `✓ TRACKING NORAD ${activeSatelliteId}`;
      trackTargetBtn.style.background = 'rgba(34, 197, 94, 0.4)';
      setTimeout(() => {
        if (!destroyed && trackTargetBtn) {
          trackTargetBtn.textContent = '🎯 TRACK ON 3D GLOBE';
          trackTargetBtn.style.background = 'linear-gradient(135deg, rgba(34, 197, 94, 0.25), rgba(16, 185, 129, 0.25))';
        }
      }, 3000);
    }
  });

  function showScanMessage(text, color) {
    poiResults.style.display = 'block';
    poiResults.innerHTML = '<div style="font-size: 10px; padding: 4px;"></div>';
    const message = poiResults.querySelector('div');
    message.style.color = color;
    message.textContent = text;
  }

  // Strategic Scan Button
  scanBtn.addEventListener('click', async () => {
    const locKey = poiSelect.value;
    scanBtn.textContent = 'SCANNING...';
    scanBtn.disabled = true;

    try {
      // 1. Ensure the satellites layer is enabled so orbits and satellite primitives appear
      if (dataManager && !dataManager.isEnabled('satellites')) {
        try {
          await dataManager.setEnabled('satellites', true, { origin: 'user' });
        } catch (layerErr) {
          console.warn('[ARGUS] Enabling satellites layer warning:', layerErr);
        }
      }

      // 2. Discover live satellites overhead from ARGUS
      const res = await argusClient.discoverStrategicLocation(locKey);
      scanBtn.textContent = 'SCAN';
      scanBtn.disabled = false;

      if (!res || res.success === false) {
        showScanMessage(`Scan failed: ${res?.error || 'ARGUS did not answer.'}`, '#ef4444');
        return;
      }

      // Extract coordinates: discovery endpoint returns location.latitude/longitude
      const lat = res?.location?.latitude ?? res?.coordinates?.[0];
      const lon = res?.location?.longitude ?? res?.coordinates?.[1];

      // 3. Smoothly fly camera to the strategic POI
      if (Number.isFinite(lat) && Number.isFinite(lon) && typeof onFlyToLocation === 'function') {
        onFlyToLocation(lat, lon);
      }

      // 4. Render 3D radar perimeter and overhead satellite markers directly on the Cesium globe
      const cesViewer = viewer || window.__godsEyeView?.viewer;
      let Cesium = window.Cesium || window.__CESIUM__;
      if (!Cesium) {
        try {
          const mod = await import('cesium');
          Cesium = mod.default || mod;
        } catch {}
      }

      const satsFound = res?.satellites || [];
      const norads = res?.norad_ids || satsFound.map((s) => s.norad_id);

      // 4. AIRSPACE ISOLATION: Hide all other global satellites so only this corridor is focused
      const satLayer =
        dataManager?.layers?.get?.('satellites')?.module ||
        dataManager?.getLayer?.('satellites')?.module ||
        dataManager?.getLayer?.('satellites');
      if (norads && norads.length > 0) {
        if (satLayer?.setAirspaceIsolation) {
          satLayer.setAirspaceIsolation(norads);
        } else if (dataManager?.setLayerParams) {
          dataManager.setLayerParams('satellites', { isolatedNorads: norads });
        }
      }

      if (cesViewer?.entities && Cesium?.Cartesian3) {
        // Clear previous scan radar entities
        const toRemove = [];
        cesViewer.entities.values.forEach((ent) => {
          if (ent._argusRadarEntity) toRemove.push(ent);
        });
        toRemove.forEach((ent) => cesViewer.entities.remove(ent));
        clearArgusLabels(ARGUS_OVERHEAD_LABELS);

        if (Number.isFinite(lat) && Number.isFinite(lon)) {
          // Draw glowing radar perimeter on the ground at the strategic location
          cesViewer.entities.add({
            name: `ARGUS Airspace: ${locKey.toUpperCase()}`,
            position: Cesium.Cartesian3.fromDegrees(lon, lat, 0),
            ellipse: {
              semiMajorAxis: 250000.0,
              semiMinorAxis: 250000.0,
              material: Cesium.Color.fromCssColorString('rgba(56, 189, 248, 0.15)'),
              outline: true,
              outlineColor: Cesium.Color.fromCssColorString('rgba(56, 189, 248, 0.85)'),
              outlineWidth: 2,
            },
            _argusRadarEntity: true,
          });

          const primeNid = norads[0];
          // Draw 3D satellite pins & radar acquisition beams for overhead satellites (up to 25)
          const labels = [];
          for (const sat of satsFound.slice(0, 25)) {
            if ([sat.latitude, sat.longitude, sat.altitude_km].every(Number.isFinite)) {
              const altM = sat.altitude_km * 1000;
              const satPos = Cesium.Cartesian3.fromDegrees(sat.longitude, sat.latitude, altM);
              const isPrime = primeNid && sat.norad_id === primeNid;
              labels.push(overheadLabel(sat, satPos, isPrime));
              cesViewer.entities.add({
                name: sat.name || `NORAD ${sat.norad_id}`,
                position: satPos,
                point: {
                  pixelSize: isPrime ? 12 : 9,
                  color: isPrime
                    ? Cesium.Color.fromCssColorString('#facc15')
                    : Cesium.Color.fromCssColorString('#38bdf8'),
                  outlineColor: Cesium.Color.WHITE,
                  outlineWidth: 2,
                  disableDepthTestDistance: Number.POSITIVE_INFINITY,
                },
                polyline: {
                  positions: [
                    Cesium.Cartesian3.fromDegrees(lon, lat, 0),
                    satPos,
                  ],
                  width: isPrime ? 2.5 : 1.5,
                  material: new Cesium.PolylineDashMaterialProperty({
                    color: isPrime
                      ? Cesium.Color.fromCssColorString('rgba(250, 204, 21, 0.75)')
                      : Cesium.Color.fromCssColorString('rgba(56, 189, 248, 0.45)'),
                    dashLength: 16.0,
                  }),
                },
                _argusRadarEntity: true,
              });
            }
          }
          showArgusLabels(ARGUS_OVERHEAD_LABELS, labels);
        }
      }

      if (norads.length === 0) {
        showScanMessage('No satellites detected in overhead corridor.', '#94a3b8');
        return;
      }

      // 5. Populate POI results list with isolation header & satellite entries
      let isAirspaceIsolated = true;
      const isolationBarHtml = `
        <div id="argus-isolation-control" style="display: flex; justify-content: space-between; align-items: center; padding: 4px 6px; margin-bottom: 6px; background: rgba(56, 189, 248, 0.12); border: 1px solid rgba(56, 189, 248, 0.35); border-radius: 4px;">
          <span id="argus-isolation-status" style="color: #38bdf8; font-weight: 700; font-size: 9px; letter-spacing: 0.5px; display: flex; align-items: center; gap: 4px;">
            <span style="display: inline-block; width: 6px; height: 6px; background: #38bdf8; border-radius: 50%; box-shadow: 0 0 6px #38bdf8;"></span>
            AIRSPACE ISOLATED (${norads.length} SATS)
          </span>
          <button type="button" id="argus-isolation-toggle-btn" style="background: rgba(15, 23, 42, 0.85); border: 1px solid #38bdf8; color: #38bdf8; border-radius: 3px; font-size: 9px; padding: 1px 6px; cursor: pointer; font-weight: 600;">
            SHOW ALL
          </button>
        </div>
      `;

      const itemsHtml = norads.slice(0, 8).map((nid, idx) => {
        const satObj = satsFound.find((s) => s.norad_id === nid) || satsFound[idx];
        const displayName = satObj?.name || `NORAD ${nid}`;
        const altStr = satObj?.altitude_km ? `${Math.round(satObj.altitude_km)}km` : '';
        return `
          <div class="argus-poi-item" data-norad="${escapeHtml(nid)}" style="display: flex; justify-content: space-between; align-items: center; padding: 4px 6px; margin: 3px 0; background: rgba(15, 23, 42, 0.7); border-radius: 4px; border: 1px solid rgba(100, 200, 255, 0.15); pointer-events: auto; cursor: pointer;">
            <span style="color: #67e8f9; font-weight: 600; font-size: 10px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; max-width: 130px;" title="${escapeHtml(displayName)}">
              ${escapeHtml(displayName)} ${altStr ? `<small style="color: #94a3b8; font-weight: 400;">(${altStr})</small>` : ''}
            </span>
            <button type="button" class="argus-poi-track-btn" data-norad="${escapeHtml(nid)}" style="background: rgba(56, 189, 248, 0.25); border: 1px solid #38bdf8; color: #38bdf8; border-radius: 3px; font-size: 9px; padding: 2px 8px; cursor: pointer; font-weight: 600; pointer-events: auto;">TRACK</button>
          </div>
        `;
      }).join('');

      poiResults.style.display = 'block';
      poiResults.innerHTML = isolationBarHtml + itemsHtml;

      // Wire isolation toggle button
      const isolationToggleBtn = poiResults.querySelector('#argus-isolation-toggle-btn');
      const isolationStatus = poiResults.querySelector('#argus-isolation-status');
      if (isolationToggleBtn && isolationStatus) {
        isolationToggleBtn.addEventListener('click', (e) => {
          e.stopPropagation();
          isAirspaceIsolated = !isAirspaceIsolated;
          if (isAirspaceIsolated) {
            if (satLayer?.setAirspaceIsolation) {
              satLayer.setAirspaceIsolation(norads);
            } else if (dataManager?.setLayerParams) {
              dataManager.setLayerParams('satellites', { isolatedNorads: norads });
            }
            isolationStatus.innerHTML = `
              <span style="display: inline-block; width: 6px; height: 6px; background: #38bdf8; border-radius: 50%; box-shadow: 0 0 6px #38bdf8;"></span>
              AIRSPACE ISOLATED (${norads.length} SATS)
            `;
            isolationStatus.style.color = '#38bdf8';
            isolationToggleBtn.textContent = 'SHOW ALL';
            isolationToggleBtn.style.color = '#38bdf8';
            isolationToggleBtn.style.borderColor = '#38bdf8';
          } else {
            if (satLayer?.setAirspaceIsolation) {
              satLayer.setAirspaceIsolation(null);
            } else if (dataManager?.setLayerParams) {
              dataManager.setLayerParams('satellites', { isolatedNorads: null });
            }
            isolationStatus.innerHTML = `
              <span style="display: inline-block; width: 6px; height: 6px; background: #a78bfa; border-radius: 50%; box-shadow: 0 0 6px #a78bfa;"></span>
              GLOBAL SKY (ALL SATS)
            `;
            isolationStatus.style.color = '#a78bfa';
            isolationToggleBtn.textContent = 'ISOLATE';
            isolationToggleBtn.style.color = '#a78bfa';
            isolationToggleBtn.style.borderColor = '#a78bfa';
          }
        });
      }

      // Wire track button clicks in scan results
      poiResults.querySelectorAll('.argus-poi-track-btn').forEach((btn) => {
        btn.addEventListener('click', (e) => {
          e.stopPropagation();
          const nid = Number(btn.dataset.norad);
          if (searchInput) searchInput.value = nid;
          loadSatellite(nid);
          onTrackSatellite(nid);
        });
      });

      // Also allow clicking row
      poiResults.querySelectorAll('.argus-poi-item').forEach((item) => {
        item.addEventListener('click', () => {
          const nid = Number(item.dataset.norad);
          if (searchInput) searchInput.value = nid;
          loadSatellite(nid);
          onTrackSatellite(nid);
        });
      });

      // 6. Automatically track the prime overhead satellite on the 3D globe!
      const primeNorad = norads[0];
      if (primeNorad) {
        if (searchInput) searchInput.value = primeNorad;
        loadSatellite(primeNorad);
        onTrackSatellite(primeNorad);
      }

    } catch (err) {
      console.error('[ARGUS] Scan failed:', err);
      showScanMessage(`Scan failed: ${err.message}`, '#ef4444');
      scanBtn.textContent = 'SCAN';
      scanBtn.disabled = false;
    }
  });

  // Report Generation Button
  reportBtn.addEventListener('click', async () => {
    if (isGeneratingReport) return;
    isGeneratingReport = true;
    reportBtn.innerHTML = '<span>WRITING AI BRIEFING...</span>';
    reportBody.style.display = 'block';
    reportBody.textContent = 'Collecting the data, calculating the position, and asking a language model for the text. Its numbers are checked before you see them...';

    const askedId = activeSatelliteId;
    const { report, error } = await argusClient.getReport(askedId);
    isGeneratingReport = false;
    reportBtn.innerHTML = '<span>GENERATE AI BRIEFING</span>';

    // The report belongs to the satellite it was asked for, not to one chosen since
    if (destroyed || askedId !== activeSatelliteId) return;
    reportBody.textContent = report || `No report: ${error}`;
  });

  // Global listener for satellite tracking events
  const onTrackHandler = (e) => {
    const noradId = e.detail?.noradId || e.detail?.id;
    if (noradId) {
      loadSatellite(noradId);
      // Ensure argus panel is expanded
      const panel = doc.getElementById('argus-panel');
      if (panel && panel.classList.contains('collapsed')) {
        panel.classList.remove('collapsed');
      }
    }
  };
  window.addEventListener('gev:satellite-tracked', onTrackHandler);
  window.addEventListener('argus:satellite-selected', onTrackHandler);

  return {
    updateTarget,
    loadSatellite,
    destroy() {
      destroyed = true;
      clearInterval(weatherInterval);
      clearInterval(positionInterval);
      window.removeEventListener('gev:satellite-tracked', onTrackHandler);
      window.removeEventListener('argus:satellite-selected', onTrackHandler);
    },
  };
}
