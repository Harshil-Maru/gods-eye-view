/**
 * What a spoken command means: checks and completes the answer of the language
 * model before anything happens on the globe.
 *
 * Nothing is guessed here. A place, satellite or layer that is not clearly named
 * gives a question back, never a default, and every number that is spoken comes
 * from a calculation.
 *
 * Pure data and logic: no Cesium, DOM or Node imports (the server imports this module).
 * @module voice/voiceCommands
 */
import { voiceLayer, voiceLayerAliasMap } from './layerManifest.js';

/** Names · country names · airport code · latitude · longitude. The first name is shown. */
const PLACES = [
  [['New Delhi', 'Delhi'], ['India'], 'DEL', 28.5562, 77.1],
  [['Ahmedabad'], ['India'], 'AMD', 23.0734, 72.6347],
  [['Mumbai', 'Bombay'], ['India'], 'BOM', 19.0896, 72.8777],
  [['Bangalore', 'Bengaluru'], ['India'], 'BLR', 13.1986, 77.7066],
  [['Hyderabad'], ['India'], 'HYD', 17.2403, 78.4294],
  [['Kolkata', 'Calcutta'], ['India'], 'CCU', 22.6547, 88.4467],
  [['Chennai', 'Madras'], ['India'], 'MAA', 12.9941, 80.1693],
  [['Pune'], ['India'], 'PNQ', 18.5822, 73.9197],
  [['Jaipur'], ['India'], 'JAI', 26.8242, 75.8122],
  [['Goa'], ['India'], 'GOI', 15.3808, 73.8314],
  [['Srinagar'], ['India'], 'SXR', 33.9871, 74.7742],
  [['Leh'], ['India'], 'IXL', 34.1359, 77.5465],
  [['Visakhapatnam', 'Vizag'], ['India'], 'VTZ', 17.7212, 83.2245],
  [['Port Blair'], ['India'], 'IXZ', 11.6412, 92.7297],
  [['Dubai'], ['UAE', 'United Arab Emirates'], 'DXB', 25.2532, 55.3644],
  [
    ['London', 'London Heathrow'],
    ['UK', 'United Kingdom', 'England'],
    'LHR',
    51.47,
    -0.4543,
  ],
  [
    ['New York', 'New York City', 'NewYork'],
    ['USA', 'US', 'United States'],
    'JFK',
    40.6413,
    -73.7781,
  ],
  [['Los Angeles'], ['USA', 'US', 'United States'], 'LAX', 33.9416, -118.4085],
  [['San Francisco'], ['USA', 'US', 'United States'], 'SFO', 37.6213, -122.379],
  [
    ['Washington', 'Washington DC'],
    ['USA', 'US', 'United States'],
    'IAD',
    38.9531,
    -77.4565,
  ],
  [['Beijing'], ['China'], 'PEK', 40.0799, 116.6031],
  [['Tokyo'], ['Japan'], 'HND', 35.5494, 139.7798],
  [['Paris'], ['France'], 'CDG', 49.0097, 2.5479],
  [['Moscow'], ['Russia'], 'SVO', 55.9726, 37.4146],
  [['Sydney'], ['Australia'], 'SYD', -33.9399, 151.1753],
  [['Singapore'], [], 'SIN', 1.3644, 103.9915],
  [['Islamabad'], ['Pakistan'], 'ISB', 33.5607, 72.8516],
  [['Karachi'], ['Pakistan'], 'KHI', 24.9065, 67.1608],
  [['Lahore'], ['Pakistan'], 'LHE', 31.5216, 74.4036],
  // Without an airport of their own, so not a start or end of a flight
  [['Ladakh'], ['India'], null, 34.1526, 77.5771],
  [['Siachen', 'Siachen Glacier'], ['India'], null, 35.4213, 77.1095],
  [
    ['Andaman', 'Andaman Islands', 'Andamans'],
    ['India'],
    null,
    11.7401,
    92.6586,
  ],
].map(([names, countries, iata, lat, lon]) => ({
  names,
  countries,
  place: Object.freeze({ name: names[0], iata, lat, lon }),
}));

/** Theaters ARGUS knows by a short key, and how the map search calls them. */
const SCAN_PLACES = [
  [/\b(?:loc|line of control|kashmir|srinagar)\b/, 'loc', 'Srinagar'],
  [/\bsiachen\b/, 'siachen', 'Siachen Glacier'],
  [/\b(?:ladakh|leh)\b/, 'ladakh', 'Ladakh'],
  [/\b(?:andamans?|malacca|port blair)\b/, 'andaman', 'Port Blair'],
  [/\b(?:indian ocean|ior)\b/, 'indian_ocean', 'Indian Ocean'],
  [/\b(?:vizag|visakhapatnam)\b/, 'vizag', 'Visakhapatnam'],
  [/\b(?:mumbai|bombay)\b/, 'mumbai', 'Mumbai'],
  [/\bdelhi\b/, 'delhi', 'New Delhi'],
];

const ISS = 25544;
const KNOWN_SATELLITES = [
  // Before the ISS: this one is a "space station" too
  [/\b(?:tiangong|chinese (?:space )?station)\b/, 48274, 'Tiangong'],
  [
    /\b(?:iss|international space station|space station)\b/,
    ISS,
    'The International Space Station',
  ],
  [/\b(?:hubble|hst)\b/, 20580, 'The Hubble Space Telescope'],
];

/** Lower case, and only words and numbers. "CARTOSAT-3" and "Cartosat 3" become the same. */
function plain(text) {
  return String(text ?? '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
}

function hasPhrase(text, phrase) {
  return ` ${text} `.includes(` ${phrase} `);
}

/**
 * The place with exactly this name or airport code. "Paris, Texas" is not Paris.
 * @param {string} text
 * @returns {{name: string, iata: string|null, lat: number, lon: number}|null}
 */
export function findPlace(text) {
  let name = plain(text).replace(
    /\b(?:the|city|international|airport)\b/g,
    ' ',
  );
  name = name.replace(/\s+/g, ' ').trim();
  if (!name) return null;
  const entry = PLACES.find(
    ({ names, countries, place }) =>
      place.iata?.toLowerCase() === name ||
      names.some(
        (own) =>
          plain(own) === name ||
          countries.some((country) => plain(`${own} ${country}`) === name),
      ),
  );
  return entry ? entry.place : null;
}

/**
 * The only known place named in a sentence, or null if there is none or more than one.
 * @param {string} text
 */
export function placeInText(text) {
  const words = plain(text);
  const found = PLACES.filter(({ names }) =>
    names.some((name) => hasPhrase(words, plain(name))),
  );
  return found.length === 1 ? found[0].place : null;
}

/**
 * Key for the ARGUS scan and name for the map search.
 * @param {string} text
 * @returns {{key: string, query: string}|null}
 */
export function scanPlace(text) {
  const words = plain(text);
  if (!words) return null;
  const known = SCAN_PLACES.find(([pattern]) => pattern.test(words));
  return known
    ? { key: known[1], query: known[2] }
    : { key: words, query: String(text).trim() };
}

/**
 * The satellite a sentence clearly names: a well-known one, or a NORAD number.
 * Four digits alone are more likely a year.
 * @param {string} text
 * @returns {number|null}
 */
export function satelliteInText(text) {
  const words = plain(text);
  const known = KNOWN_SATELLITES.find(([pattern]) => pattern.test(words));
  if (known) return known[1];
  const number =
    words.match(
      /\b(?:norad|satellite|object|catalog(?:ue)?)(?: (?:id|number|no))? (\d{1,9})\b/,
    ) || words.match(/\b(\d{5,9})\b/);
  return number ? Number(number[1]) || null : null;
}

/**
 * Pick the one satellite with this number or name. "COSMOS" fits hundreds, so it fits none.
 * @param {number|string} query
 * @param {Array<{noradId: number, name: string}>} satellites
 */
export function pickSatellite(query, satellites) {
  const wanted = plain(query);
  if (!wanted) return null;
  if (/^\d+$/.test(wanted)) {
    return satellites.find((sat) => sat.noradId === Number(wanted)) || null;
  }
  const exact = satellites.filter(
    (sat) =>
      plain(sat.name) === wanted ||
      plain(sat.name.replace(/[([].*/, '')) === wanted,
  );
  const fits = exact.length
    ? exact
    : satellites.filter((sat) => hasPhrase(plain(sat.name), wanted));
  // The same satellite can be in several lists
  return new Set(fits.map((sat) => sat.noradId)).size === 1 ? fits[0] : null;
}

/**
 * The layer a phrase names, as whole words. The longest name wins, so
 * "military flights" is not "flights".
 * @param {string} text
 * @returns {string|null} Layer id
 */
export function layerInText(text) {
  const words = plain(text);
  let best = null;
  for (const [alias, id] of voiceLayerAliasMap()) {
    if (!voiceLayer(id)?.toggle) continue;
    const name = plain(alias);
    const single = name.length > 4 ? name.replace(/s$/, '') : name;
    if (words === name) return id;
    if (
      (hasPhrase(words, name) || hasPhrase(words, single)) &&
      name.length > (best?.length ?? 0)
    ) {
      best = { id, length: name.length };
    }
  }
  return best?.id ?? null;
}

/**
 * The shortest way between two places on the globe. Real flights fly elsewhere.
 */
export function greatCircleRoute(from, to) {
  const rad = Math.PI / 180;
  const [lat1, lat2] = [from.lat * rad, to.lat * rad];
  const dLat = lat2 - lat1;
  const dLon = (to.lon - from.lon) * rad;
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLon / 2) ** 2;
  const bearing =
    Math.atan2(
      Math.sin(dLon) * Math.cos(lat2),
      Math.cos(lat1) * Math.sin(lat2) -
        Math.sin(lat1) * Math.cos(lat2) * Math.cos(dLon),
    ) / rad;
  const x = Math.cos(lat1) + Math.cos(lat2) * Math.cos(dLon);
  const y = Math.cos(lat2) * Math.sin(dLon);
  const midLat = Math.atan2(Math.sin(lat1) + Math.sin(lat2), Math.hypot(x, y));
  const midLon = from.lon + Math.atan2(y, x) / rad;
  return {
    distanceKm: Math.round(
      6371 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a)),
    ),
    bearingDeg: Math.round((bearing + 360) % 360) % 360,
    midpoint: {
      lat: Number((midLat / rad).toFixed(4)),
      lon: Number((((midLon + 540) % 360) - 180).toFixed(4)),
    },
  };
}

const angle = (value, positive, negative) =>
  `${Math.abs(value).toFixed(2)} degrees ${value >= 0 ? positive : negative}`;

/**
 * Where a satellite is, in words. Says only what is known.
 * @param {{name: string, latitude: number, longitude: number, altitudeKm?: number, velocityKmS?: number}} sat
 */
export function positionSpeech(sat) {
  const height = Number.isFinite(sat.altitudeKm)
    ? `, altitude ${Math.round(sat.altitudeKm)} kilometers`
    : '';
  const speed = Number.isFinite(sat.velocityKmS)
    ? `, moving at ${sat.velocityKmS.toFixed(2)} kilometers per second`
    : '';
  return `${sat.name} is at latitude ${angle(sat.latitude, 'North', 'South')}, longitude ${angle(sat.longitude, 'East', 'West')}${height}${speed}.`;
}

/**
 * What a scan found. `total_found` counts far more: everything N2YO sent, also what is
 * thousands of kilometers away.
 * @param {string} place
 * @param {{norad_ids?: number[], satellites?: Object[], location?: Object, query?: Object}} scan
 */
export function scanSpeech(place, scan) {
  const count = (scan.norad_ids ?? scan.satellites ?? []).length;
  const range = scan.location?.max_distance_km ?? scan.query?.max_distance_km;
  const where = range ? `within ${range} kilometers of` : 'over';
  return `Scan of ${place}: ${count || 'no'} ${count === 1 ? 'object is' : 'objects are'} ${where} this place now, debris included.`;
}

/**
 * The next pass, in words.
 * @param {string} satellite
 * @param {string} place
 * @param {Array<Object>} passes From the ARGUS overpass calculation for 48 hours
 * @param {Date} [now]
 */
export function overpassSpeech(satellite, place, passes, now = new Date()) {
  if (!passes.length) {
    return `${satellite} does not rise more than 5 degrees above the horizon of ${place} in the next 48 hours.`;
  }
  const [next] = passes;
  const start = new Date(next.aos_utc);
  const zone = { timeZone: 'Asia/Kolkata' };
  const time = start.toLocaleTimeString('en-IN', {
    ...zone,
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  });
  const date = start.toLocaleDateString('en-IN', {
    ...zone,
    day: 'numeric',
    month: 'short',
  });
  const minutes = Math.round((start - now) / 60000);
  const hours = Math.floor(minutes / 60);
  let wait = 'which has already started';
  if (minutes > 0) {
    wait = `in about ${hours ? `${hours} hours and ` : ''}${minutes % 60} minutes`;
  }
  const more =
    passes.length > 1
      ? ` ${passes.length - 1} more passes follow within 48 hours.`
      : '';
  return `Next pass of ${satellite} over ${place}: ${date} at ${time} IST, ${wait}. It climbs to ${Math.round(next.max_elevation_deg)} degrees and stays above 5 degrees for about ${Math.max(1, Math.round(next.duration_seconds / 60))} minutes.${more}`;
}

const SCAN_ORDER =
  /^(?:please )?(?:(?:do|start|run) (?:a |an )?)?scan (?:(?:the )?(?:airspace|sky|skies) )?(?:(?:over|above|of|near|for) )?(?:the )?(.+?)(?: (?:airspace|now|please))*$/;
const SCAN_QUESTION =
  /\b(?:satellites?|objects?)\b.* (?:over|above) (?:the )?(.+?)(?: (?:right now|now|please|currently|today))*$/;
const FLY_ORDER =
  /^(?:please )?(?:fly|go|zoom(?: in)?|move|navigate|take me) (?:to|over) (?:the )?(.+?)(?: (?:now|please))*$/;
const TRACK_ORDER =
  /^(?:please )?(?:track|follow|locate|where is) (?:the )?(?:satellite )?(.+?)(?: (?:now|right now|please))*$/;

/**
 * What a sentence clearly asks for, for when the language model does not answer.
 * @param {string} prompt
 * @returns {{action: string, args: Object, speech?: string}|null} An answer for resolveVoiceCommand
 */
export function commandInText(prompt) {
  const action = actionInText(prompt);
  if (action) return { action, args: {} };

  const words = plain(prompt);
  const place = (words.match(SCAN_ORDER) || words.match(SCAN_QUESTION))?.[1];
  // "When is a satellite over Delhi" is not about now
  if (place && !/\b(?:when|next|pass|passes)\b/.test(words)) {
    return { action: 'argus_scan', args: { location: place } };
  }
  const target = words.match(FLY_ORDER)?.[1];
  if (target && !/\b(?:and|then|satellites?)\b/.test(target)) {
    return flyTo(target);
  }
  const wanted = words.match(TRACK_ORDER)?.[1];
  if (!wanted || /\b(?:and|then)\b/.test(wanted)) return null;
  return findPlace(wanted)
    ? flyTo(wanted)
    : { action: 'track_entity', args: { name: wanted } };
}

const flyTo = (query) => ({
  action: 'fly_to_location',
  args: { query },
  speech: `Flying to ${query}.`,
});

/** What a sentence clearly asks for, for when the language model chose nothing. */
function actionInText(prompt) {
  const words = plain(prompt);
  const says = (pattern) => pattern.test(words);
  const satellite = satelliteInText(prompt);
  if (
    satellite &&
    placeInText(prompt) &&
    says(/\b(?:when|what time|how soon|next)\b/) &&
    says(/\b(?:pass|passes|over|reach|reaches|arrive|visible|see)\b/)
  )
    return 'satellite_overpass';
  if (says(/\b(?:flights?|route|corridor)\b/) && routeInText(prompt))
    return 'mark_flight_route';
  if (
    satellite &&
    says(/\b(?:where|location|locate|track|follow|position|coordinates?)\b/)
  )
    return 'track_entity';
  if (says(/\blayers?\b/) && (says(TURN_ON) || says(TURN_OFF)))
    return 'set_layer_visibility';
  if (
    says(/\b(?:fires?|wildfires?)\b/) &&
    says(/\b(?:show|where|display|map)\b/)
  )
    return 'show_active_fires';
  if (says(/\bstarlinks?\b/) && says(/\b(?:show|display|all)\b/))
    return 'set_satellite_catalog';
  return null;
}

const TURN_OFF =
  /\b(?:stop|disable|hide|remove|(?:turn|switch) (?:\w+ ){0,4}off)\b/;
const TURN_ON =
  /\b(?:start|enable|show|display|(?:turn|switch) (?:\w+ ){0,4}on)\b/;

function routeInText(prompt) {
  const match = plain(prompt).match(
    /\b(?:from|between) (.+?) (?:to|and) (.+)$/,
  );
  return match && airport(match[1]) && airport(match[2])
    ? { origin: match[1], destination: match[2] }
    : null;
}

function airport(text) {
  const place = findPlace(text);
  return place?.iata ? place : null;
}

/**
 * The satellite that is meant. What the user said counts most. A number from the language
 * model only counts if the catalogue name of that number was said too.
 */
function identifySatellite(candidates, prompt, findSatellite) {
  const said = satelliteInText(prompt);
  if (said) return { noradId: said, ...findSatellite(said) };
  const words = plain(prompt);
  for (const candidate of candidates) {
    const known = KNOWN_SATELLITES.find(
      ([pattern]) => plain(candidate).match(pattern)?.[0] === plain(candidate),
    );
    if (known) return { noradId: known[1], ...findSatellite(known[1]) };
    const sat = findSatellite(candidate);
    if (!sat) continue;
    const isNumber = /^\d+$/.test(plain(candidate));
    const wasNamed = plain(sat.name)
      .split(' ')
      .some((word) => word.length > 2 && hasPhrase(words, word));
    if (!isNumber || wasNamed) return sat;
  }
  return null;
}

function satelliteName(sat) {
  return (
    KNOWN_SATELLITES.find(([, number]) => number === sat.noradId)?.[2] ||
    sat.name ||
    `Satellite ${sat.noradId}`
  );
}

/** What the language model fills in when no place was said. */
const NO_PLACE =
  /^(?:(?:the )?(?:current|this|my) (?:view|location|position|area|place)|here|unknown|none|null)$/;

const ask = (speech) => ({ action: null, args: {}, speech });

/**
 * Check and complete the answer of the language model.
 *
 * @param {{action?: string|null, args?: Object, speech?: string}} answer
 * @param {string} prompt What the user said
 * @param {(query: number|string) => Object|null} findSatellite Satellite with this number or
 *   name, with its position now: {noradId, name, latitude, longitude, altitudeKm, velocityKmS}
 * @returns {{action: string|null, args: Object, speech: string}}
 */
export function resolveVoiceCommand(answer, prompt, findSatellite) {
  const given =
    answer?.args && typeof answer.args === 'object' ? { ...answer.args } : {};
  const speech = String(answer?.speech || '').trim();
  const chosen =
    answer?.action && answer.action !== 'null' ? answer.action : null;
  const action = chosen || actionInText(prompt);

  switch (action) {
    case null:
      return ask(speech || 'Sorry, I did not understand that.');

    case 'mark_flight_route': {
      const said = routeInText(prompt) || {};
      const names = [
        given.origin || said.origin,
        given.destination || said.destination,
      ];
      if (names.some((name) => !plain(name)))
        return ask('Between which two cities should I draw the route?');
      const [from, to] = names.map(airport);
      if (!from || !to) {
        const unknown = names.filter((_, i) => ![from, to][i]).join(' and ');
        return ask(
          `I do not know an airport for ${unknown}, so I cannot draw this route.`,
        );
      }
      if (from === to)
        return ask('Start and destination of this route are the same place.');
      const route = greatCircleRoute(from, to);
      return {
        action,
        args: { origin: from.name, destination: to.name, from, to, ...route },
        speech: `The shortest route from ${from.name} to ${to.name} is ${route.distanceKm} kilometers, starting at heading ${route.bearingDeg} degrees.`,
      };
    }

    case 'satellite_overpass': {
      const sat = identifySatellite(
        [given.satellite_query],
        prompt,
        findSatellite,
      );
      if (!sat)
        return ask(
          'I am not sure which satellite you mean. Please say its name or its NORAD number.',
        );
      const place = plain(given.location_query)
        ? findPlace(given.location_query)
        : placeInText(prompt);
      if (!place) {
        return ask(
          plain(given.location_query)
            ? `I do not know where ${given.location_query} is. Please name a large city like Delhi, London or New York.`
            : 'For which city should I calculate the pass?',
        );
      }
      return {
        action,
        args: {
          norad_id: sat.noradId,
          satellite_query: satelliteName(sat),
          location_query: place.name,
          location: place,
        },
        speech: '',
      };
    }

    case 'track_entity': {
      const other = /\b(?:flights?|planes?|aircraft|ships?|vessels?|boats?)\b/;
      if (
        (given.layerId && given.layerId !== 'satellites') ||
        other.test(plain(prompt))
      ) {
        if (given.layerId === 'satellites') delete given.layerId;
        return { action, args: given, speech };
      }
      const names = [given.name, given.query, given.entityId].filter(plain);
      const sat = identifySatellite(names, prompt, findSatellite);
      if (sat) {
        const name = satelliteName(sat);
        const hasPosition =
          Number.isFinite(sat.latitude) && Number.isFinite(sat.longitude);
        const { latitude, longitude, altitudeKm, velocityKmS } = sat;
        return {
          action,
          args: {
            entityId: sat.noradId,
            query: String(sat.noradId),
            name,
            layerId: 'satellites',
            requestLocation: true,
            ...(hasPosition && {
              telemetry: { latitude, longitude, altitudeKm, velocityKmS },
            }),
          },
          speech: hasPosition
            ? positionSpeech({ ...sat, name })
            : `Tracking ${name}.`,
        };
      }
      // The browser knows more satellites than the server; it says what it found.
      const name = names.find((text) => !/^\d+$/.test(plain(text)));
      return name
        ? {
            action,
            args: { entityId: name, query: name, layerId: 'satellites' },
            speech: `Looking for ${name}.`,
          }
        : ask(
            'I am not sure which satellite you mean. Please say its name or its NORAD number.',
          );
    }

    case 'argus_scan':
      return plain(given.location) && !NO_PLACE.test(plain(given.location))
        ? { action, args: { location: given.location }, speech }
        : ask('Over which place should I look for satellites?');

    case 'fly_to_location':
      return plain(given.query)
        ? { action, args: given, speech }
        : ask('Where should I fly to?');

    case 'set_layer_visibility': {
      const layerId = layerInText(given.layerId) || layerInText(prompt);
      if (!layerId)
        return ask('I do not know that layer. Which one do you mean?');
      const wanted = given.enabled ?? given.visible;
      const enabled =
        typeof wanted === 'boolean' ? wanted : !TURN_OFF.test(plain(prompt));
      return {
        action,
        args: { layerId, enabled, visible: enabled },
        speech: `Turning the ${layerId} layer ${enabled ? 'on' : 'off'}.`,
      };
    }

    case 'show_active_fires':
      return {
        action,
        args: { scope: 'global' },
        speech: 'Turning on the NASA FIRMS active fire layer.',
      };

    case 'set_satellite_catalog':
      return {
        action,
        args: {
          ...given,
          catalog: given.catalog === 'core' ? 'core' : 'dense',
        },
        speech,
      };

    default:
      return { action, args: given, speech };
  }
}
