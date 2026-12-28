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
  if (typeof summary.is_anomaly !== 'boolean') return 'No data';
  const result = summary.is_anomaly ? 'Unusual orbit' : 'Normal';
  return summary.anomaly_weak_check ? `${result} (weak check)` : result;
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
  if (!Number.isFinite(summary.orbit_group_size)) return 'No data';
  if (summary.orbit_group_size === 0) return 'No group';
  return `${summary.orbit_group_size.toLocaleString('en-US')} satellites`;
}

/**
 * How many sudden orbit changes were found. Too few stored orbits is not the same as none.
 * @param {Object} summary
 * @returns {string}
 */
export function orbitChangesText(summary) {
  if (!Number.isFinite(summary.orbit_changes)) return 'No data';
  return summary.orbit_changes === 0
    ? 'None'
    : `${summary.orbit_changes} found`;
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

/** A day in words, e.g. "20 Nov 1998". */
export function dayText(time) {
  const date = new Date(time);
  return Number.isNaN(date.getTime())
    ? String(time)
    : date.toLocaleDateString('en-GB', {
        day: 'numeric',
        month: 'short',
        year: 'numeric',
        timeZone: 'UTC',
      });
}

/** The place on the ground below a satellite, or N/A. */
export function positionText({ latitude, longitude }) {
  if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) return 'N/A';
  return `${Math.abs(latitude).toFixed(2)}° ${latitude < 0 ? 'S' : 'N'}, ${Math.abs(longitude).toFixed(2)}° ${longitude < 0 ? 'W' : 'E'}`;
}

/**
 * The answer to a question about one satellite: whose it is, what it does, where it is.
 * @param {Object} summary
 * @returns {string} Markdown
 */
export function summaryText(summary) {
  const { norad_id: id, name, launch_date: launched } = summary;
  const mission = missionText(summary);
  const facts = [
    ['Operator', summary.operator],
    ['Country', summary.country_name ?? summary.country],
    ['Mission', mission === 'N/A' ? null : mission],
    ['Launched', launched && dayText(launched)],
    ['Status', summary.status],
  ].map(([label, value]) => `${label}: ${value || 'not known'}.`);
  const position = positionText(summary);
  const now =
    position === 'N/A'
      ? 'Its position is not known.'
      : `Now it is ${Math.round(summary.altitude_km)} km above ${position}, at ${summary.velocity_km_s.toFixed(1)} km/s.`;
  return [
    `**${name || `NORAD ${id}`}**, NORAD number ${id}.`,
    ...facts,
    now,
  ].join(' ');
}

/**
 * Ask ARGUS. Every failure becomes an Error whose message can be shown to the user.
 * @param {string} path
 * @param {number} seconds How long to wait
 * @param {Object} [body] Sent with POST
 * @returns {Promise<Object>}
 */
async function ask(path, seconds, body) {
  let res;
  let data;
  try {
    res = await fetch(`/api/argus/${path}`, {
      ...(body && {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      }),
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

export const argusClient = {
  /**
   * Ask a question in words. `kind` says what the answer is (see agent/ask.py).
   * @param {string} question
   * @param {Array<{role: string, content: string}>} [history] The messages before it
   * @param {{latitude: number, longitude: number}|null} [view] What the globe shows
   * @returns {Promise<Object>} With `kind: 'error'` and the reason in `text` if it failed
   */
  async askQuestion(question, history = [], view = null) {
    try {
      // ARGUS itself answers after 150 seconds at the latest
      const answer = await ask('ask', 170, { question, history, ...view });
      if (answer.kind !== 'satellite') return answer;
      // So far it is only clear which satellite is meant
      const { summary, error } = await argusClient.loadSummary(answer.norad_id);
      return summary
        ? { ...answer, text: summaryText(summary) }
        : { ...answer, kind: 'error', text: error };
    } catch (err) {
      console.error('[ARGUS] Question failed:', err);
      return { kind: 'error', text: err.message, satellites: [] };
    }
  },

  /**
   * How much ARGUS has stored. Also shows whether it is running.
   * @returns {Promise<{status?: Object, error?: string}>}
   */
  async getStatus() {
    try {
      return { status: await ask('status', 20) };
    } catch (err) {
      return { error: err.message };
    }
  },

  /** Ends the session of this browser. After that the page is the login page. */
  async logOut() {
    await fetch('/logout', { method: 'POST' });
    window.location.reload();
  },

  /**
   * What ARGUS has stored about a satellite over time: orbits, changed values, analyses.
   * @param {number|string} noradId
   * @returns {Promise<{history?: Object, error?: string}>}
   */
  async getHistory(noradId) {
    try {
      return { history: await ask(`satellite/${noradId}/history`, 60) };
    } catch (err) {
      return { error: err.message };
    }
  },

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
};
