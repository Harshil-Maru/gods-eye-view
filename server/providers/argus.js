import { argusAuthorization } from './argusLogin.js';

/**
 * Vite plugin: ARGUS Satellite Intelligence Proxy.
 *
 * Forwards requests from /api/argus/* to the local ARGUS Python FastAPI backend
 * (http://127.0.0.1:8000/*), and logs in there.
 *
 * Provides graceful degradation when the Python API server is offline.
 *
 * @returns {import('vite').Plugin}
 */
export function argusProxy() {
  const TARGET_URL = process.env.ARGUS_API_URL || 'http://127.0.0.1:8000';

  const installMiddleware = (server) => {
    server.middlewares.use('/api/argus', async (req, res) => {
      const subPath = String(req.url || '').replace(/^\//, '');
      const target = `${TARGET_URL}/${subPath}`;

      let bodyBuffer = null;
      if (req.method === 'POST' || req.method === 'PUT') {
        const chunks = [];
        for await (const chunk of req) {
          chunks.push(chunk);
        }
        bodyBuffer = Buffer.concat(chunks);
      }

      try {
        const fetchOptions = {
          method: req.method,
          headers: {
            Accept: 'application/json',
            'Content-Type': req.headers['content-type'] || 'application/json',
            ...argusAuthorization(),
          },
          // Longer than the browser waits, so that the browser decides (argusClient.js)
          signal: AbortSignal.timeout(180000),
        };

        if (bodyBuffer && (req.method === 'POST' || req.method === 'PUT')) {
          fetchOptions.body = bodyBuffer;
        }

        const response = await fetch(target, fetchOptions);
        const responseText = await response.text();
        // The person is logged in here, so the two programs know different passwords
        const isOutdated = response.status === 401 && subPath !== 'login';

        res.writeHead(response.status, {
          'Content-Type':
            response.headers.get('content-type') || 'application/json',
        });
        res.end(
          isOutdated
            ? JSON.stringify({
                error:
                  'ARGUS has a new password. Close ARGUS and start it again.',
              })
            : responseText,
        );
      } catch (error) {
        // Graceful degradation when ARGUS Python server is not yet running
        const isOffline =
          error.cause?.code === 'ECONNREFUSED' ||
          error.message?.includes('fetch failed');
        const status = isOffline ? 503 : 504;
        const payload = JSON.stringify({
          ok: false,
          offline: isOffline,
          error: error.message || 'ARGUS Proxy Error',
          hint: isOffline
            ? 'Start ARGUS API via: python run_api.py'
            : undefined,
        });

        res.writeHead(status, { 'Content-Type': 'application/json' });
        res.end(payload);
      }
    });
  };

  return {
    name: 'argus-intelligence-proxy',
    configureServer: installMiddleware,
    configurePreviewServer: installMiddleware,
  };
}
