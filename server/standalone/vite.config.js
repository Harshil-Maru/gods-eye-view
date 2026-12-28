import { fileURLToPath } from 'node:url';
import { defineConfig, loadEnv } from 'vite';
import { resolveAllowedHosts } from '../../build/allowedHosts.js';
import { createBrowserViteConfig } from '../../build/vite.js';
import { knownKeySetupEnvVars } from '../../src/keySetupCore.mjs';
import { argusLoginPlugin } from '../providers/argusLogin.js';
import { localProviderPlugins } from '../providers/local.js';
import { localMcpPlugin } from '../mcp/plugin.js';
import { apiNotFoundPlugin } from './api-not-found.js';
import { standaloneVoiceTools } from './voiceTools.js';

const root = fileURLToPath(new URL('../../', import.meta.url));

/** Load this checkout's configuration and attach its local provider middleware. */
export default defineConfig(({ command, mode }) => {
  const loaded = loadEnv(mode, root, '');
  for (const [key, value] of Object.entries(loaded)) {
    if (!process.env[key] || process.env[key] === '') process.env[key] = value;
  }
  // As a part of ARGUS, use its password, and its keys when there are none here.
  const argus = loadEnv(
    mode,
    fileURLToPath(new URL('../../../', import.meta.url)),
    ['ARGUS_PASSWORD_HASH', 'GEMINI_API_KEY', ...knownKeySetupEnvVars()],
  );
  for (const [key, value] of Object.entries(argus)) process.env[key] ||= value;
  return createBrowserViteConfig({
    plugins: [
      argusLoginPlugin(),
      ...localProviderPlugins({ realtime: { tools: standaloneVoiceTools() } }),
      localMcpPlugin(),
      apiNotFoundPlugin(),
    ],
    googleApiKey: process.env.GOOGLE_MAPS_API_KEY,
    cesiumToken: process.env.CESIUM_ION_TOKEN,
    mapillaryToken: process.env.MAPILLARY_CLIENT_TOKEN,
    host: process.env.HOST,
    port: process.env.PORT,
    allowedHosts: resolveAllowedHosts(process.env.GEV_ALLOWED_HOSTS),
    command,
  });
});
