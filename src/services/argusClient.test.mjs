import test from 'node:test';
import assert from 'node:assert/strict';
import { argusClient, escapeHtml } from './argusClient.js';

function answer(t, status, body) {
  t.mock.method(console, 'error', () => {});
  t.mock.method(
    globalThis,
    'fetch',
    async () =>
      new Response(typeof body === 'string' ? body : JSON.stringify(body), {
        status,
      }),
  );
}

test('an empty sky is a result', async (t) => {
  answer(t, 200, { success: true, satellites: [], norad_ids: [] });
  const result = await argusClient.discoverStrategicLocation('delhi');
  assert.deepEqual(result, { success: true, satellites: [], norad_ids: [] });
});

test('a failed search is not an empty sky', async (t) => {
  const cases = [
    [
      200,
      { success: false, error: 'N2YO timed out', satellites: [] },
      /N2YO timed out/,
    ],
    [500, { detail: 'no key' }, /no key/],
    [422, { detail: [{ msg: 'x' }] }, /error \(422\)/],
    [503, { ok: false, offline: true, error: 'fetch failed' }, /not running/],
    [502, '<html>', /error \(502\)/],
  ];
  for (const [status, body, reason] of cases) {
    answer(t, status, body);
    for (const result of [
      await argusClient.discoverStrategicLocation('delhi'),
      await argusClient.discoverOverhead(1, 2),
      await argusClient.discoverThreats('delhi'),
    ]) {
      assert.equal(result.success, false);
      assert.match(result.error, reason);
    }
    t.mock.restoreAll();
  }
});

test('a search that takes too long says so', async (t) => {
  t.mock.method(console, 'error', () => {});
  t.mock.method(globalThis, 'fetch', async () => {
    throw new DOMException('x', 'TimeoutError');
  });
  const result = await argusClient.discoverStrategicLocation('delhi');
  assert.match(result.error, /did not answer within 90 seconds/);
});

test('scans and reports get the time they need', async (t) => {
  const waits = [];
  t.mock.method(AbortSignal, 'timeout', (ms) => {
    waits.push(ms);
    return new AbortController().signal;
  });
  answer(t, 200, { report: 'R' });
  await argusClient.discoverStrategicLocation('delhi');
  assert.deepEqual(await argusClient.getReport(25544), { report: 'R' });
  // Seen on 27 December 2026: 46 s for a scan, 75 s for a report
  assert.ok(waits[0] >= 60_000 && waits[1] >= 120_000, String(waits));
});

test('a missing report comes with the reason', async (t) => {
  answer(t, 500, { detail: 'no orbit' });
  assert.deepEqual(await argusClient.getReport(1), { error: 'no orbit' });
});

test('a refused search keeps what ARGUS said about it', async (t) => {
  // The voice scans the place on the map if ARGUS does not know its name
  answer(t, 404, { success: false, error: 'No place', method: 'above' });
  const result = await argusClient.discoverStrategicLocation('atlantis');
  assert.equal(result.success, false);
  assert.equal(result.method, 'above');
  assert.equal(result.error, 'No place');
});

test('a summary is asked for again after a few seconds', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: 1_000_000 });
  answer(t, 200, { norad_id: 7001 });
  const [one, two] = await Promise.all([
    argusClient.getSummary(7001),
    argusClient.getSummary(7001),
  ]);
  assert.deepEqual([one, two], [{ norad_id: 7001 }, { norad_id: 7001 }]);
  assert.equal(globalThis.fetch.mock.callCount(), 1);
  t.mock.timers.tick(10_000);
  await argusClient.getSummary(7001);
  assert.equal(globalThis.fetch.mock.callCount(), 2);
});

test('a missing summary comes with the reason and is asked for again', async (t) => {
  t.mock.method(console, 'warn', () => {});
  answer(t, 404, { detail: 'No satellite has the NORAD number 7002.' });
  assert.deepEqual(await argusClient.loadSummary(7002), {
    error: 'No satellite has the NORAD number 7002.',
  });
  assert.equal(await argusClient.getSummary(7002), null);
  assert.equal(globalThis.fetch.mock.callCount(), 2);
});

test('a name cannot bring its own HTML', () => {
  assert.equal(
    escapeHtml(`<img src=x onerror="a('b')">&`),
    '&#60;img src=x onerror=&#34;a(&#39;b&#39;)&#34;&#62;&#38;',
  );
  assert.equal(escapeHtml(null), '');
});
