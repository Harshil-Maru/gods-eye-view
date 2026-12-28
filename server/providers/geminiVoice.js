import fs from 'node:fs';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import {
  twoline2satrec,
  propagate,
  gstime,
  eciToGeodetic,
  degreesLat,
  degreesLong,
} from 'satellite.js';
import { tleCatalogNumber } from '../../src/sources/tle.js';
import { firstAnswer } from '../../src/voice/firstAnswer.js';
import {
  commandInText,
  overpassSpeech,
  pickSatellite,
  resolveVoiceCommand,
} from '../../src/voice/voiceCommands.js';
import { argusAuthorization } from './argusLogin.js';
import { makeRateLimiter } from './common/rate-limit.js';
import { logTrainingSample, hashSystemPrompt } from './finetuneLogger.js';

const CACHE_DIR = path.join(process.cwd(), '.gev-cache');

// Older orbits give a position that can be hundreds of kilometers off
const MAX_ORBIT_AGE_DAYS = 14;
// Gemini has a free quota and costs money after that. ARGUS itself has the same limit
// (HOURLY_REQUESTS in its config/settings.py)
const GEMINI_COMMANDS_PER_HOUR = 100;
const ARGUS_URL = process.env.ARGUS_API_URL || 'http://127.0.0.1:8000';

/** Satellites from the CelesTrak lists that this server has already loaded. */
function readSatellites(filename) {
  try {
    const raw = JSON.parse(
      fs.readFileSync(path.join(CACHE_DIR, filename), 'utf8'),
    );
    const lines = String(raw.body || '')
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter(Boolean);
    const satellites = [];
    for (let i = 0; i < lines.length - 2; i += 3) {
      const [name, line1, line2] = lines.slice(i, i + 3);
      if (!line1.startsWith('1 ') || !line2.startsWith('2 ')) continue;
      satellites.push({ noradId: tleCatalogNumber(line1), name, line1, line2 });
    }
    return satellites;
  } catch {
    return []; // Not loaded yet
  }
}

/**
 * Find a satellite and calculate where it is now (SGP4).
 * @param {number|string} query NORAD number or name
 * @returns {Object|null} Without a position if its orbit is too old
 */
export function calculateSatelliteTelemetry(query) {
  const satellites = [
    'celestrak-stations.json',
    'celestrak-visual.json',
    'celestrak-active.json',
  ].flatMap(readSatellites);
  const found = pickSatellite(query, satellites);
  if (!found) return null;

  const { noradId, name } = found;
  const now = new Date();
  const satrec = twoline2satrec(found.line1, found.line2);
  const ageDays = now / 86400000 + 2440587.5 - satrec.jdsatepoch;
  const state = ageDays <= MAX_ORBIT_AGE_DAYS ? propagate(satrec, now) : null;
  if (!state?.position || !state.velocity) return { noradId, name };

  const geo = eciToGeodetic(state.position, gstime(now));
  return {
    noradId,
    name,
    latitude: degreesLat(geo.latitude),
    longitude: degreesLong(geo.longitude),
    altitudeKm: geo.height,
    velocityKmS: Math.hypot(
      state.velocity.x,
      state.velocity.y,
      state.velocity.z,
    ),
  };
}

/**
 * Passes in the next 48 hours, from the ARGUS API or else from its Python code.
 * @returns {Promise<Array|null>} null if they could not be calculated
 */
async function calculatePasses(noradId, place) {
  let data = null;
  try {
    const res = await fetch(`${ARGUS_URL}/satellite/overpass`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...argusAuthorization() },
      signal: AbortSignal.timeout(15000),
      body: JSON.stringify({
        norad_id: noradId,
        latitude: place.lat,
        longitude: place.lon,
        hours_ahead: 48,
        min_elevation_deg: 5.0,
      }),
    });
    if (res.ok) data = await res.json();
  } catch {
    console.info('[GeminiVoice] ARGUS API not available, using its Python code directly');
  }

  if (!data) {
    try {
      const pyExe = path.resolve(process.cwd(), '..', 'venv', 'Scripts', 'python.exe');
      const helperScript = path.resolve(process.cwd(), 'server', 'providers', 'calculateOverpass.py');
      const args = [helperScript, noradId, place.lat, place.lon, 48, 5].map(String);
      const { stdout } = await promisify(execFile)(pyExe, args, {
        encoding: 'utf8',
        timeout: 30000,
        windowsHide: true,
      });
      data = JSON.parse(stdout.trim());
    } catch (err) {
      console.warn('[GeminiVoice] Overpass calculation failed:', err.message);
    }
  }
  // Without an orbit the calculation answers with an error and an empty list
  return !data?.error && Array.isArray(data?.passes) ? data.passes : null;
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
12. "ask_argus": Answer a question. ARGUS answers with its own data: facts about a satellite, how many satellites a country has, threats, conflicts, space weather, or anything else about space.
   Args: {}
13. null: Only for greetings and small talk.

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

- When the user asks a question of fact, YOU MUST ALWAYS CHOOSE "ask_argus". Never answer it yourself in "speech".
  Examples: "who operates Cartosat 3", "how many satellites does India have", "which Chinese satellites watch Taiwan", "how is the space weather", "what is a geostationary orbit".
- Never guess. If the command does not say which satellite, place or layer is meant, leave that argument out.
- Never state positions, altitudes, distances, times, counts or other live values in "speech": the system calculates them. If you do not know an answer, say so.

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
  const mayAskGemini = makeRateLimiter({
    windowMs: 60 * 60_000,
    max: GEMINI_COMMANDS_PER_HOUR,
  });
  const installMiddleware = (server) => {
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

      const apiKey = process.env.GEMINI_API_KEY?.trim();

      try {
        const candidateModels = [
          'gemini-3.5-flash-lite',
          'gemini-3.5-flash',
          'gemini-3.8-flash',
          'gemini-flash-latest',
          'gemini-flash-lite-latest',
        ];

        const askGemini = async (model, signal) => {
          const geminiRes = await fetch(
            `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${apiKey}`,
            {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              signal,
              body: JSON.stringify({
                contents: [{ parts: [{ text: prompt }] }],
                systemInstruction: { parts: [{ text: SYSTEM_INSTRUCTIONS }] },
                generationConfig: { responseMimeType: 'application/json' },
              }),
            },
          );
          if (geminiRes.ok) return geminiRes.json();
          const text = (await geminiRes.text()).slice(0, 200);
          console.warn(`[GeminiVoice] ${model} returned ${geminiRes.status}: ${text}`);
          throw new Error(`Gemini answered with an error (${geminiRes.status}).`);
        };

        let geminiData = null;
        let usedModel = 'none';
        let command = null;
        try {
          if (!apiKey) throw new Error('GEMINI_API_KEY is not set in .env');
          if (!mayAskGemini('all'))
            throw new Error(
              `Gemini was asked ${GEMINI_COMMANDS_PER_HOUR} times in the last hour, which is the limit`,
            );
          ({ answer: geminiData, model: usedModel } = await firstAnswer(
            candidateModels,
            askGemini,
          ));
        } catch (err) {
          console.warn('[GeminiVoice]', err.message);
          // A clear command does not need the language model, and ARGUS answers many
          // questions without it
          command = commandInText(prompt) ?? { action: 'ask_argus' };
        }

        const responseText = geminiData?.candidates?.[0]?.content?.parts?.[0]?.text || '{}';

        let result;
        try {
          result = JSON.parse(responseText);
        } catch {
          result = {};
        }
        if (command) result = command;
        if (!result || typeof result !== 'object') result = {};

        // Snapshot Gemini's raw parsed output BEFORE post-processing modifies it
        const geminiParsedSnapshot = { ...result, args: { ...(result.args || {}) } };

        const finalResult = {
          ok: true,
          ...resolveVoiceCommand(result, prompt, calculateSatelliteTelemetry),
        };
        if (finalResult.action === 'satellite_overpass') {
          const { norad_id, satellite_query, location } = finalResult.args;
          const passes = await calculatePasses(norad_id, location);
          if (passes) {
            finalResult.args.passes = passes;
            finalResult.args.total_passes = passes.length;
            finalResult.speech = overpassSpeech(
              satellite_query,
              location.name,
              passes,
            );
          } else {
            finalResult.action = null;
            finalResult.args = {};
            finalResult.speech = `The overpass calculation for ${satellite_query} over ${location.name} failed, so I cannot say when it will pass.`;
          }
        }

        // ── Fine-tuning data collection ──
        const sampleId = geminiData && logTrainingSample({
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
  };

  return {
    name: 'gemini-voice-proxy',
    configureServer: installMiddleware,
    configurePreviewServer: installMiddleware,
  };
}
