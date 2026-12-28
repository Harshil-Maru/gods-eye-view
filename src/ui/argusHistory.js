/**
 * What ARGUS has stored about a satellite over time: two curves (height and tilt of its
 * orbit), sudden changes, values that a source changed, and earlier analyses.
 * @module ui/argusHistory
 */
import { dayText, escapeHtml } from '../services/argusClient.js';
import { count } from './argusText.js';

const WIDTH = 276;
const HEIGHT = 78;
const LEFT = 42;
const RIGHT = 270;
const TOP = 6;
const BOTTOM = 62;
const FEWEST_POINTS = 3;
// Where there is no orbit for much longer than usual, the curve has a gap
const GAP = 10;

const CURVES = [
  { key: 'height_km', title: 'MEAN HEIGHT, KM', unit: ' km', least: 0.2 },
  { key: 'tilt_deg', title: 'TILT TO THE EQUATOR, °', unit: '°', least: 0.02 },
];

/** Round numbers for the axis, and how many decimals they need. */
function ticks(low, high) {
  const rough = (high - low) / 3;
  const power = 10 ** Math.floor(Math.log10(rough));
  const step = [1, 2, 5, 10].map((n) => n * power).find((n) => n >= rough);
  const digits = Math.max(0, -Math.floor(Math.log10(step) + 1e-9));
  const first = Math.ceil(low / step);
  const amount = Math.floor(high / step) - first + 1;
  return Array.from({ length: amount }, (_, i) => ({
    value: (first + i) * step,
    text: ((first + i) * step).toLocaleString('en-US', {
      minimumFractionDigits: digits,
      maximumFractionDigits: digits,
    }),
  }));
}

/** Positions of the points and of the axis. Very small ranges are not blown up. */
function scale(points, { key, least }) {
  const times = points.map((point) => Date.parse(point.time));
  const values = points.map((point) => point[key]);
  const [low, high] = [Math.min(...values), Math.max(...values)];
  const middle = (low + high) / 2;
  const half = Math.max(high - low, least) * 0.56;
  const [start, end] = [times[0], times.at(-1)];
  return {
    low,
    high,
    x: (time) => LEFT + ((time - start) / (end - start || 1)) * (RIGHT - LEFT),
    y: (value) =>
      BOTTOM - ((value - middle + half) / (2 * half)) * (BOTTOM - TOP),
    ticks: ticks(middle - half, middle + half),
    times,
    values,
  };
}

function curveHtml(points, curve, changes) {
  const { low, high, x, y, times, values, ...axis } = scale(points, curve);
  const steps = times.slice(1).map((time, i) => time - times[i]);
  const usual = [...steps].sort((a, b) => a - b)[Math.floor(steps.length / 2)];
  const line = values.map((value, i) => {
    const isNew = i === 0 || steps[i - 1] > GAP * usual;
    return `${isNew ? 'M' : 'L'}${x(times[i]).toFixed(1)} ${y(value).toFixed(1)}`;
  });
  const grid = axis.ticks.map(
    ({ value, text }) =>
      `<line class="argus-grid" x1="${LEFT}" x2="${RIGHT}" y1="${y(value).toFixed(1)}" y2="${y(value).toFixed(1)}"/>` +
      `<text x="${LEFT - 4}" y="${(y(value) + 3).toFixed(1)}" text-anchor="end">${text}</text>`,
  );
  const marks = changes
    .map(({ after, before }) => (Date.parse(after) + Date.parse(before)) / 2)
    .filter((time) => time >= times[0] && time <= times.at(-1))
    .map(
      (time) =>
        `<line class="argus-mark" x1="${x(time).toFixed(1)}" x2="${x(time).toFixed(1)}" y1="${BOTTOM - 8}" y2="${BOTTOM}"/>`,
    );
  const said = `${curve.title.split(',')[0].toLowerCase()} from ${low} to ${high}${curve.unit}, ${dayText(points[0].time)} to ${dayText(points.at(-1).time)}`;
  return `
    <div class="argus-curve-title">${curve.title}</div>
    <svg viewBox="0 0 ${WIDTH} ${HEIGHT}" role="img" aria-label="${escapeHtml(said)}">
      ${grid.join('')}
      <line class="argus-grid" x1="${LEFT}" x2="${RIGHT}" y1="${BOTTOM}" y2="${BOTTOM}"/>
      ${marks.join('')}
      <path class="argus-line" d="${line.join('')}"/>
      <line class="argus-cross" y1="${TOP}" y2="${BOTTOM}"/>
      <circle class="argus-dot" r="4"/>
      <text x="${LEFT}" y="${HEIGHT - 4}">${dayText(points[0].time)}</text>
      <text x="${RIGHT}" y="${HEIGHT - 4}" text-anchor="end">${dayText(points.at(-1).time)}</text>
    </svg>`;
}

const minute = (time) => `${dayText(time)}, ${time.slice(11, 16)}`;

function pointText(point) {
  return `${minute(point.time)} UTC: ${count(point.height_km)} km, ${point.tilt_deg}°`;
}

function orbitsHtml({ orbits, recent }) {
  const { count: stored, points } = orbits;
  if (!stored) return '<p>ARGUS has not stored an orbit of it yet.</p>';
  const range =
    stored === 1
      ? `1 stored orbit, of ${minute(points[0].time)} UTC`
      : `${count(stored)} stored orbits, ${dayText(points[0].time)} to ${dayText(points.at(-1).time)}`;
  if (points.length < FEWEST_POINTS) {
    return `<p>${range}. Too few for a curve.</p><ul>${points
      .map((point) => `<li>${pointText(point)}</li>`)
      .join('')}</ul>`;
  }
  const changes = recent?.changes ?? [];
  const some =
    points.length < stored
      ? ` The curves show ${points.length} of them, evenly chosen.`
      : '';
  const rows = points.map(
    (point) =>
      `<tr><td>${minute(point.time)}</td><td>${count(point.height_km)}</td><td>${point.tilt_deg}</td></tr>`,
  );
  const list = changes.map(
    (change) =>
      `<li>${minute(change.after)} to ${minute(change.before)} UTC: ${changeText(change)}</li>`,
  );
  return `
    <p>${range}.${some}</p>
    <div class="argus-curves" tabindex="0" role="group" aria-label="Curves of the stored orbits. Use the arrow keys to read the values.">
      <output class="argus-readout">${pointText(points.at(-1))}</output>
      ${CURVES.map((curve) => curveHtml(points, curve, changes)).join('')}
    </div>
    ${
      list.length
        ? `<p><i class="argus-mark-key"></i>Sudden changes in the last 90 days:</p><ul>${list.join('')}</ul>`
        : ''
    }
    <details>
      <summary>Show the curves as a table</summary>
      <div class="argus-scroll"><table>
        <tr><th>Time (UTC)</th><th>Height, km</th><th>Tilt, °</th></tr>
        ${rows.join('')}
      </table></div>
    </details>`;
}

function changeText({ kind, size_change_m: size, tilt_change_deg: tilt }) {
  return kind === 'tilted'
    ? `tilted by ${Math.abs(tilt)}°`
    : `${kind} by ${count(Math.round(Math.abs(size)))} m`;
}

function valuesHtml({ since, checked, changed }) {
  if (!checked) return '<p>No values stored yet.</p>';
  if (!changed.length)
    return `<p>${checked} values, none of them changed since ${dayText(since)}.</p>`;
  const items = changed.map(({ field, source, values }) => {
    const name = field.split('.').pop().replaceAll('_', ' ');
    const steps = values.map(({ value, until }, i) =>
      i < values.length - 1
        ? `${value} (until ${dayText(until)})`
        : `now ${value}`,
    );
    return `<li>${escapeHtml(`${name}, ${source}: ${steps.join(', ')}`)}</li>`;
  });
  return `<p>${changed.length} of ${checked} values changed since ${dayText(since)}:</p><ul>${items.join('')}</ul>`;
}

function analysesHtml(analyses) {
  if (!analyses.length) return '<p>No analysis stored yet.</p>';
  const items = analyses.map((analysis) => {
    const [first, last] = [analysis.first, analysis.last].map(dayText);
    const check =
      typeof analysis.is_anomaly !== 'boolean'
        ? 'orbit not checked'
        : analysis.is_anomaly
          ? 'unusual orbit'
          : 'normal orbit';
    const facts = [analysis.orbit_class ?? 'no orbit', check];
    if (Number.isFinite(analysis.confidence))
      facts.push(`confidence ${analysis.confidence.toFixed(1)}`);
    if (analysis.sources_failed.length)
      facts.push(`without ${analysis.sources_failed.join(' and ')}`);
    const when = first === last ? first : `${first} to ${last}`;
    return `<li>${escapeHtml(`${when}: ${facts.join(', ')}`)}</li>`;
  });
  return `<ul>${items.join('')}</ul>`;
}

/**
 * @param {Object} history From GET /satellite/{id}/history (satellite_dna/history.py)
 * @returns {string}
 */
export function historyHtml(history) {
  return `
    <h4>ORBITS</h4>${orbitsHtml(history)}
    <h4>VALUES FROM THE SOURCES</h4>${valuesHtml(history.values)}
    <h4>ANALYSES</h4>${analysesHtml(history.analyses)}`;
}

/** The point nearest to a time. */
export function nearestPoint(times, time) {
  let best = 0;
  for (let i = 1; i < times.length; i++) {
    if (Math.abs(times[i] - time) < Math.abs(times[best] - time)) best = i;
  }
  return best;
}

/**
 * Show the values under the pointer, or step through them with the arrow keys.
 * @param {HTMLElement} container Holds the HTML of historyHtml()
 * @param {Object} history
 */
export function connectCurves(container, { orbits: { points } }) {
  const curves = container.querySelector('.argus-curves');
  if (!curves) return;
  const readout = curves.querySelector('.argus-readout');
  const charts = [...curves.querySelectorAll('svg')].map((svg, i) => ({
    svg,
    cross: svg.querySelector('.argus-cross'),
    dot: svg.querySelector('.argus-dot'),
    ...scale(points, CURVES[i]),
  }));
  let shown = points.length - 1;

  function show(index) {
    shown = Math.max(0, Math.min(points.length - 1, index));
    readout.textContent = pointText(points[shown]);
    for (const { cross, dot, x, y, times, values } of charts) {
      const at = x(times[shown]).toFixed(1);
      cross.setAttribute('x1', at);
      cross.setAttribute('x2', at);
      dot.setAttribute('cx', at);
      dot.setAttribute('cy', y(values[shown]).toFixed(1));
    }
  }
  show(shown);

  for (const { svg, times } of charts) {
    svg.addEventListener('pointermove', (event) => {
      const box = svg.getBoundingClientRect();
      const at = ((event.clientX - box.left) / box.width) * WIDTH;
      const part = (at - LEFT) / (RIGHT - LEFT);
      const time = times[0] + part * (times.at(-1) - times[0]);
      show(nearestPoint(times, time));
    });
  }
  curves.addEventListener('pointerleave', () => show(points.length - 1));
  curves.addEventListener('keydown', (event) => {
    const next = {
      ArrowLeft: shown - 1,
      ArrowRight: shown + 1,
      Home: 0,
      End: points.length - 1,
    }[event.key];
    if (next === undefined) return;
    event.preventDefault(); // Otherwise the panel scrolls
    event.stopPropagation();
    show(next);
  });
}
