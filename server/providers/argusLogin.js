/**
 * The login of the console, with the rules of the ARGUS API (api/access.py in ARGUS).
 *
 * There is one password and no user name. ARGUS's .env holds a salted hash of it as
 * ARGUS_PASSWORD_HASH. The right password gives a session: the time at which it ends and
 * a signature, for which one has to know the hash. So both programs check a session
 * themselves, and a new password ends every session.
 *
 * Without a hash there is no login, so the console also runs without ARGUS. For tools that
 * open the page themselves, start it with ARGUS_PASSWORD_HASH=off. Any other value that is
 * not a hash lets nobody in, because it can only be a mistake. Neither does the console
 * without a hash behind a proxy, because there others can reach it.
 */
import { createHmac, scrypt, timingSafeEqual } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { parseEnv, promisify } from 'node:util';
import { clientKey, makeRateLimiter } from './common/rate-limit.js';
import { isBehindProxy, isEncrypted } from './common/proxy.js';
import { readRequestBody } from './common/request.js';
import { admitSameSite } from './common/same-site.js';

const SESSION_SECONDS = 30 * 24 * 60 * 60;

const isOpenToAll = () =>
  !isBehindProxy() &&
  ['', 'off'].includes(process.env.ARGUS_PASSWORD_HASH ?? '');

function passwordHash() {
  const hash = process.env.ARGUS_PASSWORD_HASH ?? '';
  return /^[0-9a-f]{32}:[0-9a-f]{64}$/.test(hash) ? hash : '';
}

function isSame(first, second) {
  const [a, b] = [Buffer.from(first), Buffer.from(second)];
  return a.length === b.length && timingSafeEqual(a, b);
}

/** @param {string} password */
export async function isPassword(password) {
  const [salt, hash] = passwordHash().split(':');
  if (!hash) return false;
  const digest = await promisify(scrypt)(
    password,
    Buffer.from(salt, 'hex'),
    32,
    { N: 2 ** 14, r: 8, p: 5 },
  );
  return isSame(digest.toString('hex'), hash);
}

const signature = (ends) =>
  createHmac('sha256', passwordHash()).update(ends).digest('hex');

export function newSession(seconds = SESSION_SECONDS) {
  const ends = String(Math.floor(Date.now() / 1000) + seconds);
  return `${ends}.${signature(ends)}`;
}

/** @param {string} token */
export function isSession(token) {
  const [, ends, signed] = /^(\d+)\.(.+)$/.exec(token) ?? ['', '', ''];
  return (
    passwordHash() !== '' &&
    isSame(signed, signature(ends)) &&
    Number(ends) > Date.now() / 1000
  );
}

/**
 * The header with which this server itself logs in, to the ARGUS API and to the console.
 * @returns {Object<string, string>} Empty without a password
 */
export function argusAuthorization() {
  return passwordHash() ? { Authorization: `Bearer ${newSession(60)}` } : {};
}

/**
 * For programs that run without vite.config.js, which gives the server the hash.
 * @param {string|URL} [file]
 */
export function readPasswordHash(
  file = new URL('../../../.env', import.meta.url),
) {
  try {
    const { ARGUS_PASSWORD_HASH } = parseEnv(readFileSync(file, 'utf8'));
    process.env.ARGUS_PASSWORD_HASH ||= ARGUS_PASSWORD_HASH ?? '';
  } catch {
    // This copy of the console is not a part of ARGUS
  }
}

/**
 * An encrypted connection has a cookie of its own, which browsers never send without
 * encryption (that is what __Host- means). It would also be in the way if ARGUS runs once
 * with and once without encryption on the same computer.
 */
const cookieName = (req) =>
  isEncrypted(req) ? '__Host-argus_session' : 'argus_session';

const cookie = (req, token, seconds) =>
  `${cookieName(req)}=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${seconds}` +
  (isEncrypted(req) ? '; Secure' : '');

/** A browser has the session in a cookie, a program sends it in a header. */
function isLoggedIn(req) {
  const { authorization = '', cookie: cookies = '' } = req.headers;
  const [, token] = /^Bearer (.+)$/i.exec(authorization) ?? [];
  const start = `${cookieName(req)}=`;
  const ours = cookies.split(/;\s*/).find((pair) => pair.startsWith(start));
  return isSession(token ?? ours?.slice(start.length) ?? '');
}

const page = (message) => `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>Log in to ARGUS</title>
    <link rel="icon" href="data:," />
    <style>
      :root { color-scheme: dark; }
      * { box-sizing: border-box; }
      body {
        display: grid;
        place-items: center;
        min-height: 100vh;
        margin: 0;
        padding: 16px;
        background: #0a0a0f radial-gradient(circle at 50% 120%, #0d3347, transparent 60%);
        color: #e8eaed;
        font: 15px/1.5 Inter, system-ui, sans-serif;
      }
      main { width: min(22rem, 100%); }
      h1 { margin: 0 0 24px; font-size: 26px; font-weight: 600; letter-spacing: 8px; }
      label { display: block; margin-bottom: 6px; }
      input, button {
        width: 100%;
        padding: 11px 12px;
        border: 1px solid #4d6b7d;
        border-radius: 10px;
        background: #12121c;
        color: inherit;
        font: inherit;
      }
      button { margin-top: 14px; border-color: #00d4ff; background: #00d4ff; color: #04151c; font-weight: 600; cursor: pointer; }
      button:hover { background: #5ce4ff; }
      :focus-visible { outline: 2px solid #e8eaed; outline-offset: 2px; }
      [role='alert'] { margin: 10px 0 0; color: #ffb4a9; }
      footer { margin-top: 28px; color: #9aa4ad; font-size: 13px; }
      code { overflow-wrap: anywhere; color: #cdd5db; }
    </style>
  </head>
  <body>
    <main>
      <h1>ARGUS</h1>
      <form method="post">
        <input type="text" name="username" value="argus" autocomplete="username" hidden />
        <label for="password">Password</label>
        <input id="password" name="password" type="password" autocomplete="current-password" maxlength="1000" required autofocus${message && ' aria-describedby="error"'} />
        ${message && `<p id="error" role="alert">${message}</p>`}
        <button>Log in</button>
      </form>
      <footer>
        Forgot it? Set a new one in the ARGUS folder with
        <code>python scripts/set_password.py</code>, then start ARGUS again.
      </footer>
    </main>
  </body>
</html>
`;

function sendPage(res, status, message = '') {
  res.writeHead(status, {
    'Content-Type': 'text/html; charset=utf-8',
    'Cache-Control': 'no-store',
    'Content-Security-Policy':
      "default-src 'none'; img-src data:; style-src 'unsafe-inline'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'",
    'X-Content-Type-Options': 'nosniff',
  });
  res.end(page(message));
}

/**
 * Vite plugin: nothing is served without a login, neither the page nor any /api route.
 * It has to be in front of every other plugin that answers requests.
 *
 * @returns {import('vite').Plugin}
 */
export function argusLoginPlugin() {
  // Against guessing the password
  const mayTry = makeRateLimiter({
    windowMs: 10 * 60_000,
    max: 10,
    globalMax: 100,
  });

  async function gate(req, res, next) {
    if (isOpenToAll()) return next();
    const isPage = String(req.headers.accept).includes('text/html');

    if (req.method === 'POST' && (isPage || req.url === '/logout')) {
      if (admitSameSite(req, res)) return;
      if (req.url === '/logout') {
        res.writeHead(204, { 'Set-Cookie': cookie(req, '', 0) });
        res.end();
        return;
      }
      if (!mayTry(clientKey(req)))
        return sendPage(res, 429, 'Too many attempts. Wait ten minutes.');
      const form = new URLSearchParams(
        await readRequestBody(req, 10_000).catch(() => ''), // too long or cut off
      );
      if (!(await isPassword(form.get('password') ?? '')))
        return sendPage(res, 401, 'This is not the password of ARGUS.');
      res.writeHead(303, {
        // Back to the same address, which must not lead to another website (//example.org)
        Location: req.url.replace(/^[/\\]+/, '/'),
        'Set-Cookie': cookie(req, newSession(), SESSION_SECONDS),
        'Cache-Control': 'no-store',
      });
      res.end();
      return;
    }

    if (isLoggedIn(req)) return next();
    if (isPage) return sendPage(res, 401);
    res.writeHead(401, {
      'Content-Type': 'application/json',
      'Cache-Control': 'no-store',
      'WWW-Authenticate': 'Bearer',
    });
    res.end(
      JSON.stringify({
        error: 'You are not logged in. Reload the page and enter the password.',
      }),
    );
  }

  const install = (server) => {
    server.middlewares.use((req, res, next) => {
      gate(req, res, next).catch(next);
    });
  };
  return {
    name: 'argus-login',
    enforce: 'pre',
    configureServer: install,
    configurePreviewServer: install,
  };
}
