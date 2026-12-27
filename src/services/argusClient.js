/**
 * @module argusClient
 * @description Frontend API client connecting ARGUS UI to the ARGUS Satellite Intelligence backend.
 */

const SUMMARY_CACHE = new Map();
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
    throw new Error(reason || `ARGUS answered with an error (${res.status}).`);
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
    return { success: false, error: err.message, satellites: [] };
  }
}

export const argusClient = {
  /**
   * Fetch consolidated satellite summary (Identity, Physical, Telemetry, Mission, Orbit Check).
   * @param {number|string} noradId
   * @returns {Promise<Object|null>}
   */
  async getSummary(noradId) {
    const id = Number(noradId);
    if (!Number.isFinite(id) || id <= 0) return null;

    if (SUMMARY_CACHE.has(id)) {
      return SUMMARY_CACHE.get(id);
    }

    try {
      const res = await fetch(`/api/argus/satellite/${id}/summary`, {
        signal: AbortSignal.timeout(60000),
      });
      if (!res.ok) return null;
      const data = await res.json();
      if (data && !data.error) {
        SUMMARY_CACHE.set(id, data);
        return data;
      }
      return null;
    } catch (err) {
      console.warn(`[ARGUS] Summary fetch for NORAD ${id} failed:`, err);
      return null;
    }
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
   * Fetch evidence-grounded RAG intelligence report for a satellite.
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
