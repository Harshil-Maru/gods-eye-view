import test from 'node:test';
import assert from 'node:assert/strict';
import {
  commandInText,
  findPlace,
  greatCircleRoute,
  layerInText,
  overpassSpeech,
  pickSatellite,
  placeInText,
  positionSpeech,
  resolveVoiceCommand,
  satelliteInText,
  spokenAnswer,
} from './voiceCommands.js';

const CATALOGUE = [
  {
    noradId: 25544,
    name: 'ISS (ZARYA)',
    latitude: -10,
    longitude: 20,
    altitudeKm: 420,
    velocityKmS: 7.65,
  },
  {
    noradId: 48274,
    name: 'CSS (TIANHE)',
    latitude: 5,
    longitude: 6,
    altitudeKm: 385,
    velocityKmS: 7.68,
  },
  {
    noradId: 44804,
    name: 'CARTOSAT-3',
    latitude: 1,
    longitude: 2,
    altitudeKm: 505,
    velocityKmS: 7.6,
  },
  { noradId: 40000, name: 'COSMOS 2542' },
  { noradId: 40001, name: 'COSMOS 2543' },
];
const find = (query) => pickSatellite(query, CATALOGUE);
const resolve = (prompt, answer = {}, finder = find) =>
  resolveVoiceCommand(answer, prompt, finder);

test('a place is found by its whole name only', () => {
  assert.equal(findPlace('delhi').iata, 'DEL');
  assert.equal(findPlace('New York').iata, 'JFK');
  assert.equal(findPlace('London, UK').iata, 'LHR');
  assert.equal(findPlace('LHR').name, 'London');
  for (const text of [
    '',
    ' ',
    null,
    'a',
    'Paris, Texas',
    'Newark',
    'Hyderabad, Pakistan',
  ])
    assert.equal(findPlace(text), null, String(text));
  assert.equal(placeInText('when does it pass over Paris').name, 'Paris');
  assert.equal(placeInText('from Paris to London'), null);
  assert.equal(placeInText('is it over the city'), null);
});

test('the ISS is a word, not three letters', () => {
  assert.equal(satelliteInText('Where is the ISS?'), 25544);
  assert.equal(satelliteInText('the chinese space station'), 48274);
  for (const text of [
    'where is the mission',
    'show Swiss flights',
    'I miss this',
    'launches of 2026',
  ])
    assert.equal(satelliteInText(text), null, text);
  assert.equal(satelliteInText('track 101228'), 101228);
  assert.equal(satelliteInText('track satellite 900'), 900);
});

test('a name that fits several satellites fits none', () => {
  assert.equal(find('cosmos'), null);
  assert.equal(find('Cosmos 2542').noradId, 40000);
  assert.equal(find('cartosat 3').noradId, 44804);
  assert.equal(find('tianhe').noradId, 48274);
  assert.equal(find(''), null);
});

test('a route is calculated for the cities that were said', () => {
  const { action, args, speech } = resolve(
    'show flights from London to New York',
    {
      action: 'mark_flight_route',
      args: { origin: 'London', destination: 'New York', distanceKm: 756 },
    },
  );
  assert.equal(action, 'mark_flight_route');
  assert.equal(args.from.iata, 'LHR');
  assert.equal(args.to.iata, 'JFK');
  assert.ok(Math.abs(args.distanceKm - 5540) < 15, String(args.distanceKm));
  assert.match(speech, /London to New York/);
  assert.doesNotMatch(speech, /FL350|Delhi|Ahmedabad/);
});

test('an unknown city gives no route instead of Delhi to Ahmedabad', () => {
  for (const [origin, destination] of [
    ['Timbuktu', 'Delhi'],
    ['Paris', 'Atlantis'],
    ['', 'Delhi'],
    [undefined, undefined],
    ['Delhi', 'New Delhi'],
    ['Ladakh', 'Delhi'],
  ]) {
    const result = resolve('mark a flight route', {
      action: 'mark_flight_route',
      args: { origin, destination },
    });
    assert.equal(result.action, null, `${origin} ${destination}`);
    assert.doesNotMatch(result.speech, /kilometers|heading/);
  }
});

test('the direction that was said is kept', () => {
  const { args } = resolve('flights from Ahmedabad to Delhi', {
    action: 'mark_flight_route',
    args: { origin: 'Ahmedabad', destination: 'Delhi' },
  });
  assert.equal(args.from.iata, 'AMD');
  assert.ok(args.bearingDeg < 90);
});

test('the middle of a route lies on the route', () => {
  const { midpoint } = greatCircleRoute(
    { lat: 50, lon: 170 },
    { lat: 50, lon: -170 },
  );
  assert.equal(Math.abs(midpoint.lon), 180);
  assert.ok(midpoint.lat > 50);
});

test('other commands are not turned into something else', () => {
  const untouched = [
    [
      'where is the mission control in Houston',
      'fly_to_location',
      { query: 'Houston' },
    ],
    ['fly to Paris', 'fly_to_location', { query: 'Paris' }],
    [
      'what is the time in Delhi, the city between the hills and Ahmedabad',
      null,
      {},
    ],
    ['how many satellites are visible from earth at the same time', null, {}],
    ['which firefighter flights exist to show', null, {}],
  ];
  for (const [prompt, action, args] of untouched) {
    const result = resolve(prompt, { action, args, speech: 'x' });
    assert.deepEqual(result, { action, args, speech: 'x' }, prompt);
  }
});

test('a satellite is tracked with its calculated position', () => {
  const iss = resolve('where is the ISS', {
    action: 'track_entity',
    args: { entityId: '25544' },
    speech: 'It is over Rome.',
  });
  assert.equal(iss.args.entityId, 25544);
  assert.match(
    iss.speech,
    /10\.00 degrees South, longitude 20\.00 degrees East, altitude 420/,
  );
  const none = resolve(
    'where is the ISS',
    { action: null, speech: 'It is over Rome.' },
    () => null,
  );
  assert.equal(none.args.entityId, 25544);
  assert.equal(none.args.telemetry, undefined);
  assert.doesNotMatch(none.speech, /Rome|latitude/);
});

test('a number guessed by the language model is not tracked', () => {
  const guess = {
    action: 'track_entity',
    args: { entityId: '40000', layerId: 'satellites' },
  };
  assert.equal(resolve('track Cartosat 3', guess).action, null);
  assert.equal(resolve('track Cosmos 2542', guess).args.entityId, 40000);
  const named = {
    action: 'track_entity',
    args: { entityId: '40000', name: 'Cartosat-3' },
  };
  assert.equal(resolve('track Cartosat 3', named).args.entityId, 44804);
});

test('a flight is not searched among the satellites', () => {
  const { args } = resolve('follow flight AI 101', {
    action: 'track_entity',
    args: { query: 'AI101', layerId: 'satellites' },
  });
  assert.deepEqual(args, { query: 'AI101' });
});

test('a pass needs a satellite and a place', () => {
  const ask = (prompt, args) =>
    resolve(prompt, { action: 'satellite_overpass', args });
  const good = ask('when will Hubble reach Tokyo', {
    satellite_query: 'Hubble',
    location_query: 'Tokyo',
  });
  assert.equal(good.args.norad_id, 20580);
  assert.equal(good.args.location.name, 'Tokyo');
  assert.equal(
    ask('when will it reach Delhi', { location_query: 'Delhi' }).action,
    null,
  );
  assert.equal(ask('when will the ISS come', {}).action, null);
  const unknown = ask('when will the ISS reach Atlantis', {
    satellite_query: 'ISS',
    location_query: 'Atlantis',
  });
  assert.equal(unknown.action, null);
  assert.match(unknown.speech, /Atlantis/);
});

test('layers are matched as words and keep the wish of the user', () => {
  assert.equal(layerInText('turn on the military flights layer'), 'military');
  assert.equal(layerInText('flight layer'), 'flights');
  assert.equal(layerInText('camera'), 'cctv');
  assert.equal(layerInText('saturday chairs layer'), null);
  const layer = (prompt, args) =>
    resolve(prompt, { action: 'set_layer_visibility', args });
  assert.equal(
    layer("don't stop the flights layer", { layerId: 'flights', enabled: true })
      .args.enabled,
    true,
  );
  assert.equal(layer('turn the weather layer off', {}).args.enabled, false);
  assert.equal(
    layer('turn the weather layer off', {}).args.layerId,
    'weather-radar',
  );
  const unknown = layer('start the dragon layer', {
    layerId: 'XYZ',
    enabled: true,
  });
  assert.equal(unknown.action, null);
  assert.match(unknown.speech, /do not know that layer/);
});

test('a clear command still works when the language model chose nothing', () => {
  const action = (prompt) => resolve(prompt, { action: null }).action;
  assert.equal(
    action('show flights from Delhi to Mumbai'),
    'mark_flight_route',
  );
  assert.equal(
    action('when does the ISS pass over London'),
    'satellite_overpass',
  );
  assert.equal(action('show active fires'), 'show_active_fires');
  assert.equal(action('show all Starlink satellites'), 'set_satellite_catalog');
  assert.equal(action('turn on the satellite layer'), 'set_layer_visibility');
  assert.equal(action('hello'), null);
});

test('missing values are left out, not made up', () => {
  const text = positionSpeech({ name: 'X', latitude: 1, longitude: 2 });
  assert.equal(
    text,
    'X is at latitude 1.00 degrees North, longitude 2.00 degrees East.',
  );
});

test('the next pass is told as calculated', () => {
  const now = new Date('2026-12-27T10:00:00Z');
  const pass = {
    aos_utc: '2026-12-27T11:30:00Z',
    max_elevation_deg: 41.6,
    duration_seconds: 380,
  };
  const text = overpassSpeech('X', 'Delhi', [pass], now);
  assert.match(text, /1 hours and 30 minutes.*42 degrees.*about 6 minutes/);
  assert.match(
    overpassSpeech('X', 'Delhi', [pass], new Date('2026-12-27T11:31:00Z')),
    /already started/,
  );
  assert.match(overpassSpeech('X', 'Delhi', []), /does not rise/);
});

test('a scan without a place asks for one', () => {
  const scan = (location) =>
    resolve('scan for satellites', {
      action: 'argus_scan',
      args: { location },
    });
  for (const location of [undefined, '', 'current view', 'here'])
    assert.equal(scan(location).action, null, String(location));
  // ARGUS does the scan, as if somebody had typed the question
  assert.deepEqual(scan('Ladakh'), {
    action: 'ask_argus',
    args: { question: 'Satellites over Ladakh' },
    speech: '',
  });
});

test('a question goes to ARGUS in the words of the user', () => {
  const prompt = 'Who operates Cartosat 3?';
  const answer = { action: 'ask_argus', args: {}, speech: 'ISRO, I think.' };
  assert.deepEqual(resolve(prompt, answer), {
    action: 'ask_argus',
    args: { question: prompt },
    speech: '', // The language model does not answer it itself
  });
});

test('an answer is spoken as plain words', () => {
  assert.equal(
    spokenAnswer('**ISS** is 420 km above 12.50° S, 7.10° E, at 7.7 km/s.'),
    'ISS is 420 kilometers above 12.50 degrees south, 7.10 degrees east, at 7.7 kilometers per second.',
  );
  assert.equal(
    spokenAnswer('## Title\n\n- one, see [NASA](https://nasa.gov)\n- `two`'),
    'Title one, see NASA two',
  );
});

test('a long answer is spoken in part', () => {
  const sentence = 'This sentence has nearly sixty characters, so five fit in.';
  const spoken = spokenAnswer(Array(20).fill(sentence).join(' '));
  assert.ok(spoken.length < 400, String(spoken.length));
  assert.match(spoken, /fit in\. The ARGUS panel shows the rest\.$/);
  // One long sentence is not cut in the middle
  const long = 'word '.repeat(100).trim();
  assert.equal(spokenAnswer(long), long);
});

test('clear commands work without the language model', () => {
  const cases = [
    ['Scan Delhi', 'argus_scan', { location: 'delhi' }, 'ask_argus'],
    [
      'scan the airspace over Ladakh now',
      'argus_scan',
      { location: 'ladakh' },
      'ask_argus',
    ],
    [
      'Which satellites are over Tokyo right now?',
      'argus_scan',
      { location: 'tokyo' },
      'ask_argus',
    ],
    ['Fly to New York', 'fly_to_location', { query: 'new york' }],
    [
      'please take me to the Eiffel Tower',
      'fly_to_location',
      { query: 'eiffel tower' },
    ],
    ['Where is Paris?', 'fly_to_location', { query: 'paris' }],
    ['Track Cartosat-3', 'track_entity', { name: 'cartosat 3' }],
    ['Where is the ISS?', 'track_entity', {}],
    ['Turn on the ships layer', 'set_layer_visibility', {}],
  ];
  for (const [prompt, action, args, resolved = action] of cases) {
    const command = commandInText(prompt);
    assert.equal(command?.action, action, prompt);
    assert.deepEqual(command.args, args, prompt);
    assert.equal(resolve(prompt, command).action, resolved, prompt);
  }
});

test('an unclear sentence is not turned into a command', () => {
  for (const prompt of [
    'What do you think about satellites?',
    'How are you?',
    'Fly to Paris and then show the satellites',
    'When is the next satellite over Delhi?',
    'Track the ISS mission history and then explain it',
  ]) {
    const command = commandInText(prompt);
    assert.ok(
      command === null || command.action === 'track_entity',
      `${prompt}: ${JSON.stringify(command)}`,
    );
  }
  assert.equal(
    commandInText('Fly to Paris and then show the satellites'),
    null,
  );
  assert.equal(commandInText('How are you?'), null);
});
