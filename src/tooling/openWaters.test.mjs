import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { setTimeout as delay } from 'node:timers/promises';
import { WebSocket, WebSocketServer } from 'ws';
import { aisLiveProxy } from '../../server/providers/live.js';
import {
  aisStreamRows,
  ingestAisStreamEnvelope,
} from '../../server/providers/vessels/ais-store.js';
import {
  OPEN_WATERS_MAX_AREA_DEG2,
  boxContains,
  createOpenWatersFeed,
  openWatersBoxes,
  openWatersEnvelope,
  subscriptionBounds,
} from '../../server/providers/vessels/openwaters.js';

const areaOf = (bounds) =>
  bounds.reduce(
    (sum, [south, west, north, east]) => sum + (north - south) * (east - west),
    0,
  );

const position = (mmsi, lat, lon, more = {}) => ({
  type: 'event',
  time: new Date().toISOString(),
  mmsi,
  msg_type: 'PositionReport',
  lat,
  lon,
  message: { UserID: mmsi, Sog: 10, Cog: 90, TrueHeading: 91 },
  ...more,
});

/** A stand-in for the service: it answers a subscription with the given events. */
async function service(t, eventsFor, { refuse } = {}) {
  const server = new WebSocketServer({
    host: '127.0.0.1',
    port: 0,
    ...(refuse
      ? { verifyClient: (_info, done) => done(false, refuse, 'no') }
      : {}),
  });
  await once(server, 'listening');
  const log = { agents: [], subscriptions: [], sockets: [] };
  server.on('connection', (socket, request) => {
    log.agents.push(request.headers['user-agent']);
    log.sockets.push(socket);
    socket.on('message', (raw) => {
      const frame = JSON.parse(raw);
      log.subscriptions.push(frame);
      for (const event of eventsFor(frame)) socket.send(JSON.stringify(event));
    });
    socket.send(JSON.stringify({ type: 'welcome', role: 'anonymous' }));
  });
  t.after(async () => {
    for (const socket of server.clients) socket.terminate();
    await new Promise((resolve) => server.close(resolve));
  });
  return { ...log, url: `ws://127.0.0.1:${server.address().port}` };
}

const FAST = {
  settleMaxMs: 1_000,
  settleMinMs: 20,
  settleEmptyMs: 40,
  settleCheckMs: 10,
};

function feedFor(t, url, timing = {}) {
  const stored = [];
  const feed = createOpenWatersFeed({
    createSocket: (address, options) => new WebSocket(address, options),
    ingest: (envelope) => Boolean(stored.push(envelope)),
    resolveUrl: () => url,
    timing: { ...FAST, ...timing },
  });
  t.after(() => feed.dispose());
  return { feed, stored };
}

const until = async (condition, what) => {
  for (let i = 0; i < 200; i++) {
    if (condition()) return;
    await delay(10);
  }
  assert.fail(`never happened: ${what}`);
};

const mumbai = { lat: 18.9, lon: 72.6, radiusKm: 60 };

test('a subscription never asks for more than the service allows', () => {
  for (const area of [
    { lat: 0, lon: 0, radiusKm: 1000 },
    { lat: 51, lon: 1.5, radiusKm: 1000 },
    { lat: 78, lon: 15, radiusKm: 450 },
    { lat: 89.9, lon: 0, radiusKm: 1000 },
    { lat: -17, lon: 179.9, radiusKm: 900 },
  ]) {
    const { needed, wanted } = openWatersBoxes(area);
    const bounds = subscriptionBounds(wanted);
    assert.ok(
      areaOf(bounds) <= OPEN_WATERS_MAX_AREA_DEG2 + 0.01,
      JSON.stringify({ area, bounds }),
    );
    assert.ok(boxContains(wanted, area.lat, area.lon));
    assert.ok(wanted.halfLat >= needed.halfLat);
    for (const [south, west, north, east] of bounds) {
      assert.ok(south >= -90 && north <= 90 && south < north);
      assert.ok(west >= -180 && east <= 180 && west < east);
    }
  }
  for (const area of [
    null,
    { lat: Number.NaN, lon: 0, radiusKm: 5 },
    { lat: 95, lon: 0, radiusKm: 5 },
    { lat: 0, lon: 0, radiusKm: 0 },
  ])
    assert.equal(openWatersBoxes(area), null);
});

test('a view across the date line asks for two boxes and holds both sides', () => {
  const { wanted } = openWatersBoxes({ lat: -17, lon: 179.9, radiusKm: 100 });
  const bounds = subscriptionBounds(wanted);
  assert.equal(bounds.length, 2);
  assert.equal(bounds[0][3], 180);
  assert.equal(bounds[1][1], -180);
  assert.equal(boxContains(wanted, -17, -179.8), true);
  assert.equal(boxContains(wanted, -17, 179.2), true);
  assert.equal(boxContains(wanted, -17, 170), false);
});

test('only messages of ships are stored, and a static message brings no position', () => {
  const envelope = openWatersEnvelope(position(1, 18.9, 72.6));
  assert.equal(envelope.MetaData.latitude, 18.9);
  assert.equal(envelope.Message.PositionReport.Sog, 10);
  const named = openWatersEnvelope(
    position(1, 18.9, 72.6, {
      msg_type: 'ShipStaticData',
      message: { UserID: 1, Name: 'TEST', Type: 70 },
    }),
  );
  assert.equal(named.MetaData.latitude, undefined);
  assert.equal(named.Message.ShipStaticData.Name, 'TEST');
  for (const msg_type of ['AidsToNavigationReport', 'BaseStationReport'])
    assert.equal(openWatersEnvelope(position(1, 1, 1, { msg_type })), null);
  assert.equal(openWatersEnvelope(position(1, undefined, 1)), null);
  assert.equal(openWatersEnvelope({ msg_type: 'PositionReport' }), null);
});

test('the store keeps the newest position when an older one arrives later', () => {
  const at = (minutes, lat) =>
    ingestAisStreamEnvelope(
      openWatersEnvelope(
        position(990000001, lat, 5, {
          time: new Date(Date.now() - minutes * 60_000).toISOString(),
        }),
      ),
    );
  assert.equal(at(1, 50), true);
  assert.equal(at(20, 49), true);
  const [row] = aisStreamRows(10, (each) => each.mmsi === '990000001');
  assert.equal(row.lat, 50);
});

test('one connection says who asks, and a small move needs no new area', async (t) => {
  const upstream = await service(t, () => [position(2, 18.9, 72.6)]);
  const { feed, stored } = feedFor(t, upstream.url);
  assert.equal(await feed.request(null), null);
  assert.equal(feed.snapshot().status, 'idle');
  assert.equal(upstream.agents.length, 0, 'a wide view opens no connection');

  const box = await feed.request(mumbai);
  assert.equal(stored.length, 1);
  assert.equal(feed.snapshot().status, 'live');
  assert.match(upstream.agents[0], /^argus-console\/\S+ \(https:\/\/\S+\)$/);
  assert.doesNotMatch(upstream.agents[0], /@/);
  assert.equal(upstream.subscriptions[0].snapshot, true);

  assert.equal(await feed.request({ ...mumbai, lon: 72.7 }), box);
  assert.equal(upstream.subscriptions.length, 1);
  assert.equal(await feed.request(null), box, 'a wide view keeps the last');

  await feed.request({ lat: 51, lon: 1.5, radiusKm: 300 });
  assert.equal(upstream.subscriptions.length, 2);
  await feed.request({ lat: 51, lon: 1.5, radiusKm: 5 });
  assert.equal(upstream.subscriptions.length, 3, 'a far smaller view');
  assert.equal(upstream.agents.length, 1);
});

test('an area without ships answers soon', async (t) => {
  const upstream = await service(t, () => []);
  const { feed } = feedFor(t, upstream.url);
  const startedAt = Date.now();
  await feed.request(mumbai);
  assert.ok(Date.now() - startedAt < FAST.settleMaxMs);
  assert.equal(feed.snapshot().status, 'live');
});

test('a refused area is reported and asked again the next time', async (t) => {
  let isRefusing = true;
  const upstream = await service(t, () =>
    isRefusing
      ? [{ type: 'error', error: 'bbox not allowed for this key' }]
      : [position(3, 18.9, 72.6)],
  );
  const { feed, stored } = feedFor(t, upstream.url);
  await feed.request(mumbai);
  assert.equal(feed.snapshot().status, 'error');
  assert.match(feed.snapshot().error, /bbox not allowed/);
  isRefusing = false;
  await feed.request(mumbai);
  assert.equal(feed.snapshot().status, 'live');
  assert.equal(stored.length, 1);
});

test('a lost connection comes back with the same area', async (t) => {
  const upstream = await service(t, () => [position(4, 18.9, 72.6)]);
  const { feed } = feedFor(t, upstream.url, { backoffMs: [60, 60] });
  await feed.request(mumbai);
  upstream.sockets[0].terminate();
  await until(() => feed.snapshot().status === 'reconnecting', 'the loss');
  const startedAt = Date.now();
  await feed.request(mumbai);
  assert.ok(Date.now() - startedAt < 50, 'nobody waits for a planned retry');
  await until(() => upstream.subscriptions.length === 2, 'the new connection');
  assert.deepEqual(upstream.subscriptions[1], upstream.subscriptions[0]);
  await until(() => feed.snapshot().status === 'live', 'the recovery');
  assert.equal(feed.snapshot().reconnectAttempt, 0);
});

test('a refused connection waits long before the next one', async (t) => {
  for (const [code, atLeastMs] of [
    [429, 60_000],
    [403, 300_000],
  ]) {
    const upstream = await service(t, () => [], { refuse: code });
    const { feed } = feedFor(t, upstream.url, { backoffMs: [1] });
    await feed.request(mumbai);
    const { status, error, nextAttemptAt } = feed.snapshot();
    assert.equal(status, 'reconnecting');
    assert.match(error, new RegExp(`HTTP ${code}`));
    assert.ok(nextAttemptAt - Date.now() > atLeastMs - 2_000, String(code));
  }
});

test('the connection closes when nobody asks for ships any more', async (t) => {
  const upstream = await service(t, () => [position(5, 18.9, 72.6)]);
  const { feed } = feedFor(t, upstream.url, { idleMs: 80, tickMs: 20 });
  await feed.request(mumbai);
  await until(() => upstream.sockets[0].readyState === 3, 'the end');
  assert.equal(feed.snapshot().status, 'idle');
  await delay(60);
  assert.equal(upstream.agents.length, 1, 'it stays closed');
  await feed.request(mumbai);
  assert.equal(upstream.agents.length, 2);
});

test('a connection without any sign of life is replaced', async (t) => {
  const upstream = await service(t, () => [position(6, 18.9, 72.6)]);
  const { feed } = feedFor(t, upstream.url, {
    silentMs: 80,
    tickMs: 20,
    backoffMs: [10],
  });
  await feed.request(mumbai);
  await until(() => upstream.agents.length >= 2, 'the second connection');
});

test('/api/vessels answers without a key: ships, an empty place, a wide view', async (t) => {
  const upstream = await service(t, ({ bbox: [[south]] }) =>
    south > 0
      ? [
          position(990000010, 18.9, 72.6),
          position(990000011, 40, 5),
          position(990000012, 18.8, 72.5, {
            time: new Date(Date.now() - 45 * 60_000).toISOString(),
          }),
        ]
      : [],
  );
  const environment = {
    AISSTREAM_API_KEY: '',
    AIS_PROVIDER: '',
    OPEN_WATERS_URL: upstream.url,
  };
  for (const [name, value] of Object.entries(environment)) {
    const before = process.env[name];
    process.env[name] = value;
    t.after(() => {
      if (before === undefined) delete process.env[name];
      else process.env[name] = before;
    });
  }
  let handler;
  const plugin = aisLiveProxy();
  t.after(() => plugin.closeBundle());
  plugin.configureServer({
    middlewares: { use: (_route, value) => (handler = value) },
  });
  const ask = async (url) => {
    const headers = {};
    const response = {
      statusCode: 0,
      setHeader: (name, value) => (headers[name] = value),
      end: (body) => (response.body = JSON.parse(body)),
    };
    await handler({ url }, response);
    return { ...response, headers };
  };

  const wide = await ask('/?maxRows=100');
  assert.equal(wide.statusCode, 200);
  assert.equal(wide.body.status, 'zoom-in');
  assert.equal(wide.headers['X-Feed-Source'], 'Open Waters AIS');
  assert.equal(upstream.agents.length, 0);

  const near = await ask('/?maxRows=100&lat=18.9&lon=72.6&radius_km=60');
  assert.equal(near.body.status, 'live');
  assert.equal(near.body.refreshing, false);
  assert.deepEqual(
    near.body.rows.map((row) => row.mmsi),
    ['990000010'],
    'no ship elsewhere, and none with an old position',
  );

  const away = await ask('/');
  assert.equal(away.body.status, 'zoom-in');
  assert.equal(away.body.rows.length, 1, 'the ships of the last place stay');

  const empty = await ask('/?lat=-30&lon=-20&radius_km=60');
  assert.equal(empty.body.status, 'empty');
  assert.deepEqual(empty.body.rows, []);

  process.env.AIS_PROVIDER = 'aisstream';
  const chosen = await ask('/');
  assert.equal(chosen.statusCode, 503);
  assert.equal(chosen.body.status, 'missing-key');
});
