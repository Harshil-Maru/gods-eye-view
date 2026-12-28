/**
 * Live ships from Open Waters AIS (https://openwaters.io/ais/), without a key.
 *
 * Without an account the service allows two connections per address, 20 live
 * messages a second and an area of 100 square degrees. So this server keeps
 * one connection, asks only for the area in view, and closes the connection
 * when nobody looks at ships any more.
 */
export const OPEN_WATERS_URL = 'wss://ais.openwaters.io/v1/stream';
export const OPEN_WATERS_SOURCE = 'Open Waters AIS';
/** The terms ask every program to say what it is and where its author is. */
export const OPEN_WATERS_USER_AGENT =
  'argus-console/1.0 (https://github.com/Harshil-Maru/gods-eye-view)';
/** The largest area of one subscription, just under the limit of 100. */
export const OPEN_WATERS_MAX_AREA_DEG2 = 99;
/** Positions older than this are not shown. */
export const OPEN_WATERS_MAX_POSITION_AGE_MS = 30 * 60_000;

/** The messages of ships. Buoys, shore stations and commands are left out. */
const POSITION_TYPES = new Set([
  'PositionReport',
  'StandardClassBPositionReport',
  'ExtendedClassBPositionReport',
  'LongRangeAisBroadcastMessage',
]);
const STATIC_TYPES = new Set(['ShipStaticData', 'StaticDataReport']);

const KM_PER_DEGREE = 111.32;
/** Subscribe to more than the view, so that a small move needs no new area. */
const MARGIN = 1.5;
const MIN_HALF_DEGREES = 0.5;
/** A subscription this many times larger than needed is made smaller. */
const OVERSIZE = 9;

const DEFAULT_TIMING = Object.freeze({
  /** Longest wait for the ships of a new area; the browser gives up at 10 s. */
  settleMaxMs: 8_000,
  /** The replay needs this long to begin. */
  settleMinMs: 800,
  /** An area without any message for this long has no ships. */
  settleEmptyMs: 1_500,
  /** The replay is over when fewer than this many messages come in a check. */
  settleCheckMs: 400,
  settleBusyFrames: 16,
  /** Close the connection when nobody asked for ships for this long. */
  idleMs: 180_000,
  /** The server pings every 30 s; without a sign of life the socket is dead. */
  silentMs: 90_000,
  tickMs: 15_000,
  /** At most 10 connections a minute are allowed. */
  backoffMs: Object.freeze([8_000, 15_000, 60_000, 300_000]),
  refusedMs: 300_000,
});

const wrapLongitude = (lon) => ((((lon + 180) % 360) + 360) % 360) - 180;
const squareDegrees = (box) => 4 * box.halfLat * box.halfLon;

function boxAround(lat, lon, halfLat) {
  const cos = Math.max(0.05, Math.cos((lat * Math.PI) / 180));
  let height = halfLat;
  let width = Math.min(180, halfLat / cos);
  const tooLarge = Math.sqrt((4 * height * width) / OPEN_WATERS_MAX_AREA_DEG2);
  if (tooLarge > 1) {
    height /= tooLarge;
    width /= tooLarge;
  }
  return { lat, lon: wrapLongitude(lon), halfLat: height, halfLon: width };
}

/**
 * The box a view needs and the larger box worth subscribing to.
 * @param {{lat: number, lon: number, radiusKm: number}|null} area
 * @returns {{needed: Object, wanted: Object}|null} Null without a usable area
 */
export function openWatersBoxes(area) {
  const { lat, lon, radiusKm } = area ?? {};
  if (![lat, lon, radiusKm].every(Number.isFinite)) return null;
  if (Math.abs(lat) > 90 || Math.abs(lon) > 540 || radiusKm <= 0) return null;
  const half = radiusKm / KM_PER_DEGREE;
  return {
    needed: boxAround(lat, lon, half),
    wanted: boxAround(lat, lon, Math.max(MIN_HALF_DEGREES, half * MARGIN)),
  };
}

/** The box as [minLat, minLon, maxLat, maxLon]; two across the date line. */
export function subscriptionBounds(box) {
  const round = (value) => Number(value.toFixed(4));
  const south = round(Math.max(-90, box.lat - box.halfLat));
  const north = round(Math.min(90, box.lat + box.halfLat));
  const west = box.lon - box.halfLon;
  const east = box.lon + box.halfLon;
  if (west < -180)
    return [
      [south, round(west + 360), north, 180],
      [south, -180, north, round(east)],
    ];
  if (east > 180)
    return [
      [south, round(west), north, 180],
      [south, -180, north, round(east - 360)],
    ];
  return [[south, round(west), north, round(east)]];
}

/** Whether a point lies in a box, also across the date line. */
export function boxContains(box, lat, lon) {
  return (
    Math.abs(lat - box.lat) <= box.halfLat &&
    Math.abs(wrapLongitude(lon - box.lon)) <= box.halfLon
  );
}

function boxCovers(outer, inner) {
  const slack = 1e-6;
  return (
    Math.abs(inner.lat - outer.lat) + inner.halfLat <= outer.halfLat + slack &&
    Math.abs(wrapLongitude(inner.lon - outer.lon)) + inner.halfLon <=
      outer.halfLon + slack
  );
}

/**
 * One event in the shape the vessel store reads, which is that of AISStream.
 * The bodies are the same; a static message brings only the last known
 * position, so its coordinates are left out.
 */
export function openWatersEnvelope(event) {
  const type = event?.msg_type;
  const hasPosition = POSITION_TYPES.has(type);
  if (!hasPosition && !STATIC_TYPES.has(type)) return null;
  if (!event.message || typeof event.message !== 'object') return null;
  const MetaData = { MMSI: event.mmsi, time_utc: event.time };
  const message = { ...event.message };
  if (hasPosition) {
    if (!Number.isFinite(event.lat) || !Number.isFinite(event.lon)) return null;
    MetaData.latitude = event.lat;
    MetaData.longitude = event.lon;
  } else {
    delete message.Latitude;
    delete message.Longitude;
  }
  return { MessageType: type, MetaData, Message: { [type]: message } };
}

/**
 * The connection to Open Waters.
 * @param {Object} options
 * @param {(url: string, options: Object) => Object} options.createSocket Opens
 *   a socket of the `ws` package
 * @param {(envelope: Object) => boolean} options.ingest Stores one message
 * @param {() => string} [options.resolveUrl]
 * @param {Object} [options.timing] Overrides for tests
 */
export function createOpenWatersFeed({
  createSocket,
  ingest,
  resolveUrl = () => OPEN_WATERS_URL,
  timing: overrides = {},
}) {
  const timing = { ...DEFAULT_TIMING, ...overrides };
  let socket = null;
  let isReady = false;
  /** The box asked of the service; it survives a lost connection. */
  let box = null;
  let settling = null;
  let frames = 0;
  let attempt = 0;
  let nextAttemptAt = null;
  let retryTimer = null;
  let tickTimer = null;
  let lastRequestAt = 0;
  let lastSignAt = 0;
  let lastMessageAt = null;
  let error = null;

  function status() {
    if (error && !nextAttemptAt) return 'error';
    if (isReady) return 'live';
    if (nextAttemptAt || attempt > 0) return 'reconnecting';
    return socket ? 'connecting' : 'idle';
  }

  function snapshot() {
    return {
      status: status(),
      error,
      lastMessageAt,
      silentForMs: lastMessageAt ? Date.now() - lastMessageAt : null,
      reconnectAttempt: attempt,
      nextAttemptAt,
      staleAfterMs: timing.silentMs,
    };
  }

  /** Wait until the replay of the last known positions has come in. */
  function startSettling() {
    settling?.finish();
    frames = 0;
    let timer;
    let finish;
    const startedAt = Date.now();
    let seen = 0;
    const done = new Promise((resolve) => {
      finish = () => {
        clearInterval(timer);
        if (settling?.done === done) settling = null;
        resolve();
      };
    });
    let readyAt = null;
    timer = setInterval(() => {
      const now = Date.now();
      if (now - startedAt >= timing.settleMaxMs) return finish();
      if (!isReady) return;
      readyAt ??= now;
      const fresh = frames - seen;
      seen = frames;
      const waited = now - readyAt;
      const needed = frames > 0 ? timing.settleMinMs : timing.settleEmptyMs;
      if (fresh < timing.settleBusyFrames && waited >= needed) finish();
    }, timing.settleCheckMs);
    settling = { done, finish };
  }

  function subscribe() {
    error = null;
    socket.send(
      JSON.stringify({
        type: 'subscribe',
        bbox: subscriptionBounds(box),
        snapshot: true,
      }),
    );
  }

  function receive(raw) {
    let frame;
    try {
      frame = JSON.parse(String(raw));
    } catch {
      return;
    }
    if (frame?.type === 'welcome') {
      isReady = true;
      if (box) subscribe();
      return;
    }
    if (frame?.type === 'error') {
      // The service kept the previous area, so this one must be asked again.
      error = `Open Waters: ${String(frame.error || 'request refused').slice(0, 160)}`;
      box = null;
      settling?.finish();
      return;
    }
    if (frame?.type !== 'event') return;
    attempt = 0;
    frames += 1;
    const envelope = openWatersEnvelope(frame);
    if (envelope && ingest(envelope)) lastMessageAt = Date.now();
  }

  function connect() {
    clearTimeout(retryTimer);
    retryTimer = null;
    nextAttemptAt = null;
    error = null;
    let opened;
    try {
      opened = createSocket(resolveUrl(), {
        headers: { 'User-Agent': OPEN_WATERS_USER_AGENT },
        handshakeTimeout: 10_000,
        maxPayload: 1024 * 1024,
      });
    } catch (failure) {
      retryLater(failure?.message);
      return;
    }
    socket = opened;
    lastSignAt = Date.now();
    // A late event of an earlier socket must not touch the current one.
    const own = (handler) => (value) => {
      if (socket !== opened) return;
      lastSignAt = Date.now();
      handler(value);
    };
    const lost = (reason, waitMs) => {
      socket = null;
      isReady = false;
      retryLater(reason, waitMs);
    };
    opened.on('message', own(receive));
    opened.on(
      'ping',
      own(() => {}),
    );
    opened.on('unexpected-response', (_request, response) => {
      if (socket !== opened) return;
      const wait = Number(response.headers?.['retry-after']) * 1000;
      lost(
        `Open Waters refused the connection (HTTP ${response.statusCode})`,
        response.statusCode === 429
          ? Math.max(60_000, Number.isFinite(wait) ? wait : 0)
          : timing.refusedMs,
      );
      opened.terminate();
    });
    let message = '';
    opened.on('error', (failure) => {
      message = failure?.message || '';
    });
    opened.on(
      'close',
      own(() => lost(message || 'connection closed')),
    );
    startTick();
  }

  function retryLater(reason, waitMs) {
    error = reason || 'connection failed';
    const wait =
      waitMs ??
      timing.backoffMs[Math.min(attempt, timing.backoffMs.length - 1)];
    attempt += 1;
    if (Date.now() - lastRequestAt > timing.idleMs) return rest();
    nextAttemptAt = Date.now() + wait;
    clearTimeout(retryTimer);
    retryTimer = setTimeout(connect, wait);
    retryTimer.unref?.();
    settling?.finish();
  }

  function closeSocket() {
    const closing = socket;
    socket = null;
    isReady = false;
    closing?.terminate();
  }

  /** Nobody looks at ships: close the connection until somebody does. */
  function rest() {
    clearTimeout(retryTimer);
    clearInterval(tickTimer);
    retryTimer = tickTimer = null;
    nextAttemptAt = null;
    attempt = 0;
    error = null;
    box = null;
    closeSocket();
    settling?.finish();
  }

  function startTick() {
    if (tickTimer) return;
    tickTimer = setInterval(() => {
      const now = Date.now();
      if (now - lastRequestAt > timing.idleMs) rest();
      else if (socket && now - lastSignAt > timing.silentMs) {
        closeSocket();
        retryLater('no sign of life');
      }
    }, timing.tickMs);
    tickTimer.unref?.();
  }

  /**
   * Ask for the ships of an area, and wait until they are there.
   * @param {Object|null} area Null for a view that is too wide
   * @returns {Promise<Object|null>} The box the answer covers. For a view that
   *   is too wide this is the last area, or null when there is none.
   */
  async function request(area) {
    lastRequestAt = Date.now();
    const boxes = openWatersBoxes(area);
    if (!boxes) return box;
    const { needed, wanted } = boxes;
    const fits =
      box &&
      boxCovers(box, needed) &&
      squareDegrees(box) <= OVERSIZE * squareDegrees(wanted);
    if (!fits) {
      box = wanted;
      startSettling();
      if (isReady) subscribe();
    }
    const answered = box;
    if (!socket && !retryTimer) connect();
    // While a retry is planned there is nothing to wait for.
    if (nextAttemptAt) settling?.finish();
    await settling?.done;
    return answered;
  }

  return { request, snapshot, dispose: rest };
}
