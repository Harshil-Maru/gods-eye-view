/**
 * Who sent a request, and whether the connection was encrypted.
 *
 * Normally the connection itself tells. In Docker, ARGUS has a program in front of this
 * server that encrypts the connection (compose.yaml in ARGUS), so there the headers of that
 * program tell. GEV_TRUSTED_PROXY=1 switches this on. Never set it if anybody can reach this
 * server in another way, because everybody can send such headers.
 *
 * What only this computer may do (Provider Settings, /mcp, ChatGPT sign-in) looks at the
 * connection itself, so it stays refused for every request that came through the proxy.
 */
export const isBehindProxy = () => process.env.GEV_TRUSTED_PROXY === '1';

/** The last address in the list is the one that the proxy itself has seen. */
export function clientAddress(req) {
  const forwarded = isBehindProxy() && req.headers?.['x-forwarded-for'];
  return forwarded
    ? forwarded.split(',').at(-1).trim()
    : req.socket?.remoteAddress;
}

export function isEncrypted(req) {
  const forwarded = isBehindProxy() && req.headers?.['x-forwarded-proto'];
  return forwarded ? forwarded === 'https' : Boolean(req.socket?.encrypted);
}
