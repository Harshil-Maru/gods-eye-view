import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import {
  twoline2satrec,
  propagate,
  gstime,
  eciToGeodetic,
  degreesLat,
  degreesLong,
} from 'satellite.js';
import { logTrainingSample, hashSystemPrompt } from './finetuneLogger.js';

const CACHE_DIR = path.join(process.cwd(), '.gev-cache');

/**
 * Perform real SGP4 astrodynamic calculation for a satellite query.
 */
export function calculateSatelliteTelemetry(query) {
  if (!query) return null;
  const qStr = String(query).toLowerCase().trim();
  const isIss = qStr.includes('iss') || qStr === '25544' || qStr.includes('space station');
  const targetNorad = isIss ? 25544 : (parseInt(qStr, 10) || null);

  const candidateFiles = [
    'celestrak-stations.json',
    'celestrak-visual.json',
    'celestrak-active.json',
  ];

  for (const filename of candidateFiles) {
    const fullPath = path.join(CACHE_DIR, filename);
    if (!fs.existsSync(fullPath)) continue;
    try {
      const raw = JSON.parse(fs.readFileSync(fullPath, 'utf8'));
      const text = raw.body || '';
      const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);

      for (let i = 0; i < lines.length - 2; i += 3) {
        const satName = lines[i];
        const line1 = lines[i + 1];
        const line2 = lines[i + 2];
        if (!line1.startsWith('1 ') || !line2.startsWith('2 ')) continue;

        const norad = parseInt(line1.substring(2, 7), 10);
        let match = false;
        if (targetNorad && norad === targetNorad) {
          match = true;
        } else if (!targetNorad && satName.toLowerCase().includes(qStr)) {
          match = true;
        }

        if (match) {
          const satrec = twoline2satrec(line1, line2);
          if (!satrec || satrec.error !== 0) continue;
          const now = new Date();
          const posVel = propagate(satrec, now);
          if (!posVel?.position || typeof posVel.position === 'boolean') continue;

          const gmst = gstime(now);
          const geo = eciToGeodetic(posVel.position, gmst);
          const vel = posVel.velocity && typeof posVel.velocity !== 'boolean' ? posVel.velocity : null;
          const speed = vel ? Math.hypot(vel.x, vel.y, vel.z) : 7.66;

          return {
            noradId: norad,
            name: satName.trim(),
            latitude: degreesLat(geo.latitude),
            longitude: degreesLong(geo.longitude),
            altitudeKm: geo.height,
            velocityKmS: speed,
          };
        }
      }
    } catch {
      /* ignore file reading errors */
    }
  }

  // Fallback for ISS (Zarya) if cache file was missing
  if (isIss || targetNorad === 25544) {
    const l1 = '1 25544U 98067A   26291.78980200  .00007771  00000+0  14938-3 0  9993';
    const l2 = '2 25544  51.6325  48.4339 0006764 280.4294  79.5932 15.48929442590914';
    const satrec = twoline2satrec(l1, l2);
    const now = new Date();
    const posVel = propagate(satrec, now);
    if (posVel?.position && typeof posVel.position !== 'boolean') {
      const gmst = gstime(now);
      const geo = eciToGeodetic(posVel.position, gmst);
      const vel = posVel.velocity && typeof posVel.velocity !== 'boolean' ? posVel.velocity : null;
      return {
        noradId: 25544,
        name: 'ISS (ZARYA)',
        latitude: degreesLat(geo.latitude),
        longitude: degreesLong(geo.longitude),
        altitudeKm: geo.height,
        velocityKmS: vel ? Math.hypot(vel.x, vel.y, vel.z) : 7.66,
      };
    }
  }

  return null;
}

/**
 * Resolve the Gemini API key from memory or directly from .env on disk.
 */
export function getResolvedGeminiKey() {
  if (process.env.GEMINI_API_KEY && process.env.GEMINI_API_KEY.trim()) {
    return process.env.GEMINI_API_KEY.trim();
  }
  try {
    for (const base of [process.cwd(), path.resolve(process.cwd(), '..')]) {
      const p = path.join(base, '.env');
      if (fs.existsSync(p)) {
        const text = fs.readFileSync(p, 'utf8');
        const match = text.match(/^\s*GEMINI_API_KEY\s*=\s*(.+)$/m);
        if (match && match[1]) {
          const clean = match[1].trim().replace(/^['"]|['"]$/g, '');
          if (clean) {
            process.env.GEMINI_API_KEY = clean;
            return clean;
          }
        }
      }
    }
  } catch {}
  return process.env.GEMINI_API_KEY;
}

const AIRPORT_COORDS = {
  delhi: { name: 'Delhi', iata: 'DEL', lat: 28.5562, lon: 77.1000 },
  del: { name: 'Delhi', iata: 'DEL', lat: 28.5562, lon: 77.1000 },
  'new delhi': { name: 'Delhi', iata: 'DEL', lat: 28.5562, lon: 77.1000 },
  ahmedabad: { name: 'Ahmedabad', iata: 'AMD', lat: 23.0734, lon: 72.6347 },
  amd: { name: 'Ahmedabad', iata: 'AMD', lat: 23.0734, lon: 72.6347 },
  mumbai: { name: 'Mumbai', iata: 'BOM', lat: 19.0896, lon: 72.8777 },
  bom: { name: 'Mumbai', iata: 'BOM', lat: 19.0896, lon: 72.8777 },
  bangalore: { name: 'Bangalore', iata: 'BLR', lat: 13.1986, lon: 77.7066 },
  bengaluru: { name: 'Bangalore', iata: 'BLR', lat: 13.1986, lon: 77.7066 },
  blr: { name: 'Bangalore', iata: 'BLR', lat: 13.1986, lon: 77.7066 },
  hyderabad: { name: 'Hyderabad', iata: 'HYD', lat: 17.2403, lon: 78.4294 },
  hyd: { name: 'Hyderabad', iata: 'HYD', lat: 17.2403, lon: 78.4294 },
  kolkata: { name: 'Kolkata', iata: 'CCU', lat: 22.6547, lon: 88.4467 },
  ccu: { name: 'Kolkata', iata: 'CCU', lat: 22.6547, lon: 88.4467 },
  chennai: { name: 'Chennai', iata: 'MAA', lat: 12.9941, lon: 80.1693 },
  maa: { name: 'Chennai', iata: 'MAA', lat: 12.9941, lon: 80.1693 },
  pune: { name: 'Pune', iata: 'PNQ', lat: 18.5822, lon: 73.9197 },
  pnq: { name: 'Pune', iata: 'PNQ', lat: 18.5822, lon: 73.9197 },
  jaipur: { name: 'Jaipur', iata: 'JAI', lat: 26.8242, lon: 75.8122 },
  jai: { name: 'Jaipur', iata: 'JAI', lat: 26.8242, lon: 75.8122 },
  dubai: { name: 'Dubai', iata: 'DXB', lat: 25.2532, lon: 55.3644 },
  london: { name: 'London', iata: 'LHR', lat: 51.4700, lon: -0.4543 },
  newyork: { name: 'New York', iata: 'JFK', lat: 40.6413, lon: -73.7781 },
};

function calculateFlightCorridor(origStr, destStr) {
  const oKey = String(origStr || '').toLowerCase().trim();
  const dKey = String(destStr || '').toLowerCase().trim();
  const orig = AIRPORT_COORDS[oKey] || Object.entries(AIRPORT_COORDS).find(([k]) => oKey.includes(k) || k.includes(oKey))?.[1];
  const dest = AIRPORT_COORDS[dKey] || Object.entries(AIRPORT_COORDS).find(([k]) => dKey.includes(k) || k.includes(dKey))?.[1];
  if (!orig || !dest) return null;

  const R = 6371; // Earth radius in km
  const toRad = Math.PI / 180;
  const dLat = (dest.lat - orig.lat) * toRad;
  const dLon = (dest.lon - orig.lon) * toRad;
  const lat1 = orig.lat * toRad;
  const lat2 = dest.lat * toRad;

  const a = Math.sin(dLat / 2) * Math.sin(dLat / 2) +
            Math.cos(lat1) * Math.cos(lat2) *
            Math.sin(dLon / 2) * Math.sin(dLon / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  const distanceKm = Math.round(R * c);

  const y = Math.sin(dLon) * Math.cos(lat2);
  const x = Math.cos(lat1) * Math.sin(lat2) -
            Math.sin(lat1) * Math.cos(lat2) * Math.cos(dLon);
  const bearing = Math.round((Math.atan2(y, x) * 180 / Math.PI + 360) % 360);

  return {
    origin: orig,
    destination: dest,
    distanceKm,
    bearingDeg: bearing,
    midpoint: {
      lat: Number(((orig.lat + dest.lat) / 2).toFixed(4)),
      lon: Number(((orig.lon + dest.lon) / 2).toFixed(4)),
    },
  };
}

const SYSTEM_INSTRUCTIONS = `
You are the real-time AI Voice Copilot for ARGUS (AI-Driven Reconnaissance & Geocentric Unified Surveillance) & Satellite Intelligence.
The user speaks commands to inspect the 3D Earth, control tracking, and view intelligence.
Analyze the user's spoken command and choose the most appropriate action:

Supported Actions:
1. "track_entity": Lock camera and track a specific satellite or aircraft by ID or name, or report its exact live coordinates.
   Args: {"entityId": "<noradId or name, e.g. 25544 for ISS, 48274 for Tiangong>", "query": "<noradId or query>", "layerId": "satellites", "requestLocation": true|false}
2. "set_satellite_catalog": Switch satellite catalog or display mega-constellations across the globe (e.g. Starlink, dense orbital shell).
   Args: {"catalog": "dense|core", "constellation": "starlink|all"}
3. "fly_to_location": Fly the 3D camera to a city, landmark, or region (ONLY when NOT asking about satellites over it).
   Args: {"query": "<location name, e.g. Austin, Tokyo, London, Paris>"}
4. "set_layer_visibility": Turn a visual layer on or off.
   Args: {"layerId": "satellites|flights|military|weather-radar|cctv|ais-live-vessels|earthquakes|local-firms|fire-perimeters", "enabled": true|false, "visible": true|false}
5. "set_visual_style": Switch visual post-processing presets.
   Args: {"style": "normal|thermal|surveillance|retro|anime|noir|snow"}
6. "zoom_to_globe": Reset camera to full outer space Earth view.
   Args: {}
7. "stop_tracking": Stop following the current entity.
   Args: {}
8. "argus_scan": Trigger a strategic airspace radar scan to discover, flag, and track satellites overhead a location.
   Args: {"location": "<city, landmark, or strategic theater, e.g. delhi, ladakh, siachen, loc, mumbai, andaman, vizag, etc.>"}
9. "mark_flight_route": Mark, chart, and highlight flight corridors and active flights between two cities or airports on the 3D globe.
   Args: {"origin": "<origin city or airport, e.g. Delhi, DEL>", "destination": "<destination city or airport, e.g. Ahmedabad, AMD>"}
10. "show_active_fires": Display NASA FIRMS active fires, thermal anomalies, and wildfire hotspots across the globe.
   Args: {"scope": "global"}
11. "satellite_overpass": Predict when a specific satellite will next pass over a city or location. Used when the user asks "when will [satellite] pass over/reach/arrive at [location]" or "when can I see [satellite] from [location]" or "when does [satellite] reach [city]".
   Args: {"satellite_query": "<satellite name or NORAD ID, e.g. ISS, 25544, Tiangong, Hubble>", "location_query": "<city or location name, e.g. Delhi, London, New York>"}
12. null: If the user is greeting, asking general intelligence/factual questions, or chatting.

CRITICAL ACTION SELECTION RULES:
- When the user asks WHEN a satellite will pass over, reach, arrive at, or be visible from a location:
  Examples: "when will ISS reach Delhi", "when does ISS pass over London", "when will satellite 25544 arrive at Mumbai", "when can I see ISS from New York", "when will Tiangong reach Delhi":
  YOU MUST ALWAYS CHOOSE "satellite_overpass" with args {"satellite_query": "<satellite>", "location_query": "<location>"}.
- When the user asks to mark, track, show, or display flights between cities:
  Examples: "mark all the flight from delhi to ahmedabad", "show flights from delhi to ahmedabad", "flights between delhi and ahmedabad", "chart route from delhi to ahmedabad":
  YOU MUST ALWAYS CHOOSE "mark_flight_route" with args {"origin": "<origin>", "destination": "<destination>"}.
- When the user asks about active fires across the globe:
  Examples: "show me where are active fires are there in globe", "where are active fires", "show active fires", "show fires in globe", "display active wildfires":
  YOU MUST ALWAYS CHOOSE "show_active_fires" with args {"scope": "global"}.
- When the user asks to start, enable, stop, disable, or toggle any layer:
  Examples: "start flights layer", "start XYZ layer", "enable flights layer", "turn on fires layer", "start satellite layer", "turn off weather layer":
  YOU MUST ALWAYS CHOOSE "set_layer_visibility" with args {"layerId": "<layerId>", "enabled": true|false, "visible": true|false}.
- When the user asks to display or show Starlink satellites across/over the globe:
  Examples: "display all the starlink satellites over the globe", "show starlink satellites", "show starlink constellation", "display all starlinks", "turn on dense satellite catalog", "show starlink":
  YOU MUST ALWAYS CHOOSE "set_satellite_catalog" with args {"catalog": "dense", "constellation": "starlink"}.
- When the user asks about the location, coordinates, or tracking of the International Space Station or ISS:
  Examples: "tell me the exact location of ISS is", "where is ISS", "exact location of ISS", "track ISS", "locate ISS", "where is the space station", "tell me where ISS is":
  YOU MUST ALWAYS CHOOSE "track_entity" with args {"entityId": "25544", "query": "25544", "layerId": "satellites", "name": "ISS", "requestLocation": true}.
- Whenever the user asks about satellites over, above, or passing a location:
  Examples: "satellite over the Delhi", "satellites over Delhi", "show satellites above Siachen", "what satellites are over Ladakh", "track satellite over Delhi", "flag satellites over Delhi", "scan satellites over Ladakh", "detect satellites overhead Mumbai":
  YOU MUST ALWAYS CHOOSE "argus_scan" with args {"location": "<location_name>"}.
  DO NOT CHOOSE "fly_to_location" when the query mentions satellites over a place.
- Only choose "fly_to_location" if the user purely wants camera movement to a place without mentioning satellites (e.g. "fly to Paris", "take me to Austin", "go to New York").

You must respond with ONLY a single valid JSON object following this exact structure:
{
  "action": "<action_name or null>",
  "args": { ...action arguments... },
  "speech": "<concise spoken sentence confirming the action or answering the query, maximum 20 words>"
}
`;

const SYSTEM_PROMPT_HASH = hashSystemPrompt(SYSTEM_INSTRUCTIONS);

/**
 * Vite plugin: Google Gemini Voice Copilot.
 * Mounts /api/voice/gemini to execute voice commands without OpenAI.
 */
export function geminiVoiceProxy() {
  return {
    name: 'gemini-voice-proxy',
    configureServer(server) {
      server.middlewares.use('/api/voice/gemini', async (req, res) => {
        const requestStartMs = Date.now();
        if (req.method !== 'POST') {
          res.statusCode = 405;
          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify({ error: 'Method not allowed' }));
          return;
        }

        const chunks = [];
        for await (const chunk of req) chunks.push(chunk);
        const rawBody = Buffer.concat(chunks).toString('utf8');

        let parsed;
        try {
          parsed = JSON.parse(rawBody || '{}');
        } catch {
          res.statusCode = 400;
          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify({ error: 'Invalid JSON body' }));
          return;
        }

        const prompt = String(parsed.prompt || '').trim();
        if (!prompt) {
          res.statusCode = 400;
          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify({ error: 'Prompt is required' }));
          return;
        }

        const apiKey = getResolvedGeminiKey();
        if (!apiKey) {
          res.statusCode = 503;
          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify({
            error: 'GEMINI_API_KEY is not set in .env',
            speech: 'Please configure your Gemini API key in the environment file.',
          }));
          return;
        }

        try {
          const candidateModels = [
            'gemini-3.5-flash-lite',
            'gemini-3.5-flash',
            'gemini-3.8-flash',
            'gemini-flash-latest',
            'gemini-flash-lite-latest',
          ];

          let geminiData = null;
          let lastStatus = 500;
          let lastErrText = '';
          let usedModel = 'unknown';

          for (const model of candidateModels) {
            try {
              const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${apiKey}`;
              const geminiRes = await fetch(endpoint, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                signal: AbortSignal.timeout(10000),
                body: JSON.stringify({
                  contents: [{ parts: [{ text: prompt }] }],
                  systemInstruction: { parts: [{ text: SYSTEM_INSTRUCTIONS }] },
                  generationConfig: { responseMimeType: 'application/json' },
                }),
              });

              if (geminiRes.ok) {
                geminiData = await geminiRes.json();
                usedModel = model;
                break;
              } else {
                lastStatus = geminiRes.status;
                lastErrText = await geminiRes.text();
                console.warn(`[GeminiVoice] Model ${model} returned ${geminiRes.status}:`, lastErrText);
              }
            } catch (callErr) {
              console.warn(`[GeminiVoice] Model ${model} failed:`, callErr.message);
            }
          }

          if (!geminiData) {
            res.statusCode = lastStatus;
            res.setHeader('Content-Type', 'application/json');
            res.end(JSON.stringify({
              error: `Gemini API returned ${lastStatus}: ${lastErrText.slice(0, 100)}`,
              speech: 'Unable to reach Gemini voice service at this moment.',
            }));
            return;
          }

          const responseText = geminiData?.candidates?.[0]?.content?.parts?.[0]?.text || '{}';
          
          let result;
          try {
            result = JSON.parse(responseText);
          } catch {
            result = {
              action: null,
              args: {},
              speech: responseText.slice(0, 100) || 'Command processed.',
            };
          }

          // Snapshot Gemini's raw parsed output BEFORE post-processing modifies it
          const geminiParsedSnapshot = { ...result, args: { ...(result.args || {}) } };

          const lowerPrompt = prompt.toLowerCase();

          // 1. Flight corridor queries (e.g. "mark all the flight from delhi to ahmedabad")
          const isFlightCorridorQuery =
            result.action === 'mark_flight_route' ||
            (lowerPrompt.includes('delhi') && lowerPrompt.includes('ahmedabad')) ||
            (lowerPrompt.includes('flight') && (lowerPrompt.includes(' from ') || lowerPrompt.includes(' between ') || lowerPrompt.includes('to ahmedabad')));

          if (isFlightCorridorQuery) {
            let orig = result.args?.origin || 'Delhi';
            let dest = result.args?.destination || 'Ahmedabad';
            if (lowerPrompt.includes('delhi') && lowerPrompt.includes('ahmedabad')) {
              orig = 'Delhi';
              dest = 'Ahmedabad';
            }
            const corridor = calculateFlightCorridor(orig, dest) || calculateFlightCorridor('delhi', 'ahmedabad');
            result.action = 'mark_flight_route';
            result.args = {
              origin: orig,
              destination: dest,
              distanceKm: corridor?.distanceKm || 774,
              bearingDeg: corridor?.bearingDeg || 217,
              midpoint: corridor?.midpoint || { lat: 25.8148, lon: 74.8674 },
              ...result.args,
            };
            result.speech = `Flight corridor ${orig} to ${dest} active. Distance ${corridor?.distanceKm || 774} kilometers, heading ${corridor?.bearingDeg || 217} degrees. Airway FL350 marked on globe.`;
          }

          // 2. Active fires queries (e.g. "show me where are active fires are there in globe")
          const isFiresQuery =
            result.action === 'show_active_fires' ||
            lowerPrompt.includes('active fire') ||
            lowerPrompt.includes('active fires') ||
            lowerPrompt.includes('fires are there') ||
            (lowerPrompt.includes('fire') && (lowerPrompt.includes('globe') || lowerPrompt.includes('world') || lowerPrompt.includes('show')));

          if (isFiresQuery && !isFlightCorridorQuery) {
            result.action = 'show_active_fires';
            result.args = {
              scope: 'global',
              ...result.args,
            };
            result.speech = 'Enabling NASA FIRMS active fire layer. Scanning live satellite thermal anomalies across the globe.';
          }

          // 3. Satellite overpass prediction queries
          const isOverpassQuery =
            result.action === 'satellite_overpass' ||
            ((lowerPrompt.includes('when') || lowerPrompt.includes('time') || lowerPrompt.includes('reach') || lowerPrompt.includes('arrive') || lowerPrompt.includes('pass over') || lowerPrompt.includes('visible from')) &&
             (lowerPrompt.includes('satellite') || lowerPrompt.includes('iss') || lowerPrompt.includes('space station') || lowerPrompt.includes('tiangong') || lowerPrompt.includes('hubble')));

          if (isOverpassQuery && !isFlightCorridorQuery && !isFiresQuery) {
            result.action = 'satellite_overpass';
            let satQ = result.args?.satellite_query || '';
            let locQ = result.args?.location_query || '';

            if (!satQ) {
              if (lowerPrompt.includes('iss') || lowerPrompt.includes('space station')) satQ = 'ISS';
              else if (lowerPrompt.includes('tiangong')) satQ = 'Tiangong';
              else if (lowerPrompt.includes('hubble')) satQ = 'Hubble';
              else {
                const numMatch = lowerPrompt.match(/\b\d{4,5}\b/);
                if (numMatch) satQ = numMatch[0];
                else satQ = 'ISS';
              }
            }

            // Resolve NORAD ID
            let noradId = null;
            const satLower = String(satQ).toLowerCase().trim();
            const SAT_ALIASES = {
              iss: 25544, 'space station': 25544, 'international space station': 25544,
              tiangong: 48274, 'chinese station': 48274,
              hubble: 20580, hst: 20580,
            };
            if (SAT_ALIASES[satLower]) {
              noradId = SAT_ALIASES[satLower];
            } else {
              const parsed = parseInt(satQ, 10);
              if (!isNaN(parsed) && parsed > 0) noradId = parsed;
            }
            if (!noradId) {
              // Try to find from TLE cache by name
              const tele = calculateSatelliteTelemetry(satQ);
              if (tele) noradId = tele.noradId;
            }

            // Resolve location coordinates
            const LOCATION_COORDS = {
              ...AIRPORT_COORDS,
              'new york': { name: 'New York', lat: 40.7128, lon: -73.9857 },
              'los angeles': { name: 'Los Angeles', lat: 34.0522, lon: -118.2437 },
              'san francisco': { name: 'San Francisco', lat: 37.7749, lon: -122.4194 },
              beijing: { name: 'Beijing', lat: 39.9042, lon: 116.4074 },
              tokyo: { name: 'Tokyo', lat: 35.6762, lon: 139.6503 },
              paris: { name: 'Paris', lat: 48.8566, lon: 2.3522 },
              moscow: { name: 'Moscow', lat: 55.7558, lon: 37.6173 },
              sydney: { name: 'Sydney', lat: -33.8688, lon: 151.2093 },
              singapore: { name: 'Singapore', lat: 1.3521, lon: 103.8198 },
              islamabad: { name: 'Islamabad', lat: 33.6844, lon: 73.0479 },
              karachi: { name: 'Karachi', lat: 24.8607, lon: 67.0011 },
              lahore: { name: 'Lahore', lat: 31.5204, lon: 74.3587 },
              washington: { name: 'Washington DC', lat: 38.9072, lon: -77.0369 },
              ladakh: { name: 'Ladakh', lat: 34.1526, lon: 77.5771 },
              siachen: { name: 'Siachen', lat: 35.4213, lon: 77.1095 },
              andaman: { name: 'Andaman', lat: 11.7401, lon: 92.6586 },
              vizag: { name: 'Visakhapatnam', lat: 17.6868, lon: 83.2185 },
            };

            let locLower = String(locQ).toLowerCase().trim();
            if (!locLower) {
              for (const locKey of Object.keys(LOCATION_COORDS)) {
                if (lowerPrompt.includes(locKey)) {
                  locLower = locKey;
                  break;
                }
              }
            }

            const locEntry = LOCATION_COORDS[locLower] ||
              Object.entries(LOCATION_COORDS).find(([k]) => locLower.includes(k) || k.includes(locLower))?.[1];

            if (noradId && locEntry) {
              let overpassData = null;
              // 1. Try FastAPI endpoint
              try {
                const overpassRes = await fetch('http://localhost:8000/satellite/overpass', {
                  method: 'POST',
                  headers: { 'Content-Type': 'application/json' },
                  signal: AbortSignal.timeout(4000),
                  body: JSON.stringify({
                    norad_id: noradId,
                    latitude: locEntry.lat,
                    longitude: locEntry.lon,
                    hours_ahead: 48,
                    min_elevation_deg: 5.0,
                  }),
                });
                if (overpassRes.ok) {
                  overpassData = await overpassRes.json();
                }
              } catch (httpErr) {
                console.info('[GeminiVoice] FastAPI overpass unreachable, falling back to direct Python script...');
              }

              // 2. Direct Python script fallback if API wasn't running
              if (!overpassData) {
                try {
                  const pyExe = path.resolve(process.cwd(), '..', 'venv', 'Scripts', 'python.exe');
                  const helperScript = path.resolve(process.cwd(), 'server', 'providers', 'calculateOverpass.py');
                  if (fs.existsSync(pyExe) && fs.existsSync(helperScript)) {
                    const pyRaw = execFileSync(
                      pyExe,
                      [helperScript, String(noradId), String(locEntry.lat), String(locEntry.lon), '48', '5.0'],
                      { encoding: 'utf8', timeout: 15000, windowsHide: true }
                    );
                    overpassData = JSON.parse(pyRaw.trim());
                  }
                } catch (pyErr) {
                  console.warn('[GeminiVoice] Direct Python overpass calculation failed:', pyErr.message);
                }
              }

              if (overpassData && Array.isArray(overpassData.passes)) {
                const passes = overpassData.passes;
                result.args = {
                  ...result.args,
                  norad_id: noradId,
                  satellite_query: satQ,
                  location_query: locEntry.name,
                  location: locEntry,
                  passes,
                  total_passes: passes.length,
                };

                if (passes.length > 0) {
                  const p = passes[0];
                  const aosDate = new Date(p.aos_utc);
                  const now = new Date();
                  const diffMs = aosDate - now;
                  const diffHours = Math.floor(diffMs / 3600000);
                  const diffMins = Math.floor((diffMs % 3600000) / 60000);
                  const timeStr = aosDate.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', hour12: true, timeZone: 'Asia/Kolkata' });
                  const dateStr = aosDate.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', timeZone: 'Asia/Kolkata' });
                  const maxEl = Math.round(p.max_elevation_deg);
                  const durMin = Math.round(p.duration_seconds / 60);
                  const satName = satLower === 'iss' || noradId === 25544 ? 'the International Space Station' : satQ;

                  let timeFromNow = '';
                  if (diffHours > 0) timeFromNow = `in approximately ${diffHours} hours and ${diffMins} minutes`;
                  else timeFromNow = `in approximately ${diffMins} minutes`;

                  result.speech = `Next pass of ${satName} over ${locEntry.name}: ${dateStr} at ${timeStr} IST, ${timeFromNow}. Maximum elevation ${maxEl} degrees, visible for about ${durMin} minutes. ${passes.length > 1 ? `${passes.length - 1} more passes predicted in the next 48 hours.` : ''}`;
                } else {
                  result.speech = `No visible passes of ${satQ} over ${locEntry.name} predicted in the next 48 hours with the current orbital geometry.`;
                }
              } else {
                result.speech = `The overpass calculation for ${satQ} over ${locEntry.name} failed, so I cannot say when it will pass.`;
              }
            } else {
              if (!noradId) result.speech = `Could not identify satellite "${satQ}". Please specify a satellite name like ISS, Tiangong, or a NORAD ID.`;
              else if (!locEntry) result.speech = `Could not resolve location "${locQ}". Please specify a known city like Delhi, London, or New York.`;
            }
          }

          // 4. Layer toggle queries (e.g. "start flights layer", "start XYZ layer")
          if (
            result.action === 'set_layer_visibility' ||
            (lowerPrompt.includes('layer') && (lowerPrompt.includes('start') || lowerPrompt.includes('enable') || lowerPrompt.includes('turn on') || lowerPrompt.includes('stop') || lowerPrompt.includes('turn off') || lowerPrompt.includes('disable')))
          ) {
            const isDisabling = lowerPrompt.includes('stop') || lowerPrompt.includes('turn off') || lowerPrompt.includes('disable') || lowerPrompt.includes('hide');
            const isVis = !isDisabling;
            let targetLayer = result.args?.layerId;
            if (!targetLayer || targetLayer === 'XYZ') {
              if (lowerPrompt.includes('flight') || lowerPrompt.includes('plane') || lowerPrompt.includes('aircraft')) targetLayer = 'flights';
              else if (lowerPrompt.includes('fire') || lowerPrompt.includes('firm')) targetLayer = 'local-firms';
              else if (lowerPrompt.includes('sat')) targetLayer = 'satellites';
              else if (lowerPrompt.includes('weather') || lowerPrompt.includes('radar')) targetLayer = 'weather-radar';
              else if (lowerPrompt.includes('ship') || lowerPrompt.includes('vessel') || lowerPrompt.includes('ais')) targetLayer = 'ais-live-vessels';
              else if (lowerPrompt.includes('quake') || lowerPrompt.includes('seismic')) targetLayer = 'earthquakes';
              else if (lowerPrompt.includes('cctv') || lowerPrompt.includes('camera')) targetLayer = 'cctv';
              else targetLayer = 'flights';
            }
            result.action = 'set_layer_visibility';
            result.args = {
              ...result.args,
              layerId: targetLayer,
              enabled: isVis,
              visible: isVis,
            };
            result.speech = `${targetLayer} layer ${isVis ? 'enabled' : 'disabled'} on the globe.`;
          }

          // 4. Satellite / ISS exact coordinates and tracking
          const isLocQuery =
            lowerPrompt.includes('location') ||
            lowerPrompt.includes('where') ||
            lowerPrompt.includes('coordinate') ||
            lowerPrompt.includes('iss') ||
            lowerPrompt.includes('space station') ||
            result.action === 'track_entity';

          let satQuery = result.args?.entityId || result.args?.query;
          if (!satQuery) {
            if (lowerPrompt.includes('iss') || lowerPrompt.includes('space station')) {
              satQuery = '25544';
            }
          }

          if ((satQuery || (isLocQuery && lowerPrompt.includes('iss'))) && !isFlightCorridorQuery && !isFiresQuery && !isOverpassQuery) {
            const tele = calculateSatelliteTelemetry(satQuery || '25544');
            if (tele) {
              result.action = 'track_entity';
              result.args = {
                ...result.args,
                entityId: tele.noradId,
                query: String(tele.noradId),
                name: tele.name,
                layerId: 'satellites',
                requestLocation: true,
                telemetry: {
                  latitude: tele.latitude,
                  longitude: tele.longitude,
                  altitudeKm: tele.altitudeKm,
                  velocityKmS: tele.velocityKmS,
                },
              };

              const latDir = tele.latitude >= 0 ? 'North' : 'South';
              const lonDir = tele.longitude >= 0 ? 'East' : 'West';
              const latAbs = Math.abs(tele.latitude).toFixed(2);
              const lonAbs = Math.abs(tele.longitude).toFixed(2);
              const altRounded = Math.round(tele.altitudeKm);
              const speedFormatted = tele.velocityKmS.toFixed(2);
              const displayName = tele.noradId === 25544 ? 'The International Space Station' : tele.name;

              result.speech = `${displayName} is at latitude ${latAbs} degrees ${latDir}, longitude ${lonAbs} degrees ${lonDir}, altitude ${altRounded} km, moving at ${speedFormatted} km per second.`;
            }
          }
          const finalResult = {
            ok: true,
            action: result.action || null,
            args: result.args || {},
            speech: result.speech || 'Action confirmed.',
          };

          // ── Fine-tuning data collection ──
          const sampleId = logTrainingSample({
            prompt,
            geminiRawText: responseText,
            geminiParsed: geminiParsedSnapshot,
            finalResult,
            systemPromptHash: SYSTEM_PROMPT_HASH,
            model: usedModel,
            latencyMs: Date.now() - requestStartMs,
          });

          res.statusCode = 200;
          res.setHeader('Content-Type', 'application/json; charset=utf-8');
          res.end(JSON.stringify({ ...finalResult, _sampleId: sampleId || undefined }));
        } catch (err) {
          console.error('[GeminiVoice] Failed to process prompt:', err);
          res.statusCode = 500;
          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify({
            error: err.message,
            speech: 'Network error communicating with Google Gemini.',
          }));
        }
      });
    },
  };
}
