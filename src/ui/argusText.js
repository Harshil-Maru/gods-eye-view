/**
 * Texts of the ARGUS panel as HTML. Everything that comes from outside is escaped.
 * @module ui/argusText
 */
import {
  dayText,
  escapeHtml,
  orbitCheckText,
} from '../services/argusClient.js';

const inline = (text) =>
  escapeHtml(text)
    .replace(/`([^`]+)`/g, '<code>$1</code>')
    .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
    .replace(/(^|[^\w*])\*([^\s*][^*]*)\*(?![\w*])/g, '$1<em>$2</em>')
    .replace(
      /\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g,
      '<a href="$2" target="_blank" rel="noopener noreferrer">$1</a>',
    );

const TABLE_LINE = /^[\s|:-]+$/;
const cells = (row) =>
  row
    .trim()
    .replace(/^\||\|$/g, '')
    .split('|')
    .map((cell) => inline(cell.trim()));
const item = ([, indent, content]) =>
  `<li${indent.length > 1 ? ' class="argus-inner"' : ''}>${inline(content)}</li>`;

/** Kinds of lines, how to recognise them, and the HTML of neighbours of one kind. */
const LINES = [
  ['blank', /^\s*$/, () => ''],
  [
    'heading',
    /^\s*#{1,6}\s+(.+?)\s*#*$/,
    (lines) => lines.map(([, title]) => `<h4>${inline(title)}</h4>`).join(''),
  ],
  ['rule', /^\s*([-*_])(?:\s*\1){2,}\s*$/, () => '<hr>'],
  [
    'table',
    /^\s*\|.*\|\s*$/,
    (lines) => {
      const rows = lines.map(([row]) => row);
      const hasHead = TABLE_LINE.test(rows[1] ?? '');
      const html = rows
        .filter((row) => !TABLE_LINE.test(row))
        .map((row, i) => {
          const tag = hasHead && i === 0 ? 'th' : 'td';
          return `<tr>${cells(row)
            .map((cell) => `<${tag}>${cell}</${tag}>`)
            .join('')}</tr>`;
        });
      return `<div class="argus-scroll"><table>${html.join('')}</table></div>`;
    },
  ],
  [
    'bullets',
    /^(\s*)[-*+•]\s+(.+)$/,
    (lines) => `<ul>${lines.map(item).join('')}</ul>`,
  ],
  [
    'numbers',
    /^(\s*)\d+[.)]\s+(.+)$/,
    (lines) =>
      `<ol start="${parseInt(lines[0][0], 10)}">${lines.map(item).join('')}</ol>`,
  ],
  [
    'text',
    /^(.*)$/,
    (lines) =>
      `<p>${lines.map(([line]) => inline(line.trim())).join('<br>')}</p>`,
  ],
];

/**
 * The Markdown of an answer or a report as HTML. It is escaped first, so a text cannot
 * bring its own HTML into the page.
 * @param {string} text
 * @returns {string}
 */
export function markdownToHtml(text) {
  const groups = [];
  for (const line of String(text ?? '').split(/\r?\n/)) {
    const [kind, pattern, render] = LINES.find(([, test]) => test.test(line));
    if (groups.at(-1)?.kind !== kind) groups.push({ kind, render, lines: [] });
    groups.at(-1).lines.push(line.match(pattern));
  }
  return groups.map(({ render, lines }) => render(lines)).join('');
}

/** @param {number} number */
export const count = (number) => number.toLocaleString('en-US');

/**
 * How old something is, in words. Some orbits are published for a time still to come.
 * @param {string|null} time
 * @param {number} [now]
 */
export function ageText(time, now = Date.now()) {
  const hours = (now - Date.parse(time)) / 3_600_000;
  if (!Number.isFinite(hours)) return 'age unknown';
  if (hours < 1) return 'less than 1 h old';
  return hours < 48
    ? `${Math.round(hours)} h old`
    : `${Math.round(hours / 24)} days old`;
}

// The collection runs once a day. So one evening without it is noticed the next morning
const COLLECTION_LATE_HOURS = 36;

/**
 * Says that the daily collection of orbits does not work, or nothing if it does.
 * @param {string|null} [lastCollection] When it worked last, from the status of ARGUS
 * @param {number} [now]
 */
export function collectionWarning(lastCollection, now = Date.now()) {
  const hours = (now - Date.parse(lastCollection)) / 3_600_000;
  if (!(hours > COLLECTION_LATE_HOURS)) return '';
  const time =
    hours < 48
      ? `${Math.round(hours)} hours`
      : `${Math.round(hours / 24)} days`;
  return `No new orbits were collected for ${time}, so ARGUS can miss orbit changes. The file logs/collect_daily_tles.log says why.`;
}

/**
 * Where a value comes from, how old it is and how far to trust it.
 * @param {Object} origin From `origins` of the summary (satellite_dna/origins.py)
 * @param {number} [now]
 */
export function originText(origin, now) {
  const { source, calculated, time, confidence, confirmed_by: others } = origin;
  return [
    calculated ? `Calculated from ${source}'s orbit` : source,
    ageText(time, now),
    `confidence ${confidence.toFixed(1)}`,
    others?.length ? `confirmed by ${others.join(' and ')}` : '',
  ]
    .filter(Boolean)
    .join(' · ');
}

// What a mission means, by the words with which ESA DISCOS names it
const TASKS = [
  [/^(com|communications)$/, 'relays calls, data or broadcasts'],
  [/^radar imaging$/, 'takes radar pictures of Earth, also at night'],
  [/^imaging$/, 'takes pictures of Earth'],
  [/^(nav|navigation)$/, 'sends signals for navigation'],
  [/^(tech|technology)$/, 'tests new technology'],
  [/^sigint$/, 'listens to radio signals'],
  [/^(met|weather)$/, 'watches the weather'],
  [/^(metro|meteo radio occ\.?)$/, 'measures the air for weather forecasts'],
  [/^(sci|science)$/, 'does research'],
  [/^(ast|astronomy)$/, 'studies space'],
  [/^(earth obs sci|eo-sci)$/, 'studies Earth'],
  [/^early warn(ing)?$/, 'watches for missile launches'],
  [/^geodetic$/, 'measures the shape of Earth'],
  [/^(cal|calibration)$/, 'helps to test instruments on the ground'],
  [/^spaceship$/, 'carries people or cargo'],
  [/^search and rescue$/, 'receives emergency calls'],
  [/^classified$/, 'has a secret task'],
];
const OWNERS = {
  defense: 'Military satellite',
  commercial: 'Commercial satellite',
  amateur: 'Amateur satellite',
};
const KINDS = {
  DEBRIS: 'Piece of debris',
  'ROCKET BODY': 'Used rocket stage',
};

function taskOf(mission) {
  const [, , kinds] = /^(civil|defense|commercial|amateur)?\s*(.+)$/i.exec(
    mission.trim(),
  ) ?? ['', '', ''];
  const tasks = kinds
    .toLowerCase()
    .split('/')
    .map((kind) => TASKS.find(([pattern]) => pattern.test(kind))?.[1]);
  return tasks.every(Boolean) ? tasks.join(' and ') : '';
}

/**
 * One sentence that says what an object is, only from what the sources say.
 * @param {Object} summary
 * @returns {string}
 */
export function whatItIs(summary) {
  if (!summary.origins) return ''; // Without an answer nothing is known
  const { mission, mission_estimate: estimate, object_type: type } = summary;
  const country = summary.country_name ?? summary.country;
  const from = country ? ` of ${country}` : '';
  if (KINDS[type]) return `${KINDS[type]}${from}.`;

  const known = mission ?? estimate;
  if (!known) return `Satellite${from}. No source says what it does.`;
  const owner = OWNERS[known.split(' ')[0].toLowerCase()] ?? 'Satellite';
  const task = taskOf(known);
  if (!mission)
    return task
      ? `Satellite${from}. ARGUS estimates that it ${task}.`
      : `Satellite${from}. ARGUS estimates its mission: ${known}.`;
  return task
    ? `${owner}${from} that ${task}.`
    : `Satellite${from}. Its mission: ${known}.`;
}

const ORBITS = {
  LEO: 'low orbit',
  SSO: 'low orbit over the poles',
  MEO: 'medium-high orbit',
  GEO: 'stays above one place',
  IGSO: 'stays above one region',
  HEO: 'long stretched orbit',
};

/** The class of an orbit and what it means. */
export function orbitClassText({ orbit_class: name }) {
  if (!name) return 'Not known';
  return ORBITS[name] ? `${name}, ${ORBITS[name]}` : name;
}

/**
 * What to think of an object, in a few words. A weak check misses most unusual orbits,
 * so it does not get a green light.
 * @param {Object} summary
 * @returns {{title: string, text: string, tone: string, check: string}} `check` is the
 *   result of the orbit check alone
 */
export function stateOf(summary) {
  const check = orbitCheckText(summary);
  if (summary.status === 'Decayed') {
    const day = summary.decay_date ? ` on ${dayText(summary.decay_date)}` : '';
    return {
      title: 'No longer in space',
      text: `It came back into the atmosphere${day}.`,
      tone: 'yellow',
      check: 'Not in orbit',
    };
  }
  const country = summary.country_name ?? summary.country;
  const threat = summary.is_threat
    ? `It belongs to ${country}, which ARGUS lists as a possible threat.`
    : '';
  const say = (title, text, tone) => ({
    title,
    text: [text, threat].filter(Boolean).join(' '),
    tone,
    check,
  });
  if (summary.is_anomaly)
    return say(
      'Unusual orbit',
      'It does not move the way similar satellites do.',
      'red',
    );
  if (threat) return say('Worth watching', '', 'red');
  if (typeof summary.is_anomaly !== 'boolean')
    return say('Orbit not checked', 'ARGUS has no result for it.', 'gray');
  return summary.anomaly_weak_check
    ? say(
        'Orbit looks normal',
        'This check is weak, because it has no sister satellites to compare with.',
        'gray',
      )
    : say(
        'Orbit is normal',
        'It moves the way similar satellites do.',
        'green',
      );
}

const FACTS = [
  ['Operator', 'operator', (s) => s.operator],
  [
    'Country',
    'country',
    (s) => (s.country_name ? `${s.country_name} (${s.country})` : s.country),
  ],
  ['Mission', 'mission', (s) => s.mission],
  ['Status', 'status', (s) => s.status],
  ['Launched', 'launch_date', (s) => s.launch_date && dayText(s.launch_date)],
  ['Mass', 'mass_kg', (s) => s.mass_kg && `${count(Math.round(s.mass_kg))} kg`],
  ['Shape', 'dimensions', (s) => s.dimensions],
];

const fact = (label, value, origin, others = {}) => {
  const said = Object.entries(others).map(
    ([source, other]) =>
      `<small class="argus-conflict">${escapeHtml(`${source} says: ${other}`)}</small>`,
  );
  return `<dt>${label}</dt><dd>${escapeHtml(value)}<small>${escapeHtml(origin)}</small>${said.join('')}</dd>`;
};

/**
 * What the sources say about a satellite, each value with its origin.
 * @param {Object} summary
 * @param {number} [now]
 */
export function factsHtml(summary, now) {
  if (!summary.origins) return ''; // Without an answer nothing is known
  const html = [];
  const missing = [];
  for (const [label, name, read] of FACTS) {
    const origin = summary.origins[name];
    const value = read(summary);
    if (value && origin) {
      html.push(fact(label, value, originText(origin, now), origin.others));
    } else if (name === 'mission' && summary.mission_estimate) {
      html.push(
        fact(
          label,
          `${summary.mission_estimate} (estimate)`,
          `Estimated by ARGUS, not a fact. ${summary.mission_estimate_explanation ?? ''}`,
        ),
      );
    } else {
      missing.push(label.toLowerCase());
    }
  }
  const unknown = missing.length
    ? `<p class="argus-note">No source gives: ${missing.join(', ')}.</p>`
    : '';
  return `${html.length ? `<dl class="argus-facts">${html.join('')}</dl>` : ''}${unknown}`;
}
