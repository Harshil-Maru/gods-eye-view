import { createVoiceCommands as bindVoiceCommands } from './sessionCommands.js';
import { createGeminiVoiceSession } from './geminiSession.js';

/** Default composition; powered by Google Gemini Free Voice Copilot. */
export function createVoiceCommands(options) {
  return bindVoiceCommands({
    createSession: createGeminiVoiceSession,
    ...options,
  });
}

