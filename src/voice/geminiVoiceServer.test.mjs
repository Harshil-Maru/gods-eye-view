import test from 'node:test';
import assert from 'node:assert/strict';
import { geminiVoiceProxy } from '../../server/providers/geminiVoice.js';

/** Send a command to the voice server and return its answer. */
async function say(prompt) {
  let handle;
  geminiVoiceProxy().configureServer({
    middlewares: {
      use: (_path, handler) => {
        handle = handler;
      },
    },
  });
  const req = Object.assign(
    (async function* () {
      yield Buffer.from(JSON.stringify({ prompt }));
    })(),
    { method: 'POST' },
  );
  const res = {
    setHeader() {},
    end(body) {
      this.body = JSON.parse(body);
    },
  };
  await handle(req, res);
  return { status: res.statusCode, ...res.body };
}

test('without the language model the voice still works', async (t) => {
  const { GEMINI_API_KEY: key } = process.env;
  t.after(() => {
    if (key === undefined) delete process.env.GEMINI_API_KEY;
    else process.env.GEMINI_API_KEY = key;
  });
  t.mock.method(console, 'warn', () => {});
  t.mock.method(globalThis, 'fetch', async () => {
    throw new Error('busy');
  });
  for (const value of ['a key', '']) {
    process.env.GEMINI_API_KEY = value;
    const question = 'How many satellites does India have?';
    const answer = await say(question);
    assert.equal(answer.status, 200);
    assert.equal(answer.action, 'ask_argus');
    assert.deepEqual(answer.args, { question });
    assert.deepEqual((await say('Scan Delhi')).args, {
      question: 'Satellites over delhi',
    });
  }
});
