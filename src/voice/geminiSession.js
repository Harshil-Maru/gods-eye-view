import * as Cesium from 'cesium';
import { argusClient } from '../services/argusClient.js';

const AIRPORT_COORDINATES = {
  delhi: { name: 'New Delhi (DEL)', iata: 'DEL', lat: 28.5562, lon: 77.1000 },
  del: { name: 'New Delhi (DEL)', iata: 'DEL', lat: 28.5562, lon: 77.1000 },
  'new delhi': { name: 'New Delhi (DEL)', iata: 'DEL', lat: 28.5562, lon: 77.1000 },
  ahmedabad: { name: 'Ahmedabad (AMD)', iata: 'AMD', lat: 23.0734, lon: 72.6347 },
  amd: { name: 'Ahmedabad (AMD)', iata: 'AMD', lat: 23.0734, lon: 72.6347 },
  mumbai: { name: 'Mumbai (BOM)', iata: 'BOM', lat: 19.0896, lon: 72.8777 },
  bom: { name: 'Mumbai (BOM)', iata: 'BOM', lat: 19.0896, lon: 72.8777 },
  bangalore: { name: 'Bangalore (BLR)', iata: 'BLR', lat: 13.1986, lon: 77.7066 },
  bengaluru: { name: 'Bangalore (BLR)', iata: 'BLR', lat: 13.1986, lon: 77.7066 },
  blr: { name: 'Bangalore (BLR)', iata: 'BLR', lat: 13.1986, lon: 77.7066 },
  hyderabad: { name: 'Hyderabad (HYD)', iata: 'HYD', lat: 17.2403, lon: 78.4294 },
  hyd: { name: 'Hyderabad (HYD)', iata: 'HYD', lat: 17.2403, lon: 78.4294 },
  kolkata: { name: 'Kolkata (CCU)', iata: 'CCU', lat: 22.6547, lon: 88.4467 },
  ccu: { name: 'Kolkata (CCU)', iata: 'CCU', lat: 22.6547, lon: 88.4467 },
  chennai: { name: 'Chennai (MAA)', iata: 'MAA', lat: 12.9941, lon: 80.1693 },
  maa: { name: 'Chennai (MAA)', iata: 'MAA', lat: 12.9941, lon: 80.1693 },
  pune: { name: 'Pune (PNQ)', iata: 'PNQ', lat: 18.5822, lon: 73.9197 },
  pnq: { name: 'Pune (PNQ)', iata: 'PNQ', lat: 18.5822, lon: 73.9197 },
  jaipur: { name: 'Jaipur (JAI)', iata: 'JAI', lat: 26.8242, lon: 75.8122 },
  jai: { name: 'Jaipur (JAI)', iata: 'JAI', lat: 26.8242, lon: 75.8122 },
  goa: { name: 'Goa (GOI)', iata: 'GOI', lat: 15.3808, lon: 73.8314 },
  goi: { name: 'Goa (GOI)', iata: 'GOI', lat: 15.3808, lon: 73.8314 },
  srinagar: { name: 'Srinagar (SXR)', iata: 'SXR', lat: 33.9871, lon: 74.7742 },
  sxr: { name: 'Srinagar (SXR)', iata: 'SXR', lat: 33.9871, lon: 74.7742 },
  leh: { name: 'Leh (IXL)', iata: 'IXL', lat: 34.1359, lon: 77.5465 },
  ixl: { name: 'Leh (IXL)', iata: 'IXL', lat: 34.1359, lon: 77.5465 },
  dubai: { name: 'Dubai (DXB)', iata: 'DXB', lat: 25.2532, lon: 55.3644 },
  dxb: { name: 'Dubai (DXB)', iata: 'DXB', lat: 25.2532, lon: 55.3644 },
  london: { name: 'London Heathrow (LHR)', iata: 'LHR', lat: 51.4700, lon: -0.4543 },
  lhr: { name: 'London Heathrow (LHR)', iata: 'LHR', lat: 51.4700, lon: -0.4543 },
  newyork: { name: 'New York JFK (JFK)', iata: 'JFK', lat: 40.6413, lon: -73.7781 },
  jfk: { name: 'New York JFK (JFK)', iata: 'JFK', lat: 40.6413, lon: -73.7781 },
};

function interpolateGreatCirclePoints(lon1, lat1, lon2, lat2, numPoints = 25, cruiseAltM = 10668) {
  const toRad = Math.PI / 180;
  const toDeg = 180 / Math.PI;
  const phi1 = lat1 * toRad, lam1 = lon1 * toRad;
  const phi2 = lat2 * toRad, lam2 = lon2 * toRad;

  const v1 = [Math.cos(phi1) * Math.cos(lam1), Math.cos(phi1) * Math.sin(lam1), Math.sin(phi1)];
  const v2 = [Math.cos(phi2) * Math.cos(lam2), Math.cos(phi2) * Math.sin(lam2), Math.sin(phi2)];

  const dot = Math.max(-1, Math.min(1, v1[0]*v2[0] + v1[1]*v2[1] + v1[2]*v2[2]));
  const omega = Math.acos(dot);

  const airwayPositions = [];
  const groundPositions = [];

  for (let i = 0; i <= numPoints; i++) {
    const f = i / numPoints;
    let x, y, z;
    if (Math.sin(omega) === 0) {
      x = v1[0]; y = v1[1]; z = v1[2];
    } else {
      const a = Math.sin((1 - f) * omega) / Math.sin(omega);
      const b = Math.sin(f * omega) / Math.sin(omega);
      x = a * v1[0] + b * v2[0];
      y = a * v1[1] + b * v2[1];
      z = a * v1[2] + b * v2[2];
    }

    const lat = Math.atan2(z, Math.sqrt(x*x + y*y)) * toDeg;
    const lon = Math.atan2(y, x) * toDeg;

    // Flight profile: climb, cruise at FL350, descent
    const altProfile = Math.sin(f * Math.PI);
    const altM = Math.min(cruiseAltM, cruiseAltM * altProfile * 1.6);

    airwayPositions.push(Cesium.Cartesian3.fromDegrees(lon, lat, altM));
    groundPositions.push(Cesium.Cartesian3.fromDegrees(lon, lat, 0));
  }

  return { airwayPositions, groundPositions };
}

export function createGeminiVoiceSession({
  emit,
  runAction,
  ui = {},
  dataManager = null,
  viewer = null,
  runner = null,
  ...options
}) {
  let active = false;
  let recognition = null;
  let currentTranscript = '';
  let spaceKeyHeld = false;
  let isThinking = false;

  function getDataManager() {
    return dataManager || window.__godsEyeView?.dataManager || null;
  }
  function getViewer() {
    return viewer || window.__godsEyeView?.viewer || null;
  }
  function getRunner() {
    return runner || options.runner || window.__gevVoiceCommands?.runner || window.__godsEyeView?.voiceCommands?.runner || null;
  }

  function syncLayerSwitchUI(layerId, isEnabled) {
    try {
      const row = document.querySelector(`#data-toggles [data-layer-id="${CSS.escape(layerId)}"]`);
      if (row) {
        const checkbox = row.querySelector('input[type="checkbox"]');
        if (checkbox && checkbox.checked !== isEnabled) {
          checkbox.checked = isEnabled;
          checkbox.dispatchEvent(new Event('change', { bubbles: true }));
        }
        row.scrollIntoView({ block: 'center', behavior: 'smooth' });
        row.classList.remove('gev-voice-focus');
        void row.offsetWidth;
        row.classList.add('gev-voice-focus');
        setTimeout(() => row.classList.remove('gev-voice-focus'), 3000);
      }
      const genericToggle = document.querySelector(`[data-layer-id="${CSS.escape(layerId)}"]`) ||
                            document.querySelector(`input[name="${CSS.escape(layerId)}"]`) ||
                            document.getElementById(`layer-${layerId}`);
      if (genericToggle && 'checked' in genericToggle && genericToggle.checked !== isEnabled) {
        genericToggle.checked = isEnabled;
        genericToggle.dispatchEvent(new Event('change', { bubbles: true }));
      }
    } catch {}
  }

  async function executeAction(name, args = {}) {
    console.log('[GeminiVoice] Executing action:', name, args);
    const activeRunner = getRunner();
    let result = null;
    let err = null;

    if (typeof activeRunner === 'function') {
      try {
        result = await activeRunner(name, args);
        console.log(`[GeminiVoice] Direct activeRunner succeeded for "${name}":`, result);
        return result;
      } catch (e) {
        err = e;
        console.warn(`[GeminiVoice] Direct activeRunner error for "${name}":`, e);
      }
    }

    if (!result && typeof runAction === 'function') {
      try {
        result = await runAction(name, args);
        return result;
      } catch (e) {
        if (!err) err = e;
        console.warn(`[GeminiVoice] runAction fallback error for "${name}":`, e);
      }
    }

    if (err) console.warn(`[GeminiVoice] Action execution note for "${name}":`, err);
    return result;
  }

  const SpeechRecognition =
    typeof window !== 'undefined'
      ? window.SpeechRecognition || window.webkitSpeechRecognition
      : null;

  // Initialize Speech Recognition if supported
  if (SpeechRecognition) {
    recognition = new SpeechRecognition();
    recognition.continuous = false;
    recognition.interimResults = true;
    recognition.lang = 'en-US';

    recognition.onstart = () => {
      active = true;
      currentTranscript = '';
      emit({
        type: 'state',
        state: 'listening',
        detail: 'Listening to your voice...',
      });
    };

    recognition.onresult = (event) => {
      let interim = '';
      for (let i = event.resultIndex; i < event.results.length; i++) {
        const item = event.results[i];
        if (item.isFinal) {
          currentTranscript += item[0].transcript;
        } else {
          interim += item[0].transcript;
        }
      }
      const liveText = currentTranscript || interim;
      if (liveText) {
        emit({
          type: 'transcript',
          role: 'user',
          text: liveText,
        });
      }
    };

    recognition.onerror = (event) => {
      active = false;
      if (event.error === 'not-allowed') {
        emit({
          type: 'state',
          state: 'error',
          detail: 'Microphone permission denied.',
        });
      } else if (event.error === 'no-speech') {
        emit({
          type: 'state',
          state: 'idle',
          detail: 'No speech detected.',
        });
      } else {
        emit({
          type: 'state',
          state: 'idle',
          detail: `Voice idle (${event.error})`,
        });
      }
    };

    recognition.onend = () => {
      active = false;
      const textToProcess = currentTranscript.trim();
      if (textToProcess) {
        void handleUserCommand(textToProcess);
      } else if (!isThinking) {
        emit({ type: 'state', state: 'idle', detail: 'Voice standby' });
      }
    };
  }

  /**
   * Send user transcript to the Google Gemini backend copilot endpoint.
   */
  async function handleUserCommand(promptText) {
    if (!promptText || isThinking) return;
    isThinking = true;

    emit({
      type: 'state',
      state: 'speaking',
      detail: 'Gemini processing...',
    });

    try {
      const res = await fetch('/api/voice/gemini', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ prompt: promptText }),
      });

      const data = await res.json();
      isThinking = false;

      if (!res.ok || !data.ok) {
        const errorMsg = data.speech || data.error || 'Gemini processing failed.';
        emit({
          type: 'transcript',
          role: 'assistant',
          text: errorMsg,
        });
        speakText(errorMsg);
        return;
      }

      function trackAndDisplaySat(noradId, name = '') {
        if (!noradId) return;
        const mgr = getDataManager();
        const satLayer =
          mgr?.layers?.get?.('satellites')?.module ||
          mgr?.getLayer?.('satellites')?.module ||
          mgr?.getLayer?.('satellites');
        if (satLayer && typeof satLayer.trackSatellite === 'function') {
          satLayer.trackSatellite(noradId);
        } else if (satLayer && typeof satLayer.trackById === 'function') {
          satLayer.trackById(noradId);
        } else {
          executeAction('track_entity', { entityId: noradId, query: String(noradId), layerId: 'satellites' });
        }

        window.dispatchEvent(
          new CustomEvent('gev:satellite-tracked', {
            detail: { noradId, id: noradId },
          }),
        );
        window.dispatchEvent(
          new CustomEvent('argus:satellite-selected', {
            detail: { noradId, name },
          }),
        );

        const searchInput = document.getElementById('argus-search-input');
        const searchBtn = document.getElementById('argus-search-btn');
        if (searchInput) {
          searchInput.value = noradId;
        }
        if (searchBtn) {
          searchBtn.click();
        }
      }

      // Safety net: detect explicit Starlink or ISS commands if Gemini returned null action
      const lowerPrompt = promptText.toLowerCase();
      if (!data.action) {
        if (lowerPrompt.includes('starlink') && (lowerPrompt.includes('display') || lowerPrompt.includes('show') || lowerPrompt.includes('all') || lowerPrompt.includes('orbit'))) {
          data.action = 'set_satellite_catalog';
          data.args = { catalog: 'dense', constellation: 'starlink' };
        } else if (lowerPrompt.includes('iss') || lowerPrompt.includes('space station')) {
          data.action = 'track_entity';
          data.args = { entityId: '25544', query: '25544', layerId: 'satellites', name: 'ISS', requestLocation: true };
        } else if (
          (lowerPrompt.includes('delhi') && lowerPrompt.includes('ahmedabad')) ||
          (lowerPrompt.includes('flight') && (lowerPrompt.includes('from') || lowerPrompt.includes('to')))
        ) {
          data.action = 'mark_flight_route';
          data.args = { origin: 'Delhi', destination: 'Ahmedabad' };
        } else if (
          lowerPrompt.includes('active fire') ||
          lowerPrompt.includes('active fires') ||
          (lowerPrompt.includes('fire') && (lowerPrompt.includes('globe') || lowerPrompt.includes('world') || lowerPrompt.includes('show')))
        ) {
          data.action = 'show_active_fires';
          data.args = { scope: 'global' };
        } else if (
          lowerPrompt.includes('layer') &&
          (lowerPrompt.includes('start') || lowerPrompt.includes('enable') || lowerPrompt.includes('turn on') || lowerPrompt.includes('stop') || lowerPrompt.includes('disable') || lowerPrompt.includes('turn off'))
        ) {
          const isOff = lowerPrompt.includes('stop') || lowerPrompt.includes('disable') || lowerPrompt.includes('turn off');
          let target = 'flights';
          if (lowerPrompt.includes('sat')) target = 'satellites';
          else if (lowerPrompt.includes('fire') || lowerPrompt.includes('firm')) target = 'local-firms';
          else if (lowerPrompt.includes('weather') || lowerPrompt.includes('radar')) target = 'weather-radar';
          else if (lowerPrompt.includes('ship') || lowerPrompt.includes('vessel') || lowerPrompt.includes('ais')) target = 'ais-live-vessels';
          else if (lowerPrompt.includes('quake') || lowerPrompt.includes('seismic')) target = 'earthquakes';
          data.action = 'set_layer_visibility';
          data.args = { layerId: target, enabled: !isOff, visible: !isOff };
        }
      }

      // Execute action if determined by Gemini
      let actionCallId = null;
      if (data.action) {
        actionCallId = 'argus-call-' + Date.now();
        emit({
          type: 'action-call',
          callId: actionCallId,
          name: data.action,
          arguments: data.args || {},
          args: data.args || {},
        });

        let actionResult = null;
        try {
          if (data.action === 'argus_scan') {
            const rawLoc = String(data.args?.location || 'delhi').toLowerCase().trim();

            // 1. Normalize strategic location key & display name
            let locKey = 'delhi';
            let locQuery = 'New Delhi';
            if (rawLoc.includes('delhi')) {
              locKey = 'delhi';
              locQuery = 'New Delhi';
            } else if (rawLoc.includes('ladakh') || rawLoc.includes('leh')) {
              locKey = 'ladakh';
              locQuery = 'Ladakh';
            } else if (rawLoc.includes('siachen')) {
              locKey = 'siachen';
              locQuery = 'Siachen Glacier';
            } else if (rawLoc.includes('loc') || rawLoc.includes('kashmir') || rawLoc.includes('srinagar')) {
              locKey = 'loc';
              locQuery = 'Srinagar';
            } else if (rawLoc.includes('mumbai') || rawLoc.includes('bombay')) {
              locKey = 'mumbai';
              locQuery = 'Mumbai';
            } else if (rawLoc.includes('andaman') || rawLoc.includes('malacca')) {
              locKey = 'andaman';
              locQuery = 'Port Blair';
            } else if (rawLoc.includes('vizag') || rawLoc.includes('visakhapatnam')) {
              locKey = 'vizag';
              locQuery = 'Visakhapatnam';
            } else if (rawLoc.includes('ocean') || rawLoc.includes('ior')) {
              locKey = 'indian_ocean';
              locQuery = 'Indian Ocean';
            } else {
              locKey = rawLoc;
              locQuery = data.args?.location || rawLoc;
            }

            // 2. Ensure satellites layer is active and visible
            try {
              const mgr = getDataManager();
              if (mgr?.setEnabled) {
                await mgr.setEnabled('satellites', true, { origin: 'voice' });
              } else {
                await executeAction('set_layer_visibility', { layerId: 'satellites', visible: true, enabled: true });
              }
            } catch (layerErr) {
              console.warn('[GeminiVoice] Failed to enable satellites layer:', layerErr);
            }

            // 3. Fly the camera to the theater/city at high altitude to frame the airspace
            try {
              actionResult = await executeAction('fly_to_location', { query: locQuery, rangeM: 1800000 });
            } catch (flyErr) {
              console.warn('[GeminiVoice] Flight navigation warning:', flyErr);
            }

            // 4. Query ARGUS for live overhead satellites passing over this location
            let scanRes = null;
            try {
              scanRes = await argusClient.discoverStrategicLocation(locKey);
            } catch (scanErr) {
              console.warn('[GeminiVoice] ARGUS discovery failed:', scanErr);
            }

            // Fallback to coordinates from fly_to_location if strategic scan has no satellites
            if (!scanRes?.satellites || scanRes.satellites.length === 0) {
              const flyLat = actionResult?.latitude;
              const flyLon = actionResult?.longitude;
              if (Number.isFinite(flyLat) && Number.isFinite(flyLon)) {
                try {
                  scanRes = await argusClient.discoverOverhead(flyLat, flyLon);
                } catch (coordErr) {
                  console.warn('[GeminiVoice] Coordinate discovery fallback error:', coordErr);
                }
              }
            }

            // 5. Expand & update the ARGUS Panel UI in the right rail
            const poiSelect = document.getElementById('argus-poi-select');
            const poiResults = document.getElementById('argus-poi-results');
            const argusPanel = document.getElementById('argus-panel');
            if (argusPanel && argusPanel.classList.contains('collapsed')) {
              argusPanel.querySelector('[data-collapse-target="argus-panel"]')?.click();
            }
            if (poiSelect) {
              poiSelect.value = locKey;
            }

            const satsFound = scanRes?.satellites || [];
            const count = scanRes?.total_found || satsFound.length;
            const noradList = satsFound.map((s) => s.norad_id);

            // Isolate airspace so only scanned satellites are shown on globe
            const mgr = getDataManager();
            const satLayer =
              mgr?.layers?.get?.('satellites')?.module ||
              mgr?.getLayer?.('satellites')?.module ||
              mgr?.getLayer?.('satellites');
            if (noradList.length > 0) {
              if (satLayer?.setAirspaceIsolation) {
                satLayer.setAirspaceIsolation(noradList);
              } else if (mgr?.setLayerParams) {
                mgr.setLayerParams('satellites', { isolatedNorads: noradList });
              }
            }

            if (poiResults && satsFound.length > 0) {
              let isAirspaceIsolated = true;
              const isolationBarHtml = `
                <div id="argus-voice-isolation-control" style="display: flex; justify-content: space-between; align-items: center; padding: 4px 6px; margin-bottom: 6px; background: rgba(56, 189, 248, 0.12); border: 1px solid rgba(56, 189, 248, 0.35); border-radius: 4px;">
                  <span id="argus-voice-isolation-status" style="color: #38bdf8; font-weight: 700; font-size: 9px; letter-spacing: 0.5px; display: flex; align-items: center; gap: 4px;">
                    <span style="display: inline-block; width: 6px; height: 6px; background: #38bdf8; border-radius: 50%; box-shadow: 0 0 6px #38bdf8;"></span>
                    AIRSPACE ISOLATED (${noradList.length} SATS)
                  </span>
                  <button type="button" id="argus-voice-isolation-toggle-btn" style="background: rgba(15, 23, 42, 0.85); border: 1px solid #38bdf8; color: #38bdf8; border-radius: 3px; font-size: 9px; padding: 1px 6px; cursor: pointer; font-weight: 600;">
                    SHOW ALL
                  </button>
                </div>
              `;

              const itemsHtml = satsFound.slice(0, 8).map((sat) => `
                <div class="argus-poi-item" data-norad="${sat.norad_id}" style="display: flex; justify-content: space-between; align-items: center; padding: 4px 6px; margin: 3px 0; background: rgba(15, 23, 42, 0.7); border-radius: 4px; border: 1px solid rgba(100, 200, 255, 0.15); pointer-events: auto;">
                  <span style="color: #67e8f9; font-weight: 600;">${sat.name || 'NORAD ' + sat.norad_id}</span>
                  <button type="button" class="argus-poi-track-btn" data-norad="${sat.norad_id}" style="background: rgba(56, 189, 248, 0.25); border: 1px solid #38bdf8; color: #38bdf8; border-radius: 3px; font-size: 9px; padding: 2px 8px; cursor: pointer; font-weight: 600; pointer-events: auto;">TRACK</button>
                </div>
              `).join('');

              poiResults.style.display = 'block';
              poiResults.innerHTML = isolationBarHtml + itemsHtml;

              const voiceToggleBtn = poiResults.querySelector('#argus-voice-isolation-toggle-btn');
              const voiceStatus = poiResults.querySelector('#argus-voice-isolation-status');
              if (voiceToggleBtn && voiceStatus) {
                voiceToggleBtn.addEventListener('click', (e) => {
                  e.stopPropagation();
                  isAirspaceIsolated = !isAirspaceIsolated;
                  if (isAirspaceIsolated) {
                    if (satLayer?.setAirspaceIsolation) satLayer.setAirspaceIsolation(noradList);
                    else if (mgr?.setLayerParams) mgr.setLayerParams('satellites', { isolatedNorads: noradList });
                    voiceStatus.innerHTML = `
                      <span style="display: inline-block; width: 6px; height: 6px; background: #38bdf8; border-radius: 50%; box-shadow: 0 0 6px #38bdf8;"></span>
                      AIRSPACE ISOLATED (${noradList.length} SATS)
                    `;
                    voiceStatus.style.color = '#38bdf8';
                    voiceToggleBtn.textContent = 'SHOW ALL';
                    voiceToggleBtn.style.color = '#38bdf8';
                  } else {
                    if (satLayer?.setAirspaceIsolation) satLayer.setAirspaceIsolation(null);
                    else if (mgr?.setLayerParams) mgr.setLayerParams('satellites', { isolatedNorads: null });
                    voiceStatus.innerHTML = `
                      <span style="display: inline-block; width: 6px; height: 6px; background: #a78bfa; border-radius: 50%; box-shadow: 0 0 6px #a78bfa;"></span>
                      GLOBAL SKY (ALL SATS)
                    `;
                    voiceStatus.style.color = '#a78bfa';
                    voiceToggleBtn.textContent = 'ISOLATE';
                    voiceToggleBtn.style.color = '#a78bfa';
                  }
                });
              }

              poiResults.querySelectorAll('.argus-poi-track-btn').forEach((btn) => {
                btn.addEventListener('click', (e) => {
                  e.stopPropagation();
                  const nid = Number(btn.dataset.norad);
                  trackAndDisplaySat(nid);
                });
              });
            }

            // 6. Visually flag overhead satellites & draw radar perimeter on the 3D globe
            const cesViewer = getViewer();
            const primeSat = satsFound[0] || (scanRes?.norad_ids?.[0] ? { norad_id: scanRes.norad_ids[0] } : null);

            if (cesViewer?.entities && Cesium?.Cartesian3) {
              // Remove old argus overhead radar entities
              const toRemove = [];
              cesViewer.entities.values.forEach((ent) => {
                if (ent._argusRadarEntity) toRemove.push(ent);
              });
              toRemove.forEach((ent) => cesViewer.entities.remove(ent));

              const centerLat = scanRes?.location?.latitude ?? (satsFound[0]?.latitude ?? 28.6139);
              const centerLon = scanRes?.location?.longitude ?? (satsFound[0]?.longitude ?? 77.2090);

              // Add glowing radar scanning perimeter on the ground
              cesViewer.entities.add({
                name: `ARGUS Airspace: ${locQuery}`,
                position: Cesium.Cartesian3.fromDegrees(centerLon, centerLat, 0),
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

              // Add visual flags/pins in space for top overhead satellites (up to 25)
              const topSats = satsFound.slice(0, 25);
              for (const sat of topSats) {
                if (Number.isFinite(sat.latitude) && Number.isFinite(sat.longitude)) {
                  const satAltM = (sat.altitude_km || 500) * 1000;
                  const satPos = Cesium.Cartesian3.fromDegrees(sat.longitude, sat.latitude, satAltM);
                  const isPrime = primeSat && sat.norad_id === primeSat.norad_id;
                  cesViewer.entities.add({
                    name: `Overhead: ${sat.name || sat.norad_id}`,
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
                    label: {
                      text: `🛰️ ${sat.name || 'SAT-' + sat.norad_id} [${Math.round(sat.altitude_km || 500)}km]`,
                      font: isPrime ? 'bold 12px monospace' : '10px monospace',
                      fillColor: isPrime
                        ? Cesium.Color.fromCssColorString('#fde047')
                        : Cesium.Color.fromCssColorString('#67e8f9'),
                      outlineColor: Cesium.Color.BLACK,
                      outlineWidth: 3,
                      style: Cesium.LabelStyle.FILL_AND_OUTLINE,
                      verticalOrigin: Cesium.VerticalOrigin.BOTTOM,
                      pixelOffset: new Cesium.Cartesian2(0, -10),
                      disableDepthTestDistance: Number.POSITIVE_INFINITY,
                    },
                    polyline: {
                      positions: [
                        Cesium.Cartesian3.fromDegrees(centerLon, centerLat, 0),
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
            }

            // 7. Track the prime / top overhead satellite on the 3D globe!
            if (primeSat && primeSat.norad_id) {
              const primeNorad = primeSat.norad_id;
              trackAndDisplaySat(primeNorad, primeSat.name);

              const primeName = primeSat.name || `NORAD ${primeNorad}`;
              const primeAlt = Math.round(primeSat.altitude_km || 500);
              data.speech = `Airspace scan for ${locQuery}: flagged ${count} satellites overhead. Locking tracking on ${primeName} at ${primeAlt} kilometers.`;
            } else {
              data.speech = `Scanned ${locQuery} airspace. No active satellites currently in direct overhead corridor.`;
            }
          } else if (data.action === 'set_satellite_catalog' || data.action === 'show_constellation') {
            const targetCatalog = data.args?.catalog || 'dense';

            // 1. Ensure satellites layer is active and visible
            const mgr = getDataManager();
            try {
              if (mgr?.setEnabled) {
                await mgr.setEnabled('satellites', true, { origin: 'voice' });
              } else {
                await executeAction('set_layer_visibility', { layerId: 'satellites', visible: true, enabled: true });
              }
            } catch (layerErr) {
              console.warn('[GeminiVoice] Failed to enable satellites layer:', layerErr);
            }

            const satLayer =
              mgr?.layers?.get?.('satellites')?.module ||
              mgr?.getLayer?.('satellites')?.module ||
              mgr?.getLayer?.('satellites');

            // 2. Clear airspace isolation so full global constellation is rendered
            if (satLayer?.setAirspaceIsolation) {
              satLayer.setAirspaceIsolation(null);
            }
            if (mgr?.setLayerParams) {
              mgr.setLayerParams('satellites', { isolatedNorads: null });
            }

            // Remove any previous airspace radar entities from Cesium scene
            const cesViewer = getViewer();
            if (cesViewer?.entities) {
              const toRemove = [];
              cesViewer.entities.values.forEach((ent) => {
                if (ent._argusRadarEntity) toRemove.push(ent);
              });
              toRemove.forEach((ent) => cesViewer.entities.remove(ent));
            }

            // Update UI isolation status indicator if present
            const voiceStatus = document.getElementById('argus-voice-isolation-status');
            const voiceToggleBtn = document.getElementById('argus-voice-isolation-toggle-btn');
            if (voiceStatus && voiceToggleBtn) {
              voiceStatus.innerHTML = `
                <span style="display: inline-block; width: 6px; height: 6px; background: #a78bfa; border-radius: 50%; box-shadow: 0 0 6px #a78bfa;"></span>
                GLOBAL SKY (ALL SATS)
              `;
              voiceStatus.style.color = '#a78bfa';
              voiceToggleBtn.textContent = 'ISOLATE';
              voiceToggleBtn.style.color = '#a78bfa';
            }

            // 3. Switch satellite catalog to dense (loads Starlink shell points)
            if (mgr?.setLayerParams) {
              mgr.setLayerParams('satellites', {
                catalog: targetCatalog,
                showPoints: true,
              }, { origin: 'user' });
            } else if (satLayer?.setParams) {
              satLayer.setParams({
                catalog: targetCatalog,
                showPoints: true,
              }, { origin: 'user' });
            }

            // 4. Zoom out to globe view to frame the global constellation encircling Earth
            try {
              actionResult = await executeAction('zoom_to_globe', {});
            } catch (zErr) {
              console.warn('[GeminiVoice] zoom_to_globe fallback:', zErr);
            }

            data.speech = targetCatalog === 'dense'
              ? 'Displaying all Starlink satellites in dense orbital shell across the globe.'
              : 'Switched satellites layer to core catalog.';
          } else if (data.action === 'track_entity') {
            const rawEntityId = data.args?.entityId || data.args?.query || '';
            const isIss = String(rawEntityId).toLowerCase().includes('iss') ||
                          String(rawEntityId) === '25544' ||
                          String(promptText).toLowerCase().includes('iss') ||
                          String(promptText).toLowerCase().includes('space station');
            const noradId = isIss ? 25544 : (Number(rawEntityId) || null);
            const queryVal = isIss ? '25544' : String(rawEntityId || data.args?.query || '');

            const mgr = getDataManager();
            const cesViewer = getViewer();

            // Ensure satellites layer is active and visible
            const isSatLayer = (data.args?.layerId === 'satellites') || !!noradId || isIss;
            if (isSatLayer) {
              try {
                if (mgr?.setEnabled) {
                  await mgr.setEnabled('satellites', true, { origin: 'voice' });
                }
              } catch (err) {
                console.warn('[GeminiVoice] Failed to enable satellites layer in mgr:', err);
              }
              try {
                await executeAction('set_layer_visibility', { layerId: 'satellites', visible: true, enabled: true });
              } catch {}
              syncLayerSwitchUI('satellites', true);
            }

            const satLayer =
              mgr?.layers?.get?.('satellites')?.module ||
              mgr?.getLayer?.('satellites')?.module ||
              mgr?.getLayer?.('satellites');

            // Clear airspace isolation so the satellite is not hidden by a prior city scan
            if (noradId && satLayer?.setAirspaceIsolation) {
              satLayer.setAirspaceIsolation(null);
            }

            // Lock camera and track on 3D globe & trigger ARGUS panel
            if (noradId) {
              trackAndDisplaySat(noradId, isIss ? 'ISS (ZARYA)' : '');
            }

            const tele = data.args?.telemetry;
            if (tele && Number.isFinite(tele.latitude) && Number.isFinite(tele.longitude)) {
              if (cesViewer?.camera && Cesium?.Cartesian3) {
                cesViewer.camera.flyTo({
                  destination: Cesium.Cartesian3.fromDegrees(
                    tele.longitude,
                    tele.latitude,
                    Math.max(1200000, ((tele.altitudeKm || 420) + 1200) * 1000)
                  ),
                  duration: 2.2,
                });
              }
            }

            // Execute standard action runner
            try {
              actionResult = await executeAction('track_entity', {
                ...data.args,
                query: queryVal,
                entityId: noradId || queryVal,
                layerId: isSatLayer ? 'satellites' : data.args?.layerId,
              });
            } catch (trackErr) {
              console.warn('[GeminiVoice] executeAction track_entity notice:', trackErr);
            }

            // If user asked for location or queried ISS, obtain real-time coordinates
            if (noradId) {
              let satPos = null;
              if (satLayer && typeof satLayer.findByQuery === 'function') {
                satPos = satLayer.findByQuery(noradId);
              }

              const lat = Number.isFinite(satPos?.latitude) ? satPos.latitude : tele?.latitude;
              const lon = Number.isFinite(satPos?.longitude) ? satPos.longitude : tele?.longitude;
              const altKm = Number.isFinite(satPos?.altitudeM)
                ? Math.round(satPos.altitudeM / 1000)
                : (Number.isFinite(tele?.altitudeKm) ? Math.round(tele.altitudeKm) : null);
              const speed = satPos?.speedKmS
                ? `${satPos.speedKmS.toFixed(2)} km/s`
                : (tele?.velocityKmS ? `${tele.velocityKmS.toFixed(2)} km/s` : null);

              if (Number.isFinite(lat) && Number.isFinite(lon) && Number.isFinite(altKm)) {
                const latDir = lat >= 0 ? 'North' : 'South';
                const lonDir = lon >= 0 ? 'East' : 'West';
                const nameStr = isIss ? 'The International Space Station' : (satPos?.name || data.args?.name || `Satellite ${noradId}`);
                const speedPhrase = speed ? `, moving at ${speed}` : '';
                data.speech = `${nameStr} is currently at latitude ${Math.abs(lat).toFixed(2)} degrees ${latDir}, longitude ${Math.abs(lon).toFixed(2)} degrees ${lonDir}, altitude ${altKm} kilometers${speedPhrase}. Camera locked.`;
              }
            }
          } else if (data.action === 'set_layer_visibility') {
            const rawId = String(data.args?.layerId || 'flights').toLowerCase().trim();
            const isEnabled = data.args?.enabled !== undefined
              ? Boolean(data.args.enabled)
              : (data.args?.visible !== undefined ? Boolean(data.args.visible) : true);

            // Normalize aliases to catalog layer IDs
            let targetId = rawId;
            if (rawId.includes('fire') || rawId.includes('firm')) targetId = 'local-firms';
            else if (rawId.includes('flight') || rawId.includes('plane') || rawId.includes('aircraft') || rawId.includes('air')) targetId = 'flights';
            else if (rawId.includes('sat')) targetId = 'satellites';
            else if (rawId.includes('ship') || rawId.includes('vessel') || rawId.includes('ais') || rawId.includes('boat')) targetId = 'ais-live-vessels';
            else if (rawId.includes('weather') || rawId.includes('radar') || rawId.includes('rain')) targetId = 'weather-radar';
            else if (rawId.includes('quake') || rawId.includes('seismic')) targetId = 'earthquakes';
            else if (rawId.includes('cctv') || rawId.includes('cam')) targetId = 'cctv';
            else if (rawId.includes('military')) targetId = 'military';

            const mgr = getDataManager();
            const cesViewer = getViewer();

            try {
              if (mgr?.setEnabled) {
                await mgr.setEnabled(targetId, isEnabled, { origin: 'voice' });
                if (targetId === 'local-firms' && isEnabled) {
                  try { await mgr.setEnabled('fire-perimeters', true, { origin: 'voice' }); } catch {}
                }
              }
            } catch (err) {
              console.warn('[GeminiVoice] mgr.setEnabled warning:', err);
            }

            try {
              actionResult = await executeAction('set_layer_visibility', {
                layerId: targetId,
                enabled: isEnabled,
                visible: isEnabled,
              });
            } catch (err) {
              console.warn('[GeminiVoice] executeAction set_layer_visibility warning:', err);
            }

            // Sync with UI toggle switches in DOM
            syncLayerSwitchUI(targetId, isEnabled);

            // If enabling satellites layer, clear airspace isolation
            if (targetId === 'satellites' && isEnabled) {
              const satLayer =
                mgr?.layers?.get?.('satellites')?.module ||
                mgr?.getLayer?.('satellites')?.module ||
                mgr?.getLayer?.('satellites');
              if (satLayer?.setAirspaceIsolation) satLayer.setAirspaceIsolation(null);
            }

            // If enabling fires layer, fly camera to global view
            if (targetId === 'local-firms' && isEnabled && cesViewer?.camera && Cesium?.Cartesian3) {
              cesViewer.camera.flyTo({
                destination: Cesium.Cartesian3.fromDegrees(20.0, 15.0, 18500000),
                duration: 2.2,
              });
            }

            const displayNames = {
              'flights': 'Civilian flights layer',
              'military': 'Military airspace flights layer',
              'satellites': 'Global satellite orbital tracking layer',
              'local-firms': 'NASA FIRMS active fires layer',
              'weather-radar': 'Weather precipitation radar layer',
              'ais-live-vessels': 'AIS global maritime vessels layer',
              'earthquakes': 'Global seismic and earthquake activity layer',
              'cctv': 'Surveillance cameras layer',
            };
            const friendlyName = displayNames[targetId] || `${targetId} layer`;
            data.speech = `${friendlyName} is now ${isEnabled ? 'enabled and active' : 'disabled'} on the globe.`;
          } else if (data.action === 'show_active_fires') {
            const mgr = getDataManager();
            const cesViewer = getViewer();

            // 1. Enable NASA FIRMS layer
            try {
              if (mgr?.setEnabled) {
                await mgr.setEnabled('local-firms', true, { origin: 'voice' });
                try {
                  await mgr.setEnabled('fire-perimeters', true, { origin: 'voice' });
                } catch {}
              }
            } catch (err) {
              console.warn('[GeminiVoice] Failed to enable local-firms layer:', err);
            }

            try {
              actionResult = await executeAction('set_layer_visibility', {
                layerId: 'local-firms',
                visible: true,
                enabled: true,
              });
            } catch {}

            syncLayerSwitchUI('local-firms', true);

            // 2. Zoom out to global Earth view to reveal all global fire clusters
            if (cesViewer?.camera && Cesium?.Cartesian3) {
              cesViewer.camera.flyTo({
                destination: Cesium.Cartesian3.fromDegrees(20.0, 15.0, 18500000),
                duration: 2.5,
              });
            }
            try {
              await executeAction('zoom_to_globe', {});
            } catch (err) {
              console.warn('[GeminiVoice] zoom_to_globe fallback:', err);
            }

            // 3. Query live FIRMS layer module for calculated stats & thermal intensity
            const firmsMod =
              mgr?.layers?.get?.('local-firms')?.module ||
              mgr?.getLayer?.('local-firms')?.module ||
              mgr?.getLayer?.('local-firms');

            let fireCount = 0;
            let strongestFrp = null;
            let strongestCoords = null;

            if (firmsMod) {
              if (typeof firmsMod.getStats === 'function') {
                const stats = firmsMod.getStats();
                fireCount = stats?.count || 0;
              }
              if (typeof firmsMod.getStrongestFire === 'function') {
                const strongest = firmsMod.getStrongestFire();
                if (strongest && Number.isFinite(strongest.frp)) {
                  strongestFrp = Math.round(strongest.frp);
                  strongestCoords = {
                    lat: Math.abs(strongest.latitude).toFixed(2),
                    latDir: strongest.latitude >= 0 ? 'North' : 'South',
                    lon: Math.abs(strongest.longitude).toFixed(2),
                    lonDir: strongest.longitude >= 0 ? 'East' : 'West',
                  };
                }
              }
            }

            if (fireCount > 0 && strongestFrp && strongestCoords) {
              data.speech = `NASA FIRMS active fire satellite layer enabled globally. Detected ${fireCount} active thermal anomaly hotspots across Earth. Peak radiative power is ${strongestFrp} Megawatts near latitude ${strongestCoords.lat} degrees ${strongestCoords.latDir}, longitude ${strongestCoords.lon} degrees ${strongestCoords.lonDir}.`;
            } else if (fireCount > 0) {
              data.speech = `NASA FIRMS active fire satellite layer enabled. Mapped ${fireCount} active thermal anomaly hotspots across the globe.`;
            } else {
              data.speech = 'NASA FIRMS satellite thermal anomaly layer enabled globally. Scanning live infrared hotspot telemetry across Earth.';
            }
          } else if (data.action === 'mark_flight_route') {
            const rawOrig = String(data.args?.origin || 'delhi').toLowerCase().trim();
            const rawDest = String(data.args?.destination || 'ahmedabad').toLowerCase().trim();

            const origEntry = AIRPORT_COORDINATES[rawOrig] ||
              Object.entries(AIRPORT_COORDINATES).find(([k]) => rawOrig.includes(k) || k.includes(rawOrig))?.[1] ||
              AIRPORT_COORDINATES['delhi'];
            const destEntry = AIRPORT_COORDINATES[rawDest] ||
              Object.entries(AIRPORT_COORDINATES).find(([k]) => rawDest.includes(k) || k.includes(rawDest))?.[1] ||
              AIRPORT_COORDINATES['ahmedabad'];

            const origLat = origEntry.lat;
            const origLon = origEntry.lon;
            const destLat = destEntry.lat;
            const destLon = destEntry.lon;

            // 1. Calculate Great-Circle distance (km) and initial bearing (deg)
            const R = 6371;
            const toRad = Math.PI / 180;
            const dLat = (destLat - origLat) * toRad;
            const dLon = (destLon - origLon) * toRad;
            const lat1 = origLat * toRad;
            const lat2 = destLat * toRad;
            const a = Math.sin(dLat / 2) * Math.sin(dLat / 2) +
                      Math.cos(lat1) * Math.cos(lat2) *
                      Math.sin(dLon / 2) * Math.sin(dLon / 2);
            const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
            const distanceKm = Math.round(R * c);

            const y = Math.sin(dLon) * Math.cos(lat2);
            const x = Math.cos(lat1) * Math.sin(lat2) -
                      Math.sin(lat1) * Math.cos(lat2) * Math.cos(dLon);
            const bearingDeg = Math.round((Math.atan2(y, x) * 180 / Math.PI + 360) % 360);

            const midLat = Number(((origLat + destLat) / 2).toFixed(4));
            const midLon = Number(((origLon + destLon) / 2).toFixed(4));

            const mgr = getDataManager();
            const cesViewer = getViewer();

            // 2. Ensure flights layer is enabled and active
            try {
              if (mgr?.setEnabled) {
                await mgr.setEnabled('flights', true, { origin: 'voice' });
              }
            } catch (err) {
              console.warn('[GeminiVoice] Failed to enable flights layer:', err);
            }

            try {
              await executeAction('set_layer_visibility', { layerId: 'flights', visible: true, enabled: true });
            } catch {}

            syncLayerSwitchUI('flights', true);

            // 3. Fly camera to comfortably frame the entire airway corridor
            const rangeM = Math.max(1300000, distanceKm * 1800);
            if (cesViewer?.camera && Cesium?.Cartesian3) {
              cesViewer.camera.flyTo({
                destination: Cesium.Cartesian3.fromDegrees(midLon, midLat, rangeM),
                orientation: {
                  heading: Cesium.Math.toRadians(bearingDeg),
                  pitch: Cesium.Math.toRadians(-45),
                  roll: 0.0,
                },
                duration: 2.2,
              });
            }

            try {
              actionResult = await executeAction('fly_to_location', {
                latitude: midLat,
                longitude: midLon,
                rangeM,
                pitchDeg: -45,
                headingDeg: bearingDeg,
              });
            } catch (flyErr) {
              console.warn('[GeminiVoice] Airway flight navigation warning:', flyErr);
            }

            // 4. Render 3D airway corridor, waypoint apex, and airport pins in Cesium scene
            if (cesViewer?.entities && Cesium?.Cartesian3) {
              // Clean up previous corridor entities
              const toRemove = [];
              cesViewer.entities.values.forEach((ent) => {
                if (ent._flightCorridorEntity) toRemove.push(ent);
              });
              toRemove.forEach((ent) => cesViewer.entities.remove(ent));

              const { airwayPositions, groundPositions } = interpolateGreatCirclePoints(
                origLon,
                origLat,
                destLon,
                destLat,
                30,
                10668 // FL350 = 35,000 ft = 10,668 meters
              );

              // 4a. Origin Airport Pin (DEL)
              cesViewer.entities.add({
                name: `Origin Airport: ${origEntry.name}`,
                position: Cesium.Cartesian3.fromDegrees(origLon, origLat, 0),
                point: {
                  pixelSize: 14,
                  color: Cesium.Color.fromCssColorString('#38bdf8'),
                  outlineColor: Cesium.Color.WHITE,
                  outlineWidth: 2,
                  disableDepthTestDistance: Number.POSITIVE_INFINITY,
                },
                label: {
                  text: `🛫 ${origEntry.iata} · ${origEntry.name}`,
                  font: 'bold 12px monospace',
                  fillColor: Cesium.Color.fromCssColorString('#38bdf8'),
                  outlineColor: Cesium.Color.BLACK,
                  outlineWidth: 3,
                  style: Cesium.LabelStyle.FILL_AND_OUTLINE,
                  verticalOrigin: Cesium.VerticalOrigin.BOTTOM,
                  pixelOffset: new Cesium.Cartesian2(0, -12),
                  disableDepthTestDistance: Number.POSITIVE_INFINITY,
                },
                _flightCorridorEntity: true,
              });

              // 4b. Destination Airport Pin (AMD)
              cesViewer.entities.add({
                name: `Destination Airport: ${destEntry.name}`,
                position: Cesium.Cartesian3.fromDegrees(destLon, destLat, 0),
                point: {
                  pixelSize: 14,
                  color: Cesium.Color.fromCssColorString('#4ade80'),
                  outlineColor: Cesium.Color.WHITE,
                  outlineWidth: 2,
                  disableDepthTestDistance: Number.POSITIVE_INFINITY,
                },
                label: {
                  text: `🛬 ${destEntry.iata} · ${destEntry.name}`,
                  font: 'bold 12px monospace',
                  fillColor: Cesium.Color.fromCssColorString('#4ade80'),
                  outlineColor: Cesium.Color.BLACK,
                  outlineWidth: 3,
                  style: Cesium.LabelStyle.FILL_AND_OUTLINE,
                  verticalOrigin: Cesium.VerticalOrigin.BOTTOM,
                  pixelOffset: new Cesium.Cartesian2(0, -12),
                  disableDepthTestDistance: Number.POSITIVE_INFINITY,
                },
                _flightCorridorEntity: true,
              });

              // 4c. 3D Airway Corridor High-Altitude Polyline (FL350)
              cesViewer.entities.add({
                name: `Airway Corridor: ${origEntry.iata} to ${destEntry.iata}`,
                polyline: {
                  positions: airwayPositions,
                  width: 4,
                  material: new Cesium.PolylineGlowMaterialProperty({
                    glowPower: 0.35,
                    color: Cesium.Color.fromCssColorString('#38bdf8'),
                  }),
                },
                _flightCorridorEntity: true,
              });

              // 4d. Ground Track Polyline
              cesViewer.entities.add({
                name: `Ground Track: ${origEntry.iata} to ${destEntry.iata}`,
                polyline: {
                  positions: groundPositions,
                  width: 2,
                  material: new Cesium.PolylineDashMaterialProperty({
                    color: Cesium.Color.fromCssColorString('rgba(56, 189, 248, 0.45)'),
                    dashLength: 12.0,
                  }),
                },
                _flightCorridorEntity: true,
              });

              // 4e. Midpoint Airway Waypoint & HUD Label
              cesViewer.entities.add({
                name: `Corridor Waypoint: ${origEntry.iata}-${destEntry.iata}`,
                position: Cesium.Cartesian3.fromDegrees(midLon, midLat, 10668),
                point: {
                  pixelSize: 10,
                  color: Cesium.Color.fromCssColorString('#facc15'),
                  outlineColor: Cesium.Color.BLACK,
                  outlineWidth: 2,
                  disableDepthTestDistance: Number.POSITIVE_INFINITY,
                },
                label: {
                  text: `✈️ AIRWAY CORRIDOR · FL350 · ${distanceKm} km · HDG ${bearingDeg}°`,
                  font: 'bold 11px monospace',
                  fillColor: Cesium.Color.fromCssColorString('#fde047'),
                  outlineColor: Cesium.Color.BLACK,
                  outlineWidth: 3,
                  style: Cesium.LabelStyle.FILL_AND_OUTLINE,
                  verticalOrigin: Cesium.VerticalOrigin.BOTTOM,
                  pixelOffset: new Cesium.Cartesian2(0, -10),
                  disableDepthTestDistance: Number.POSITIVE_INFINITY,
                },
                _flightCorridorEntity: true,
              });
            }

            // 5. Scan active flights in this transit corridor
            const flightMod =
              mgr?.layers?.get?.('flights')?.module ||
              mgr?.getLayer?.('flights')?.module ||
              mgr?.getLayer?.('flights');

            let corridorAircraftCount = 0;
            let activeCallsigns = [];

            if (flightMod && typeof flightMod.getNearby === 'function') {
              const midPointCart = Cesium.Cartesian3.fromDegrees(midLon, midLat, 0);
              const searchRadiusM = (distanceKm / 2 + 100) * 1000;
              const nearbyFlights = flightMod.getNearby(midPointCart, searchRadiusM, 50) || [];
              corridorAircraftCount = nearbyFlights.length;
              activeCallsigns = nearbyFlights
                .filter((f) => f.callsign && f.callsign.trim())
                .slice(0, 3)
                .map((f) => f.callsign.trim());
            }

            // 6. Speak genuine calculated response
            if (corridorAircraftCount > 0) {
              const callsignStr = activeCallsigns.length > 0 ? `, including flights ${activeCallsigns.join(', ')}` : '';
              data.speech = `Airway corridor from ${origEntry.name} to ${destEntry.name} active. Great-circle distance is ${distanceKm} kilometers, heading ${bearingDeg} degrees. Cruising airway FL350 charted on globe with ${corridorAircraftCount} active aircraft in transit${callsignStr}.`;
            } else {
              data.speech = `Airway corridor from ${origEntry.name} to ${destEntry.name} charted. Great-circle distance is ${distanceKm} kilometers, heading ${bearingDeg} degrees. Cruising airway FL350 marked on globe with live radar tracking active.`;
            }
          } else if (data.action === 'satellite_overpass') {
            const noradId = data.args?.norad_id || (String(data.args?.satellite_query || '').toLowerCase().includes('iss') ? 25544 : 25544);
            const loc = data.args?.location || { name: 'Ground Location', lat: 28.6139, lon: 77.2090 };
            const passes = data.args?.passes || [];
            const satName = data.args?.satellite_query || (noradId === 25544 ? 'ISS (ZARYA)' : `SAT-${noradId}`);

            // 1. Ensure satellites layer is active
            try {
              const mgr = getDataManager();
              if (mgr?.setEnabled) {
                await mgr.setEnabled('satellites', true, { origin: 'voice' });
              } else {
                await executeAction('set_layer_visibility', { layerId: 'satellites', visible: true, enabled: true });
              }
              syncLayerSwitchUI('satellites', true);
            } catch (layerErr) {
              console.warn('[GeminiVoice] Overpass satellites layer enable notice:', layerErr);
            }

            // 2. Track or isolate the satellite if available
            try {
              const mgr = getDataManager();
              const satLayer =
                mgr?.layers?.get?.('satellites')?.module ||
                mgr?.getLayer?.('satellites')?.module ||
                mgr?.getLayer?.('satellites');
              if (satLayer && typeof satLayer.trackById === 'function') {
                satLayer.trackById(noradId);
              }
            } catch (satErr) {
              console.warn('[GeminiVoice] Overpass satellite tracking notice:', satErr);
            }

            // 3. Render tactical Ground Target Ring on the 3D Globe
            try {
              const cesViewer = getViewer();
              if (cesViewer && window.Cesium) {
                const Cesium = window.Cesium;
                const entitiesToRemove = cesViewer.entities.values.filter(
                  (e) => e._overpassEntity === true
                );
                entitiesToRemove.forEach((e) => cesViewer.entities.remove(e));

                const targetPos = Cesium.Cartesian3.fromDegrees(loc.lon, loc.lat, 0);

                cesViewer.entities.add({
                  position: targetPos,
                  point: {
                    pixelSize: 14,
                    color: Cesium.Color.fromCssColorString('#00ffff'),
                    outlineColor: Cesium.Color.fromCssColorString('#003344'),
                    outlineWidth: 3,
                    disableDepthTestDistance: Number.POSITIVE_INFINITY,
                  },
                  ellipse: {
                    semiMinorAxis: 150000.0,
                    semiMajorAxis: 150000.0,
                    material: Cesium.Color.fromCssColorString('#00ffff').withAlpha(0.12),
                    outline: true,
                    outlineColor: Cesium.Color.fromCssColorString('#00ffff').withAlpha(0.6),
                    outlineWidth: 2,
                    height: 0,
                  },
                  label: {
                    text: `OVERPASS OBSERVER: ${loc.name.toUpperCase()}\n[AOS WINDOW ACTIVE]`,
                    font: 'bold 12px "JetBrains Mono", monospace',
                    style: Cesium.LabelStyle.FILL_AND_OUTLINE,
                    fillColor: Cesium.Color.fromCssColorString('#00ffff'),
                    outlineColor: Cesium.Color.BLACK,
                    outlineWidth: 3,
                    verticalOrigin: Cesium.VerticalOrigin.BOTTOM,
                    pixelOffset: new Cesium.Cartesian2(0, -18),
                    disableDepthTestDistance: Number.POSITIVE_INFINITY,
                  },
                  _overpassEntity: true,
                });
              }
            } catch (cesErr) {
              console.warn('[GeminiVoice] Overpass 3D target ring notice:', cesErr);
            }

            // 4. Construct rich display lines for Tactical Voice Card
            const displayLines = [];
            if (passes.length > 0) {
              const p = passes[0];
              const aosDate = new Date(p.aos_utc);
              const losDate = new Date(p.los_utc);
              const aosTime = aosDate.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: true, timeZone: 'Asia/Kolkata' });
              const losTime = losDate.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: true, timeZone: 'Asia/Kolkata' });
              const dateStr = aosDate.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata' });
              const maxEl = Math.round(p.max_elevation_deg);
              const durM = Math.floor(p.duration_seconds / 60);
              const durS = p.duration_seconds % 60;
              const elClass = maxEl >= 60 ? 'HIGH' : maxEl >= 30 ? 'MED' : 'LOW';

              displayLines.push(`TARGET: ${satName.toUpperCase()} (NORAD ${noradId})`);
              displayLines.push(`OBSERVER: ${loc.name.toUpperCase()} (${loc.lat.toFixed(2)}°N, ${loc.lon.toFixed(2)}°E)`);
              displayLines.push(`AOS: ${dateStr} at ${aosTime} IST`);
              displayLines.push(`MAX ELEVATION: ${maxEl}° [${elClass} PASS, AZ ${Math.round(p.tca_azimuth_deg)}°]`);
              displayLines.push(`WINDOW: ${durM}m ${durS}s (LOS ${losTime})`);
              if (passes.length > 1) {
                displayLines.push(`HORIZON: ${passes.length} passes in next 48h (ORION Propagator)`);
              }
            } else {
              displayLines.push(`TARGET: ${satName.toUpperCase()} (NORAD ${noradId})`);
              displayLines.push(`OBSERVER: ${loc.name.toUpperCase()}`);
              displayLines.push('STATUS: No visible passes within 48h horizon');
            }

            actionResult = {
              ok: true,
              norad_id: noradId,
              location: loc,
              passes,
              summary: displayLines[2] || `Overpass computed for ${satName}`,
              display: {
                title: 'ORBITAL OVERPASS PREDICTION',
                lines: displayLines,
              },
            };
          } else {
            actionResult = await executeAction(data.action, data.args);
          }
        } catch (actionErr) {
          console.warn('[GeminiVoice] Action execution warning:', actionErr);
        }

        emit({
          type: 'action-result',
          callId: actionCallId || ('gemini-' + Date.now()),
          name: data.action,
          result: {
            ...actionResult,
            ok: actionResult?.ok !== false,
            display: {
              title: actionResult?.display?.title || (data.action || 'ACTION').replace(/_/g, ' ').toUpperCase(),
              lines: (actionResult?.display?.lines && actionResult.display.lines.length)
                ? actionResult.display.lines
                : (actionResult?.summary ? [actionResult.summary] : []),
            },
          },
        });
      }

      // Display and speak assistant reply
      const replySpeech = data.speech || 'Action executed successfully.';
      emit({
        type: 'transcript',
        role: 'assistant',
        text: replySpeech,
        final: true,
      });

      speakText(replySpeech);
    } catch (err) {
      isThinking = false;
      console.error('[GeminiVoice] Command dispatch error:', err);
      const failMsg = 'Sorry, network error communicating with Gemini.';
      emit({ type: 'transcript', role: 'assistant', text: failMsg, final: true });
      speakText(failMsg);
    }
  }

  function speakText(text) {
    if (typeof window !== 'undefined' && 'speechSynthesis' in window && text) {
      window.speechSynthesis.cancel();
      const utter = new SpeechSynthesisUtterance(text);
      utter.rate = 1.05;
      utter.pitch = 1.0;
      utter.onend = () => {
        emit({ type: 'state', state: 'idle', detail: 'Voice standby', preserveCard: true });
      };
      utter.onerror = () => {
        emit({ type: 'state', state: 'idle', detail: 'Voice standby', preserveCard: true });
      };
      window.speechSynthesis.speak(utter);
    } else {
      setTimeout(() => {
        emit({ type: 'state', state: 'idle', detail: 'Voice standby', preserveCard: true });
      }, 4000);
    }
  }

  function startListening() {
    if (!SpeechRecognition) {
      emit({
        type: 'state',
        state: 'error',
        detail: 'Browser does not support SpeechRecognition. Use Chrome or Edge.',
      });
      return;
    }
    try {
      if ('speechSynthesis' in window) window.speechSynthesis.cancel();
      recognition.start();
    } catch (err) {
      if (err.name !== 'InvalidStateError') {
        console.warn('[GeminiVoice] start error:', err);
      }
    }
  }

  function stopListening() {
    if (recognition && active) {
      try {
        recognition.stop();
      } catch {
        /* best effort */
      }
    }
  }

  return {
    capabilities: { costControls: true, pushToTalk: true },
    isActive: () => active || isThinking,
    start: async () => {
      startListening();
    },
    stop: async () => {
      stopListening();
    },
    sendText: async (text) => {
      await handleUserCommand(text);
    },
    sendMapEvent: () => {},
    ignoreButtonClick: () => spaceKeyHeld,
    bindControls() {
      // Re-brand dock voice buttons to GEMINI FREE
      if (ui.tierButton) {
        ui.tierButton.textContent = 'GEMINI';
        ui.tierButton.title = 'Powered by Google Gemini (Free)';
        ui.tierButton.style.color = '#38bdf8';
      }
      if (ui.costValue) {
        ui.costValue.textContent = 'FREE';
        ui.costValue.title = 'Google Gemini Free Tier';
        ui.costValue.style.color = '#4ade80';
      }

      // Push to talk shortcut: Hold Space to speak
      window.addEventListener('keydown', (e) => {
        if (
          e.code === 'Space' &&
          !e.repeat &&
          !spaceKeyHeld &&
          document.activeElement?.tagName !== 'INPUT' &&
          document.activeElement?.tagName !== 'TEXTAREA' &&
          document.activeElement?.tagName !== 'SELECT'
        ) {
          spaceKeyHeld = true;
          startListening();
        }
      });

      window.addEventListener('keyup', (e) => {
        if (e.code === 'Space' && spaceKeyHeld) {
          spaceKeyHeld = false;
          stopListening();
        }
      });

      // Global API for typing or dispatching queries directly into ARGUS voice agent
      window.__argusExecuteQuery = (text) => {
        if (!text || isThinking) return;
        emit({
          type: 'transcript',
          role: 'user',
          text: String(text).trim(),
          final: true,
        });
        void handleUserCommand(String(text).trim());
      };
    },
  };
}
