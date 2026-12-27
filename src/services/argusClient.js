/**
 * @module argusClient
 * @description Frontend API client connecting ARGUS UI to the ARGUS Satellite Intelligence backend.
 */

// Several parts of the page ask for the same satellite at once. The answer contains its
// position, so it is not kept longer than that takes.
const SUMMARY_CACHE_MS = 5_000;
const summaries = new Map(); // NORAD number -> { time, answer }
const WEATHER_CACHE_TTL_MS = 60_000;
let lastWeather = null;
let lastWeatherTime = 0;

/**
 * The orbit check in a few words. A check without sister satellites is weak.
 * @param {Object} summary
 * @returns {string}
 */
export function orbitCheckText(summary) {
  if (typeof summary.is_anomaly !== 'boolean') return 'NO DATA';
  const result = summary.is_anomaly ? 'UNUSUAL ORBIT' : 'NORMAL';
  return summary.anomaly_weak_check ? `${result} (WEAK CHECK)` : result;
}

/**
 * Text from a data source, made safe to be part of HTML. A manipulated satellite name
 * could otherwise run code in the page.
 * @param {*} text
 * @returns {string}
 */
export function escapeHtml(text) {
  return String(text ?? '').replace(
    /[&<>"']/g,
    (character) => `&#${character.charCodeAt(0)};`,
  );
}

/**
 * How many satellites have a similar orbit. No group is a result, a missing model is not.
 * @param {Object} summary
 * @returns {string}
 */
export function orbitGroupText(summary) {
  if (!Number.isFinite(summary.orbit_group_size)) return 'NO DATA';
  if (summary.orbit_group_size === 0) return 'NO GROUP';
  return `${summary.orbit_group_size.toLocaleString('en-US')} SATELLITES`;
}

/**
 * How many sudden orbit changes were found. Too few stored orbits is not the same as none.
 * @param {Object} summary
 * @returns {string}
 */
export function orbitChangesText(summary) {
  if (!Number.isFinite(summary.orbit_changes)) return 'NO DATA';
  return summary.orbit_changes === 0
    ? 'NONE'
    : `${summary.orbit_changes} FOUND`;
}

/**
 * The mission. If no source gives it, ARGUS may have an estimate, which must be marked as one.
 * @param {Object} summary
 * @returns {string}
 */
export function missionText(summary) {
  if (summary.mission) return summary.mission;
  return summary.mission_estimate
    ? `${summary.mission_estimate} (estimate)`
    : 'N/A';
}

/**
 * Ask ARGUS. Every failure becomes an Error whose message can be shown to the user.
 * @param {string} path
 * @param {number} seconds How long to wait
 * @returns {Promise<Object>}
 */
async function ask(path, seconds) {
  let res;
  let data;
  try {
    res = await fetch(`/api/argus/${path}`, {
      signal: AbortSignal.timeout(seconds * 1000),
    });
    data = JSON.parse(await res.text());
  } catch (err) {
    if (err.name === 'TimeoutError') {
      throw new Error(`ARGUS did not answer within ${seconds} seconds.`);
    }
    throw new Error(
      res
        ? `ARGUS answered with an error (${res.status}).`
        : 'ARGUS cannot be reached.',
    );
  }
  if (data?.offline) {
    throw new Error('ARGUS is not running. Start it with: python run_api.py');
  }
  if (!res.ok || !data) {
    const reason = typeof data?.detail === 'string' ? data.detail : data?.error;
    throw Object.assign(
      new Error(reason || `ARGUS answered with an error (${res.status}).`),
      { data },
    );
  }
  return data;
}

/**
 * Search for satellites. A failed search is told apart from an empty sky:
 * it has `success: false` and the reason in `error`.
 * @param {string} path
 * @returns {Promise<Object>}
 */
async function discover(path) {
  try {
    const data = await ask(path, 90); // The source behind it is often slow
    return data.success === false
      ? { ...data, error: data.error || 'ARGUS gave no reason.' }
      : data;
  } catch (err) {
    console.error(`[ARGUS] ${path} failed:`, err);
    return {
      satellites: [],
      ...err.data,
      success: false,
      error: err.message,
    };
  }
}

export const argusClient = {
  /**
   * Fetch consolidated satellite summary (Identity, Physical, Telemetry, Mission, Orbit Check).
   * @param {number|string} noradId
   * @returns {Promise<Object|null>}
   */
  async getSummary(noradId) {
    return (await argusClient.loadSummary(noradId)).summary ?? null;
  },

  /**
   * Like getSummary, but says why there is no summary.
   * @param {number|string} noradId
   * @returns {Promise<{summary?: Object, error?: string}>}
   */
  loadSummary(noradId) {
    const id = Number(noradId);
    if (!Number.isInteger(id) || id <= 0) {
      return Promise.resolve({ error: 'This is not a NORAD number.' });
    }
    const known = summaries.get(id);
    if (known && Date.now() - known.time < SUMMARY_CACHE_MS)
      return known.answer;

    const answer = ask(`satellite/${id}/summary`, 60).then(
      (summary) => ({ summary }),
      (err) => {
        console.warn(`[ARGUS] Summary for NORAD ${id} failed:`, err);
        summaries.delete(id);
        return { error: err.message };
      },
    );
    // A slow answer is new when it arrives, not when it was asked for
    const entry = { time: Infinity, answer };
    summaries.set(id, entry);
    answer.then(() => {
      entry.time = Date.now();
    });
    return answer;
  },

  /**
   * Fetch multi-source Satellite DNA with TLE lines.
   * @param {number|string} noradId
   * @returns {Promise<Object|null>}
   */
  async getDna(noradId) {
    const id = Number(noradId);
    if (!Number.isFinite(id) || id <= 0) return null;

    try {
      const res = await fetch(`/api/argus/satellite/${id}/dna`, {
        signal: AbortSignal.timeout(15000),
      });
      if (!res.ok) return null;
      return await res.json();
    } catch (err) {
      console.warn(`[ARGUS] DNA fetch for NORAD ${id} failed:`, err);
      return null;
    }
  },

  /**
   * Fetch the report about a satellite. ARGUS has checked its numbers.
   * @param {number|string} noradId
   * @returns {Promise<{report?: string, error?: string}>} The report, or why there is none
   */
  async getReport(noradId) {
    try {
      // A report takes more than a minute when the language model is busy
      const { report } = await ask(`satellite/${noradId}/report`, 150);
      return report ? { report } : { error: 'ARGUS sent an empty report.' };
    } catch (err) {
      console.error(`[ARGUS] Report for NORAD ${noradId} failed:`, err);
      return { error: err.message };
    }
  },

  /**
   * Fetch live space weather from NOAA (Kp-index, solar wind).
   * @returns {Promise<Object|null>}
   */
  async getSpaceWeather() {
    const now = Date.now();
    if (lastWeather && now - lastWeatherTime < WEATHER_CACHE_TTL_MS) {
      return lastWeather;
    }

    try {
      const res = await fetch('/api/argus/weather', {
        signal: AbortSignal.timeout(10000),
      });
      if (!res.ok) return null;
      const data = await res.json();
      lastWeather = data;
      lastWeatherTime = now;
      return data;
    } catch (err) {
      console.warn('[ARGUS] Space weather fetch failed:', err);
      return null;
    }
  },

  /**
   * Discover satellites overhead given coordinates.
   * @param {number} lat
   * @param {number} lon
   * @returns {Promise<Object>} With `success: false` and `error` if the search failed
   */
  discoverOverhead(lat, lon) {
    return discover(`discover/above?latitude=${lat}&longitude=${lon}`);
  },

  /**
   * Discover satellites over a strategic POI (e.g. ladakh, loc, siachen).
   * @param {string} locationKey
   * @returns {Promise<Object>} With `success: false` and `error` if the search failed
   */
  discoverStrategicLocation(locationKey) {
    return discover(`discover/location/${encodeURIComponent(locationKey)}`);
  },

  /**
   * Discover adversary threat vectors over a strategic location.
   * @param {string} locationKey
   * @returns {Promise<Object>} With `success: false` and `error` if the search failed
   */
  discoverThreats(locationKey) {
    return discover(`discover/threats/${encodeURIComponent(locationKey)}`);
  },

  /**
   * List all strategic defense locations cataloged by ARGUS.
   * @returns {Promise<Object|null>}
   */
  async listLocations() {
    try {
      const res = await fetch('/api/argus/locations', {
        signal: AbortSignal.timeout(10000),
      });
      if (!res.ok) return null;
      return await res.json();
    } catch (err) {
      console.warn('[ARGUS] Failed to fetch locations:', err);
      return null;
    }
  },

  /**
   * Execute full multi-stage AI analysis pipeline.
   * @param {Object} params
   * @returns {Promise<Object|null>}
   */
  async analyze(params) {
    try {
      const res = await fetch('/api/argus/analyze', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(params),
        signal: AbortSignal.timeout(60000),
      });
      if (!res.ok) return null;
      return await res.json();
    } catch (err) {
      console.error('[ARGUS] Full analysis failed:', err);
      return null;
    }
  },
};
