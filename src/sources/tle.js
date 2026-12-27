/**
 * Parse three-line TLE catalog text into `{ name, line1, line2 }` entries.
 * Blocks whose second and third lines are not TLE lines 1 and 2 are skipped.
 */
export function parseTleText(text) {
  const lines = String(text)
    .trim()
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line.length > 0);
  const result = [];
  for (let i = 0; i < lines.length - 2; i += 3) {
    const name = lines[i];
    const line1 = lines[i + 1];
    const line2 = lines[i + 2];
    if (line1.startsWith('1 ') && line2.startsWith('2 ')) {
      result.push({ name, line1, line2 });
    }
  }
  return result;
}

// TLE lines have five characters for the catalog number. Numbers above 99999
// replace the first two digits with a letter ("Alpha-5"): A0000 is 100000 and
// Z9999 is 339999. I and O are not used.
const ALPHA5_LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZ';

/** The NORAD catalog number written as five TLE characters, or null. */
export function parseCatalogNumber(text) {
  const [, first, rest] =
    /^([A-HJ-NP-Z]?)(\d{1,5})$/.exec(String(text).trim()) ?? [];
  if (!rest) return null;
  if (!first) return Number(rest);
  return rest.length === 4
    ? (ALPHA5_LETTERS.indexOf(first) + 10) * 10000 + Number(rest)
    : null;
}

/** The NORAD catalog number from TLE line 1, or null. */
export function tleCatalogNumber(line1) {
  return parseCatalogNumber(String(line1).slice(2, 7));
}

function formatCatalogNumber(number) {
  if (!Number.isInteger(number) || number < 1 || number > 339999)
    throw new RangeError(`No TLE catalog number for ${number}`);
  const digits = String(number).padStart(5, '0');
  return number < 100000
    ? digits
    : ALPHA5_LETTERS[Math.floor(number / 10000) - 10] + digits.slice(2);
}

function formatEpoch(epoch) {
  const [, year, month, day, hour, minute, second] =
    /^(\d{4})-(\d\d)-(\d\d)T(\d\d):(\d\d):(\d\d(?:\.\d+)?)/.exec(epoch);
  const dayOfYear =
    (Date.UTC(year, month - 1, day) - Date.UTC(year, 0, 0)) / 86400000;
  // Date only keeps milliseconds, so the time of day is added separately.
  const time = (hour * 3600 + minute * 60 + Number(second)) / 86400;
  return year.slice(2) + (dayOfYear + time).toFixed(8).padStart(12, '0');
}

const sign = (value) => (value < 0 ? '-' : ' ');

/** `0.00018198` as ` 18198-3`: five digits after an assumed decimal point. */
function formatExponent(value) {
  const size = Math.abs(value);
  if (size < 1e-10) return ' 00000+0';
  const [digits, exponent] = size.toExponential(4).split('e');
  const power = Number(exponent) + 1;
  return `${sign(value)}${digits.replace('.', '')}${power < 0 ? '-' : '+'}${Math.abs(power)}`;
}

function withChecksum(line) {
  let sum = 0;
  for (const character of line)
    sum += character === '-' ? 1 : Number(character) || 0;
  return line + (sum % 10);
}

function gpRecordToTle(record) {
  const numbers = [
    record.INCLINATION,
    record.RA_OF_ASC_NODE,
    record.ECCENTRICITY,
    record.ARG_OF_PERICENTER,
    record.MEAN_ANOMALY,
    record.MEAN_MOTION,
  ].map(Number);
  if (!numbers.every(Number.isFinite)) throw new TypeError('Incomplete orbit');
  const [inclination, node, eccentricity, perigee, anomaly, motion] = numbers;
  const id = formatCatalogNumber(Number(record.NORAD_CAT_ID));
  const [, launchYear = '', launchPiece = ''] =
    /^\d\d(\d\d)-(\w{1,6})$/.exec(record.OBJECT_ID ?? '') ?? [];
  const drag = Number(record.MEAN_MOTION_DOT) || 0;
  const angle = (value) => value.toFixed(4).padStart(8);
  return [
    String(record.OBJECT_NAME ?? '').trim() || `SAT-${record.NORAD_CAT_ID}`,
    withChecksum(
      [
        `1 ${id}${record.CLASSIFICATION_TYPE || 'U'}`,
        (launchYear + launchPiece).padEnd(8),
        formatEpoch(record.EPOCH),
        sign(drag) + Math.abs(drag).toFixed(8).slice(1),
        formatExponent(Number(record.MEAN_MOTION_DDOT) || 0),
        formatExponent(Number(record.BSTAR) || 0),
        '0',
        String((Number(record.ELEMENT_SET_NO) || 0) % 10000).padStart(4),
      ].join(' '),
    ),
    withChecksum(
      [
        `2 ${id}`,
        angle(inclination),
        angle(node),
        String(Math.round(eccentricity * 1e7)).padStart(7, '0'),
        angle(perigee),
        angle(anomaly),
        motion.toFixed(8).padStart(11) +
          String((Number(record.REV_AT_EPOCH) || 0) % 100000).padStart(5),
      ].join(' '),
    ),
  ].join('\n');
}

/**
 * Write CelesTrak GP records (`FORMAT=json`) as three-line TLE catalog text.
 * CelesTrak leaves catalog numbers above 99999 out of its own TLE files.
 * Records without a usable orbit are skipped.
 */
export function tleTextFromGpRecords(records) {
  return records
    .flatMap((record) => {
      try {
        return [gpRecordToTle(record)];
      } catch {
        return [];
      }
    })
    .join('\n');
}
