import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { Readable } from 'node:stream';
import { argusProxy } from '../../server/providers/argus.js';
import {
  argusAuthorization,
  argusLoginPlugin,
  isPassword,
  isSession,
  newSession,
  readPasswordHash,
} from '../../server/providers/argusLogin.js';

// The same example as in ARGUS (tests/conftest.py and tests/test_access.py), so both
// programs must calculate the same. The session ends in the year 2100
const PASSWORD = 'argus-tests';
const HASH =
  '00112233445566778899aabbccddeeff:5e4c30e80a7380ee6ec534270f6e795b8e07bfcee964de6eac9eb7aef696a4f0';
const SESSION =
  '4102444800.a1425482c5b565195fab8b01a69ceeb5c89eaf4b164d1486e0ec993364f03a98';
const OTHER_HASH = `${'0'.repeat(32)}:${'0'.repeat(64)}`;

const PAGE = { Accept: 'text/html,application/xhtml+xml,*/*;q=0.8' };

function usePassword(t, hash) {
  const { ARGUS_PASSWORD_HASH: before } = process.env;
  t.after(() => {
    if (before === undefined) delete process.env.ARGUS_PASSWORD_HASH;
    else process.env.ARGUS_PASSWORD_HASH = before;
  });
  if (hash === undefined) delete process.env.ARGUS_PASSWORD_HASH;
  else process.env.ARGUS_PASSWORD_HASH = hash;
}

/** A server that answers everything with "inside", behind the login. */
async function open(t, hash = HASH, hook = 'configureServer') {
  usePassword(t, hash);
  let gate;
  argusLoginPlugin()[hook]({ middlewares: { use: (fn) => (gate = fn) } });
  const server = createServer((req, res) =>
    gate(req, res, (error) => res.end(error ? 'failed' : 'inside')),
  );
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => server.close());
  const base = `http://127.0.0.1:${server.address().port}`;
  const send = (url, options) =>
    fetch(base + url, { redirect: 'manual', ...options });
  return {
    base,
    send,
    status: async (url, options) => (await send(url, options)).status,
    logIn: (password, { url = '/', headers } = {}) =>
      send(url, {
        method: 'POST',
        headers: { ...PAGE, ...headers },
        body: new URLSearchParams({ username: 'argus', password }),
      }),
  };
}

const withCookie = (value) => ({ headers: { Cookie: value } });

test('the console and ARGUS calculate the same', async (t) => {
  usePassword(t, HASH);
  assert.equal(await isPassword(PASSWORD), true);
  assert.equal(await isPassword('argus-test'), false);
  assert.equal(isSession(SESSION), true);
});

test('nothing is served without a login', async (t) => {
  for (const hook of ['configureServer', 'configurePreviewServer']) {
    const { send } = await open(t, HASH, hook);
    for (const [method, url] of [
      ['GET', '/api/argus/status'],
      ['GET', '/src/main.js'],
      ['GET', '/@vite/client'],
      ['GET', '//api/argus/status'],
      ['GET', '/login'],
      ['GET', '/logout'],
      ['POST', '/api/voice/gemini'],
      ['POST', '/mcp'],
      ['OPTIONS', '/'],
      ['DELETE', '/'],
    ]) {
      const answer = await send(url, { method });
      assert.equal(answer.status, 401, url);
      assert.equal(answer.headers.get('cache-control'), 'no-store');
      assert.match((await answer.json()).error, /not logged in/);
    }
    const page = await send('/?embed=1', { headers: PAGE });
    assert.equal(page.status, 401);
    assert.match(page.headers.get('content-type'), /^text\/html/);
    assert.doesNotMatch(await page.text(), /inside/);
  }
});

test('the login page needs no script and can be read aloud', async (t) => {
  const { send, logIn } = await open(t);
  const answer = await send('/', { headers: PAGE });
  const first = await answer.text();
  assert.doesNotMatch(first, /<script|role="alert"|aria-describedby/);
  assert.match(first, /<label for="password">/);
  assert.match(first, /autocomplete="current-password"/);
  const policy = answer.headers.get('content-security-policy');
  assert.match(policy, /default-src 'none'/);
  assert.match(policy, /frame-ancestors 'none'/);
  const second = await (await logIn('wrong')).text();
  assert.match(second, /aria-describedby="error"/);
  assert.match(second, /<p id="error" role="alert">This is not the password/);
});

test('the password opens the console for this browser', async (t) => {
  const { send, status, logIn } = await open(t);
  const answer = await logIn(PASSWORD, { url: '/?welcome=0' });
  assert.equal(answer.status, 303);
  assert.equal(answer.headers.get('location'), '/?welcome=0');
  const [cookie, ...flags] = answer.headers.get('set-cookie').split('; ');
  assert.deepEqual(flags, [
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    'Max-Age=2592000',
  ]);
  for (const cookies of [cookie, `theme=dark; ${cookie}; other=1`]) {
    const inside = await send('/api/argus/status', withCookie(cookies));
    assert.equal(await inside.text(), 'inside');
  }
  // Another cookie whose name only ends the same is not the session
  assert.equal(await status('/', withCookie(`x${cookie}`)), 401);
});

test('after the login the address cannot lead to another website', async (t) => {
  const { base, logIn } = await open(t);
  for (const url of ['//example.org/x', '/\\example.org/x', '///example.org']) {
    // fetch() itself would change such an address, so it has to be sent as it is
    const { request } = await import('node:http');
    const location = await new Promise((resolve, reject) => {
      const req = request(
        base,
        {
          path: url,
          method: 'POST',
          headers: {
            ...PAGE,
            'Content-Type': 'application/x-www-form-urlencoded',
          },
        },
        (res) => {
          res.resume();
          resolve(res.headers.location);
        },
      );
      req.on('error', reject);
      req.end(`password=${PASSWORD}`);
    });
    assert.equal(new URL(location, base).origin, base, url);
  }
  assert.equal((await logIn(PASSWORD)).headers.get('location'), '/');
});

test('a wrong password opens nothing', async (t) => {
  const { logIn } = await open(t);
  for (const password of ['', 'wrong', `${PASSWORD} `, 'x'.repeat(20_000)]) {
    const answer = await logIn(password);
    assert.equal(answer.status, 401);
    assert.equal(answer.headers.get('set-cookie'), null);
  }
});

test('a wrong, changed or old session is refused', async (t) => {
  const { status } = await open(t);
  const [ends, signature] = SESSION.split('.');
  for (const token of [
    '',
    '.',
    'x',
    ends,
    `${Number(ends) + 1}.${signature}`,
    `${ends}.${signature.slice(1)}`,
    `${ends}.${'é'.repeat(32)}`,
    `${ends}.`,
    newSession(-1),
  ]) {
    assert.equal(isSession(token), false, token);
    if (/^[\x21-\x7e]*$/.test(token)) {
      const cookie = withCookie(`argus_session=${token}`);
      assert.equal(await status('/', cookie), 401, token);
    }
  }
  assert.equal(
    await status('/', withCookie(`argus_session=${newSession(60)}`)),
    200,
  );
});

test('guessing the password is stopped for ten minutes', async (t) => {
  const { logIn } = await open(t);
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() });
  for (let attempt = 0; attempt < 10; attempt++)
    assert.equal((await logIn('wrong')).status, 401);
  t.mock.timers.tick(599_000);
  const refused = await logIn(PASSWORD); // now even the right one
  assert.equal(refused.status, 429);
  assert.match(await refused.text(), /Too many attempts/);
  t.mock.timers.tick(2_000);
  assert.equal((await logIn(PASSWORD)).status, 303);
});

test('another website can neither log in nor log out', async (t) => {
  const { status, logIn } = await open(t);
  const foreign = { Origin: 'https://example.org' };
  assert.equal((await logIn(PASSWORD, { headers: foreign })).status, 403);
  const inside = { Cookie: `argus_session=${SESSION}` };
  assert.equal(
    await status('/logout', {
      method: 'POST',
      headers: { ...inside, ...foreign },
    }),
    403,
  );
});

test('logging out ends the session of the browser', async (t) => {
  const { send } = await open(t);
  const answer = await send('/logout', {
    method: 'POST',
    ...withCookie(`argus_session=${SESSION}`),
  });
  assert.equal(answer.status, 204);
  assert.match(answer.headers.get('set-cookie'), /^argus_session=;.*Max-Age=0/);
});

test('requests of the page itself are not taken for a login', async (t) => {
  const { send } = await open(t);
  const answer = await send('/api/argus/ask', {
    method: 'POST',
    headers: { Cookie: `argus_session=${SESSION}` },
    body: '{"question":"x"}',
  });
  assert.equal(await answer.text(), 'inside');
});

test('a program logs in with a header', async (t) => {
  const { status } = await open(t);
  assert.equal(await status('/mcp', { headers: argusAuthorization() }), 200);
  const wrong = { Authorization: `Basic ${SESSION}` };
  assert.equal(await status('/mcp', { headers: wrong }), 401);
});

test('a new password ends every session', async (t) => {
  const { status } = await open(t);
  const cookie = withCookie(`argus_session=${SESSION}`);
  assert.equal(await status('/', cookie), 200);
  process.env.ARGUS_PASSWORD_HASH = OTHER_HASH;
  assert.equal(await status('/', cookie), 401);
});

/** What the encrypting proxy in Docker adds to every request. */
const throughProxy = (from) => ({
  'X-Forwarded-For': from,
  'X-Forwarded-Proto': 'https',
  'X-Forwarded-Host': 'argus.example',
});

function trustProxy(t) {
  process.env.GEV_TRUSTED_PROXY = '1';
  t.after(() => delete process.env.GEV_TRUSTED_PROXY);
}

test('behind the proxy the connection counts as encrypted', async (t) => {
  trustProxy(t);
  const { base, status, logIn } = await open(t);
  const proxy = throughProxy('203.0.113.9');
  const fromPage = { ...proxy, Origin: base.replace('http:', 'https:') };
  const answer = await logIn(PASSWORD, { headers: fromPage });
  assert.equal(answer.status, 303);
  const [cookie, ...flags] = answer.headers.get('set-cookie').split('; ');
  assert.match(cookie, /^__Host-argus_session=/);
  assert.ok(flags.includes('Secure') && flags.includes('Path=/'));
  const send = (Cookie) => status('/', { headers: { ...proxy, Cookie } });
  assert.equal(await send(`argus_session=old; ${cookie}`), 200);
  // The cookie of the unencrypted console does not count here
  assert.equal(await send(cookie.replace('__Host-', '')), 401);
  const foreign = { ...proxy, Origin: 'https://example.org' };
  assert.equal((await logIn(PASSWORD, { headers: foreign })).status, 403);
});

test('a proxy that nobody has announced is refused', async (t) => {
  const { logIn } = await open(t);
  const headers = throughProxy('203.0.113.9');
  assert.equal((await logIn(PASSWORD, { headers })).status, 403);
});

test('behind the proxy only the one who guesses has to wait', async (t) => {
  trustProxy(t);
  const { logIn } = await open(t);
  // The first address is what the client claims, the last one what the proxy has seen
  const from = (claimed) => ({
    headers: throughProxy(`${claimed}, 203.0.113.9`),
  });
  for (let attempt = 0; attempt < 10; attempt++)
    assert.equal((await logIn('x', from(`10.0.0.${attempt}`))).status, 401);
  assert.equal((await logIn(PASSWORD, from('10.0.0.99'))).status, 429);
  const other = { headers: throughProxy('203.0.113.10') };
  assert.equal((await logIn(PASSWORD, other)).status, 303);
});

test('behind the proxy nobody gets in while there is no password', async (t) => {
  trustProxy(t);
  for (const hash of ['', 'off']) {
    const { status, logIn } = await open(t, hash);
    assert.equal(await status('/', { headers: PAGE }), 401);
    for (const password of ['', PASSWORD])
      assert.equal((await logIn(password)).status, 401);
  }
});

test('without ARGUS there is no login', async (t) => {
  for (const hash of [undefined, '', 'off']) {
    const { status } = await open(t, hash ?? '');
    if (hash === undefined) delete process.env.ARGUS_PASSWORD_HASH;
    assert.equal(await status('/', { headers: PAGE }), 200);
    assert.deepEqual(argusAuthorization(), {});
  }
});

test('a damaged hash lets nobody in', async (t) => {
  for (const hash of ['my password', HASH.slice(1), `${HASH}0`]) {
    const { status, logIn } = await open(t, hash);
    assert.equal(await status('/', { headers: PAGE }), 401);
    for (const password of ['', PASSWORD, 'my password'])
      assert.equal((await logIn(password)).status, 401);
    // Signed with the empty hash, which everybody knows
    const cookie = withCookie(`argus_session=${newSession()}`);
    assert.equal(await status('/', cookie), 401);
  }
});

test('other programs read the hash from the .env of ARGUS', (t) => {
  const folder = mkdtempSync(path.join(tmpdir(), 'argus-login-'));
  t.after(() => rmSync(folder, { recursive: true }));
  const file = path.join(folder, '.env');
  usePassword(t, undefined);
  readPasswordHash(file);
  assert.equal(process.env.ARGUS_PASSWORD_HASH, undefined);
  writeFileSync(
    file,
    `# Keys\r\nARGUS_TEST_KEY=x\r\nARGUS_PASSWORD_HASH=${HASH}\r\n`,
  );
  readPasswordHash(file);
  assert.equal(process.env.ARGUS_PASSWORD_HASH, HASH);
  assert.equal(process.env.ARGUS_TEST_KEY, undefined);
  process.env.ARGUS_PASSWORD_HASH = 'off';
  readPasswordHash(file);
  assert.equal(process.env.ARGUS_PASSWORD_HASH, 'off');
});

/** What the page gets when it asks ARGUS, and what ARGUS was asked. */
async function askArgus(t, reply, url = '/status') {
  let handle;
  argusProxy().configureServer({
    middlewares: { use: (_path, handler) => (handle = handler) },
  });
  const { mock } = t.mock.method(globalThis, 'fetch', async () => reply);
  const res = {
    writeHead(status, headers) {
      Object.assign(this, { status, headers });
    },
    end(body) {
      this.body = JSON.parse(body);
    },
  };
  const req = Object.assign(Readable.from([]), {
    method: 'GET',
    url,
    headers: {},
  });
  await handle(req, res);
  return { ...res, asked: mock.calls[0].arguments };
}

test('the server logs in to ARGUS, and no website can read the answer', async (t) => {
  usePassword(t, HASH);
  const { status, headers, body, asked } = await askArgus(
    t,
    Response.json({ satellites: 1 }),
  );
  assert.equal(status, 200);
  assert.deepEqual(body, { satellites: 1 });
  assert.deepEqual(Object.keys(headers), ['Content-Type']);
  const [, options] = asked;
  const [, token] = options.headers.Authorization.split('Bearer ');
  assert.equal(isSession(token), true);
});

test('the page learns that ARGUS has another password', async (t) => {
  usePassword(t, HASH);
  const refused = () => Response.json({ detail: 'Log in' }, { status: 401 });
  const { status, body } = await askArgus(t, refused());
  assert.equal(status, 401);
  assert.match(body.error, /start it again/);
  t.mock.restoreAll();
  // The answer to a wrong password stays as it is
  const login = await askArgus(t, refused(), '/login');
  assert.deepEqual(login.body, { detail: 'Log in' });
});
