/**
 * Texts of the ARGUS panel as HTML. Everything that comes from outside is escaped.
 * @module ui/argusText
 */
import { dayText, escapeHtml } from '../services/argusClient.js';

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

const FACTS = [
  ['OPERATOR', 'operator', (s) => s.operator],
  [
    'COUNTRY',
    'country',
    (s) => (s.country_name ? `${s.country_name} (${s.country})` : s.country),
  ],
  ['MISSION', 'mission', (s) => s.mission],
  ['STATUS', 'status', (s) => s.status],
  ['LAUNCHED', 'launch_date', (s) => s.launch_date && dayText(s.launch_date)],
  ['MASS', 'mass_kg', (s) => s.mass_kg && `${count(Math.round(s.mass_kg))} kg`],
  ['SHAPE', 'dimensions', (s) => s.dimensions],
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
