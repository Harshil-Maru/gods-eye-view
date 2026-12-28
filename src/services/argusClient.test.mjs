import test from 'node:test';
import assert from 'node:assert/strict';
import { argusClient, escapeHtml, summaryText } from './argusClient.js';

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

test('a question goes to ARGUS with the messages before it and the view', async (t) => {
  const reply = { kind: 'text', text: '117', satellites: [] };
  answer(t, 200, reply);
  const history = [{ role: 'user', content: 'Hello' }];
  const view = { latitude: 1, longitude: 2 };
  assert.deepEqual(
    await argusClient.askQuestion('How many?', history, view),
    reply,
  );
  const [url, options] = globalThis.fetch.mock.calls[0].arguments;
  assert.equal(url, '/api/argus/ask');
  assert.equal(options.method, 'POST');
  assert.deepEqual(JSON.parse(options.body), {
    question: 'How many?',
    history,
    ...view,
  });
});

test('a failure is not shown as an empty answer', async (t) => {
  const cases = [
    [500, { detail: 'no key' }, /no key/],
    [422, { detail: [{ msg: 'x' }] }, /error \(422\)/],
    [503, { ok: false, offline: true, error: 'fetch failed' }, /not running/],
    [502, '<html>', /error \(502\)/],
  ];
  for (const [status, body, reason] of cases) {
    answer(t, status, body);
    const { kind, text } = await argusClient.askQuestion('x');
    assert.equal(kind, 'error');
    assert.match(text, reason);
    assert.match((await argusClient.getStatus()).error, reason);
    assert.match((await argusClient.getHistory(1)).error, reason);
    t.mock.restoreAll();
  }
});

test('logging out ends the session and shows the login page', async (t) => {
  const { window } = globalThis;
  t.after(() => {
    globalThis.window = window;
  });
  const reload = t.mock.fn();
  globalThis.window = { location: { reload } };
  answer(t, 200, '');
  await argusClient.logOut();
  assert.deepEqual(globalThis.fetch.mock.calls[0].arguments, [
    '/logout',
    { method: 'POST' },
  ]);
  assert.equal(reload.mock.callCount(), 1);
});

test('an answer that takes too long says so', async (t) => {
  t.mock.method(console, 'error', () => {});
  t.mock.method(globalThis, 'fetch', async () => {
    throw new DOMException('x', 'TimeoutError');
  });
  const { kind, text } = await argusClient.askQuestion('x');
  assert.equal(kind, 'error');
  assert.match(text, /did not answer within 170 seconds/);
});

test('questions and reports get the time they need', async (t) => {
  const waits = [];
  t.mock.method(AbortSignal, 'timeout', (ms) => {
    waits.push(ms);
    return new AbortController().signal;
  });
  answer(t, 200, { report: 'R' });
  await argusClient.askQuestion('x');
  assert.deepEqual(await argusClient.getReport(25544), { report: 'R' });
  // ARGUS gives an answer after 150 s at the latest (agent/ask.py). A report took 75 s
  assert.ok(waits[0] > 150_000 && waits[1] >= 120_000, String(waits));
});

test('a missing report comes with the reason', async (t) => {
  answer(t, 500, { detail: 'no orbit' });
  assert.deepEqual(await argusClient.getReport(1), { error: 'no orbit' });
});

/** ARGUS finds this satellite and then answers with this about it. */
function answerAbout(t, id, status, summary) {
  t.mock.method(console, 'warn', () => {});
  t.mock.method(globalThis, 'fetch', async (url) => {
    const isQuestion = url.endsWith('/ask');
    const body = isQuestion
      ? { kind: 'satellite', text: 'X', norad_id: id, satellites: [] }
      : summary;
    return new Response(JSON.stringify(body), {
      status: isQuestion ? 200 : status,
    });
  });
}

test('a question about one satellite is answered with its data', async (t) => {
  answerAbout(t, 7003, 200, {
    norad_id: 7003,
    name: 'CARTOSAT 3',
    operator: 'ISRO',
    country_name: 'India',
    mission: null,
    mission_estimate: 'Earth observation',
    launch_date: '2019-11-27',
    altitude_km: 503.2,
    velocity_km_s: 7.61,
    latitude: -7.5,
    longitude: 159.666,
  });
  const { kind, text, norad_id } = await argusClient.askQuestion('cartosat 3');
  assert.equal(kind, 'satellite');
  assert.equal(norad_id, 7003);
  assert.equal(
    text,
    '**CARTOSAT 3**, NORAD number 7003. Operator: ISRO. Country: India. ' +
      'Mission: Earth observation (estimate). Launched: 27 Nov 2019. Status: not known. ' +
      'Now it is 503 km above 7.50° S, 159.67° E, at 7.6 km/s.',
  );
});

test('a satellite without data gets the reason as its answer', async (t) => {
  const reason = 'No satellite has the NORAD number 7004.';
  answerAbout(t, 7004, 404, { detail: reason });
  const { kind, text } = await argusClient.askQuestion('7004');
  assert.equal(kind, 'error');
  assert.equal(text, reason);
});

test('an unknown position is not made up', () => {
  assert.match(
    summaryText({ norad_id: 1, name: null, latitude: null, longitude: null }),
    /^\*\*NORAD 1\*\*, .*Operator: not known\..*Its position is not known\.$/,
  );
});

test('a country without a full name is given by its code', () => {
  const text = summaryText({ norad_id: 1, country: 'FR', country_name: null });
  assert.match(text, /Country: FR\./);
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
